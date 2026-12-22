const express = require("express");
const session = require("express-session");
const connectPgSimple = require("connect-pg-simple");
const helmet = require("helmet");
const bcrypt = require("bcryptjs");
const { Pool } = require("pg");
const { randomBytes, randomInt, createHmac, timingSafeEqual } = require("crypto");
const path = require("path");
const fs = require("fs");
const { createHash } = require("crypto");

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const isProduction = process.env.NODE_ENV === "production";

if (!process.env.DATABASE_URL) {
  throw new Error("La variable DATABASE_URL est absente. Ajoutez l'URL de votre base PostgreSQL dans Render > Environment.");
}
if (isProduction && !process.env.SESSION_SECRET) {
  throw new Error("La variable SESSION_SECRET est obligatoire en production.");
}

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: isProduction ? { rejectUnauthorized: false } : false,
  max: 10,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 10000
});

const PgSession = connectPgSimple(session);

app.set("trust proxy", 1);
app.use(helmet({ contentSecurityPolicy: false }));
app.use(express.json({ limit: "20mb" }));
app.use(session({
  store: new PgSession({ pool, tableName: "user_sessions", createTableIfMissing: false }),
  name: "ismaglobal.sid",
  secret: process.env.SESSION_SECRET || "gestora-development-secret-change-before-production",
  resave: false,
  saveUninitialized: false,
  cookie: {
    httpOnly: true,
    sameSite: "lax",
    secure: isProduction,
    maxAge: 1000 * 60 * 60 * 8
  }
}));

// Séparation stricte des espaces : un compte central ne peut pas appeler les API d'une boutique.
app.use('/api', (req,res,next) => {
  const open = ['/login','/logout','/me'];
  if (req.session.user?.isPlatformAdmin && !open.includes(req.path) && !req.path.startsWith('/platform/')) return res.status(403).json({error:"Utilisez le portail d’administration centrale."});
  if (req.session.user && !req.session.user.isPlatformAdmin && req.path.startsWith('/platform/')) return res.status(403).json({error:"Accès réservé à l’administration centrale."});
  next();
});

// Protection anti-CSRF : les mutations provenant d'une autre origine sont refusées.
// Les clients non-navigateurs sans Origin/Referer restent compatibles ; SameSite=Lax complète ce contrôle.
app.use('/api',(req,res,next)=>{
  if(['GET','HEAD','OPTIONS'].includes(req.method))return next();
  const origin=req.get('origin');
  const referer=req.get('referer');
  if(!origin&&!referer)return next();
  try{
    const source=new URL(origin||referer);
    const requestHost=String(req.get('host')||'').toLowerCase();
    if(!['http:','https:'].includes(source.protocol)||source.host.toLowerCase()!==requestHost)
      return res.status(403).json({error:"Origine de requête non autorisée."});
    next();
  }catch(_){return res.status(403).json({error:"Origine de requête non autorisée."});}
});
// Digital Asset Links : Express static ignore les dossiers commençant par un point.
app.get("/.well-known/assetlinks.json", (req, res) => {
  const assetLinksPath = path.join(__dirname, "public", ".well-known", "assetlinks.json");
  if (!fs.existsSync(assetLinksPath)) return res.status(404).type("text/plain").send("Digital Asset Links not configured");
  res.set("Cache-Control", "public, max-age=3600");
  res.type("application/json").sendFile(assetLinksPath);
});

app.use(express.static(path.join(__dirname, "public")));

// Portail de connexion séparé pour l’administration centrale. Les API restent protégées par requirePlatformAdmin.
app.get(["/admin","/admin/"], (req, res) => {
  res.set("Cache-Control", "no-store");
  res.sendFile(path.join(__dirname, "public", "admin.html"));
});

async function runMigrations() {
  const client = await pool.connect();
  try {
    // Verrou global PostgreSQL : empêche plusieurs instances Render de migrer simultanément.
    await client.query("SELECT pg_advisory_lock($1)", [72419031]);
    await client.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
      version TEXT PRIMARY KEY,
      checksum TEXT NOT NULL,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
    )`);
    const directory = path.join(__dirname, "migrations");
    const files = fs.readdirSync(directory).filter(name => /^\d+_[a-z0-9_-]+\.sql$/i.test(name)).sort();
    for (const filename of files) {
      const sql = fs.readFileSync(path.join(directory, filename), "utf8");
      const checksum = createHash("sha256").update(sql).digest("hex");
      const previous = await client.query("SELECT checksum FROM schema_migrations WHERE version=$1", [filename]);
      if (previous.rowCount) {
        if (previous.rows[0].checksum !== checksum) throw new Error(`La migration ${filename} a changé après application. Créez une nouvelle migration.`);
        continue;
      }
      await client.query("BEGIN");
      try {
        await client.query(sql);
        await client.query("INSERT INTO schema_migrations(version,checksum) VALUES($1,$2)", [filename, checksum]);
        await client.query("COMMIT");
        console.log(`Migration appliquée : ${filename}`);
      } catch (error) { await client.query("ROLLBACK"); throw error; }
    }
  } finally {
    try { await client.query("SELECT pg_advisory_unlock($1)", [72419031]); } catch (_) {}
    client.release();
  }
}

async function initDb() {
  await runMigrations();
  await bootstrapPlatformAdmin();
}

async function bootstrapPlatformAdmin() {
  const email = String(process.env.ISMAGLOBAL_ADMIN_EMAIL || process.env.GESTORA_ADMIN_EMAIL || '').trim().toLowerCase();
  const password = process.env.ISMAGLOBAL_ADMIN_PASSWORD || process.env.GESTORA_ADMIN_PASSWORD || '';
  const name = process.env.ISMAGLOBAL_ADMIN_NAME || process.env.GESTORA_ADMIN_NAME || 'Administrateur ISMAGLOBAL';
  if (!email && !password) return;
  if (!email || password.length < 12) throw new Error('ISMAGLOBAL_ADMIN_EMAIL et ISMAGLOBAL_ADMIN_PASSWORD (12 caractères minimum) doivent être définis ensemble.');
  const exists = await pool.query('SELECT id FROM users WHERE LOWER(email) = $1', [email]);
  if (exists.rowCount) {
    await pool.query('UPDATE users SET is_platform_admin = TRUE, active = TRUE WHERE id = $1', [exists.rows[0].id]);
    return;
  }
  const hash = await bcrypt.hash(password, 12);
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const c = await client.query(`INSERT INTO companies(name, owner_name, email, status, plan) VALUES($1,$2,$3,'active','platform') RETURNING id`, ['ISMAGLOBAL Administration', name, 'platform-admin@gestora.internal']);
    await client.query(`INSERT INTO users(company_id, full_name, email, password_hash, role, is_platform_admin, email_verified_at) VALUES($1,$2,$3,$4,'Administrateur central',TRUE,NOW())`, [c.rows[0].id, name, email, hash]);
    await client.query('COMMIT');
  } catch (e) { await client.query('ROLLBACK'); throw e; } finally { client.release(); }
}

const DUMMY_PASSWORD_HASH = bcrypt.hashSync(randomBytes(32).toString('hex'), 10);
const safeUser = (u) => ({
  id: u.id,
  companyId: u.company_id,
  companyName: u.company_name,
  name: u.full_name,
  email: u.email,
  sectorType: u.sector_type || 'commerce',
  role: u.role,
  isPlatformAdmin: Boolean(u.is_platform_admin),
  platformAdminType: u.platform_admin_type || 'owner',
  isCompanyOwner: Number(u.owner_user_id) === Number(u.id)
});
const requireAuth = async (req, res, next) => {
  if (req._ismagCompanyAccessVerified) return next();
  if (!req.session.user?.id || !req.session.user?.companyId) return res.status(401).json({ error: "Veuillez vous connecter." });
  try {
    // Revalide aussi le compte utilisateur à chaque requête : une session ancienne ne doit pas
    // conserver des droits après suspension, changement de rôle ou retrait d'accès.
    const r = await pool.query(`
      SELECT c.status, c.plan, c.subscription_status, c.trial_ends_at, c.current_period_end,
             u.active AS user_active, u.role AS user_role, u.is_platform_admin AS user_is_platform_admin,
             u.platform_admin_type, u.company_id AS user_company_id, c.owner_user_id
      FROM users u
      JOIN companies c ON c.id = u.company_id
      WHERE u.id = $1 AND u.company_id = $2
    `, [req.session.user.id, req.session.user.companyId]);
    if (!r.rowCount || !r.rows[0].user_active || r.rows[0].status !== 'active') {
      req.session.destroy(() => {});
      return res.status(403).json({ error: "Votre compte ou votre espace entreprise est suspendu ou désactivé. Contactez l'administration ISMAGLOBAL." });
    }
    const current = r.rows[0];
    // Synchronise les autorisations courantes avec la session pour éviter les rôles obsolètes.
    req.session.user.role = current.user_role;
    req.session.user.isPlatformAdmin = Boolean(current.user_is_platform_admin);
    req.session.user.platformAdminType = current.platform_admin_type || 'owner';
    req.session.user.isCompanyOwner = Number(current.owner_user_id) === Number(req.session.user.id);
    const requestPath = String(req.originalUrl || req.path).split('?')[0];
    const allowedBillingPaths = new Set(['/api/subscription','/api/subscription/payments','/api/subscription/payment-requests','/api/subscription/redeem-code']);
    const billingPath = allowedBillingPaths.has(requestPath);
    const inTrial = current.subscription_status === 'trialing' && current.trial_ends_at && new Date(current.trial_ends_at) > new Date();
    const paidActive = current.subscription_status === 'active' && current.current_period_end && new Date(current.current_period_end) > new Date();
    if (!req.session.user.isPlatformAdmin && !billingPath && !inTrial && !paidActive) {
      if (['trialing','active'].includes(current.subscription_status)) {
        await pool.query("UPDATE companies SET subscription_status='suspended' WHERE id=$1 AND subscription_status IN ('trialing','active')",[req.session.user.companyId]);
      }
      return res.status(402).json({ error: "Votre période d'essai ou votre abonnement est terminé. Choisissez une formule et effectuez le paiement pour réactiver votre espace.", subscriptionRequired: true });
    }
    req._ismagCompanyAccessVerified = true;
    next();
  } catch (error) {
    console.error('Vérification de l’espace :', error);
    res.status(503).json({ error: "Impossible de vérifier votre espace pour le moment." });
  }
};

// Toutes les API métier passent par la même vérification d'identité, de statut et d'abonnement.
// Les routes d'authentification restent accessibles ; le portail central garde son propre contrôle.
const API_ACCESS_EXEMPT_PATHS = new Set([
  '/api/register', '/api/password/forgot', '/api/password/reset',
  '/api/login', '/api/logout', '/api/me'
]);
app.use('/api', (req, res, next) => {
  const requestPath = String(req.originalUrl || req.path).split('?')[0];
  if (API_ACCESS_EXEMPT_PATHS.has(requestPath) || requestPath.startsWith('/api/platform/')) return next();
  return requireAuth(req, res, next);
});

 // Cloisonnement des API par secteur : les modules commerciaux ne sont pas appelables
 // depuis un espace scolaire ou pharmacie, même en contournant les menus de l'interface.
 app.use('/api',(req,res,next)=>{
   const user=req.session.user;
   if(!user || user.isPlatformAdmin) return next();
   const p=String(req.path||'');
   const common=[
     '/register','/login','/logout','/me','/password/forgot','/password/reset',
     '/workspace','/profile','/appearance','/settings','/company','/audit'
   ];
   const commonPrefixes=['/subscription','/settings/','/team','/security/','/data/'];
   if(common.includes(p)||commonPrefixes.some(prefix=>p.startsWith(prefix))) return next();
   const sector=String(user.sectorType||'commerce').toLowerCase();
   if(sector==='scolaire'&&p.startsWith('/school/')) return next();
   if(sector==='pharmacie'&&p.startsWith('/pharmacy/')) return next();
   if(sector==='commerce') return next();
   return res.status(403).json({error:"Cette fonctionnalité n’est pas disponible dans votre secteur."});
 });

const companyId = (req) => req.session.user.companyId;
const cleanNumber = (value) => {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
};
const publicUserQuery = `
  SELECT u.*, c.name AS company_name, c.status AS status, c.owner_user_id, c.sector_type AS sector_type
  FROM users u JOIN companies c ON c.id = u.company_id
`;


const normalizeEmail = value => String(value || "").trim().toLowerCase();
const validEmail = value => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value) && value.length <= 254;
const AUTH_RATE_LIMIT_SECRET = process.env.SESSION_SECRET || process.env.OTP_PEPPER || 'ismaglobal-development-only';
function authRateLimitHash(scope, identifier) {
  return createHmac('sha256', AUTH_RATE_LIMIT_SECRET)
    .update('ismaglobal-auth-rate|' + scope + '|' + String(identifier || 'unknown'))
    .digest('hex');
}
async function consumeAuthRateLimit(scope, identifier, maximum, windowSeconds) {
  const keyHash = authRateLimitHash(scope, identifier);
  const result = await pool.query(`
    INSERT INTO auth_rate_limits(key_hash,attempt_count,window_started_at,updated_at)
    VALUES($1,1,NOW(),NOW())
    ON CONFLICT(key_hash) DO UPDATE SET
      attempt_count = CASE
        WHEN auth_rate_limits.window_started_at <= NOW() - ($2 * INTERVAL '1 second') THEN 1
        ELSE auth_rate_limits.attempt_count + 1
      END,
      window_started_at = CASE
        WHEN auth_rate_limits.window_started_at <= NOW() - ($2 * INTERVAL '1 second') THEN NOW()
        ELSE auth_rate_limits.window_started_at
      END,
      updated_at = NOW()
    RETURNING attempt_count,window_started_at
  `, [keyHash, windowSeconds]);
  const row = result.rows[0];
  const elapsed = Math.max(0, (Date.now() - new Date(row.window_started_at).getTime()) / 1000);
  return {allowed:Number(row.attempt_count)<=maximum,retryAfter:Math.max(1,Math.ceil(windowSeconds-elapsed))};
}
async function clearAuthRateLimit(scope, identifier) {
  await pool.query('DELETE FROM auth_rate_limits WHERE key_hash=$1',[authRateLimitHash(scope,identifier)]);
}
function otpDigest(email, purpose, code) {
  const pepper = process.env.OTP_PEPPER;
  if (!pepper || pepper.length < 32) throw new Error("OTP_PEPPER_NOT_CONFIGURED");
  return createHmac("sha256", pepper).update(email + "|" + purpose + "|" + code).digest("hex");
}
async function sendTransactionalEmail(to, subject, textContent, htmlContent) {
  const apiKey = process.env.BREVO_API_KEY, senderEmail = process.env.EMAIL_FROM;
  if (!apiKey || !senderEmail) throw new Error("BREVO_NOT_CONFIGURED");
  const response = await fetch("https://api.brevo.com/v3/smtp/email", {
    method: "POST",
    headers: { accept: "application/json", "api-key": apiKey, "content-type": "application/json" },
    body: JSON.stringify({ sender: { email: senderEmail, name: process.env.EMAIL_FROM_NAME || "ISMAGLOBAL" }, to: [{ email: to }], subject, textContent, htmlContent }),
    signal: AbortSignal.timeout(12000)
  });
  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    console.error("Brevo a refusé l'envoi transactionnel :", response.status, detail.slice(0, 300));
    throw new Error("EMAIL_DELIVERY_FAILED");
  }
}
async function createAndSendOtp({ email, purpose, payload = null, ip }) {
  const code = String(randomInt(0, 1000000)).padStart(6, "0");
  const codeHash = otpDigest(email, purpose, code);
  const client = await pool.connect();
  let challengeId;
  try {
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", ["ismaglobal-otp:" + email]);
    await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", ["ismaglobal-otp-ip:" + (ip || "unknown")]);
    await client.query("DELETE FROM auth_email_codes WHERE created_at < NOW() - INTERVAL '2 days'");
    const recent = await client.query("SELECT COUNT(*)::int AS count FROM auth_email_codes WHERE email=$1 AND created_at>NOW()-INTERVAL '15 minutes'", [email]);
    const ipRecent = await client.query("SELECT COUNT(*)::int AS count FROM auth_email_codes WHERE ip_address=$1 AND created_at>NOW()-INTERVAL '1 hour'", [ip || "unknown"]);
    if (recent.rows[0].count >= 3 || ipRecent.rows[0].count >= 10) { await client.query("ROLLBACK"); return { limited: true }; }
    await client.query("UPDATE auth_email_codes SET consumed_at=NOW(),payload=NULL WHERE email=$1 AND purpose=$2 AND consumed_at IS NULL", [email, purpose]);
    const inserted = await client.query("INSERT INTO auth_email_codes(email,purpose,code_hash,payload,ip_address,expires_at) VALUES($1,$2,$3,$4,$5,NOW()+INTERVAL '10 minutes') RETURNING id", [email,purpose,codeHash,payload ? JSON.stringify(payload) : null,ip || null]);
    challengeId = inserted.rows[0].id;
    await client.query("COMMIT");
  } catch (error) { await client.query("ROLLBACK").catch(() => {}); throw error; }
  finally { client.release(); }
  const intro = purpose === "register"
    ? "Utilisez ce code pour vérifier votre adresse e-mail et terminer la création de votre espace ISMAGLOBAL."
    : "Vous avez demandé à réinitialiser le mot de passe de votre compte ISMAGLOBAL.";
  const subject = purpose === "register" ? "Vérifiez votre adresse e-mail — ISMAGLOBAL" : "Code de réinitialisation — ISMAGLOBAL";
  const html = '<div style="font-family:Arial,sans-serif;max-width:520px;margin:auto;color:#18283d"><h2 style="color:#174b82">ISMAGLOBAL</h2><p>' + intro + '</p><div style="font-size:32px;font-weight:700;letter-spacing:8px;padding:18px;background:#f1f5fb;border-radius:10px;text-align:center">' + code + '</div><p>Ce code expire dans 10 minutes. Ne le communiquez à personne.</p><p style="color:#718096;font-size:12px">Si vous n&#39;êtes pas à l&#39;origine de cette demande, ignorez ce message.</p></div>';
  try {
    await sendTransactionalEmail(email, subject, intro + "\n\nVotre code : " + code + "\nCe code expire dans 10 minutes. Ne le communiquez à personne.", html);
  } catch (error) { await pool.query("DELETE FROM auth_email_codes WHERE id=$1", [challengeId]).catch(() => {}); throw error; }
  return { sent: true };
}
function authDeliveryError(error, res) {
  if (["BREVO_NOT_CONFIGURED","OTP_PEPPER_NOT_CONFIGURED"].includes(error.message)) return res.status(503).json({ error: "La vérification par e-mail n'est pas encore configurée. Réessayez ultérieurement." });
  if (error.message === "EMAIL_DELIVERY_FAILED") return res.status(502).json({ error: "L'envoi de l'e-mail a échoué. Réessayez plus tard." });
  console.error("Erreur service d'authentification :", error);
  return res.status(500).json({ error: "Une erreur est survenue. Veuillez réessayer." });
}
async function getValidOtpForUpdate(client,email,purpose,code) {
  const result = await client.query("SELECT * FROM auth_email_codes WHERE email=$1 AND purpose=$2 AND consumed_at IS NULL AND expires_at>NOW() AND attempts<5 ORDER BY created_at DESC LIMIT 1 FOR UPDATE",[email,purpose]);
  if (!result.rowCount) return null;
  const row=result.rows[0], expected=Buffer.from(row.code_hash,"hex"), actual=Buffer.from(otpDigest(email,purpose,code),"hex");
  if (expected.length!==actual.length || !timingSafeEqual(expected,actual)) {
    await client.query("UPDATE auth_email_codes SET attempts=attempts+1 WHERE id=$1",[row.id]);
    return false;
  }
  return row;
}

app.post("/api/register", async (req,res) => {
  const b=req.body||{},company=String(b.company||"").trim(),name=String(b.name||"").trim();
  const email=normalizeEmail(b.email),password=String(b.password||"");
  const phone=String(b.phone||"").trim(),address=String(b.address||"").trim();
  const sectorType=String(b.sectorType||"commerce"),ip=String(req.ip||req.socket?.remoteAddress||"unknown");
  try {
    const [ipLimit,emailLimit]=await Promise.all([
      consumeAuthRateLimit("register-ip",ip,30,3600),
      validEmail(email)?consumeAuthRateLimit("register-email",email,20,3600):Promise.resolve({allowed:true,retryAfter:0})
    ]);
    if(!ipLimit.allowed||!emailLimit.allowed){res.set("Retry-After",String(Math.max(ipLimit.retryAfter,emailLimit.retryAfter)));return res.status(429).json({error:"Trop de demandes de création de compte. Réessayez plus tard."});}
    if(!company||!name||!email||!password)return res.status(400).json({error:"Entreprise, nom, e-mail et mot de passe sont obligatoires."});
    if(!validEmail(email))return res.status(400).json({error:"Veuillez saisir une adresse e-mail valide."});
    if(company.length>160||name.length>120||phone.length>40||address.length>240)return res.status(400).json({error:"Certaines informations dépassent la longueur autorisée."});
    if(password.length<8||password.length>128)return res.status(400).json({error:"Le mot de passe doit contenir entre 8 et 128 caractères."});
    if(!["commerce","scolaire","pharmacie"].includes(sectorType))return res.status(400).json({error:"Choisissez un secteur valide."});
    const existingSpace=await pool.query("SELECT c.id FROM companies c JOIN users u ON u.id=c.owner_user_id AND u.company_id=c.id WHERE LOWER(c.email)=$1 AND c.sector_type=$2 LIMIT 1",[email,sectorType]);
    if(existingSpace.rowCount)return res.status(409).json({error:"Vous possédez déjà un espace dans ce secteur. Choisissez Connexion pour y accéder."});
    const identity=await pool.query("SELECT u.id,u.password_hash FROM users u JOIN companies c ON c.id=u.company_id AND c.owner_user_id=u.id WHERE LOWER(u.email)=$1 AND u.active=TRUE ORDER BY u.created_at ASC LIMIT 1",[email]);
    let passwordHash;
    if(identity.rowCount){
      if(!await bcrypt.compare(password,identity.rows[0].password_hash))return res.status(409).json({error:"Pour ajouter un autre secteur à ce compte, utilisez exactement le même mot de passe."});
      passwordHash=identity.rows[0].password_hash;
    }else{
      const conflicting=await pool.query("SELECT 1 FROM users WHERE LOWER(email)=$1 LIMIT 1",[email]);
      if(conflicting.rowCount)return res.status(409).json({error:"Cette adresse e-mail est déjà utilisée par un utilisateur. Contactez l'administrateur de votre espace."});
      passwordHash=await bcrypt.hash(password,12);
    }
    const client=await pool.connect();
    try{
      await client.query("BEGIN");
      await client.query("SELECT pg_advisory_xact_lock(hashtext($1))",["ismaglobal-register:email:"+email]);
      const duplicate=await client.query("SELECT id FROM companies WHERE LOWER(email)=$1 AND sector_type=$2 LIMIT 1",[email,sectorType]);
      if(duplicate.rowCount){await client.query("ROLLBACK");return res.status(409).json({error:"Un espace existe déjà dans ce secteur avec cette adresse e-mail."});}
      const co=await client.query("INSERT INTO companies(name,owner_name,email,phone,address,plan,subscription_status,billing_cycle,trial_ends_at,subscription_started_at,sector_type) VALUES($1,$2,$3,$4,$5,'pro','trialing','monthly',NOW()+INTERVAL '21 days',NOW(),$6) RETURNING id",[company,name,email,phone,address,sectorType]);
      const us=await client.query("INSERT INTO users(company_id,full_name,email,password_hash,role,email_verified_at) VALUES($1,$2,$3,$4,'Administrateur',NOW()) RETURNING id",[co.rows[0].id,name,email,passwordHash]);
      await client.query("UPDATE companies SET owner_user_id=$1 WHERE id=$2",[us.rows[0].id,co.rows[0].id]);
      const full=await client.query(publicUserQuery+" WHERE u.id=$1 AND u.company_id=$2",[us.rows[0].id,co.rows[0].id]);
      await client.query("COMMIT");
      await clearAuthRateLimit("register-email",email);
      req.session.regenerate(error=>{
        if(error)return res.status(500).json({error:"Votre espace est créé. Connectez-vous avec votre e-mail et votre mot de passe."});
        req.session.user=safeUser(full.rows[0]);
        req.session.save(saveError=>{
          if(saveError)return res.status(500).json({error:"Votre espace est créé. Connectez-vous avec votre e-mail et votre mot de passe."});
          res.status(201).json({user:req.session.user,message:"Votre espace est créé. Bienvenue sur ISMAGLOBAL."});
        });
      });
    }catch(error){await client.query("ROLLBACK").catch(()=>{});throw error;}
    finally{client.release();}
  }catch(error){
    if(error.code==="23505")return res.status(409).json({error:"Un espace existe déjà avec cette adresse e-mail dans ce secteur."});
    console.error("Erreur création espace :",error);res.status(500).json({error:"Impossible de créer votre espace pour le moment. Réessayez."});
  }
});

app.post("/api/password/forgot",async(req,res)=>{
  const email=normalizeEmail(req.body?.email);
  if(!validEmail(email))return res.status(400).json({error:"Veuillez saisir une adresse e-mail valide."});
  const genericMessage="Si un compte actif correspond à cette adresse, un code de réinitialisation vient d'être envoyé.";
  try{
    const found=await pool.query("SELECT id FROM users WHERE LOWER(email)=$1 AND active=TRUE LIMIT 1",[email]);
    if(found.rowCount){
      const sent=await createAndSendOtp({email,purpose:"reset",ip:req.ip});
      if(sent.limited)return res.status(429).json({error:"Trop de demandes. Réessayez dans quelques minutes."});
    }
    return res.json({message:genericMessage});
  }catch(error){
    console.error("Demande de réinitialisation non aboutie :",error.message);
    return res.json({message:genericMessage});
  }
});

app.post("/api/password/reset",async(req,res)=>{
  const email=normalizeEmail(req.body?.email),code=String(req.body?.code||"").trim(),password=String(req.body?.password||"");
  if(!validEmail(email)||!/^\d{6}$/.test(code))return res.status(400).json({error:"Adresse e-mail ou code invalide."});
  if(password.length<8||password.length>128)return res.status(400).json({error:"Le nouveau mot de passe doit contenir entre 8 et 128 caractères."});
  const client=await pool.connect();
  try{
    await client.query("BEGIN");
    const challenge=await getValidOtpForUpdate(client,email,"reset",code);
    if(!challenge){await client.query("ROLLBACK");return res.status(400).json({error:"Code invalide ou expiré. Demandez un nouveau code."});}
    if(challenge===false){await client.query("COMMIT");return res.status(400).json({error:"Code incorrect. Vérifiez le code reçu par e-mail."});}
    const user=await client.query("SELECT id FROM users WHERE LOWER(email)=$1 AND active=TRUE LIMIT 1",[email]);
    if(!user.rowCount){await client.query("UPDATE auth_email_codes SET consumed_at=NOW() WHERE id=$1",[challenge.id]);await client.query("COMMIT");return res.status(400).json({error:"Impossible de réinitialiser ce compte."});}
    const hash=await bcrypt.hash(password,12);
    await client.query("UPDATE users SET password_hash=$1 WHERE LOWER(email)=$2",[hash,email]);
    await client.query("UPDATE auth_email_codes SET consumed_at=NOW() WHERE email=$1 AND purpose='reset' AND consumed_at IS NULL",[email]);
    await client.query("DELETE FROM user_sessions WHERE sess->'user'->>'id'=$1",[String(user.rows[0].id)]);
    await client.query("COMMIT");
    res.json({ok:true,message:"Votre mot de passe a été modifié. Vous pouvez maintenant vous connecter."});
  }catch(error){await client.query("ROLLBACK").catch(()=>{});console.error("Erreur réinitialisation mot de passe :",error);res.status(500).json({error:"Impossible de réinitialiser le mot de passe."});}
  finally{client.release();}
});

app.post("/api/login",async(req,res)=>{
  try{
    const email=normalizeEmail(req.body?.email),password=String(req.body?.password||"");
    const loginIp=String(req.ip||req.socket?.remoteAddress||'unknown');
    const [ipLimit,emailLimit]=await Promise.all([
      consumeAuthRateLimit('login-ip',loginIp,30,900),
      validEmail(email)?consumeAuthRateLimit('login-email',email,8,900):Promise.resolve({allowed:true,retryAfter:0})
    ]);
    if(!ipLimit.allowed||!emailLimit.allowed){
      res.set('Retry-After',String(Math.max(ipLimit.retryAfter,emailLimit.retryAfter)));
      return res.status(429).json({error:'Trop de tentatives de connexion. Réessayez après quelques minutes.'});
    }
    if(!validEmail(email)||password.length<1||password.length>128)
      return res.status(401).json({error:"E-mail, mot de passe ou secteur incorrect."});
    const sectorType=String(req.body?.sectorType||"commerce");
    if(!["commerce","scolaire","pharmacie"].includes(sectorType))return res.status(400).json({error:"Choisissez le secteur auquel vous souhaitez accéder."});
    const result=await pool.query(publicUserQuery+" WHERE LOWER(u.email)=$1 AND c.sector_type=$2 ORDER BY u.is_platform_admin DESC,u.id ASC LIMIT 1",[email,sectorType]);
    const user=result.rows[0];
    const matches=await bcrypt.compare(password,user?.password_hash||DUMMY_PASSWORD_HASH);
    if(!user||!user.active||(user.status&&user.status!=="active")||!matches)
      return res.status(401).json({error:"E-mail, mot de passe ou secteur incorrect."});
    await clearAuthRateLimit('login-email',email);
    req.session.regenerate(error=>{
      if(error)return res.status(500).json({error:"Impossible d'ouvrir la session."});
      req.session.user=safeUser(user);
      req.session.save(saveError=>{
        if(saveError)return res.status(500).json({error:"Impossible d'enregistrer la session."});
        pool.query("INSERT INTO audit_logs(company_id,user_id,action,details) VALUES($1,$2,$3,$4)",[user.company_id,user.id,"security.login",JSON.stringify({email:user.email})]).catch(()=>{});
        pool.query("INSERT INTO app_notifications(company_id,category,title,message) SELECT $1,'security',$2,$3 WHERE COALESCE((SELECT security FROM notification_preferences WHERE company_id=$1),TRUE)",[user.company_id,"Nouvelle connexion","Connexion réussie au compte "+user.email+"."]).catch(()=>{});
        res.json({user:req.session.user});
      });
    });
  }catch(error){console.error("Erreur connexion :",error);res.status(500).json({error:"Erreur lors de la connexion."});}
});

app.post("/api/logout", (req, res) => {
  req.session.destroy((error) => {
    if (error) return res.status(500).json({ error: "Impossible de fermer la session." });
    res.clearCookie("ismaglobal.sid");
    res.json({ ok: true });
  });
});

app.get("/api/me", async (req,res) => {
  if(!req.session.user?.id||!req.session.user?.companyId)return res.json({user:null});
  try{
    const result=await pool.query(publicUserQuery+" WHERE u.id=$1 AND u.company_id=$2",[req.session.user.id,req.session.user.companyId]);
    if(!result.rowCount||!result.rows[0].active||result.rows[0].status!=="active"){
      req.session.destroy(()=>{});
      return res.json({user:null});
    }
    req.session.user=safeUser(result.rows[0]);
    return res.json({user:req.session.user});
  }catch(error){
    console.error("Vérification de session :",error);
    return res.status(503).json({error:"Impossible de vérifier votre session."});
  }
});

// Permissions de base par rôle ; les administrateurs peuvent ensuite personnaliser chaque rôle.
const ROLE_DEFAULTS = {
  'Administrateur':['*'], 'Gérant':['*'],
  'Caissier':['dashboard.view','products.view','customers.view','customers.manage','invoices.view','invoices.create','invoices.pay','cash.view','cash.manage'],
  'Vendeur':['dashboard.view','products.view','customers.view','customers.manage','invoices.view','invoices.create'],
  'Magasinier':['dashboard.view','products.view','products.manage','stock.view','stock.manage','suppliers.view','purchases.view','purchases.manage'],
  'Comptable':['invoices.price_override','dashboard.view','products.view','invoices.view','invoices.pay','customers.view','suppliers.view','purchases.view','purchases.manage','expenses.view','expenses.manage','cash.view','reports.view','audit.view']
};
async function hasPermission(req, permission) {
  const user=req.session.user; if(!user) return false;
  if(user.isPlatformAdmin || user.role==='Administrateur' || user.role==='Gérant') return true;
  const r=await pool.query('SELECT permissions FROM role_permissions WHERE company_id=$1 AND role=$2',[user.companyId,user.role]);
  const grants=r.rowCount ? r.rows[0].permissions : null;
  if(grants && Object.prototype.hasOwnProperty.call(grants,permission)) return grants[permission]===true;
  return (ROLE_DEFAULTS[user.role]||[]).includes('*') || (ROLE_DEFAULTS[user.role]||[]).includes(permission);
}
const requirePermission = permission => async (req,res,next) => {
  if(!req.session.user) return res.status(401).json({error:'Veuillez vous connecter.'});
  try { if(await hasPermission(req,permission)) return next(); return res.status(403).json({error:'Votre rôle ne possède pas cette permission.'}); }
  catch(e){ console.error('Permission:',e); return res.status(503).json({error:'Vérification des permissions indisponible.'}); }
};

const requireSector = sector => async (req,res,next) => {
  try {
    const result=await pool.query("SELECT sector_type FROM companies WHERE id=$1",[companyId(req)]);
    if(!result.rowCount) return res.status(404).json({error:"Espace entreprise introuvable."});
    if(result.rows[0].sector_type!==sector) return res.status(403).json({error:"Cette fonctionnalité n'est pas disponible dans votre espace."});
    next();
  } catch(error) { console.error("Vérification du secteur :",error); res.status(503).json({error:"Impossible de vérifier votre espace."}); }
};

// Premier module scolaire : classes, élèves, inscriptions et frais.
app.get("/api/school/overview", requirePermission("products.view"), requireSector("scolaire"), async (req,res) => {
  try {
    const cid=companyId(req);
    const [classes,students,enrollments,payments]=await Promise.all([
      pool.query("SELECT COUNT(*)::int AS count FROM school_classes WHERE company_id=$1 AND active=TRUE",[cid]),
      pool.query("SELECT COUNT(*)::int AS count FROM school_students WHERE company_id=$1 AND active=TRUE",[cid]),
      pool.query("SELECT COUNT(*)::int AS count FROM school_enrollments WHERE company_id=$1 AND status='active'",[cid]),
      pool.query("SELECT COALESCE(SUM(amount),0)::numeric(14,2) AS total FROM school_fee_payments WHERE company_id=$1",[cid])
    ]);
    res.json({classes:classes.rows[0].count,students:students.rows[0].count,enrollments:enrollments.rows[0].count,feesCollected:payments.rows[0].total});
  } catch(error) { console.error("Tableau scolaire :",error); res.status(500).json({error:"Impossible de charger le tableau scolaire."}); }
});

app.get("/api/school/classes", requirePermission("products.view"), requireSector("scolaire"), async (req,res) => {
  try {
    const result=await pool.query("SELECT id,name,school_year,section,room,capacity,active,created_at FROM school_classes WHERE company_id=$1 ORDER BY school_year DESC,name",[companyId(req)]);
    res.json(result.rows);
  } catch(error) { console.error("Classes scolaires :",error); res.status(500).json({error:"Impossible de charger les classes."}); }
});

app.post("/api/school/classes", requirePermission("products.manage"), requireSector("scolaire"), async (req,res) => {
  const {name,schoolYear,section,room,capacity}=req.body||{};
  const cleanName=String(name||"").trim(),year=String(schoolYear||"").trim(),cap=capacity===""||capacity==null?null:Number(capacity);
  if(!cleanName||!year||cleanName.length>100||year.length>20||!((cap===null)||(Number.isInteger(cap)&&cap>=0&&cap<=10000))) return res.status(400).json({error:"Renseignez un nom de classe, une année scolaire et une capacité valide."});
  try {
    const result=await pool.query("INSERT INTO school_classes(company_id,name,school_year,section,room,capacity) VALUES($1,$2,$3,$4,$5,$6) RETURNING *",[companyId(req),cleanName,year,String(section||"").trim()||null,String(room||"").trim()||null,cap]);
    res.status(201).json(result.rows[0]);
  } catch(error) {
    if(error.code==="23505") return res.status(409).json({error:"Cette classe existe déjà pour cette année scolaire."});
    console.error("Création classe :",error); res.status(500).json({error:"Impossible d'enregistrer la classe."});
  }
});

app.get("/api/school/students", requirePermission("products.view"), requireSector("scolaire"), async (req,res) => {
  try {
    const result=await pool.query("SELECT s.id,s.student_number,s.first_name,s.last_name,s.birth_date,s.guardian_name,s.guardian_phone,s.active,e.id AS enrollment_id,c.name AS class_name,e.school_year,e.status AS enrollment_status FROM school_students s LEFT JOIN school_enrollments e ON e.student_id=s.id AND e.company_id=s.company_id AND e.status='active' LEFT JOIN school_classes c ON c.id=e.class_id AND c.company_id=e.company_id WHERE s.company_id=$1 ORDER BY s.last_name,s.first_name",[companyId(req)]);
    res.json(result.rows);
  } catch(error) { console.error("Élèves scolaires :",error); res.status(500).json({error:"Impossible de charger les élèves."}); }
});

app.post("/api/school/students", requirePermission("products.manage"), requireSector("scolaire"), async (req,res) => {
  const b=req.body||{}, first=String(b.firstName||"").trim(), last=String(b.lastName||"").trim(), number=String(b.studentNumber||"").trim();
  if(!first||!last||!number||first.length>100||last.length>100||number.length>60) return res.status(400).json({error:"Le matricule, le prénom et le nom de l'élève sont obligatoires."});
  if(b.birthDate && !/^\d{4}-\d{2}-\d{2}$/.test(String(b.birthDate))) return res.status(400).json({error:"Date de naissance invalide."});
  try {
    const result=await pool.query("INSERT INTO school_students(company_id,student_number,first_name,last_name,birth_date,gender,guardian_name,guardian_phone,address) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *",[companyId(req),number,first,last,b.birthDate||null,String(b.gender||"").trim()||null,String(b.guardianName||"").trim()||null,String(b.guardianPhone||"").trim()||null,String(b.address||"").trim()||null]);
    res.status(201).json(result.rows[0]);
  } catch(error) {
    if(error.code==="23505") return res.status(409).json({error:"Ce matricule existe déjà dans votre établissement."});
    console.error("Création élève :",error); res.status(500).json({error:"Impossible d'enregistrer l'élève."});
  }
});

app.post("/api/school/enrollments", requirePermission("products.manage"), requireSector("scolaire"), async (req,res) => {
  const b=req.body||{},studentId=Number(b.studentId),classId=Number(b.classId),year=String(b.schoolYear||"").trim(),amountDue=b.amountDue===""||b.amountDue==null?0:Number(b.amountDue);
  if(!Number.isSafeInteger(studentId)||studentId<=0||!Number.isSafeInteger(classId)||classId<=0||!year||year.length>20||!Number.isFinite(amountDue)||amountDue<0||amountDue>1000000000000)
    return res.status(400).json({error:"Sélectionnez un élève, une classe, une année et des frais valides."});
  const client=await pool.connect(),cid=companyId(req);
  try {
    await client.query("BEGIN");
    const klass=await client.query("SELECT id,school_year,capacity,active FROM school_classes WHERE id=$1 AND company_id=$2 FOR UPDATE",[classId,cid]);
    if(!klass.rowCount||!klass.rows[0].active)throw new Error("La classe sélectionnée est introuvable ou inactive.");
    if(klass.rows[0].school_year!==year)throw new Error("L'année scolaire doit correspondre à celle de la classe sélectionnée.");
    const student=await client.query("SELECT id,active FROM school_students WHERE id=$1 AND company_id=$2 FOR UPDATE",[studentId,cid]);
    if(!student.rowCount||!student.rows[0].active)throw new Error("L'élève sélectionné est introuvable ou inactif.");
    const count=await client.query("SELECT COUNT(*)::int AS total FROM school_enrollments WHERE company_id=$1 AND class_id=$2 AND school_year=$3 AND status='active'",[cid,classId,year]);
    const capacity=klass.rows[0].capacity;
    if(capacity!==null&&Number(count.rows[0].total)>=Number(capacity))throw new Error("Cette classe a atteint sa capacité maximale.");
    const result=await client.query("INSERT INTO school_enrollments(company_id,student_id,class_id,school_year,amount_due) VALUES($1,$2,$3,$4,$5) RETURNING *",[cid,studentId,classId,year,amountDue]);
    await client.query("COMMIT");
    res.status(201).json(result.rows[0]);
  } catch(error) {
    await client.query("ROLLBACK").catch(()=>{});
    if(error.code==="23505")return res.status(409).json({error:"Cet élève est déjà inscrit pour cette année scolaire."});
    if(error.code==="23503")return res.status(400).json({error:"L'élève ou la classe sélectionnée n'appartient pas à cet établissement."});
    if(error.message==="La classe sélectionnée est introuvable ou inactive."||error.message==="L'année scolaire doit correspondre à celle de la classe sélectionnée."||error.message==="L'élève sélectionné est introuvable ou inactif."||error.message==="Cette classe a atteint sa capacité maximale.")return res.status(409).json({error:error.message});
    console.error("Inscription scolaire :",error);res.status(500).json({error:"Impossible d'inscrire l'élève."});
  } finally {client.release();}
});

app.get("/api/school/enrollments", requirePermission("products.view"), requireSector("scolaire"), async (req,res) => {
  try {
    const result=await pool.query(`SELECT e.id,e.school_year,e.status,e.enrolled_at,e.amount_due,
      COALESCE(SUM(p.amount),0)::numeric(14,2) AS amount_paid,
      GREATEST(e.amount_due-COALESCE(SUM(p.amount),0),0)::numeric(14,2) AS balance_due,
      s.student_number,s.first_name,s.last_name,c.name AS class_name
      FROM school_enrollments e
      JOIN school_students s ON s.id=e.student_id AND s.company_id=e.company_id
      JOIN school_classes c ON c.id=e.class_id AND c.company_id=e.company_id
      LEFT JOIN school_fee_payments p ON p.enrollment_id=e.id AND p.company_id=e.company_id
      WHERE e.company_id=$1
      GROUP BY e.id,s.student_number,s.first_name,s.last_name,c.name
      ORDER BY e.created_at DESC LIMIT 500`,[companyId(req)]);
    res.json(result.rows);
  } catch(error) { console.error("Inscriptions scolaires :",error); res.status(500).json({error:"Impossible de charger les inscriptions."}); }
});

app.get("/api/school/payments", requirePermission("products.view"), requireSector("scolaire"), async (req,res) => {
  try {
    const result=await pool.query(`SELECT p.id,p.label,p.amount,p.payment_method,p.reference,p.paid_at,
      s.student_number,s.first_name,s.last_name,c.name AS class_name,e.school_year,
      u.full_name AS received_by_name
      FROM school_fee_payments p
      JOIN school_enrollments e ON e.id=p.enrollment_id AND e.company_id=p.company_id
      JOIN school_students s ON s.id=e.student_id AND s.company_id=e.company_id
      JOIN school_classes c ON c.id=e.class_id AND c.company_id=e.company_id
      LEFT JOIN users u ON u.id=p.received_by AND u.company_id=p.company_id
      WHERE p.company_id=$1 ORDER BY p.paid_at DESC,p.id DESC LIMIT 500`,[companyId(req)]);
    res.json(result.rows);
  } catch(error) { console.error("Historique paiements scolaires :",error); res.status(500).json({error:"Impossible de charger les paiements scolaires."}); }
});

app.post("/api/school/payments", requirePermission("products.manage"), requireSector("scolaire"), async (req,res) => {
  const b=req.body||{},enrollmentId=Number(b.enrollmentId),amount=Number(b.amount),label=String(b.label||"").trim(),method=String(b.paymentMethod||"Espèces").trim(),requestKey=String(b.requestKey||"").trim(),reference=String(b.reference||"").trim();
  const methods=["Espèces","Orange Money","MTN Mobile Money","Virement","Carte bancaire","Autre"];
  if(!Number.isSafeInteger(enrollmentId)||enrollmentId<=0||!label||label.length>120||!Number.isFinite(amount)||amount<=0||amount>1000000000000||!methods.includes(method)||!/^[A-Za-z0-9_-]{16,100}$/.test(requestKey)||reference.length>120)
    return res.status(400).json({error:"Vérifiez l'inscription, le motif, le montant, le mode de paiement et la référence de demande."});
  const client=await pool.connect(),cid=companyId(req);
  try {
    await client.query("BEGIN");
    const enrollment=await client.query("SELECT id,amount_due FROM school_enrollments WHERE id=$1 AND company_id=$2 FOR UPDATE",[enrollmentId,cid]);
    if(!enrollment.rowCount)throw new Error("Cette inscription n'appartient pas à votre établissement.");
    const duplicate=await client.query("SELECT id,enrollment_id,label,amount,payment_method,reference,paid_at FROM school_fee_payments WHERE company_id=$1 AND idempotency_key=$2",[cid,requestKey]);
    if(duplicate.rowCount){if(Number(duplicate.rows[0].enrollment_id)!==enrollmentId)throw new Error("Cette clé de demande est déjà utilisée pour une autre inscription.");await client.query("COMMIT");return res.status(200).json({...duplicate.rows[0],duplicate:true});}
    const paid=await client.query("SELECT COALESCE(SUM(amount),0)::numeric(14,2) AS total FROM school_fee_payments WHERE company_id=$1 AND enrollment_id=$2",[cid,enrollmentId]);
    const due=Number(enrollment.rows[0].amount_due),alreadyPaid=Number(paid.rows[0].total);
    if(due<=0)throw new Error("Aucun frais scolaire n’est prévu sur cette inscription.");
    if(alreadyPaid+amount>due+0.0001)throw new Error("Ce paiement dépasse le reste à payer de cette inscription ("+Math.max(0,due-alreadyPaid).toLocaleString("fr-FR")+" GNF).");
    const result=await client.query("INSERT INTO school_fee_payments(company_id,enrollment_id,label,amount,payment_method,reference,received_by,idempotency_key) VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id,label,amount,payment_method,reference,paid_at",[cid,enrollmentId,label,amount,method,reference||null,req.session.user.id,requestKey]);
    await client.query("COMMIT");
    res.status(201).json(result.rows[0]);
  } catch(error) {
    await client.query("ROLLBACK").catch(()=>{});
    if(error.code==="23505"){
      const duplicate=await pool.query("SELECT id,label,amount,payment_method,reference,paid_at FROM school_fee_payments WHERE company_id=$1 AND idempotency_key=$2",[cid,requestKey]).catch(()=>({rows:[]}));
      if(duplicate.rows.length)return res.status(200).json({...duplicate.rows[0],duplicate:true});
    }
    if(error.code==="23503")return res.status(400).json({error:"Cette inscription n'appartient pas à votre établissement."});
    if(error.message&&(error.message.startsWith("Ce paiement dépasse")||error.message==="Aucun frais scolaire n’est prévu sur cette inscription."||error.message==="Cette clé de demande est déjà utilisée pour une autre inscription."))return res.status(409).json({error:error.message});
    if(error.message==="Cette inscription n'appartient pas à votre établissement.")return res.status(400).json({error:error.message});
    console.error("Paiement scolaire :",error);res.status(500).json({error:"Impossible d'enregistrer le paiement."});
  } finally {client.release();}
});


app.get("/api/school/staff", requirePermission("products.view"), requireSector("scolaire"), async (req,res) => {
  try {
    const result=await pool.query("SELECT id,staff_number,first_name,last_name,staff_role,phone,email,active,created_at FROM school_staff WHERE company_id=$1 ORDER BY last_name,first_name",[companyId(req)]);
    res.json(result.rows);
  } catch(error) { console.error("Personnel scolaire :",error); res.status(500).json({error:"Impossible de charger le personnel."}); }
});
app.post("/api/school/staff", requirePermission("products.manage"), requireSector("scolaire"), async (req,res) => {
  const b=req.body||{},number=String(b.staffNumber||"").trim(),first=String(b.firstName||"").trim(),last=String(b.lastName||"").trim(),role=String(b.staffRole||"").trim();
  if(!number||!first||!last||!role||number.length>60||first.length>100||last.length>100||role.length>80) return res.status(400).json({error:"Le matricule, le prénom, le nom et la fonction sont obligatoires."});
  try {
    const result=await pool.query("INSERT INTO school_staff(company_id,staff_number,first_name,last_name,staff_role,phone,email) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING *",[companyId(req),number,first,last,role,String(b.phone||"").trim()||null,String(b.email||"").trim()||null]);
    res.status(201).json(result.rows[0]);
  } catch(error) {
    if(error.code==="23505") return res.status(409).json({error:"Ce matricule existe déjà dans votre établissement."});
    console.error("Ajout personnel scolaire :",error); res.status(500).json({error:"Impossible d'enregistrer ce membre du personnel."});
  }
});
app.get("/api/school/subjects", requirePermission("products.view"), requireSector("scolaire"), async (req,res) => {
  try {
    const result=await pool.query("SELECT id,name,code,active FROM school_subjects WHERE company_id=$1 ORDER BY name",[companyId(req)]);
    res.json(result.rows);
  } catch(error) { console.error("Matières scolaires :",error); res.status(500).json({error:"Impossible de charger les matières."}); }
});
app.post("/api/school/subjects", requirePermission("products.manage"), requireSector("scolaire"), async (req,res) => {
  const name=String(req.body?.name||"").trim(),code=String(req.body?.code||"").trim();
  if(!name||name.length>100||code.length>30) return res.status(400).json({error:"Renseignez un nom de matière valide."});
  try {
    const result=await pool.query("INSERT INTO school_subjects(company_id,name,code) VALUES($1,$2,$3) RETURNING *",[companyId(req),name,code||null]);
    res.status(201).json(result.rows[0]);
  } catch(error) {
    if(error.code==="23505") return res.status(409).json({error:"Cette matière ou ce code existe déjà."});
    console.error("Ajout matière :",error); res.status(500).json({error:"Impossible d'enregistrer la matière."});
  }
});
app.get("/api/school/attendance", requirePermission("products.view"), requireSector("scolaire"), async (req,res) => {
  try {
    const result=await pool.query("SELECT a.id,a.attendance_date,a.status,a.note,e.id AS enrollment_id,s.student_number,s.first_name,s.last_name,c.name AS class_name FROM school_attendance a JOIN school_enrollments e ON e.id=a.enrollment_id AND e.company_id=a.company_id JOIN school_students s ON s.id=e.student_id AND s.company_id=e.company_id JOIN school_classes c ON c.id=e.class_id AND c.company_id=e.company_id WHERE a.company_id=$1 ORDER BY a.attendance_date DESC,a.created_at DESC LIMIT 500",[companyId(req)]);
    res.json(result.rows);
  } catch(error) { console.error("Présences scolaires :",error); res.status(500).json({error:"Impossible de charger les présences."}); }
});
app.post("/api/school/attendance", requirePermission("products.manage"), requireSector("scolaire"), async (req,res) => {
  const b=req.body||{},enrollmentId=Number(b.enrollmentId),date=String(b.attendanceDate||"").trim(),status=String(b.status||"").trim(),note=String(b.note||"").trim();
  if(!Number.isSafeInteger(enrollmentId)||enrollmentId<=0||!/^\\d{4}-\\d{2}-\\d{2}$/.test(date)||!["present","absent","late","excused"].includes(status)) return res.status(400).json({error:"Vérifiez l'inscription, la date et le statut de présence."});
  try {
    const result=await pool.query("INSERT INTO school_attendance(company_id,enrollment_id,attendance_date,status,note,recorded_by) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(company_id,enrollment_id,attendance_date) DO UPDATE SET status=EXCLUDED.status,note=EXCLUDED.note,recorded_by=EXCLUDED.recorded_by RETURNING *",[companyId(req),enrollmentId,date,status,note||null,req.session.user.id]);
    res.status(201).json(result.rows[0]);
  } catch(error) {
    if(error.code==="23503") return res.status(400).json({error:"Cette inscription n'appartient pas à votre établissement."});
    console.error("Enregistrement présence :",error); res.status(500).json({error:"Impossible d'enregistrer la présence."});
  }
});


app.get("/api/school/timetable", requirePermission("products.view"), requireSector("scolaire"), async (req,res) => {
  try {
    const result=await pool.query("SELECT t.id,t.weekday,t.starts_at,t.ends_at,t.room,c.id AS class_id,c.name AS class_name,c.school_year,sub.id AS subject_id,sub.name AS subject_name,st.id AS staff_id,st.first_name AS staff_first_name,st.last_name AS staff_last_name FROM school_timetable t JOIN school_classes c ON c.id=t.class_id AND c.company_id=t.company_id JOIN school_subjects sub ON sub.id=t.subject_id AND sub.company_id=t.company_id LEFT JOIN school_staff st ON st.id=t.staff_id AND st.company_id=t.company_id WHERE t.company_id=$1 ORDER BY t.weekday,t.starts_at",[companyId(req)]);
    res.json(result.rows);
  } catch(error) { console.error("Emploi du temps :",error); res.status(500).json({error:"Impossible de charger les emplois du temps."}); }
});
app.post("/api/school/timetable", requirePermission("products.manage"), requireSector("scolaire"), async (req,res) => {
  const b=req.body||{},classId=Number(b.classId),subjectId=Number(b.subjectId),staffId=b.staffId?Number(b.staffId):null,weekday=Number(b.weekday),start=String(b.startsAt||""),end=String(b.endsAt||""),room=String(b.room||"").trim();
  if(!Number.isSafeInteger(classId)||!Number.isSafeInteger(subjectId)||!(staffId===null||Number.isSafeInteger(staffId))||!Number.isInteger(weekday)||weekday<1||weekday>6||!/^([01]\\d|2[0-3]):[0-5]\\d$/.test(start)||!/^([01]\\d|2[0-3]):[0-5]\\d$/.test(end)||end<=start) return res.status(400).json({error:"Vérifiez la classe, la matière, le jour et les horaires."});
  try {
    const result=await pool.query("INSERT INTO school_timetable(company_id,class_id,subject_id,staff_id,weekday,starts_at,ends_at,room) SELECT $1,c.id,s.id,st.id,$4,$5::time,$6::time,$7 FROM school_classes c JOIN school_subjects s ON s.id=$3 AND s.company_id=c.company_id LEFT JOIN school_staff st ON st.id=$8 AND st.company_id=c.company_id WHERE c.id=$2 AND c.company_id=$1 AND ($8::bigint IS NULL OR st.id IS NOT NULL) RETURNING *",[companyId(req),classId,subjectId,weekday,start,end,room||null,staffId]);
    if(!result.rowCount)return res.status(400).json({error:"La classe, la matière ou l'enseignant sélectionné est invalide."});
    res.status(201).json(result.rows[0]);
  } catch(error) { console.error("Création emploi du temps :",error); res.status(500).json({error:"Impossible d'enregistrer ce créneau."}); }
});
app.get("/api/school/exams", requirePermission("products.view"), requireSector("scolaire"), async (req,res) => {
  try {
    const result=await pool.query("SELECT e.id,e.title,e.exam_date,e.max_score,e.coefficient,c.id AS class_id,c.name AS class_name,s.id AS subject_id,s.name AS subject_name FROM school_exams e JOIN school_classes c ON c.id=e.class_id AND c.company_id=e.company_id JOIN school_subjects s ON s.id=e.subject_id AND s.company_id=e.company_id WHERE e.company_id=$1 ORDER BY e.exam_date DESC,e.title",[companyId(req)]);
    res.json(result.rows);
  } catch(error) { console.error("Examens scolaires :",error); res.status(500).json({error:"Impossible de charger les examens."}); }
});
app.post("/api/school/exams", requirePermission("products.manage"), requireSector("scolaire"), async (req,res) => {
  const b=req.body||{},classId=Number(b.classId),subjectId=Number(b.subjectId),title=String(b.title||"").trim(),date=String(b.examDate||""),max=Number(b.maxScore||20),coef=Number(b.coefficient||1);
  if(!Number.isSafeInteger(classId)||!Number.isSafeInteger(subjectId)||!title||title.length>120||!/^\\d{4}-\\d{2}-\\d{2}$/.test(date)||!Number.isFinite(max)||max<=0||max>100000||!Number.isFinite(coef)||coef<=0||coef>1000) return res.status(400).json({error:"Vérifiez le titre, la date, la classe, la matière et le barème."});
  try {
    const result=await pool.query("INSERT INTO school_exams(company_id,class_id,subject_id,title,exam_date,max_score,coefficient,term) SELECT $1,c.id,s.id,$4,$5,$6,$7,$8 FROM school_classes c JOIN school_subjects s ON s.id=$3 AND s.company_id=c.company_id WHERE c.id=$2 AND c.company_id=$1 RETURNING *",[companyId(req),classId,subjectId,title,date,max,coef,String(b.term||"Trimestre 1").trim()]);
    if(!result.rowCount)return res.status(400).json({error:"La classe ou la matière sélectionnée est invalide."});
    res.status(201).json(result.rows[0]);
  } catch(error) { console.error("Création examen :",error); res.status(500).json({error:"Impossible d'enregistrer cet examen."}); }
});
app.get("/api/school/grades", requirePermission("products.view"), requireSector("scolaire"), async (req,res) => {
  try {
    const result=await pool.query("SELECT g.id,g.score,g.comment,e.id AS exam_id,e.title AS exam_title,e.max_score,e.coefficient,s.student_number,s.first_name,s.last_name,c.name AS class_name,en.id AS enrollment_id FROM school_grades g JOIN school_exams e ON e.id=g.exam_id AND e.company_id=g.company_id JOIN school_enrollments en ON en.id=g.enrollment_id AND en.company_id=g.company_id JOIN school_students s ON s.id=en.student_id AND s.company_id=en.company_id JOIN school_classes c ON c.id=en.class_id AND c.company_id=en.company_id WHERE g.company_id=$1 ORDER BY e.exam_date DESC,s.last_name,s.first_name LIMIT 1000",[companyId(req)]);
    res.json(result.rows);
  } catch(error) { console.error("Notes scolaires :",error); res.status(500).json({error:"Impossible de charger les notes."}); }
});
app.post("/api/school/grades", requirePermission("products.manage"), requireSector("scolaire"), async (req,res) => {
  const b=req.body||{},examId=Number(b.examId),enrollmentId=Number(b.enrollmentId),score=Number(b.score),comment=String(b.comment||"").trim();
  if(!Number.isSafeInteger(examId)||!Number.isSafeInteger(enrollmentId)||!Number.isFinite(score)||score<0||comment.length>500) return res.status(400).json({error:"Vérifiez l'examen, l'élève et la note."});
  try {
    const result=await pool.query("INSERT INTO school_grades(company_id,exam_id,enrollment_id,score,comment,entered_by) SELECT $1,e.id,en.id,$4,$5,$6 FROM school_exams e JOIN school_enrollments en ON en.id=$3 AND en.company_id=e.company_id AND en.class_id=e.class_id WHERE e.id=$2 AND e.company_id=$1 AND $4<=e.max_score ON CONFLICT(company_id,exam_id,enrollment_id) DO UPDATE SET score=EXCLUDED.score,comment=EXCLUDED.comment,entered_by=EXCLUDED.entered_by RETURNING *",[companyId(req),examId,enrollmentId,score,comment||null,req.session.user.id]);
    if(!result.rowCount)return res.status(400).json({error:"L'élève doit être inscrit dans la classe de l'examen et la note ne doit pas dépasser le barème."});
    res.status(201).json(result.rows[0]);
  } catch(error) { console.error("Enregistrement note :",error); res.status(500).json({error:"Impossible d'enregistrer cette note."}); }
});
app.get("/api/school/report-cards", requirePermission("products.view"), requireSector("scolaire"), async (req,res) => {
  const term=String(req.query.term||"").trim();
  try {
    const result=await pool.query(`
      WITH subject_marks AS (
        SELECT en.id AS enrollment_id, en.company_id, e.term, e.subject_id, sub.name AS subject_name,
          ROUND((SUM(g.score*20/e.max_score*e.coefficient)/NULLIF(SUM(e.coefficient),0))::numeric,2) AS average_20,
          COUNT(g.id)::int AS evaluations, SUM(e.coefficient)::numeric AS coefficient_total
        FROM school_enrollments en
        JOIN school_grades g ON g.enrollment_id=en.id AND g.company_id=en.company_id
        JOIN school_exams e ON e.id=g.exam_id AND e.company_id=g.company_id
        JOIN school_subjects sub ON sub.id=e.subject_id AND sub.company_id=e.company_id
        WHERE en.company_id=$1 AND ($2='' OR e.term=$2)
        GROUP BY en.id,en.company_id,e.term,e.subject_id,sub.name
      ), totals AS (
        SELECT enrollment_id,company_id,term,
          ROUND((SUM(average_20*coefficient_total)/NULLIF(SUM(coefficient_total),0))::numeric,2) AS average_20,
          SUM(evaluations)::int AS grade_count,COUNT(*)::int AS subjects_count,
          jsonb_agg(jsonb_build_object('subject',subject_name,'average',average_20,'evaluations',evaluations) ORDER BY subject_name) AS subjects
        FROM subject_marks GROUP BY enrollment_id,company_id,term
      ), ranked AS (
        SELECT t.*, DENSE_RANK() OVER(PARTITION BY en.class_id,en.school_year,t.term ORDER BY t.average_20 DESC NULLS LAST) AS class_rank
        FROM totals t JOIN school_enrollments en ON en.id=t.enrollment_id AND en.company_id=t.company_id
      )
      SELECT en.id AS enrollment_id,s.student_number,s.first_name,s.last_name,c.name AS class_name,
        en.school_year,r.term,COALESCE(r.grade_count,0)::int AS grade_count,
        COALESCE(r.subjects_count,0)::int AS subjects_count,r.average_20,r.class_rank,
        COALESCE(r.subjects,'[]'::jsonb) AS subjects,
        COALESCE(n.teacher_appreciation,'') AS teacher_appreciation,
        COALESCE(n.conduct,'') AS conduct,COALESCE(n.council_decision,'') AS council_decision
      FROM school_enrollments en
      JOIN school_students s ON s.id=en.student_id AND s.company_id=en.company_id
      JOIN school_classes c ON c.id=en.class_id AND c.company_id=en.company_id
      LEFT JOIN ranked r ON r.enrollment_id=en.id AND r.company_id=en.company_id
      LEFT JOIN school_report_card_notes n ON n.enrollment_id=en.id AND n.company_id=en.company_id AND n.term=COALESCE(r.term,$2)
      WHERE en.company_id=$1 AND ($2='' OR r.term=$2 OR r.term IS NULL)
      ORDER BY en.school_year DESC,c.name,s.last_name,s.first_name
    `,[companyId(req),term]);
    res.json(result.rows);
  } catch(error) { console.error("Bulletins scolaires :",error); res.status(500).json({error:"Impossible de générer les bulletins scolaires."}); }
});
app.put("/api/school/report-cards/:enrollmentId", requirePermission("products.manage"), requireSector("scolaire"), async (req,res) => {
  const enrollmentId=Number(req.params.enrollmentId),term=String(req.body?.term||"").trim();
  const appreciation=String(req.body?.teacherAppreciation||"").trim(),conduct=String(req.body?.conduct||"").trim(),decision=String(req.body?.councilDecision||"").trim();
  if(!Number.isSafeInteger(enrollmentId)||enrollmentId<=0||!term||term.length>40||appreciation.length>1000||conduct.length>300||decision.length>300)
    return res.status(400).json({error:"Vérifiez la période et les appréciations du bulletin."});
  try {
    const result=await pool.query(`INSERT INTO school_report_card_notes(company_id,enrollment_id,term,teacher_appreciation,conduct,council_decision,updated_by)
      SELECT $1,en.id,$3,$4,$5,$6,$7 FROM school_enrollments en WHERE en.id=$2 AND en.company_id=$1
      ON CONFLICT(company_id,enrollment_id,term) DO UPDATE SET teacher_appreciation=EXCLUDED.teacher_appreciation,conduct=EXCLUDED.conduct,council_decision=EXCLUDED.council_decision,updated_by=EXCLUDED.updated_by,updated_at=NOW()
      RETURNING *`,[companyId(req),enrollmentId,term,appreciation||null,conduct||null,decision||null,req.session.user.id]);
    if(!result.rowCount)return res.status(404).json({error:"Inscription scolaire introuvable."});
    res.json(result.rows[0]);
  } catch(error) { console.error("Appréciation bulletin :",error); res.status(500).json({error:"Impossible d'enregistrer les appréciations."}); }
});
app.get("/api/workspace", requirePermission("dashboard.view"), async (req,res) => {
  try {
    const result=await pool.query("SELECT id,name,sector_type FROM companies WHERE id=$1",[companyId(req)]);
    if(!result.rowCount)return res.status(404).json({error:"Espace entreprise introuvable."});
    res.json({id:result.rows[0].id,name:result.rows[0].name,sectorType:result.rows[0].sector_type||"commerce"});
  } catch(error) { console.error("Espace actif :",error); res.status(500).json({error:"Impossible de charger votre espace."}); }
});

app.get("/api/dashboard", requirePermission("dashboard.view"), async (req, res) => {
  try {
    const cid = companyId(req);
    const [productsResult, salesResult, lowStockResult] = await Promise.all([
      pool.query(`SELECT COUNT(*)::int AS count, COALESCE(SUM(stock), 0)::float8 AS units FROM products WHERE company_id = $1 AND deleted_at IS NULL`, [cid]),
      pool.query(`SELECT COUNT(*)::int AS count, COALESCE(SUM(total), 0)::float8 AS revenue, COALESCE(SUM(paid), 0)::float8 AS paid FROM (
                    SELECT total,paid,created_at FROM invoices WHERE company_id=$1
                    UNION ALL SELECT total,paid,created_at FROM quick_sales WHERE company_id=$1
                  ) sales WHERE (created_at AT TIME ZONE 'Africa/Conakry')::date=(NOW() AT TIME ZONE 'Africa/Conakry')::date`, [cid]),
      pool.query("SELECT COUNT(*)::int AS count FROM products WHERE company_id = $1 AND deleted_at IS NULL AND stock <= COALESCE(min_stock,5)", [cid])
    ]);
    res.json({ products: productsResult.rows[0], sales: salesResult.rows[0], lowStock: lowStockResult.rows[0].count });
  } catch (error) {
    console.error("Erreur tableau de bord :", error);
    res.status(500).json({ error: "Impossible de charger le tableau de bord." });
  }
});

app.get("/api/products", requirePermission("products.view"), async (req, res) => {
  try {
    const result = await pool.query("SELECT * FROM products WHERE company_id = $1 AND deleted_at IS NULL ORDER BY name", [companyId(req)]);
    res.json(result.rows);
  } catch (error) {
    console.error("Erreur liste produits :", error);
    res.status(500).json({ error: "Impossible de charger les produits." });
  }
});

app.post("/api/products", requirePermission("products.manage"), async (req, res) => {
  const { name, sku, category, barcode, minStock, purchasePrice, suggestedPrice, stock } = req.body || {};
  const initialStock=Number(stock??0),min=Number(minStock??5),purchase=Number(purchasePrice??0),sale=Number(suggestedPrice??0);
  if(!String(name||"").trim())return res.status(400).json({error:"Le nom du produit est obligatoire."});
  if(![initialStock,min,purchase,sale].every(Number.isFinite)||initialStock<0||min<0||purchase<0||sale<0||initialStock>1000000000)
    return res.status(400).json({error:"Vérifiez le stock initial, le seuil et les prix."});
  if(initialStock>0&&!(await hasPermission(req,"stock.manage")))
    return res.status(403).json({error:"Votre rôle ne peut pas définir le stock initial. Demandez un ajustement à un responsable habilité."});
  const client=await pool.connect();
  try{
    await client.query("BEGIN");
    const result=await client.query(
      `INSERT INTO products(company_id,name,sku,category,barcode,min_stock,purchase_price,suggested_price,stock)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
      [companyId(req),String(name).trim(),String(sku||""),String(category||""),barcode||null,min,purchase,sale,initialStock]
    );
    if(initialStock>0){
      await client.query(`INSERT INTO stock_movements(company_id,product_id,movement_type,quantity,note,created_by)
        VALUES($1,$2,'initial_stock',$3,$4,$5)`,
        [companyId(req),result.rows[0].id,initialStock,"Stock initial à la création du produit",req.session.user.id]);
    }
    await client.query("COMMIT");
    res.status(201).json(result.rows[0]);
  }catch(error){
    await client.query("ROLLBACK").catch(()=>{});
    console.error("Erreur ajout produit :",error);
    res.status(500).json({error:"Impossible d'enregistrer le produit."});
  }finally{client.release();}
});

app.put("/api/products/:id", requirePermission("products.manage"), async (req, res) => {
  const {name,sku,category,barcode,minStock,purchasePrice,suggestedPrice}=req.body||{};
  if(!String(name||"").trim())return res.status(400).json({error:"Le nom du produit est obligatoire."});
  const min=Number(minStock??5),purchase=Number(purchasePrice??0),sale=Number(suggestedPrice??0);
  if(![min,purchase,sale].every(Number.isFinite)||min<0||purchase<0||sale<0)
    return res.status(400).json({error:"Vérifiez le seuil de stock et les prix."});
  try{
    const result=await pool.query(
      `UPDATE products SET name=$1,sku=$2,category=$3,barcode=$4,min_stock=$5,purchase_price=$6,suggested_price=$7
       WHERE id=$8 AND company_id=$9 AND deleted_at IS NULL RETURNING id`,
      [String(name).trim(),String(sku||""),String(category||""),barcode||null,min,purchase,sale,Number(req.params.id),companyId(req)]
    );
    if(!result.rowCount)return res.status(404).json({error:"Produit introuvable."});
    res.json({ok:true,stock_managed_separately:true});
  }catch(error){
    console.error("Erreur modification produit :",error);
    res.status(500).json({error:"Impossible de modifier le produit."});
  }
});

app.delete("/api/products/:id", requirePermission("products.manage"), async (req, res) => {
  try {
    const result = await pool.query("UPDATE products SET deleted_at=NOW(), deleted_by=$3 WHERE id=$1 AND company_id=$2 AND deleted_at IS NULL RETURNING id", [Number(req.params.id), companyId(req), req.session.user.id]);
    if (!result.rowCount) return res.status(404).json({ error: "Produit introuvable." });
    res.json({ ok: true });
  } catch (error) {
    if (error.code === "23503") return res.status(409).json({ error: "Ce produit figure déjà dans une facture et ne peut pas être supprimé." });
    console.error("Erreur suppression produit :", error);
    res.status(500).json({ error: "Impossible de supprimer le produit." });
  }
});

app.get("/api/invoices", requirePermission("invoices.view"), async (req, res) => {
  try {
    const result = await pool.query("SELECT * FROM invoices WHERE company_id = $1 AND deleted_at IS NULL ORDER BY id DESC LIMIT 100", [companyId(req)]);
    res.json(result.rows);
  } catch (error) {
    console.error("Erreur liste factures :", error);
    res.status(500).json({ error: "Impossible de charger les factures." });
  }
});

app.post("/api/invoices", requirePermission("invoices.create"), async (req, res) => {
  const { customerName, discount = 0, paid = 0, paymentMethod = "Espèces", items } = req.body || {};
  const allowedPaymentMethods=['Espèces','Orange Money','MTN Mobile Money','Visa','Mastercard','Virement','Autre'];
  if(!allowedPaymentMethods.includes(paymentMethod))return res.status(400).json({error:"Mode de paiement invalide."});
  const requestKey = String(req.body?.requestKey || '').trim();
  if (!requestKey || requestKey.length > 100) return res.status(400).json({ error: "Clé de requête invalide. Veuillez réessayer." });
  if (!Array.isArray(items) || !items.length) return res.status(400).json({ error: "Ajoutez au moins un produit à la facture." });
  const cid = companyId(req);
  const invoicePrefs=await pool.query("SELECT require_customer_on_invoice FROM company_settings WHERE company_id=$1",[cid]);
  if(invoicePrefs.rows[0]?.require_customer_on_invoice&&!String(customerName||"").trim())return res.status(400).json({error:"Le paramétrage exige un nom de client sur chaque facture."});
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const prior = await client.query("SELECT id, invoice_no, subtotal, discount, total, paid FROM invoices WHERE company_id=$1 AND idempotency_key=$2", [cid, requestKey]);
    if (prior.rowCount) { await client.query("COMMIT"); const x=prior.rows[0]; return res.json({ id:x.id, invoiceNo:x.invoice_no, subtotal:Number(x.subtotal), discount:Number(x.discount), total:Number(x.total), paid:Number(x.paid), remaining:Number(x.total)-Number(x.paid), duplicate:true }); }
    const prepared = [];
    const quantitiesByProduct = new Map();
    let subtotal = 0;

    for (const item of items) {
      const productId = Number(item.productId);
      const qty = Number(item.quantity);
      const price = Number(item.unitPrice);
      if (!Number.isInteger(productId) || productId <= 0 || !Number.isFinite(qty) || qty <= 0 || !Number.isFinite(price) || price < 0) {
        throw new Error("Vérifiez les produits, quantités et prix.");
      }
      const productResult = await client.query("SELECT * FROM products WHERE id = $1 AND company_id = $2 FOR UPDATE", [productId, cid]);
      const product = productResult.rows[0];
      if (!product || product.deleted_at) throw new Error("Un produit sélectionné est introuvable.");
      if (Math.abs(price - Number(product.suggested_price || 0)) > 0.0001 && !(await hasPermission(req, "invoices.price_override"))) {
        throw new Error("Votre rôle ne peut pas modifier le prix de vente conseillé.");
      }
      const lineTotal = qty * price;
      subtotal += lineTotal;
      prepared.push({ product, qty, price, lineTotal });
      quantitiesByProduct.set(productId, (quantitiesByProduct.get(productId) || 0) + qty);
    }

    for (const [productId, totalQty] of quantitiesByProduct.entries()) {
      const product = prepared.find(x => x.product.id === productId).product;
      if (Number(product.stock) < totalQty) {
        throw new Error(`Stock insuffisant pour ${product.name}. Disponible : ${product.stock}.`);
      }
    }

    const reduction = Math.min(Math.max(0, cleanNumber(discount)), subtotal);
    const total = subtotal - reduction;
    const received = Math.min(Math.max(0, cleanNumber(paid)), total);
    const prefixResult = await client.query('SELECT COALESCE(invoice_prefix, $2) AS prefix FROM company_settings WHERE company_id=$1', [cid, 'GES']);
    const invoicePrefix = String(prefixResult.rows[0]?.prefix || 'GES').replace(/[^a-zA-Z0-9_-]/g,'').slice(0,12) || 'GES';
    const invoiceNo = `${invoicePrefix}-${Date.now()}-${randomBytes(3).toString("hex").toUpperCase()}`;
    const invoiceResult = await client.query(
      `INSERT INTO invoices (company_id, invoice_no, customer_name, subtotal, discount, total, paid, payment_method, created_by, idempotency_key)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING id`,
      [cid, invoiceNo, customerName || "Client comptoir", subtotal, reduction, total, received, paymentMethod, req.session.user.id, requestKey]
    );
    const invoiceId = invoiceResult.rows[0].id;
    if (received > 0) {
      let cashSessionId=null;
      if(paymentMethod==='Espèces'){
        const till=await client.query('SELECT id FROM cash_sessions WHERE company_id=$1 AND closed_at IS NULL ORDER BY id DESC LIMIT 1 FOR UPDATE',[cid]);
        if(!till.rowCount)throw new Error("Ouvrez la caisse avant d'enregistrer un encaissement en espèces.");
        cashSessionId=till.rows[0].id;
      }
      await client.query(`INSERT INTO invoice_payments(company_id,invoice_id,amount,method,note,created_by,cash_session_id) VALUES($1,$2,$3,$4,$5,$6,$7)`,
        [cid, invoiceId, received, paymentMethod, 'Paiement initial à la création de la facture', req.session.user.id,cashSessionId]);
    }

    for (const line of prepared) {
      await client.query(
        `INSERT INTO invoice_items (invoice_id, company_id, product_id, product_name, quantity, unit_price, purchase_price, line_total)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [invoiceId, cid, line.product.id, line.product.name, line.qty, line.price, line.product.purchase_price, line.lineTotal]
      );
    }
    for (const [productId, totalQty] of quantitiesByProduct.entries()) {
      await client.query("UPDATE products SET stock = stock - $1 WHERE id = $2 AND company_id = $3", [totalQty, productId, cid]);
      await client.query(`INSERT INTO stock_movements(company_id,product_id,movement_type,quantity,note,created_by) VALUES($1,$2,'sale',$3,$4,$5)`, [cid, productId, totalQty, 'Sortie liée à une facture', req.session.user.id]);
    }

    await client.query("COMMIT");
    res.json({ id: invoiceId, invoiceNo, subtotal, discount: reduction, total, paid: received, remaining: total - received });
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    if (error.code === "23505") return res.status(409).json({ error: "Impossible de créer cette facture. Réessayez." });
    if (error.message && /Stock insuffisant|Vérifiez|introuvable/.test(error.message)) return res.status(400).json({ error: error.message });
    console.error("Erreur création facture :", error);
    res.status(500).json({ error: "Échec de création de la facture." });
  } finally {
    client.release();
  }
});

// Corbeille multi-modules : archivage réversible et isolation stricte par entreprise.
app.post('/api/trash/:type/:id/archive', requirePermission('audit.view'), async(req,res)=>{const table=trashTables[req.params.type];if(!table)return res.status(400).json({error:'Type invalide.'});const r=await pool.query(`UPDATE ${table} SET deleted_at=NOW(),deleted_by=$3 WHERE id=$1 AND company_id=$2 AND deleted_at IS NULL RETURNING id`,[Number(req.params.id),companyId(req),req.session.user.id]);if(!r.rowCount)return res.status(404).json({error:'Élément introuvable.'});res.json({ok:true})});
app.get('/api/trash', requirePermission('audit.view'), async (req,res)=>{
  const cid=companyId(req);
  try {
    const q=await pool.query(`
      SELECT 'Facture' AS type,id::text AS record_id,invoice_no AS label,deleted_at,(SELECT full_name FROM users WHERE id=deleted_by) AS deleted_by_name FROM invoices WHERE company_id=$1 AND deleted_at IS NOT NULL
      UNION ALL SELECT 'Produit',id::text,name,deleted_at,(SELECT full_name FROM users WHERE id=deleted_by) FROM products WHERE company_id=$1 AND deleted_at IS NOT NULL
      UNION ALL SELECT 'Client',id::text,name,deleted_at,(SELECT full_name FROM users WHERE id=deleted_by) FROM customers WHERE company_id=$1 AND deleted_at IS NOT NULL
      UNION ALL SELECT 'Fournisseur',id::text,name,deleted_at,(SELECT full_name FROM users WHERE id=deleted_by) FROM suppliers WHERE company_id=$1 AND deleted_at IS NOT NULL
      UNION ALL SELECT 'Achat',id::text,COALESCE(reference,'Achat #'||id),deleted_at,(SELECT full_name FROM users WHERE id=deleted_by) FROM purchases WHERE company_id=$1 AND deleted_at IS NOT NULL
      UNION ALL SELECT 'Dépense',id::text,label,deleted_at,(SELECT full_name FROM users WHERE id=deleted_by) FROM expenses WHERE company_id=$1 AND deleted_at IS NOT NULL
      ORDER BY deleted_at DESC`,[cid]);
    res.json(q.rows);
  } catch(e){console.error('Corbeille:',e);res.status(500).json({error:'Impossible de charger la corbeille.'})}
});
const trashTables={'Facture':'invoices','Produit':'products','Client':'customers','Fournisseur':'suppliers','Achat':'purchases','Dépense':'expenses'};
app.post('/api/trash/:type/:id/restore', requirePermission('audit.view'), async(req,res)=>{
  const table=trashTables[req.params.type]; if(!table)return res.status(400).json({error:'Type de document invalide.'});
  const r=await pool.query(`UPDATE ${table} SET deleted_at=NULL,deleted_by=NULL WHERE id=$1 AND company_id=$2 AND deleted_at IS NOT NULL RETURNING id`,[Number(req.params.id),companyId(req)]);
  if(!r.rowCount)return res.status(404).json({error:'Élément introuvable dans la corbeille.'});res.json({ok:true});
});
app.delete('/api/trash/:type/:id', requirePermission('audit.view'), async(req,res)=>{
  const table=trashTables[req.params.type]; if(!table)return res.status(400).json({error:'Type de document invalide.'});
  try {
    if(req.session.user.role!=='Administrateur')return res.status(403).json({error:'La suppression définitive est réservée à l’administrateur de l’entreprise.'});
    const actor=await pool.query('SELECT password_hash FROM users WHERE id=$1 AND company_id=$2',[req.session.user.id,companyId(req)]);
    if(!actor.rowCount||!(await bcrypt.compare(String(req.body?.currentPassword||''),actor.rows[0].password_hash)))return res.status(403).json({error:'Mot de passe actuel incorrect.'});
    if(table==='invoices'){
      const inv=await pool.query('SELECT id FROM invoices WHERE id=$1 AND company_id=$2 AND deleted_at IS NOT NULL',[Number(req.params.id),companyId(req)]);
      if(!inv.rowCount)return res.status(404).json({error:'Facture introuvable dans la corbeille.'});
      return res.status(409).json({error:'Suppression définitive bloquée : une facture enregistrée doit être conservée pour protéger la traçabilité comptable et les mouvements de stock. Vous pouvez la restaurer si nécessaire.'});
    }
    if(table==='purchases'){
      const item=await pool.query('SELECT id FROM purchases WHERE id=$1 AND company_id=$2 AND deleted_at IS NOT NULL',[Number(req.params.id),companyId(req)]);
      if(!item.rowCount)return res.status(404).json({error:'Achat introuvable dans la corbeille.'});
      return res.status(409).json({error:'Suppression définitive bloquée : cet achat a modifié le stock et doit rester dans l’historique. Vous pouvez le restaurer si nécessaire.'});
    }
    if(table==='suppliers'){
      const links=await pool.query('SELECT EXISTS(SELECT 1 FROM purchases WHERE supplier_id=$1 AND company_id=$2) OR EXISTS(SELECT 1 FROM supplier_payments WHERE supplier_id=$1 AND company_id=$2) AS linked',[Number(req.params.id),companyId(req)]);
      if(links.rows[0].linked)return res.status(409).json({error:'Suppression définitive bloquée : ce fournisseur possède un historique d’achats ou de paiements.'});
    }
    await audit(req,'trash.permanent_delete',{type:req.params.type,id:Number(req.params.id)});
    const r=await pool.query(`DELETE FROM ${table} WHERE id=$1 AND company_id=$2 AND deleted_at IS NOT NULL RETURNING id`,[Number(req.params.id),companyId(req)]);
    if(!r.rowCount)return res.status(404).json({error:'Élément introuvable dans la corbeille.'});res.json({ok:true});
  }catch(e){if(e.code==='23503')return res.status(409).json({error:'Suppression définitive impossible : cet élément est lié à des opérations conservées.'});console.error(e);res.status(500).json({error:'Suppression définitive impossible.'})}
});


app.delete('/api/trash', requirePermission('audit.view'), async(req,res)=>{
  const cid=companyId(req), userId=req.session.user.id;
  if(req.session.user.role!=='Administrateur')return res.status(403).json({error:'Vider la corbeille est réservé à l’administrateur de l’entreprise.'});
  const client=await pool.connect();
  try {
    const actor=await client.query('SELECT password_hash FROM users WHERE id=$1 AND company_id=$2',[userId,cid]);
    if(!actor.rowCount||!(await bcrypt.compare(String(req.body?.currentPassword||''),actor.rows[0].password_hash)))
      return res.status(403).json({error:'Mot de passe actuel incorrect.'});
    await client.query('BEGIN');
    let deleted=0,protectedCount=0;
    const tables=['invoices','products','customers','suppliers','purchases','expenses'];
    for(const table of tables){
      const rows=await client.query(`SELECT id FROM ${table} WHERE company_id=$1 AND deleted_at IS NOT NULL ORDER BY id FOR UPDATE`,[cid]);
      for(const row of rows.rows){
        // Documents qui portent l'historique comptable/stock : conservation obligatoire.
        if(table==='invoices'||table==='purchases'){protectedCount++;continue;}
        if(table==='suppliers'){
          const links=await client.query('SELECT EXISTS(SELECT 1 FROM purchases WHERE supplier_id=$1 AND company_id=$2) OR EXISTS(SELECT 1 FROM supplier_payments WHERE supplier_id=$1 AND company_id=$2) AS linked',[row.id,cid]);
          if(links.rows[0].linked){protectedCount++;continue;}
        }
        await client.query('SAVEPOINT trash_item_delete');
        try{
          const result=await client.query(`DELETE FROM ${table} WHERE id=$1 AND company_id=$2 AND deleted_at IS NOT NULL`,[row.id,cid]);
          deleted+=result.rowCount;
          await client.query('RELEASE SAVEPOINT trash_item_delete');
        }catch(error){
          await client.query('ROLLBACK TO SAVEPOINT trash_item_delete');
          await client.query('RELEASE SAVEPOINT trash_item_delete');
          if(error.code==='23503'){protectedCount++;continue;}
          throw error;
        }
      }
    }
    await client.query('COMMIT');
    await audit(req,'trash.empty',{deleted,protected:protectedCount});
    res.json({ok:true,deleted,protected:protectedCount,message:`${deleted} élément(s) supprimé(s) définitivement. ${protectedCount} élément(s) conservé(s) car ils sont liés à l’historique comptable ou à d’autres opérations.`});
  }catch(error){
    await client.query('ROLLBACK').catch(()=>{});
    console.error('Vidage corbeille :',error);
    res.status(500).json({error:'Impossible de vider la corbeille.'});
  }finally{client.release();}
});

app.get("/api/invoices/:id", requirePermission("invoices.view"), async (req, res) => {
  try {
    const result = await pool.query("SELECT * FROM invoices WHERE id = $1 AND company_id = $2 AND deleted_at IS NULL", [Number(req.params.id), companyId(req)]);
    const invoice = result.rows[0];
    if (!invoice) return res.status(404).json({ error: "Facture introuvable." });
    const items = await pool.query("SELECT * FROM invoice_items WHERE invoice_id = $1 ORDER BY id", [invoice.id]);
    invoice.items = items.rows;
    res.json(invoice);
  } catch (error) {
    console.error("Erreur détail facture :", error);
    res.status(500).json({ error: "Impossible de charger la facture." });
  }
});


const requirePlatformAdmin = async (req, res, next) => {
  if (!req.session.user) return res.status(401).json({ error: "Veuillez vous connecter." });
  if (!req.session.user.isPlatformAdmin) return res.status(403).json({ error: "Accès réservé à l'administration centrale ISMAGLOBAL." });
  try {
    const current = await pool.query('SELECT active,is_platform_admin,platform_admin_type FROM users WHERE id=$1', [req.session.user.id]);
    if (!current.rowCount || !current.rows[0].active || !current.rows[0].is_platform_admin) {
      req.session.destroy(() => {});
      return res.status(403).json({ error: "Votre accès à l'administration centrale a été retiré." });
    }
    const adminType = current.rows[0].platform_admin_type || 'owner';
    req.session.user.platformAdminType = adminType;
    if (adminType === 'secondary') {
      const allowed = (req.method === 'GET' && (req.path === '/api/platform/payments' || new RegExp('^/api/platform/payments/[0-9]+/proof$').test(req.path)))
        || (req.method === 'POST' && new RegExp('^/api/platform/payments/[0-9]+/(approve|reject)$').test(req.path));
      if (!allowed) return res.status(403).json({ error: "Votre accès est limité à la validation ou au refus des abonnements." });
    }
    next();
  } catch (error) {
    console.error("Vérification administrateur central :", error);
    res.status(503).json({ error: "Vérification des accès indisponible." });
  }
};
const requirePlatformOwner = (req, res, next) => requirePlatformAdmin(req, res, () => {
  if ((req.session.user.platformAdminType || 'owner') !== 'owner') return res.status(403).json({ error: "Cette fonction est réservée au propriétaire d'ISMAGLOBAL." });
  next();
});
const requireCompanyAdmin = (req, res, next) => {
  if (!req.session.user) return res.status(401).json({ error: "Veuillez vous connecter." });
  if (!req.session.user.isPlatformAdmin && !['Administrateur','Gérant'].includes(req.session.user.role)) return res.status(403).json({ error: "Permission insuffisante." });
  next();
};
async function audit(req, action, details = {}) {
  await pool.query('INSERT INTO audit_logs(company_id,user_id,action,details) VALUES($1,$2,$3,$4)',
    [req.session.user.companyId, req.session.user.id, action, JSON.stringify(details)]);
}

// Abonnement ISMAGLOBAL : essai de 21 jours et paiement manuel Orange Money.
const SUBSCRIPTION_PLANS = {
  pro: { name: 'Pro', cycles: { monthly: 50000, semiannual: 280000, yearly: 500000 } }
};
const SUBSCRIPTION_CYCLES = {
  monthly: { label: '1 mois', interval: '1 month' },
  semiannual: { label: '6 mois', interval: '6 months' },
  yearly: { label: '12 mois', interval: '12 months' }
};
const subscriptionPrice = (planCode, cycle) => SUBSCRIPTION_PLANS[planCode]?.cycles?.[cycle] ?? null;
const ORANGE_MONEY_NUMBER = process.env.ISMAGLOBAL_ORANGE_MONEY_NUMBER || '610497763';
app.get('/api/subscription', requireAuth, async (req,res) => {
  try {
    const r = await pool.query(`SELECT id, name, plan, subscription_status, billing_cycle, trial_ends_at,
      current_period_end, subscription_price_gnf, created_at FROM companies WHERE id=$1`, [companyId(req)]);
    if (!r.rowCount) return res.status(404).json({error:'Espace entreprise introuvable.'});
    const c = r.rows[0];
    const now = Date.now();
    const trialDays = c.trial_ends_at ? Math.max(0, Math.ceil((new Date(c.trial_ends_at).getTime()-now)/86400000)) : 0;
    res.json({...c, trial_days_remaining:trialDays, trial_expired:c.subscription_status==='trialing' && trialDays===0,
      orange_money_number: ORANGE_MONEY_NUMBER,
      plans:Object.entries(SUBSCRIPTION_PLANS).map(([code,plan])=>({code,name:plan.name,cycles:Object.entries(plan.cycles).map(([cycle,price])=>({code:cycle,label:SUBSCRIPTION_CYCLES[cycle].label,price}))}))});
  } catch(e) { console.error('Abonnement :',e); res.status(500).json({error:'Impossible de charger votre abonnement.'}); }
});
app.get('/api/subscription/payments', requireAuth, async (req,res) => {
  const r=await pool.query(`SELECT id,plan_code,amount_gnf,billing_cycle,payment_method,provider,status,provider_reference,
    sender_phone,rejection_reason,created_at,paid_at FROM platform_payments WHERE company_id=$1 ORDER BY created_at DESC LIMIT 50`,[companyId(req)]);
  res.json(r.rows);
});
app.post('/api/subscription/payment-requests', requireAuth, requireCompanyAdmin, async (req,res) => {
  const { planCode, billingCycle, senderPhone, transactionReference, detectedReference, note, proofData } = req.body || {};
  const code = String(planCode || '').toLowerCase();
  const cycle = String(billingCycle || 'monthly').toLowerCase();
  const price = subscriptionPrice(code, cycle);
  const phone = String(senderPhone || '').trim();
  const reference = String(transactionReference || '').trim();
  if (price === null) return res.status(400).json({error:'Cette durée n’est pas disponible pour la formule choisie.'});
  if (!/^\+?[0-9 ]{8,18}$/.test(phone)) return res.status(400).json({error:'Saisissez le numéro Orange Money utilisé pour le dépôt.'});
  const detected = String(detectedReference || '').trim().replace(/[^A-Za-z0-9-]/g,'').slice(0,100);
   if (reference.length > 100 || String(note || '').length > 500) return res.status(400).json({error:'La référence ou la note est trop longue.'});
  if (!/^data:(image\/(png|jpeg|webp)|application\/pdf);base64,[A-Za-z0-9+/=]+$/.test(String(proofData||'')) || String(proofData).length>8*1024*1024) return res.status(400).json({error:'Joignez une preuve au format image ou PDF (taille maximale 6 Mo).'});
  const pending = await pool.query("SELECT id FROM platform_payments WHERE company_id=$1 AND status='pending' LIMIT 1",[companyId(req)]);
  if (pending.rowCount) return res.status(409).json({error:'Une demande de paiement est déjà en attente de vérification. Contactez ISMAGLOBAL si vous devez la corriger.'});
  try {
    const r=await pool.query(`INSERT INTO platform_payments(company_id,plan_code,amount_gnf,billing_cycle,payment_method,provider,provider_reference,detected_reference,sender_phone,payment_note,proof_data,status)
      VALUES($1,$2,$3,$4,'Orange Money','manual',$5,$6,$7,$8,$9,'pending') RETURNING id,plan_code,amount_gnf,billing_cycle,status,created_at`,
      [companyId(req),code,price,cycle,reference || null,detected || null,phone,String(note || '').trim(),String(proofData)]);
    await audit(req,'subscription.payment_request',{paymentId:r.rows[0].id,planCode:code,billingCycle:cycle,amount:price}).catch(()=>{});
    res.status(201).json({ok:true,payment:r.rows[0],message:'Demande envoyée. Après vérification réelle du dépôt, un code d’activation vous sera transmis. Votre abonnement sera actif uniquement après sa saisie.'});
  } catch(e) { if(e.code==='23505') return res.status(409).json({error:'Une demande est déjà en attente ou cette référence de transaction a déjà été utilisée.'}); console.error('Demande de paiement :',e); res.status(500).json({error:'Impossible d’enregistrer la demande de paiement.'}); }
});
app.post('/api/subscription/redeem-code', requireAuth, requireCompanyAdmin, async (req,res) => {
  const code=String(req.body.code || '').trim().toUpperCase().replace(/[^A-Z0-9-]/g,'');
  if(code.length<20 || code.length>32) return res.status(400).json({error:'Code d’activation invalide.'});
  const codeHash=createHash('sha256').update(code).digest('hex');
  const client=await pool.connect();
  try {
    await client.query('BEGIN');
    const found=await client.query(`SELECT ac.id,ac.payment_id,ac.plan_code,ac.expires_at,p.company_id,p.amount_gnf,p.billing_cycle,p.plan_code AS payment_plan
      FROM subscription_activation_codes ac JOIN platform_payments p ON p.id=ac.payment_id
      WHERE ac.code_hash=$1 AND ac.company_id=$2 AND ac.redeemed_at IS NULL AND ac.expires_at>NOW() AND p.status='paid'
      FOR UPDATE OF ac,p`,[codeHash,companyId(req)]);
    if(!found.rowCount){await client.query('ROLLBACK');return res.status(400).json({error:'Code incorrect, expiré, déjà utilisé ou associé à une autre entreprise.'});}
    const item=found.rows[0],cycle=String(item.billing_cycle||'monthly'),price=subscriptionPrice('pro',cycle),cycleConfig=SUBSCRIPTION_CYCLES[cycle];
    if(item.plan_code!=='pro'||item.payment_plan!=='pro'||price===null||!cycleConfig||Number(item.amount_gnf)!==price){
      await client.query('ROLLBACK');
      return res.status(400).json({error:'Le paiement associé à ce code ne correspond pas aux tarifs actuels. Contactez ISMAGLOBAL.'});
    }
    const consumed=await client.query('UPDATE subscription_activation_codes SET redeemed_at=NOW() WHERE id=$1 AND redeemed_at IS NULL RETURNING id',[item.id]);
    if(!consumed.rowCount){await client.query('ROLLBACK');return res.status(409).json({error:'Ce code a déjà été utilisé.'});}
    const updated=await client.query(`UPDATE companies SET plan='pro',subscription_status='active',billing_cycle=$1,subscription_price_gnf=$2,
      subscription_started_at=NOW(),current_period_end=GREATEST(COALESCE(current_period_end,NOW()),NOW())+$3::interval,status='active'
      WHERE id=$4 RETURNING plan,subscription_status,billing_cycle,subscription_price_gnf,current_period_end`,[cycle,price,cycleConfig.interval,companyId(req)]);
    await client.query(`INSERT INTO audit_logs(company_id,user_id,action,details) VALUES($1,$2,'subscription.code_redeemed',$3)`,
      [companyId(req),req.session.user.id,JSON.stringify({paymentId:item.payment_id,billingCycle:cycle,amount:item.amount_gnf})]);
    await client.query('COMMIT');
    res.json({ok:true,subscription:updated.rows[0],message:`Code accepté. Votre abonnement Pro est maintenant actif pour ${cycleConfig.label.toLowerCase()}.`});
  } catch(e){await client.query('ROLLBACK').catch(()=>{});console.error('Activation code :',e);res.status(500).json({error:'Impossible d’activer ce code pour le moment.'});} finally{client.release();}
});

// Gestion des administrateurs secondaires : seul le propriétaire peut gérer leurs accès.
app.get('/api/platform/administrators', requirePlatformOwner, async (req,res) => {
  const r = await pool.query("SELECT id,full_name,email,active,created_at FROM users WHERE is_platform_admin=TRUE AND platform_admin_type='secondary' ORDER BY created_at DESC");
  res.json(r.rows);
});
app.post('/api/platform/administrators', requirePlatformOwner, async (req,res) => {
  const name=String(req.body?.name||'').trim().slice(0,120);
  const email=normalizeEmail(req.body?.email);
  const password=String(req.body?.password||'');
  if(!name || !validEmail(email)) return res.status(400).json({error:"Nom et adresse e-mail valide obligatoires."});
  if(password.length<12 || password.length>128) return res.status(400).json({error:"Le mot de passe initial doit contenir entre 12 et 128 caractères."});
  try {
    const passwordHash=await bcrypt.hash(password,12);
    const result=await pool.query(
      "INSERT INTO users(company_id,full_name,email,password_hash,role,is_platform_admin,platform_admin_type,active,email_verified_at) VALUES($1,$2,$3,$4,'Administrateur secondaire',TRUE,'secondary',TRUE,NOW()) RETURNING id,full_name,email,active,created_at",
      [req.session.user.companyId,name,email,passwordHash]
    );
    await pool.query("INSERT INTO audit_logs(company_id,user_id,action,details) VALUES($1,$2,'platform.secondary_admin.created',$3)",
      [req.session.user.companyId,req.session.user.id,JSON.stringify({secondaryAdminId:result.rows[0].id,email})]);
    res.status(201).json(result.rows[0]);
  } catch(error) {
    if(error.code==='23505') return res.status(409).json({error:"Cette adresse e-mail est déjà utilisée."});
    console.error("Création administrateur secondaire :",error);
    res.status(500).json({error:"Impossible de créer cet administrateur secondaire."});
  }
});
app.patch('/api/platform/administrators/:id', requirePlatformOwner, async (req,res) => {
  const id=Number(req.params.id), active=req.body?.active;
  if(!Number.isSafeInteger(id)||id<=0||typeof active!=='boolean') return res.status(400).json({error:"Demande invalide."});
  const result=await pool.query("UPDATE users SET active=$1 WHERE id=$2 AND is_platform_admin=TRUE AND platform_admin_type='secondary' RETURNING id,full_name,email,active,created_at",[active,id]);
  if(!result.rowCount) return res.status(404).json({error:"Administrateur secondaire introuvable."});
  await pool.query("INSERT INTO audit_logs(company_id,user_id,action,details) VALUES($1,$2,$3,$4)",
    [req.session.user.companyId,req.session.user.id,active?'platform.secondary_admin.reactivated':'platform.secondary_admin.disabled',JSON.stringify({secondaryAdminId:id,email:result.rows[0].email})]);
  res.json(result.rows[0]);
});

// Administration centrale : liste, activation, suspension et désactivation des espaces.
app.get('/api/platform/companies', requirePlatformAdmin, async (req,res) => {
  const r = await pool.query(`SELECT c.id,c.name,c.owner_name,c.email,c.phone,c.status,c.plan,c.created_at,
    c.subscription_status,c.billing_cycle,c.trial_ends_at,c.current_period_end,c.subscription_price_gnf,
    (COALESCE(cs.logo_url,'') <> '') AS has_logo,
    COUNT(u.id)::int AS users_count FROM companies c
    LEFT JOIN company_settings cs ON cs.company_id=c.id
    LEFT JOIN users u ON u.company_id=c.id AND u.is_platform_admin=FALSE
    WHERE c.plan <> 'platform' GROUP BY c.id,cs.logo_url ORDER BY c.created_at DESC`);
  res.json(r.rows);
});
app.get('/api/platform/companies/:id/logo',requirePlatformAdmin,async(req,res)=>{
 const id=Number(req.params.id);
 if(!Number.isSafeInteger(id)||id<=0)return res.status(400).end();
 const r=await pool.query(`SELECT cs.logo_url FROM companies c LEFT JOIN company_settings cs ON cs.company_id=c.id WHERE c.id=$1 AND c.plan<>'platform'`,[id]);
 const value=r.rows[0]?.logo_url||'';
 if(!value)return res.status(404).end();
 if(/^https:\/\//i.test(value))return res.redirect(302,value);
 const match=/^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(value);
 if(!match)return res.status(404).end();
 const bytes=Buffer.from(match[2],'base64');
 res.set('Cache-Control','private, max-age=300');
 res.set('X-Content-Type-Options','nosniff');
 res.type('image/'+match[1]).send(bytes);
});
app.patch('/api/platform/companies/:id/status', requirePlatformAdmin, async (req,res) => {
  const status = String(req.body.status || '');
  if (!['active','suspended','disabled'].includes(status)) return res.status(400).json({error:'Statut invalide.'});
  const r = await pool.query(`UPDATE companies SET status=$1 WHERE id=$2 AND plan <> 'platform' RETURNING id,name,status`,[status,Number(req.params.id)]);
  if (!r.rowCount) return res.status(404).json({error:'Entreprise introuvable.'});
  res.json(r.rows[0]);
});
app.get('/api/platform/summary', requirePlatformAdmin, async (req,res) => {
  const r = await pool.query(`SELECT COUNT(*)::int AS total, COUNT(*) FILTER(WHERE status='active')::int AS active,
    COUNT(*) FILTER(WHERE status='suspended')::int AS suspended, COUNT(*) FILTER(WHERE status='disabled')::int AS disabled,
    COUNT(*) FILTER(WHERE subscription_status='trialing' AND trial_ends_at>NOW())::int AS trials,
    COUNT(*) FILTER(WHERE subscription_status='active')::int AS subscribers,
    COALESCE(SUM(subscription_price_gnf) FILTER(WHERE subscription_status='active'),0)::numeric AS recurring_amount
    FROM companies WHERE plan <> 'platform'`);
  const payments=await pool.query(`SELECT COALESCE(SUM(amount_gnf),0)::numeric AS collected FROM platform_payments WHERE status='paid' AND paid_at >= date_trunc('month',NOW())`);
  res.json({...r.rows[0],collected_month:payments.rows[0].collected});
});
app.get('/api/platform/payments', requirePlatformAdmin, async(req,res)=>{
  const pendingOnly=req.session.user.platformAdminType==='secondary' ? "WHERE p.status='pending'" : "";
  const r=await pool.query(`SELECT p.id,p.company_id,p.plan_code,p.amount_gnf,p.billing_cycle,p.payment_method,p.provider,p.provider_reference,p.detected_reference,p.sender_phone,p.payment_note,p.status,p.rejection_reason,p.created_at,p.paid_at,(p.proof_data IS NOT NULL) AS proof_available,c.name AS company_name,c.owner_name,c.email AS company_email FROM platform_payments p JOIN companies c ON c.id=p.company_id ${pendingOnly} ORDER BY p.created_at DESC LIMIT 200`);
  res.json(r.rows);
});
app.get('/api/platform/payments/:id/proof', requirePlatformAdmin, async(req,res)=>{
  const pendingOnly=req.session.user.platformAdminType==='secondary' ? " AND status='pending'" : "";
  const r=await pool.query('SELECT proof_data FROM platform_payments WHERE id=$1'+pendingOnly,[Number(req.params.id)]);
  if(!r.rowCount || !r.rows[0].proof_data)return res.status(404).json({error:'Preuve introuvable.'});
  res.json({proofData:r.rows[0].proof_data});
});
app.post('/api/platform/payments/:id/approve', requirePlatformAdmin, async(req,res)=>{
 const client=await pool.connect();
 try{
  await client.query('BEGIN');
  const p=await client.query(`SELECT p.*,c.name company_name FROM platform_payments p JOIN companies c ON c.id=p.company_id WHERE p.id=$1 FOR UPDATE OF p`,[Number(req.params.id)]);
  if(!p.rowCount){await client.query('ROLLBACK');return res.status(404).json({error:'Demande de paiement introuvable.'});}
  const item=p.rows[0];
  if(item.status==='paid'){
   await client.query('COMMIT');
   return res.status(409).json({error:'Ce paiement a déjà été validé. Aucun nouvel abonnement ne sera créé.'});
  }
  if(item.status!=='pending'){await client.query('ROLLBACK');return res.status(409).json({error:'Cette demande n’est plus en attente.'});}
  const cycle=String(item.billing_cycle||'monthly'),price=subscriptionPrice('pro',cycle),cycleConfig=SUBSCRIPTION_CYCLES[cycle];
  if(item.plan_code!=='pro'||price===null||!cycleConfig||Number(item.amount_gnf)!==price){
   await client.query('ROLLBACK');
   return res.status(400).json({error:'Le montant, la formule ou la durée ne correspond pas aux tarifs ISMAGLOBAL actuels. Aucun abonnement n’a été activé.'});
  }
  await client.query(`UPDATE platform_payments SET status='paid',paid_at=NOW(),rejection_reason=NULL WHERE id=$1`,[item.id]);
  const activated=await client.query(`UPDATE companies SET plan='pro',subscription_status='active',billing_cycle=$1,subscription_price_gnf=$2,
    subscription_started_at=COALESCE(subscription_started_at,NOW()),
    current_period_end=GREATEST(COALESCE(current_period_end,NOW()),NOW())+$3::interval,status='active'
    WHERE id=$4 AND plan<>'platform'
    RETURNING id,name,plan,subscription_status,billing_cycle,subscription_price_gnf,current_period_end`,
    [cycle,price,cycleConfig.interval,item.company_id]);
  if(!activated.rowCount)throw new Error('Entreprise introuvable ou non éligible à l’activation.');
  await client.query(`INSERT INTO audit_logs(company_id,user_id,action,details) VALUES($1,$2,'platform.payment.approved',$3)`,
   [item.company_id,req.session.user.id,JSON.stringify({paymentId:item.id,amount:item.amount_gnf,billingCycle:cycle,subscriptionActivated:true})]);
  await client.query('COMMIT');
  res.json({ok:true,company_name:item.company_name,plan_code:'pro',billing_cycle:cycle,amount_gnf:item.amount_gnf,
    subscription:activated.rows[0],message:'Paiement confirmé. L’abonnement Pro de l’entreprise est maintenant actif.'});
 }catch(e){
  await client.query('ROLLBACK').catch(()=>{});
  console.error('Validation paiement:',e);
  res.status(500).json({error:'Impossible de valider ce paiement.'});
 }finally{client.release();}
});
app.post('/api/platform/payments/:id/reject', requirePlatformAdmin, async(req,res)=>{
  const reason=String(req.body?.reason||'Paiement non confirmé').slice(0,500);
  const r=await pool.query(`UPDATE platform_payments SET status='failed',rejection_reason=$2 WHERE id=$1 AND status='pending' RETURNING id`,[Number(req.params.id),reason]);
  if(!r.rowCount)return res.status(409).json({error:'Cette demande n’est plus en attente.'});
  await pool.query(`INSERT INTO audit_logs(company_id,user_id,action,details) VALUES($1,$2,'platform.payment.rejected',$3)`,[req.session.user.companyId,req.session.user.id,JSON.stringify({paymentId:Number(req.params.id),reason})]);
  res.json({ok:true,message:'Demande refusée. Aucun abonnement n’a été activé.'});
});
app.patch('/api/platform/companies/:id/subscription', requirePlatformAdmin, async(req,res)=>{
  const {plan,status}=req.body||{};
  const priceByCycle={monthly:50000,semiannual:280000,yearly:500000};
  if(plan!=='pro' || !['trialing','active','suspended','cancelled'].includes(status)) return res.status(400).json({error:'Formule ou statut invalide.'});
  const price=status==='active'?priceByCycle.monthly:0;
  const r=await pool.query(`UPDATE companies SET plan=$1,subscription_status=$2,billing_cycle='monthly',subscription_price_gnf=$3,
    current_period_end=CASE WHEN $2='active' THEN NOW()+INTERVAL '1 month' ELSE current_period_end END,
    status=CASE WHEN $2='suspended' THEN 'suspended' WHEN $2 IN ('active','trialing') THEN 'active' ELSE status END
    WHERE id=$4 AND plan<>'platform' RETURNING id,name,plan,subscription_status,billing_cycle,subscription_price_gnf,current_period_end`,[plan,status,price,Number(req.params.id)]);
  if(!r.rowCount)return res.status(404).json({error:'Entreprise introuvable.'});
  res.json(r.rows[0]);
});

// Historique commun : les ventes rapides et les factures sont visibles ensemble, sans double comptage.
app.get('/api/sales-history',requirePermission('invoices.view'),async(req,res)=>{const r=await pool.query(`SELECT * FROM (SELECT 'Vente rapide' sale_type,id,'VR-'||id::text reference,'Client comptoir' customer_name,total,paid,payment_method,created_at,(SELECT string_agg(product_name||' × '||quantity::text,' · ') FROM quick_sale_items qi WHERE qi.sale_id=qs.id) items FROM quick_sales qs WHERE company_id=$1 UNION ALL SELECT 'Facture',id,invoice_no,customer_name,total,paid,payment_method,created_at,(SELECT string_agg(product_name||' × '||quantity::text,' · ') FROM invoice_items ii WHERE ii.invoice_id=i.id) FROM invoices i WHERE company_id=$1 AND deleted_at IS NULL) history ORDER BY created_at DESC LIMIT 200`,[companyId(req)]);res.json(r.rows)});
// Ventes rapides : transaction atomique, stock décrémenté une seule fois, sans facture A4.
app.get('/api/quick-sales',requirePermission('invoices.view'),async(req,res)=>{const r=await pool.query(`SELECT s.*,u.full_name cashier, (SELECT json_agg(json_build_object('product_name',i.product_name,'quantity',i.quantity,'unit_price',i.unit_price,'line_total',i.line_total)) FROM quick_sale_items i WHERE i.sale_id=s.id) items FROM quick_sales s LEFT JOIN users u ON u.id=s.created_by WHERE s.company_id=$1 ORDER BY s.created_at DESC LIMIT 150`,[companyId(req)]);res.json(r.rows)});
app.post('/api/quick-sales',requirePermission('invoices.create'),async(req,res)=>{
 const {items,paymentMethod='Espèces'}=req.body||{};
 const requestKey=String(req.body?.requestKey||'').trim();
 if(!requestKey||requestKey.length>100)return res.status(400).json({error:'Clé de requête invalide. Veuillez réessayer.'});
 if(!Array.isArray(items)||!items.length||items.length>30)return res.status(400).json({error:'Ajoutez entre 1 et 30 articles.'});
 const requestFingerprint=createHash('sha256').update(JSON.stringify({items,paymentMethod})).digest('hex');
 if(!['Espèces','Orange Money','MTN Mobile Money'].includes(paymentMethod))return res.status(400).json({error:'Mode de paiement invalide.'});
 const client=await pool.connect();
 try{
   await client.query('BEGIN');
   const cid=companyId(req);
   const prior=await client.query('SELECT * FROM quick_sales WHERE company_id=$1 AND idempotency_key=$2 FOR UPDATE',[cid,requestKey]);
   if(prior.rowCount){
     if(prior.rows[0].request_fingerprint!==requestFingerprint){
       await client.query('ROLLBACK');
       return res.status(409).json({error:'Cette clé de vente a déjà été utilisée pour un contenu différent. Actualisez la vente avant de réessayer.'});
     }
     const oldItems=await client.query('SELECT product_name AS name,quantity,unit_price AS "unitPrice",line_total AS "lineTotal" FROM quick_sale_items WHERE sale_id=$1 ORDER BY id',[prior.rows[0].id]);
     await client.query('COMMIT');
     return res.json({sale:prior.rows[0],items:oldItems.rows,duplicate:true});
   }
   let total=0;
   const lines=[];
   const quantitiesByProduct=new Map();
   for(const it of items){
     const id=Number(it.productId),qty=Number(it.quantity),requestedPrice=Number(it.unitPrice);
     if(!Number.isInteger(id)||id<=0||!Number.isFinite(qty)||qty<=0||!Number.isFinite(requestedPrice)||requestedPrice<=0)
       throw new Error('Produit, quantité ou prix invalide.');
     const r=await client.query('SELECT id,name,stock,suggested_price,purchase_price FROM products WHERE id=$1 AND company_id=$2 AND deleted_at IS NULL FOR UPDATE',[id,cid]);
     if(!r.rowCount)throw new Error('Produit introuvable.');
     const p=r.rows[0],price=requestedPrice;
     if(Math.abs(price-Number(p.suggested_price||0))>0.0001&&!(await hasPermission(req,'invoices.price_override')))
       throw new Error('Votre rôle ne peut pas modifier le prix de vente conseillé.');
     total+=price*qty;
     lines.push({p,qty,price});
     quantitiesByProduct.set(id,(quantitiesByProduct.get(id)||0)+qty);
   }
   for(const [id,qty] of quantitiesByProduct){
     const product=lines.find(x=>Number(x.p.id)===Number(id)).p;
     if(Number(product.stock)<qty)throw new Error('Stock insuffisant pour '+product.name+'. Disponible : '+product.stock+'.');
   }
   let cashSessionId=null;
   if(paymentMethod==='Espèces'){
     const till=await client.query('SELECT id FROM cash_sessions WHERE company_id=$1 AND closed_at IS NULL ORDER BY id DESC LIMIT 1 FOR UPDATE',[cid]);
     if(!till.rowCount)throw new Error("Ouvrez la caisse avant d'enregistrer une vente payée en espèces.");
     cashSessionId=till.rows[0].id;
   }
   const sale=await client.query(`INSERT INTO quick_sales(company_id,idempotency_key,request_fingerprint,cash_session_id,total,paid,payment_method,created_by)
     VALUES($1,$2,$3,$4,$5,$5,$6,$7) RETURNING *`,[cid,requestKey,requestFingerprint,cashSessionId,total,paymentMethod,req.session.user.id]);
   for(const x of lines){
     await client.query('INSERT INTO quick_sale_items(sale_id,company_id,product_id,product_name,quantity,unit_price,purchase_price,line_total) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',
       [sale.rows[0].id,cid,x.p.id,x.p.name,x.qty,x.price,Number(x.p.purchase_price||0),x.qty*x.price]);
   }
   for(const [id,qty] of quantitiesByProduct){
     await client.query('UPDATE products SET stock=stock-$1 WHERE id=$2 AND company_id=$3',[qty,id,cid]);
     await client.query(`INSERT INTO stock_movements(company_id,product_id,movement_type,quantity,note,created_by) VALUES($1,$2,'sale',$3,$4,$5)`,
       [cid,id,qty,'Vente rapide #'+sale.rows[0].id,req.session.user.id]);
   }
   await client.query("INSERT INTO audit_logs(company_id,user_id,action,details) VALUES($1,$2,'quick_sale.create',$3)",
     [cid,req.session.user.id,JSON.stringify({saleId:sale.rows[0].id,total,requestKey})]);
   await client.query('COMMIT');
   res.status(201).json({sale:sale.rows[0],items:lines.map(x=>({name:x.p.name,quantity:x.qty,unitPrice:x.price,lineTotal:x.qty*x.price}))});
 }catch(e){
   await client.query('ROLLBACK').catch(()=>{});
   if(e.code==='23505')return res.status(409).json({error:'Cette vente a peut-être déjà été enregistrée. Actualisez l’historique avant de réessayer.'});
   if(e.message&&/Produit|Stock insuffisant|prix|mode de paiement/i.test(e.message))return res.status(400).json({error:e.message});
   console.error('Vente rapide :',e);
   res.status(500).json({error:'Impossible d’enregistrer cette vente.'});
 }finally{client.release();}
});

// Annuaire clients et fournisseurs, isolé par entreprise.
for (const [kind, table] of [['customers','customers'],['suppliers','suppliers']]) {
  const readGuard = kind === 'customers' ? requirePermission('customers.view') : requirePermission('suppliers.view');
  app.get(`/api/${kind}`, readGuard, async (req,res) => {
    const r = await pool.query(`SELECT * FROM ${table} WHERE company_id=$1 AND deleted_at IS NULL ORDER BY name`,[companyId(req)]); res.json(r.rows);
  });
  const writeGuard = kind === 'customers' ? requirePermission('customers.manage') : requirePermission('purchases.manage');
  app.post(`/api/${kind}`, writeGuard, async (req,res) => {
    const {name,phone,email,address}=req.body||{};
    if (!String(name||'').trim()) return res.status(400).json({error:'Le nom est obligatoire.'});
    const r=await pool.query(`INSERT INTO ${table}(company_id,name,phone,email,address) VALUES($1,$2,$3,$4,$5) RETURNING *`,[companyId(req),String(name).trim(),phone||'',email||'',address||'']);
    await audit(req,`${kind}.create`,{id:r.rows[0].id}); res.status(201).json(r.rows[0]);
  });
}
app.get('/api/expenses', requirePermission('expenses.view'), async (req,res) => {
  const r=await pool.query('SELECT * FROM expenses WHERE company_id=$1 AND deleted_at IS NULL ORDER BY created_at DESC LIMIT 500',[companyId(req)]); res.json(r.rows);
});
app.post('/api/expenses', requirePermission('expenses.manage'), async (req,res) => {
  const {label,amount,category,note}=req.body||{}; const n=Number(amount);
  if (!String(label||'').trim() || !Number.isFinite(n) || n<=0) return res.status(400).json({error:'Libellé et montant positif obligatoires.'});
  const r=await pool.query('INSERT INTO expenses(company_id,label,amount,category,note,created_by) VALUES($1,$2,$3,$4,$5,$6) RETURNING *',[companyId(req),String(label).trim(),n,category||'Autre',note||'',req.session.user.id]);
  await audit(req,'expense.create',{id:r.rows[0].id,amount:n}); res.status(201).json(r.rows[0]);
});
app.get('/api/audit', requireCompanyAdmin, async (req,res) => {
  const r=await pool.query('SELECT id,action,details,created_at FROM audit_logs WHERE company_id=$1 ORDER BY created_at DESC LIMIT 200',[companyId(req)]); res.json(r.rows);
});



// Modules complémentaires ISMAGLOBAL : achats, fournisseurs, règlements, caisse, équipe et rapports.
const requireManager = (req,res,next) => {
  if (!req.session.user) return res.status(401).json({error:'Veuillez vous connecter.'});
  if (req.session.user.isPlatformAdmin || ['Administrateur','Gérant','Comptable'].includes(req.session.user.role)) return next();
  return res.status(403).json({error:'Cette opération est réservée à la direction ou à la comptabilité.'});
};

app.get('/api/team/permissions',requireCompanyAdmin,async(req,res)=>{
  const r=await pool.query('SELECT role,permissions,updated_at FROM role_permissions WHERE company_id=$1 ORDER BY role',[companyId(req)]);
  res.json({defaults:ROLE_DEFAULTS,overrides:r.rows});
});
app.put('/api/team/permissions/:role',requireCompanyAdmin,async(req,res)=>{
  const role=String(req.params.role||''); const allowed=Object.keys(ROLE_DEFAULTS); const permissions=req.body?.permissions;
  if(!allowed.includes(role)||['Administrateur','Gérant'].includes(role)||!permissions||typeof permissions!=='object'||Array.isArray(permissions)||Object.values(permissions).some(v=>typeof v!=='boolean')) return res.status(400).json({error:'Rôle ou permissions invalides.'});
  const r=await pool.query(`INSERT INTO role_permissions(company_id,role,permissions,updated_by) VALUES($1,$2,$3,$4) ON CONFLICT(company_id,role) DO UPDATE SET permissions=EXCLUDED.permissions,updated_by=EXCLUDED.updated_by,updated_at=NOW() RETURNING role,permissions,updated_at`,[companyId(req),role,JSON.stringify(permissions),req.session.user.id]);
  await audit(req,'team.permissions.update',{role}); res.json(r.rows[0]);
});

app.post('/api/stock/adjustments',requirePermission('stock.manage'),async(req,res)=>{const {productId,quantity,reason}=req.body||{};const delta=Number(quantity);if(!Number.isInteger(Number(productId))||!Number.isFinite(delta)||delta===0||!String(reason||'').trim())return res.status(400).json({error:'Produit, écart non nul et motif obligatoires.'});const c=await pool.connect();try{await c.query('BEGIN');const pr=await c.query('SELECT * FROM products WHERE id=$1 AND company_id=$2 FOR UPDATE',[Number(productId),companyId(req)]);if(!pr.rowCount)throw new Error('Produit introuvable.');const next=Number(pr.rows[0].stock)+delta;if(next<0)throw new Error('Le stock ne peut pas devenir négatif.');await c.query('UPDATE products SET stock=$1 WHERE id=$2 AND company_id=$3',[next,Number(productId),companyId(req)]);await c.query(`INSERT INTO stock_movements(company_id,product_id,movement_type,quantity,note,created_by) VALUES($1,$2,'adjustment',$3,$4,$5)`,[companyId(req),Number(productId),delta,reason,req.session.user.id]);await c.query('COMMIT');res.json({ok:true,stock:next})}catch(e){await c.query('ROLLBACK');res.status(400).json({error:e.message})}finally{c.release()}});
app.get('/api/stock/movements',requirePermission('stock.view'),async(req,res)=>{const r=await pool.query(`SELECT sm.*,p.name product_name FROM stock_movements sm JOIN products p ON p.id=sm.product_id WHERE sm.company_id=$1 ORDER BY sm.created_at DESC LIMIT 300`,[companyId(req)]);res.json(r.rows)});
app.get('/api/customers/:id/history', requirePermission('customers.view'), async (req,res) => {
  const r=await pool.query(`SELECT i.id,i.invoice_no,i.total,i.paid,i.created_at FROM invoices i
    WHERE i.company_id=$1 AND LOWER(COALESCE(i.customer_name,''))=LOWER((SELECT name FROM customers WHERE id=$2 AND company_id=$1)) ORDER BY i.created_at DESC`,[companyId(req),Number(req.params.id)]);
  res.json(r.rows);
});
app.get('/api/suppliers/balances', requirePermission('suppliers.view'), async (req,res) => {
  const r=await pool.query(`SELECT s.*, COALESCE(p.total,0)::numeric AS purchases_total, COALESCE(pay.total,0)::numeric AS payments_total,
    (COALESCE(p.total,0)-COALESCE(pay.total,0))::numeric AS balance FROM suppliers s
    LEFT JOIN (SELECT supplier_id,SUM(total) total FROM purchases WHERE company_id=$1 GROUP BY supplier_id) p ON p.supplier_id=s.id
    LEFT JOIN (SELECT supplier_id,SUM(amount) total FROM supplier_payments WHERE company_id=$1 GROUP BY supplier_id) pay ON pay.supplier_id=s.id
    WHERE s.company_id=$1 AND s.deleted_at IS NULL ORDER BY s.name`,[companyId(req)]); res.json(r.rows);
});
app.post('/api/purchases', requirePermission('purchases.manage'), async (req,res) => {
  const {supplierId,reference,note,paid=0,items}=req.body||{}; if(!Array.isArray(items)||!items.length) return res.status(400).json({error:'Ajoutez au moins un article à la livraison.'}); const purchasePrefs=await pool.query('SELECT require_supplier_on_purchase FROM company_settings WHERE company_id=$1',[companyId(req)]); if(purchasePrefs.rows[0]?.require_supplier_on_purchase&&!supplierId)return res.status(400).json({error:'Le paramétrage exige de sélectionner un fournisseur pour chaque achat.'});
  const client=await pool.connect(); try { await client.query('BEGIN'); const cid=companyId(req); let total=0; const prepared=[];
    for(const it of items){const pid=Number(it.productId),q=Number(it.quantity),cost=Number(it.unitCost); if(!Number.isInteger(pid)||q<=0||cost<0||!Number.isFinite(q)||!Number.isFinite(cost)) throw new Error('Vérifiez les articles, quantités et coûts.');
      const pr=await client.query('SELECT * FROM products WHERE id=$1 AND company_id=$2 FOR UPDATE',[pid,cid]); if(!pr.rowCount) throw new Error('Produit introuvable dans cette entreprise.'); total+=q*cost; prepared.push({p:pr.rows[0],q,cost}); }
    const paidAmount=Math.min(Math.max(0,Number(paid)||0),total);
    if(supplierId){const sv=await client.query('SELECT id FROM suppliers WHERE id=$1 AND company_id=$2',[Number(supplierId),cid]);if(!sv.rowCount)throw new Error('Fournisseur introuvable dans cette entreprise.');}
    const pur=await client.query(`INSERT INTO purchases(company_id,supplier_id,reference,total,paid,note,created_by) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING *`,[cid,supplierId?Number(supplierId):null,reference||'',total,paidAmount,note||'',req.session.user.id]);
    for(const x of prepared){await client.query('INSERT INTO purchase_items(purchase_id,company_id,product_id,product_name,quantity,unit_cost,line_total) VALUES($1,$2,$3,$4,$5,$6,$7)',[pur.rows[0].id,cid,x.p.id,x.p.name,x.q,x.cost,x.q*x.cost]);
      await client.query('UPDATE products SET stock=stock+$1,purchase_price=$2 WHERE id=$3 AND company_id=$4',[x.q,x.cost,x.p.id,cid]);
      await client.query(`INSERT INTO stock_movements(company_id,product_id,movement_type,quantity,note,created_by) VALUES($1,$2,'purchase',$3,$4,$5)`,[cid,x.p.id,x.q,'Entrée liée à un achat',req.session.user.id]);}
    if(supplierId && paidAmount>0) await client.query('INSERT INTO supplier_payments(company_id,supplier_id,purchase_id,amount,note,created_by) VALUES($1,$2,$3,$4,$5,$6)',[cid,Number(supplierId),pur.rows[0].id,paidAmount,'Règlement à la réception',req.session.user.id]);
    await client.query('COMMIT'); await audit(req,'purchase.create',{id:pur.rows[0].id,total}); res.status(201).json(pur.rows[0]);
  }catch(e){await client.query('ROLLBACK');res.status(400).json({error:e.message||'Impossible d’enregistrer cet achat.'});}finally{client.release();}
});
app.get('/api/purchases', requirePermission('purchases.view'), async(req,res)=>{const r=await pool.query(`SELECT p.*,s.name supplier_name FROM purchases p LEFT JOIN suppliers s ON s.id=p.supplier_id WHERE p.company_id=$1 AND p.deleted_at IS NULL ORDER BY p.created_at DESC LIMIT 300`,[companyId(req)]);res.json(r.rows)});
app.get('/api/purchases/:id', requirePermission('purchases.view'), async(req,res)=>{
 const id=Number(req.params.id);if(!Number.isInteger(id)||id<=0)return res.status(400).json({error:'Référence d’achat invalide.'});
 const cid=companyId(req);
 const purchase=await pool.query(`SELECT p.*,s.name supplier_name,s.phone supplier_phone,s.email supplier_email,s.address supplier_address FROM purchases p LEFT JOIN suppliers s ON s.id=p.supplier_id WHERE p.id=$1 AND p.company_id=$2 AND p.deleted_at IS NULL`,[id,cid]);
 if(!purchase.rowCount)return res.status(404).json({error:'Achat introuvable.'});
 const items=await pool.query('SELECT product_name,quantity,unit_cost,line_total FROM purchase_items WHERE purchase_id=$1 ORDER BY id',[id]);
 res.json({...purchase.rows[0],items:items.rows});
});
app.post('/api/supplier-payments', requirePermission('purchases.manage'), async(req,res)=>{const {supplierId,amount,note}=req.body||{};const n=Number(amount);if(!supplierId||!Number.isFinite(n)||n<=0)return res.status(400).json({error:'Fournisseur et montant positif obligatoires.'});const r=await pool.query('INSERT INTO supplier_payments(company_id,supplier_id,amount,note,created_by) SELECT $1,id,$3,$4,$5 FROM suppliers WHERE id=$2 AND company_id=$1 RETURNING *',[companyId(req),Number(supplierId),n,note||'',req.session.user.id]);if(!r.rowCount)return res.status(404).json({error:'Fournisseur introuvable.'});res.status(201).json(r.rows[0]);});
app.get('/api/supplier-payments',requirePermission('suppliers.view'),async(req,res)=>{const r=await pool.query(`SELECT sp.*,s.name supplier_name FROM supplier_payments sp JOIN suppliers s ON s.id=sp.supplier_id WHERE sp.company_id=$1 ORDER BY sp.created_at DESC LIMIT 300`,[companyId(req)]);res.json(r.rows)});
app.post('/api/invoices/:id/payments',requirePermission('invoices.pay'),async(req,res)=>{
 const amount=Number(req.body.amount),method=String(req.body.method||'Espèces');
 const allowed=['Espèces','Orange Money','MTN Mobile Money','Visa','Mastercard','Virement','Autre'];
 if(!Number.isFinite(amount)||amount<=0)return res.status(400).json({error:'Montant invalide.'});
 if(!allowed.includes(method))return res.status(400).json({error:'Mode de paiement invalide.'});
 const client=await pool.connect();
 try{
   await client.query('BEGIN');
   const cid=companyId(req);
   const inv=await client.query('SELECT * FROM invoices WHERE id=$1 AND company_id=$2 AND deleted_at IS NULL FOR UPDATE',[Number(req.params.id),cid]);
   if(!inv.rowCount)throw new Error('Facture introuvable.');
   const remaining=Number(inv.rows[0].total)-Number(inv.rows[0].paid);
   if(amount>remaining)throw new Error('Le règlement dépasse le reste à payer.');
   let cashSessionId=null;
   if(method==='Espèces'){
     const till=await client.query('SELECT id FROM cash_sessions WHERE company_id=$1 AND closed_at IS NULL ORDER BY id DESC LIMIT 1 FOR UPDATE',[cid]);
     if(!till.rowCount)throw new Error("Ouvrez la caisse avant d'enregistrer un encaissement en espèces.");
     cashSessionId=till.rows[0].id;
   }
   await client.query('INSERT INTO invoice_payments(company_id,invoice_id,amount,method,note,created_by,cash_session_id) VALUES($1,$2,$3,$4,$5,$6,$7)',
     [cid,Number(req.params.id),amount,method,String(req.body.note||'').slice(0,500),req.session.user.id,cashSessionId]);
   await client.query('UPDATE invoices SET paid=paid+$1 WHERE id=$2 AND company_id=$3',[amount,Number(req.params.id),cid]);
   await client.query('COMMIT');
   await pool.query(`INSERT INTO app_notifications(company_id,category,title,message) SELECT $1,'payments',$2,$3 WHERE COALESCE((SELECT payments FROM notification_preferences WHERE company_id=$1),TRUE)`,
     [cid,'Paiement reçu : '+inv.rows[0].invoice_no,`Montant encaissé : ${amount} GNF.`]).catch(()=>{});
   res.json({ok:true,remaining:remaining-amount});
 }catch(e){await client.query('ROLLBACK').catch(()=>{});res.status(400).json({error:e.message});}
 finally{client.release();}
});
app.get('/api/cash/current',requirePermission('cash.view'),async(req,res)=>{const r=await pool.query(`SELECT * FROM cash_sessions WHERE company_id=$1 AND closed_at IS NULL ORDER BY id DESC LIMIT 1`,[companyId(req)]);res.json(r.rows[0]||null)});
app.post('/api/cash/open',requirePermission('cash.manage'),async(req,res)=>{const amount=Number(req.body.openingAmount)||0;if(amount<0)return res.status(400).json({error:'Solde initial invalide.'});const c=await pool.connect();try{await c.query('BEGIN');const exists=await c.query('SELECT id FROM cash_sessions WHERE company_id=$1 AND closed_at IS NULL FOR UPDATE',[companyId(req)]);if(exists.rowCount)throw new Error('Une caisse est déjà ouverte.');const r=await c.query('INSERT INTO cash_sessions(company_id,opened_by,opening_amount) VALUES($1,$2,$3) RETURNING *',[companyId(req),req.session.user.id,amount]);await c.query('COMMIT');res.status(201).json(r.rows[0]);}catch(e){await c.query('ROLLBACK');res.status(409).json({error:e.message});}finally{c.release()}});
app.post('/api/cash/movements',requirePermission('cash.manage'),async(req,res)=>{
 const {type,label,amount}=req.body||{},n=Number(amount);
 if(!['in','out'].includes(type)||!String(label||'').trim()||String(label).length>160||!Number.isFinite(n)||n<=0)
   return res.status(400).json({error:'Type, libellé (160 caractères maximum) et montant positif obligatoires.'});
 const client=await pool.connect();
 try{
   await client.query('BEGIN');
   const cid=companyId(req);
   const till=await client.query('SELECT id FROM cash_sessions WHERE company_id=$1 AND closed_at IS NULL ORDER BY id DESC LIMIT 1 FOR UPDATE',[cid]);
   if(!till.rowCount)throw new Error('Ouvrez la caisse avant de saisir un mouvement.');
   const result=await client.query('INSERT INTO cash_movements(company_id,cash_session_id,movement_type,label,amount,created_by) VALUES($1,$2,$3,$4,$5,$6) RETURNING *',
     [cid,till.rows[0].id,type,String(label).trim(),n,req.session.user.id]);
   await client.query('COMMIT');res.status(201).json(result.rows[0]);
 }catch(error){await client.query('ROLLBACK').catch(()=>{});res.status(409).json({error:error.message||'Impossible de saisir le mouvement.'});}
 finally{client.release();}
});
app.get('/api/cash/summary',requirePermission('cash.view'),async(req,res)=>{
 const r=await pool.query(`SELECT cs.*,
   cs.opening_amount
   +COALESCE((SELECT SUM(CASE WHEN movement_type='in' THEN amount ELSE -amount END) FROM cash_movements cm WHERE cm.cash_session_id=cs.id),0)
   +COALESCE((SELECT SUM(ip.amount) FROM invoice_payments ip WHERE ip.cash_session_id=cs.id),0)
   +COALESCE((SELECT SUM(qs.paid) FROM quick_sales qs WHERE qs.cash_session_id=cs.id),0)
   AS expected_amount
   FROM cash_sessions cs WHERE cs.company_id=$1 ORDER BY cs.id DESC LIMIT 1`,[companyId(req)]);
 res.json(r.rows[0]||null);
});
app.post('/api/cash/close',requirePermission('cash.manage'),async(req,res)=>{
 const counted=Number(req.body.closingAmount);
 if(!Number.isFinite(counted)||counted<0)return res.status(400).json({error:'Montant compté invalide.'});
 const client=await pool.connect();
 try{
   await client.query('BEGIN');
   const cid=companyId(req);
   const session=await client.query('SELECT id,opening_amount FROM cash_sessions WHERE company_id=$1 AND closed_at IS NULL ORDER BY id DESC LIMIT 1 FOR UPDATE',[cid]);
   if(!session.rowCount)throw new Error('Aucune caisse ouverte.');
   const id=session.rows[0].id;
   const totals=await client.query(`SELECT
     $2::numeric
     +COALESCE((SELECT SUM(CASE WHEN movement_type='in' THEN amount ELSE -amount END) FROM cash_movements WHERE cash_session_id=$1),0)
     +COALESCE((SELECT SUM(amount) FROM invoice_payments WHERE cash_session_id=$1),0)
     +COALESCE((SELECT SUM(paid) FROM quick_sales WHERE cash_session_id=$1),0) AS expected`,
     [id,session.rows[0].opening_amount]);
   const result=await client.query('UPDATE cash_sessions SET closing_amount=$1,expected_amount=$2,note=$3,closed_at=NOW() WHERE id=$4 AND company_id=$5 AND closed_at IS NULL RETURNING *',
     [counted,totals.rows[0].expected,String(req.body.note||'').slice(0,500),id,cid]);
   await client.query('COMMIT');res.json(result.rows[0]);
 }catch(error){await client.query('ROLLBACK').catch(()=>{});res.status(409).json({error:error.message||'Impossible de clôturer la caisse.'});}
 finally{client.release();}
});
app.get('/api/cash/history',requirePermission('cash.view'),async(req,res)=>{const r=await pool.query('SELECT * FROM cash_sessions WHERE company_id=$1 ORDER BY id DESC LIMIT 100',[companyId(req)]);res.json(r.rows)});
app.get('/api/team',requireManager,async(req,res)=>{const r=await pool.query('SELECT u.id,u.full_name,u.email,u.role,u.active,u.location_id,l.name AS location_name,u.created_at FROM users u LEFT JOIN company_locations l ON l.id=u.location_id AND l.company_id=u.company_id WHERE u.company_id=$1 AND u.is_platform_admin=FALSE ORDER BY u.id',[companyId(req)]);res.json(r.rows)});
app.post('/api/team',requireCompanyAdmin,async(req,res)=>{
 const {name,email,password,role,locationId}=req.body||{};
 const normalized=normalizeEmail(email);
 if(!String(name||'').trim()||!validEmail(normalized)||typeof password!=='string'||password.length<8||password.length>128)
   return res.status(400).json({error:'Nom, e-mail valide et mot de passe (8 à 128 caractères) obligatoires.'});
 const allowed=['Administrateur','Gérant','Caissier','Vendeur','Magasinier','Comptable'];
 if(!allowed.includes(role))return res.status(400).json({error:'Rôle invalide.'});
 if(['Administrateur','Gérant'].includes(role)){
   const owner=await pool.query('SELECT owner_user_id FROM companies WHERE id=$1',[companyId(req)]);
   if(Number(owner.rows[0]?.owner_user_id)!==Number(req.session.user.id))
     return res.status(403).json({error:'Seul le propriétaire de l’entreprise peut attribuer les rôles Administrateur ou Gérant.'});
 }
 try{
   const hash=await bcrypt.hash(password,12);
   let assignedLocation=null;
   if(locationId){
     const l=await pool.query('SELECT id FROM company_locations WHERE id=$1 AND company_id=$2 AND active=TRUE',[Number(locationId),companyId(req)]);
     if(!l.rowCount)return res.status(400).json({error:'Établissement invalide pour cette entreprise.'});
     assignedLocation=l.rows[0].id;
   }
   const r=await pool.query('INSERT INTO users(company_id,full_name,email,password_hash,role,location_id,email_verified_at) VALUES($1,$2,$3,$4,$5,$6,NOW()) RETURNING id,full_name,email,role,active,location_id',
     [companyId(req),name.trim(),normalized,hash,role,assignedLocation]);
   await audit(req,'team.create',{userId:r.rows[0].id,role});
   res.status(201).json(r.rows[0]);
 }catch(e){res.status(e.code==='23505'?409:500).json({error:e.code==='23505'?'Cet e-mail est déjà utilisé.':'Impossible de créer ce compte.'});}
});
app.patch('/api/team/:id',requireCompanyAdmin,async(req,res)=>{
 const targetId=Number(req.params.id);
 const active=typeof req.body.active==='boolean'?req.body.active:null;
 const locationId=req.body.locationId===undefined?null:(req.body.locationId?Number(req.body.locationId):null);
 if(!Number.isInteger(targetId)||targetId<=0)return res.status(400).json({error:'Utilisateur invalide.'});
 if(targetId===Number(req.session.user.id)&&active===false)return res.status(400).json({error:'Vous ne pouvez pas suspendre votre propre compte.'});
 if(req.body.locationId&&!(await pool.query('SELECT id FROM company_locations WHERE id=$1 AND company_id=$2',[locationId,companyId(req)])).rowCount)
   return res.status(400).json({error:'Établissement invalide pour cette entreprise.'});
 const r=await pool.query('UPDATE users SET active=COALESCE($1,active),location_id=CASE WHEN $2::boolean THEN $3 ELSE location_id END WHERE id=$4 AND company_id=$5 AND is_platform_admin=FALSE AND id<>COALESCE((SELECT owner_user_id FROM companies WHERE id=$5),-1) RETURNING id,full_name,email,role,active,location_id',
   [active,req.body.locationId!==undefined,locationId,targetId,companyId(req)]);
 if(!r.rowCount)return res.status(404).json({error:'Utilisateur introuvable ou compte propriétaire protégé.'});
 await audit(req,'team.update',{userId:targetId,active,locationId});
 res.json(r.rows[0]);
});

// Paramètres avancés : chaque requête est strictement limitée à l'entreprise de la session.
const SETTINGS_TABLES = ['company_settings','products','invoices','invoice_payments','customers','suppliers','purchases','supplier_payments','expenses','stock_movements','cash_sessions','cash_movements','role_permissions','company_locations','company_payment_methods','notification_preferences','app_notifications','quick_sales'];
app.get('/api/settings/locations',requireCompanyAdmin,async(req,res)=>{const r=await pool.query('SELECT id,name,location_type,address,phone,active,created_at FROM company_locations WHERE company_id=$1 ORDER BY name',[companyId(req)]);res.json(r.rows)});
app.post('/api/settings/locations',requireCompanyAdmin,async(req,res)=>{const {name,type='Boutique',address='',phone=''}=req.body||{};if(!String(name||'').trim()||!['Boutique','Agence','Entrepôt','Succursale'].includes(type))return res.status(400).json({error:'Nom et type d’établissement valides obligatoires.'});try{const r=await pool.query('INSERT INTO company_locations(company_id,name,location_type,address,phone) VALUES($1,$2,$3,$4,$5) RETURNING *',[companyId(req),name.trim(),type,address,phone]);await audit(req,'settings.location.create',{id:r.rows[0].id});res.status(201).json(r.rows[0])}catch(e){res.status(e.code==='23505'?409:500).json({error:e.code==='23505'?'Ce nom d’établissement existe déjà.':'Création impossible.'})}});
app.patch('/api/settings/locations/:id',requireCompanyAdmin,async(req,res)=>{const {name,type,address,phone,active}=req.body||{};const r=await pool.query('UPDATE company_locations SET name=COALESCE($1,name),location_type=COALESCE($2,location_type),address=COALESCE($3,address),phone=COALESCE($4,phone),active=COALESCE($5,active) WHERE id=$6 AND company_id=$7 RETURNING *',[name??null,type??null,address??null,phone??null,typeof active==='boolean'?active:null,Number(req.params.id),companyId(req)]);if(!r.rowCount)return res.status(404).json({error:'Établissement introuvable.'});res.json(r.rows[0])});
app.get('/api/settings/payment-methods',requireAuth,async(req,res)=>{const r=await pool.query('SELECT * FROM company_payment_methods WHERE company_id=$1 ORDER BY id',[companyId(req)]);res.json(r.rows)});
app.put('/api/settings/payment-methods',requireCompanyAdmin,async(req,res)=>{const items=req.body?.methods;if(!Array.isArray(items)||items.length>20)return res.status(400).json({error:'Liste de moyens de paiement invalide.'});const allowed=['cash','bank','orange_money','mtn_money','card','other'];const c=await pool.connect();try{await c.query('BEGIN');for(const m of items){if(!allowed.includes(m.code)||!String(m.label||'').trim())throw new Error('Moyen de paiement invalide.');await c.query(`INSERT INTO company_payment_methods(company_id,method_code,label,enabled,instructions) VALUES($1,$2,$3,$4,$5) ON CONFLICT(company_id,method_code) DO UPDATE SET label=EXCLUDED.label,enabled=EXCLUDED.enabled,instructions=EXCLUDED.instructions`,[companyId(req),m.code,m.label.trim(),!!m.enabled,String(m.instructions||'')])}await c.query('COMMIT');await audit(req,'settings.payment_methods.update',{count:items.length});const r=await pool.query('SELECT * FROM company_payment_methods WHERE company_id=$1 ORDER BY id',[companyId(req)]);res.json(r.rows)}catch(e){await c.query('ROLLBACK');res.status(400).json({error:e.message})}finally{c.release()}});
app.get('/api/settings/notifications',requireCompanyAdmin,async(req,res)=>{
 const [p,n]=await Promise.all([
   pool.query('SELECT * FROM notification_preferences WHERE company_id=$1',[companyId(req)]),
   pool.query('SELECT id,category,title,message,read_at,created_at FROM app_notifications WHERE company_id=$1 ORDER BY created_at DESC LIMIT 100',[companyId(req)])
 ]);
 const pref=p.rows[0]||{low_stock:true,sales:true,payments:true,security:true,recipients:''};
 res.json({preferences:pref,notifications:n.rows});
});
app.post('/api/settings/notifications/refresh',requireCompanyAdmin,async(req,res)=>{
 const cid=companyId(req);
 const pref=await pool.query('SELECT low_stock FROM notification_preferences WHERE company_id=$1',[cid]);
 if(pref.rows[0]?.low_stock===false)return res.json({created:0});
 const low=await pool.query('SELECT id,name,stock,min_stock FROM products WHERE company_id=$1 AND deleted_at IS NULL AND stock<=COALESCE(min_stock,5)',[cid]);
 let created=0;
 for(const product of low.rows){
   const title='Stock faible : '+product.name;
   const result=await pool.query(`INSERT INTO app_notifications(company_id,category,title,message)
     SELECT $1,'stock',$2,$3
     WHERE NOT EXISTS(
       SELECT 1 FROM app_notifications
       WHERE company_id=$1 AND title=$2 AND created_at>NOW()-INTERVAL '24 hours'
     ) RETURNING id`,
     [cid,title,`Stock actuel : ${product.stock} ; seuil : ${product.min_stock}.`]);
   created+=result.rowCount;
 }
 res.json({created});
});
app.put('/api/settings/notifications',requireCompanyAdmin,async(req,res)=>{const p=req.body||{};const r=await pool.query(`INSERT INTO notification_preferences(company_id,low_stock,sales,payments,security,recipients) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(company_id) DO UPDATE SET low_stock=EXCLUDED.low_stock,sales=EXCLUDED.sales,payments=EXCLUDED.payments,security=EXCLUDED.security,recipients=EXCLUDED.recipients,updated_at=NOW() RETURNING *`,[companyId(req),!!p.low_stock,!!p.sales,!!p.payments,!!p.security,String(p.recipients||'')]);await audit(req,'settings.notifications.update');res.json(r.rows[0])});
app.post('/api/settings/notifications/:id/read',requireCompanyAdmin,async(req,res)=>{const r=await pool.query('UPDATE app_notifications SET read_at=NOW() WHERE id=$1 AND company_id=$2 RETURNING id',[Number(req.params.id),companyId(req)]);if(!r.rowCount)return res.status(404).json({error:'Notification introuvable.'});res.json({ok:true})});
app.get('/api/security/activity',requireCompanyAdmin,async(req,res)=>{const r=await pool.query('SELECT id,action,details,created_at FROM audit_logs WHERE company_id=$1 ORDER BY created_at DESC LIMIT 150',[companyId(req)]);res.json(r.rows)});
app.post('/api/security/password',requireAuth,async(req,res)=>{const {currentPassword,newPassword}=req.body||{};if(typeof newPassword!=='string'||newPassword.length<10)return res.status(400).json({error:'Le nouveau mot de passe doit contenir au moins 10 caractères.'});const r=await pool.query('SELECT password_hash FROM users WHERE id=$1 AND company_id=$2',[req.session.user.id,companyId(req)]);if(!r.rowCount||!(await bcrypt.compare(String(currentPassword||''),r.rows[0].password_hash)))return res.status(400).json({error:'Mot de passe actuel incorrect.'});const hash=await bcrypt.hash(newPassword,12);await pool.query('UPDATE users SET password_hash=$1 WHERE id=$2 AND company_id=$3',[hash,req.session.user.id,companyId(req)]);await audit(req,'security.password.change');res.json({ok:true,message:'Mot de passe modifié. Déconnectez vos autres appareils depuis la liste des sessions.'})});
app.get('/api/security/sessions',requireAuth,async(req,res)=>{const r=await pool.query(`SELECT sid,expire,(sid=$1) AS current FROM user_sessions WHERE sess->'user'->>'id'=$2 AND expire>NOW() ORDER BY expire DESC`,[req.sessionID,String(req.session.user.id)]);res.json(r.rows.map(x=>({id:x.sid,expires_at:x.expire,current:x.current}))) });
app.delete('/api/security/sessions/:sid',requireAuth,async(req,res)=>{if(req.params.sid===req.sessionID)return res.status(400).json({error:'La session actuelle ne peut pas être supprimée ici.'});const r=await pool.query(`DELETE FROM user_sessions WHERE sid=$1 AND sess->'user'->>'id'=$2 RETURNING sid`,[req.params.sid,String(req.session.user.id)]);if(!r.rowCount)return res.status(404).json({error:'Session introuvable.'});await audit(req,'security.session.revoke');res.json({ok:true})});


function validateImageDataUrl(value,{allowHttps=false,maxBytes=1024*1024}={}){
 const image=String(value??'').trim();
 if(!image)return '';
 if(image.length>Math.ceil(maxBytes*1.4)+128)throw new Error('Image trop volumineuse. Réduisez sa taille avant l’enregistrement.');
 if(allowHttps){try{const u=new URL(image);if(u.protocol==='https:'&&u.hostname&&image.length<=2048)return image;}catch(_){}}
 const match=/^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(image);
 if(!match)throw new Error('Format d’image non autorisé. Utilisez PNG, JPG ou WebP.');
 const bytes=Buffer.from(match[2],'base64');
 if(!bytes.length||bytes.length>maxBytes||bytes.toString('base64').replace(/=+$/,'')!==match[2].replace(/=+$/,''))throw new Error('Image invalide ou trop volumineuse.');
 const mime=match[1];
 const valid=mime==='png'?bytes.length>=8&&bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])):mime==='jpeg'?bytes.length>=3&&bytes[0]===255&&bytes[1]===216&&bytes[2]===255:bytes.length>=12&&bytes.toString('ascii',0,4)==='RIFF'&&bytes.toString('ascii',8,12)==='WEBP';
 if(!valid)throw new Error('Le contenu du fichier ne correspond pas à son format image.');
 return image;
}
app.get('/api/appearance',requireAuth,async(req,res)=>{try{const r=await pool.query('SELECT preferences FROM user_appearance_preferences WHERE user_id=$1',[req.session.user.id]);res.json({preferences:r.rows[0]?.preferences||{theme:'light',fontScale:'1',accent:'blue',fontFamily:'system',density:'comfortable',sidebar:'normal'}})}catch(e){console.error('Appearance preferences:',e);res.status(500).json({error:'Chargement des préférences impossible.'})}});
app.put('/api/appearance',requireAuth,async(req,res)=>{const p=req.body||{};const allowed={theme:['light','dark','system'],fontScale:['0.9','0.95','1','1.1','1.2'],accent:['blue','indigo','teal','green','violet','orange'],fontFamily:['system','arial','georgia','verdana'],density:['comfortable','compact'],sidebar:['normal','compact']};const clean={};for(const [key,values] of Object.entries(allowed)){const value=String(p[key]??'');if(!values.includes(value))return res.status(400).json({error:'Une ou plusieurs préférences sont invalides.'});clean[key]=value;}try{const r=await pool.query('INSERT INTO user_appearance_preferences(user_id,preferences,updated_at) VALUES($1,$2::jsonb,NOW()) ON CONFLICT(user_id) DO UPDATE SET preferences=EXCLUDED.preferences,updated_at=NOW() RETURNING preferences',[req.session.user.id,JSON.stringify(clean)]);res.json({ok:true,preferences:r.rows[0].preferences})}catch(e){console.error('Save appearance preferences:',e);res.status(500).json({error:'Enregistrement des préférences impossible.'})}});
app.get('/api/profile',requireAuth,async(req,res)=>{
  const r=await pool.query('SELECT id,full_name,email,phone,avatar_url,role,created_at FROM users WHERE id=$1 AND company_id=$2',[req.session.user.id,companyId(req)]);
  if(!r.rowCount)return res.status(404).json({error:'Profil introuvable.'});
  res.json(r.rows[0]);
});
app.patch('/api/profile',requireAuth,async(req,res)=>{
  const name=String(req.body?.fullName||'').trim();
  const email=String(req.body?.email||'').trim().toLowerCase();
  const phone=String(req.body?.phone||'').trim();
  const avatarProvided=Object.prototype.hasOwnProperty.call(req.body||{},'avatarUrl');
  let avatarUrl=null;
  try{if(avatarProvided)avatarUrl=validateImageDataUrl(req.body.avatarUrl,{maxBytes:400*1024});}catch(e){return res.status(400).json({error:e.message});}
  if(name.length<2||name.length>120||!/^\S+@\S+\.\S+$/.test(email)||phone.length>40)
    return res.status(400).json({error:'Vérifiez le nom, l’adresse e-mail et le téléphone.'});
  if(email!==normalizeEmail(req.session.user.email))
    return res.status(409).json({error:'La modification de l’adresse e-mail nécessite une vérification dédiée. Cette opération n’est pas encore disponible ; conservez votre adresse actuelle.'});
  try{
    const r=await pool.query('UPDATE users SET full_name=$1,email=$2,phone=$3,avatar_url=CASE WHEN $4::boolean THEN $5 ELSE avatar_url END WHERE id=$6 AND company_id=$7 AND active=TRUE RETURNING id,full_name,email,phone,avatar_url,role,created_at',[name,email,phone,avatarProvided,avatarUrl,req.session.user.id,companyId(req)]);
    if(!r.rowCount)return res.status(404).json({error:'Compte introuvable ou désactivé.'});
    req.session.user.name=r.rows[0].full_name;
    req.session.user.email=r.rows[0].email;
    req.session.user.avatarUrl=r.rows[0].avatar_url||'';
    await audit(req,'profile.update');
    res.json(r.rows[0]);
  }catch(e){res.status(e.code==='23505'?409:500).json({error:e.code==='23505'?'Cette adresse e-mail est déjà utilisée.':'Mise à jour du profil impossible.'})}
});
app.delete('/api/profile',requireAuth,async(req,res)=>{
  const password=String(req.body?.currentPassword||'');
  const confirmEmail=String(req.body?.confirmEmail||'').trim().toLowerCase();
  const client=await pool.connect();
  try{
    await client.query('BEGIN');
    const u=await client.query('SELECT u.id,u.company_id,u.full_name,u.email,u.password_hash,u.role,c.owner_user_id FROM users u JOIN companies c ON c.id=u.company_id WHERE u.id=$1 AND u.company_id=$2 FOR UPDATE OF u,c',[req.session.user.id,companyId(req)]);
    if(!u.rowCount)throw new Error('Compte introuvable.');
    const user=u.rows[0];
    if(Number(user.owner_user_id)===Number(user.id))throw new Error('Le propriétaire doit d’abord transférer la propriété de l’entreprise avant de supprimer son compte.');
    if(confirmEmail!==user.email.toLowerCase()||!(await bcrypt.compare(password,user.password_hash)))throw new Error('Mot de passe ou adresse e-mail de confirmation incorrect.');
    if(user.role==='Administrateur'){
      const others=await client.query("SELECT COUNT(*)::int n FROM users WHERE company_id=$1 AND id<>$2 AND active=TRUE AND role='Administrateur'",[user.company_id,user.id]);
      if(others.rows[0].n===0)throw new Error('Vous êtes le dernier administrateur actif. Transférez d’abord le rôle Administrateur à un autre compte ou supprimez séparément l’entreprise.');
    }
    await client.query("INSERT INTO platform_deletion_log(entity_type,entity_id,company_id,actor_user_id,entity_label,metadata) VALUES('user',$1,$2,$1,$3,$4)",[user.id,user.company_id,user.email,JSON.stringify({reason:'self_service_account_deletion'})]);
    await client.query("DELETE FROM user_sessions WHERE sess->'user'->>'id'=$1",[String(user.id)]);
    await client.query('DELETE FROM users WHERE id=$1 AND company_id=$2',[user.id,user.company_id]);
    await client.query('COMMIT');
    req.session.destroy(()=>{});
    res.json({ok:true,message:'Votre compte personnel a été supprimé.'});
  }catch(e){await client.query('ROLLBACK').catch(()=>{});res.status(400).json({error:e.message||'Suppression du compte impossible.'})}
  finally{client.release()}
});
app.delete('/api/company',requireAuth,async(req,res)=>{
  if(req.session.user.isPlatformAdmin||req.session.user.role!=='Administrateur')
    return res.status(403).json({error:'Seul l’administrateur principal de cet espace peut supprimer l’entreprise.'});
  const password=String(req.body?.currentPassword||'');
  const confirmName=String(req.body?.confirmCompanyName||'').trim();
  if(req.body?.exportConfirmed!==true)return res.status(400).json({error:'Confirmez d’abord avoir exporté et conservé vos données.'});
  const client=await pool.connect();
  try{
    await client.query('BEGIN');
    const u=await client.query('SELECT u.password_hash,c.id company_id,c.name company_name,c.owner_user_id FROM users u JOIN companies c ON c.id=u.company_id WHERE u.id=$1 AND c.id=$2 FOR UPDATE OF u,c',[req.session.user.id,companyId(req)]);
    if(!u.rowCount)throw new Error('Entreprise introuvable.');
    const row=u.rows[0];
    if(Number(row.owner_user_id)!==Number(req.session.user.id))throw new Error('Seul le propriétaire principal peut supprimer cet espace entreprise.');
    if(confirmName!==row.company_name||!(await bcrypt.compare(password,row.password_hash)))throw new Error('Le nom exact de l’entreprise ou le mot de passe est incorrect.');
    await client.query("INSERT INTO platform_deletion_log(entity_type,entity_id,company_id,actor_user_id,entity_label,metadata) VALUES('company',$1,$1,$2,$3,$4)",[row.company_id,req.session.user.id,row.company_name,JSON.stringify({reason:'owner_requested_permanent_deletion',export_confirmed:true})]);
    await client.query("DELETE FROM user_sessions WHERE sess->'user'->>'companyId'=$1",[String(row.company_id)]);
    await client.query('DELETE FROM companies WHERE id=$1',[row.company_id]);
    await client.query('COMMIT');
    req.session.destroy(()=>{});
    res.json({ok:true,message:'L’espace entreprise et ses données ont été supprimés définitivement.'});
  }catch(e){await client.query('ROLLBACK').catch(()=>{});res.status(e.code==='23503'?409:400).json({error:e.code==='23503'?'Suppression bloquée : certaines données sont liées à des éléments qui doivent être traités séparément. Contactez le support ISMAGLOBAL.':(e.message||'Suppression de l’entreprise impossible.')})}
  finally{client.release()}
});

app.post('/api/data/export',requireCompanyAdmin,async(req,res)=>{try{const cid=companyId(req),data={format:'ISMAGLOBAL-JSON-1',exported_at:new Date().toISOString(),company_id:cid,tables:{}};let count=0;for(const table of SETTINGS_TABLES){const r=await pool.query(`SELECT * FROM ${table} WHERE company_id=$1`,[cid]);data.tables[table]=r.rows;count+=r.rowCount}const invoiceLines=await pool.query('SELECT ii.* FROM invoice_items ii JOIN invoices i ON i.id=ii.invoice_id WHERE i.company_id=$1',[cid]);const purchaseLines=await pool.query('SELECT pi.* FROM purchase_items pi JOIN purchases p ON p.id=pi.purchase_id WHERE p.company_id=$1',[cid]);const quickSaleLines=await pool.query('SELECT qi.* FROM quick_sale_items qi JOIN quick_sales qs ON qs.id=qi.sale_id WHERE qs.company_id=$1',[cid]);data.tables.invoice_items=invoiceLines.rows;data.tables.purchase_items=purchaseLines.rows;data.tables.quick_sale_items=quickSaleLines.rows;count+=invoiceLines.rowCount+purchaseLines.rowCount+quickSaleLines.rowCount;const fileName=`ismaglobal-sauvegarde-${cid}-${new Date().toISOString().slice(0,10)}.json`;await pool.query('INSERT INTO backup_history(company_id,created_by,backup_type,file_name,record_count) VALUES($1,$2,$3,$4,$5)',[cid,req.session.user.id,'export_json',fileName,count]);await audit(req,'data.export',{recordCount:count});res.setHeader('Content-Type','application/json; charset=utf-8');res.setHeader('Content-Disposition',`attachment; filename="${fileName}"`);res.send(JSON.stringify(data,null,2))}catch(e){console.error('Export:',e);res.status(500).json({error:'Exportation impossible.'})}});
app.post('/api/data/restore',requireCompanyAdmin,async(req,res)=>{
  const payload=req.body||{},cid=companyId(req);
  if(payload.format!=='ISMAGLOBAL-JSON-1'||Number(payload.company_id)!==Number(cid)||!payload.tables||typeof payload.tables!=='object'||Array.isArray(payload.tables))
    return res.status(400).json({error:'Archive invalide ou appartenant à une autre entreprise.'});
  const order=['company_settings','company_locations','company_payment_methods','products','customers','suppliers','cash_sessions','invoices','purchases','quick_sales','invoice_items','purchase_items','quick_sale_items','invoice_payments','supplier_payments','expenses','stock_movements','cash_movements','role_permissions','notification_preferences','app_notifications'];
  const child={
    invoice_items:{invoice_id:'invoices',product_id:'products'},
    purchase_items:{purchase_id:'purchases',product_id:'products'},
    quick_sale_items:{sale_id:'quick_sales',product_id:'products'},
    invoice_payments:{invoice_id:'invoices',cash_session_id:'cash_sessions',created_by:'users'},
    supplier_payments:{supplier_id:'suppliers',purchase_id:'purchases',created_by:'users'},
    stock_movements:{product_id:'products',created_by:'users'},
    cash_movements:{cash_session_id:'cash_sessions',created_by:'users'},
    purchases:{supplier_id:'suppliers',created_by:'users'},
    quick_sales:{cash_session_id:'cash_sessions',created_by:'users'},
    invoices:{created_by:'users'},
    expenses:{created_by:'users'},
    cash_sessions:{opened_by:'users'},
    role_permissions:{updated_by:'users'},
    company_locations:{created_by:'users'}
  };
  const allowed=new Set([...SETTINGS_TABLES,'invoice_items','purchase_items','quick_sale_items']);
  const supplied=Object.keys(payload.tables);
  if(supplied.some(t=>!allowed.has(t)))return res.status(400).json({error:'L’archive contient une rubrique non autorisée.'});
  const client=await pool.connect();let restored=0;
  try{
    await client.query('BEGIN');
    const columnCache=new Map();
    for(const table of order){
      if(!Object.prototype.hasOwnProperty.call(payload.tables,table))continue;
      const rows=payload.tables[table];
      if(!Array.isArray(rows)||rows.length>50000)throw new Error('Archive trop volumineuse ou structure incorrecte.');
      if(!columnCache.has(table)){
        const cols=await client.query('SELECT column_name FROM information_schema.columns WHERE table_schema=current_schema() AND table_name=$1',[table]);
        columnCache.set(table,new Set(cols.rows.map(x=>x.column_name)));
      }
      const validColumns=columnCache.get(table);
      for(const row of rows){
        if(!row||typeof row!=='object'||Array.isArray(row))throw new Error('Ligne d’archive invalide.');
        let cols=Object.keys(row);
        if(!cols.length)continue;
        if(cols.some(k=>!validColumns.has(k)))throw new Error('L’archive contient un champ inconnu ou interdit.');
        if(child[table]){
          if(row.company_id!==undefined&&Number(row.company_id)!==Number(cid))
            throw new Error('L’archive contient des lignes liées à une autre entreprise.');
          // Les anciennes archives ne contenaient pas toujours company_id sur les lignes enfants.
          // L'ajouter aussi à la liste SQL évite une insertion sans la colonne obligatoire.
          row.company_id=cid;
          cols=Object.keys(row);
          for(const [field,parent] of Object.entries(child[table])){
            const value=row[field];
            if(value===undefined||value===null)continue;
            const check=parent==='users'
              ? await client.query('SELECT 1 FROM users WHERE id=$1 AND company_id=$2',[value,cid])
              : await client.query(`SELECT 1 FROM ${parent} WHERE id=$1 AND company_id=$2`,[value,cid]);
            if(!check.rowCount)throw new Error('L’archive référence un élément appartenant à une autre entreprise ou inexistant.');
          }
        }
        if(validColumns.has('company_id')&&Number(row.company_id)!==Number(cid))
          throw new Error('L’archive contient des données d’une autre entreprise.');
        const values=cols.map(k=>row[k]);
        const placeholders=cols.map((_,i)=>`$${i+1}`).join(',');
        const colSql=cols.map(k=>'"'+k+'"').join(',');
        let conflict='ON CONFLICT DO NOTHING';
        if(['company_settings','notification_preferences'].includes(table)){
          const updates=cols.filter(k=>k!=='company_id');
          if(updates.length)conflict='ON CONFLICT(company_id) DO UPDATE SET '+updates.map(k=>'"'+k+'"=EXCLUDED."'+k+'"').join(',');
        }
        const result=await client.query(`INSERT INTO ${table} (${colSql}) VALUES (${placeholders}) ${conflict}`,values);
        restored+=result.rowCount;
      }
    }
    for(const [table,seqcol] of [['products','id'],['invoices','id'],['invoice_items','id'],['purchase_items','id'],['quick_sales','id'],['quick_sale_items','id'],['customers','id'],['suppliers','id'],['purchases','id'],['expenses','id'],['company_locations','id'],['company_payment_methods','id'],['app_notifications','id'],['cash_sessions','id'],['cash_movements','id'],['invoice_payments','id'],['supplier_payments','id'],['stock_movements','id'],['role_permissions','id']]){
      await client.query(`SELECT setval(pg_get_serial_sequence($1,$2),GREATEST(COALESCE((SELECT MAX(${seqcol}) FROM ${table}),1),1),true)`,[table,seqcol]).catch(()=>{});
    }
    // L'historique et la trace d'audit font partie de la même transaction que la restauration.
    await client.query('INSERT INTO backup_history(company_id,created_by,backup_type,file_name,record_count) VALUES($1,$2,$3,$4,$5)',[cid,req.session.user.id,'restore_json','restauration-importee.json',restored]);
    await client.query('INSERT INTO audit_logs(company_id,user_id,action,details) VALUES($1,$2,$3,$4)',[cid,req.session.user.id,'data.restore',JSON.stringify({restored})]);
    await client.query('COMMIT');
    res.json({ok:true,restored,message:`Restauration fusionnée terminée : ${restored} enregistrement(s) ajouté(s). Les enregistrements existants n’ont pas été supprimés ni écrasés, sauf les paramètres généraux.`});
  }catch(e){
    await client.query('ROLLBACK').catch(()=>{});
    res.status(400).json({error:e.message||'Restauration impossible.'});
  }finally{client.release();}
});
app.get('/api/data/backups',requireCompanyAdmin,async(req,res)=>{const r=await pool.query('SELECT id,backup_type,file_name,record_count,created_at FROM backup_history WHERE company_id=$1 ORDER BY created_at DESC LIMIT 100',[companyId(req)]);res.json(r.rows)});
app.get('/api/data/summary',requireCompanyAdmin,async(req,res)=>{const counts={};for(const t of SETTINGS_TABLES){const r=await pool.query(`SELECT COUNT(*)::int n FROM ${t} WHERE company_id=$1`,[companyId(req)]);counts[t]=r.rows[0].n}const a=await pool.query('SELECT COUNT(*)::int n FROM invoice_items ii JOIN invoices i ON i.id=ii.invoice_id WHERE i.company_id=$1',[companyId(req)]);const b=await pool.query('SELECT COUNT(*)::int n FROM purchase_items pi JOIN purchases p ON p.id=pi.purchase_id WHERE p.company_id=$1',[companyId(req)]);const q=await pool.query('SELECT COUNT(*)::int n FROM quick_sale_items qi JOIN quick_sales qs ON qs.id=qi.sale_id WHERE qs.company_id=$1',[companyId(req)]);counts.invoice_items=a.rows[0].n;counts.purchase_items=b.rows[0].n;counts.quick_sale_items=q.rows[0].n;res.json(counts)});
app.get('/api/settings/full',requireCompanyAdmin,async(req,res)=>{const cid=companyId(req);const [company,methods,locations,prefs,sub]=await Promise.all([pool.query(`SELECT c.name,c.email,c.phone,c.address,COALESCE(cs.legal_name,c.name) legal_name,COALESCE(cs.currency,'GNF') currency,COALESCE(cs.invoice_prefix,'GES') invoice_prefix,COALESCE(cs.logo_url,'') logo_url,COALESCE(cs.document_footer,'Merci pour votre confiance.') document_footer,COALESCE(cs.show_platform_branding,TRUE) show_platform_branding,COALESCE(cs.language,'fr') language,COALESCE(cs.timezone,'Africa/Conakry') timezone,COALESCE(cs.tax_rate,0) tax_rate,COALESCE(cs.tax_enabled,FALSE) tax_enabled,COALESCE(cs.require_customer_on_invoice,FALSE) require_customer_on_invoice,COALESCE(cs.require_supplier_on_purchase,FALSE) require_supplier_on_purchase,COALESCE(cs.default_invoice_payment_method,'Espèces') default_invoice_payment_method,COALESCE(cs.default_min_stock,5) default_min_stock FROM companies c LEFT JOIN company_settings cs ON cs.company_id=c.id WHERE c.id=$1`,[cid]),pool.query('SELECT * FROM company_payment_methods WHERE company_id=$1 ORDER BY id',[cid]),pool.query('SELECT * FROM company_locations WHERE company_id=$1 ORDER BY name',[cid]),pool.query('SELECT * FROM notification_preferences WHERE company_id=$1',[cid]),pool.query('SELECT plan,subscription_status,billing_cycle,trial_ends_at,current_period_end,subscription_price_gnf FROM companies WHERE id=$1',[cid])]);res.json({company:company.rows[0],methods:methods.rows,locations:locations.rows,notifications:prefs.rows[0]||null,subscription:sub.rows[0]})});

app.get('/api/reports',requirePermission('reports.view'),async(req,res)=>{const range=req.query.range==='year'?"date_trunc('year',NOW())":req.query.range==='month'?"date_trunc('month',NOW())":"date_trunc('day',NOW())";const cid=companyId(req);const [sales,expenses,purchases,receivables,stock,margin]=await Promise.all([pool.query(`SELECT COUNT(*)::int count,COALESCE(SUM(total),0) revenue,COALESCE(SUM(paid),0) collected,COALESCE(SUM(total-paid),0) receivables FROM (SELECT total,paid,created_at FROM invoices WHERE company_id=$1 UNION ALL SELECT total,paid,created_at FROM quick_sales WHERE company_id=$1) s WHERE created_at>=${range}`,[cid]),pool.query(`SELECT COALESCE(SUM(amount),0) total FROM expenses WHERE company_id=$1 AND created_at>=${range}`,[cid]),pool.query(`SELECT COALESCE(SUM(total),0) total FROM purchases WHERE company_id=$1 AND created_at>=${range}`,[cid]),pool.query(`SELECT COALESCE(SUM(total-paid),0) total FROM invoices WHERE company_id=$1`,[cid]),pool.query(`SELECT COUNT(*)::int count,COALESCE(SUM(stock*purchase_price),0) valuation FROM products WHERE company_id=$1`,[cid]),pool.query(`SELECT COALESCE(SUM(margin),0) gross_margin FROM (SELECT ii.line_total-(ii.quantity*ii.purchase_price) margin,i.created_at FROM invoice_items ii JOIN invoices i ON i.id=ii.invoice_id WHERE i.company_id=$1 UNION ALL SELECT qi.line_total-(qi.quantity*qi.purchase_price),qs.created_at FROM quick_sale_items qi JOIN quick_sales qs ON qs.id=qi.sale_id WHERE qs.company_id=$1) m WHERE created_at>=${range}`,[cid])]);res.json({sales:sales.rows[0],expenses:expenses.rows[0].total,purchases:purchases.rows[0].total,allReceivables:receivables.rows[0].total,stock:stock.rows[0],grossMargin:margin.rows[0].gross_margin})});
app.get('/api/settings',requireAuth,async(req,res)=>{const r=await pool.query(`SELECT c.name,c.email,c.phone,c.address,COALESCE(cs.legal_name,c.name) legal_name,COALESCE(cs.currency,'GNF') currency,COALESCE(cs.invoice_prefix,'GES') invoice_prefix,COALESCE(cs.logo_url,'') logo_url,COALESCE(cs.document_footer,'Merci pour votre confiance.') document_footer,COALESCE(cs.show_platform_branding,TRUE) show_platform_branding,COALESCE(cs.language,'fr') language,COALESCE(cs.timezone,'Africa/Conakry') timezone,COALESCE(cs.default_invoice_payment_method,'Espèces') default_invoice_payment_method,COALESCE(cs.default_min_stock,5) default_min_stock FROM companies c LEFT JOIN company_settings cs ON cs.company_id=c.id WHERE c.id=$1`,[companyId(req)]);res.json(r.rows[0])});
app.put('/api/settings',requireCompanyAdmin,async(req,res)=>{const {legalName,phone,email,address,currency='GNF',invoicePrefix='GES',logoUrl='',documentFooter='Merci pour votre confiance.',showPlatformBranding=true,language='fr',timezone='Africa/Conakry',taxRate=0,taxEnabled=false,requireCustomerOnInvoice=false,requireSupplierOnPurchase=false,defaultInvoicePaymentMethod='Espèces',defaultMinStock=5}=req.body||{};const paymentMethods=['Espèces','Orange Money','MTN Mobile Money','Visa','Mastercard','Virement','Autre'];if(!String(legalName||'').trim()||!String(currency||'').trim()||!/^[-A-Za-z0-9_]{1,12}$/.test(String(invoicePrefix||''))||!Number.isFinite(Number(taxRate))||Number(taxRate)<0||Number(taxRate)>100||!paymentMethods.includes(defaultInvoicePaymentMethod)||!Number.isFinite(Number(defaultMinStock))||Number(defaultMinStock)<0||Number(defaultMinStock)>1000000)return res.status(400).json({error:'Vérifiez le nom, la devise, le préfixe et le taux de taxe.'});let safeLogoUrl;try{safeLogoUrl=validateImageDataUrl(logoUrl,{allowHttps:true,maxBytes:1024*1024});}catch(e){return res.status(400).json({error:e.message})}try{await pool.query(`UPDATE companies SET name=$1,phone=$2,email=COALESCE(NULLIF($3,''),email),address=$4 WHERE id=$5`,[legalName.trim(),phone||'',email||'',address||'',companyId(req)]);const r=await pool.query(`INSERT INTO company_settings(company_id,legal_name,phone,email,address,currency,invoice_prefix,logo_url,document_footer,show_platform_branding,language,timezone,tax_rate,tax_enabled,require_customer_on_invoice,require_supplier_on_purchase,default_invoice_payment_method,default_min_stock) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18) ON CONFLICT(company_id) DO UPDATE SET legal_name=EXCLUDED.legal_name,phone=EXCLUDED.phone,email=EXCLUDED.email,address=EXCLUDED.address,currency=EXCLUDED.currency,invoice_prefix=EXCLUDED.invoice_prefix,logo_url=EXCLUDED.logo_url,document_footer=EXCLUDED.document_footer,show_platform_branding=EXCLUDED.show_platform_branding,language=EXCLUDED.language,timezone=EXCLUDED.timezone,tax_rate=EXCLUDED.tax_rate,tax_enabled=EXCLUDED.tax_enabled,require_customer_on_invoice=EXCLUDED.require_customer_on_invoice,require_supplier_on_purchase=EXCLUDED.require_supplier_on_purchase,default_invoice_payment_method=EXCLUDED.default_invoice_payment_method,default_min_stock=EXCLUDED.default_min_stock,updated_at=NOW() RETURNING *`,[companyId(req),legalName.trim(),phone||'',email||'',address||'',currency,invoicePrefix,safeLogoUrl,documentFooter,!!showPlatformBranding,language,timezone,Number(taxRate),!!taxEnabled,!!requireCustomerOnInvoice,!!requireSupplierOnPurchase,defaultInvoicePaymentMethod,Number(defaultMinStock)]);await audit(req,'settings.company.update');res.json(r.rows[0])}catch(e){res.status(e.code==='23505'?409:500).json({error:e.code==='23505'?'Cet e-mail est déjà utilisé par une autre entreprise.':'Enregistrement des paramètres impossible.'})}});
app.post('/api/platform/companies',requirePlatformAdmin,async(req,res)=>{const {company,name,email,password,phone,address}=req.body||{};if(!company||!name||!email||String(password||'').length<8)return res.status(400).json({error:'Entreprise, responsable, e-mail et mot de passe (8 caractères minimum) obligatoires.'});const c=await pool.connect();try{await c.query('BEGIN');const co=await c.query(`INSERT INTO companies(name,owner_name,email,phone,address,plan,subscription_status,billing_cycle,trial_ends_at,subscription_started_at) VALUES($1,$2,$3,$4,$5,'pro','trialing','monthly',NOW()+INTERVAL '21 days',NOW()) RETURNING id`,[company,name,email.trim().toLowerCase(),phone||'',address||'']);const hash=await bcrypt.hash(password,12);const owner=await c.query(`INSERT INTO users(company_id,full_name,email,password_hash,role,email_verified_at) VALUES($1,$2,$3,$4,'Administrateur',NOW()) RETURNING id`,[co.rows[0].id,name,email.trim().toLowerCase(),hash]);await c.query('UPDATE companies SET owner_user_id=$1 WHERE id=$2',[owner.rows[0].id,co.rows[0].id]);await c.query('COMMIT');res.status(201).json({ok:true,companyId:co.rows[0].id})}catch(e){await c.query('ROLLBACK');res.status(e.code==='23505'?409:500).json({error:e.code==='23505'?'E-mail déjà utilisé.':'Création impossible.'})}finally{c.release()}});



// ESPACE PHARMACIE : catalogue relié aux produits et gestion des lots FEFO.
const pharmacySector = requireSector('pharmacie');
app.get('/api/pharmacy/summary',requirePermission("products.view"),pharmacySector,async(req,res)=>{
 const cid=companyId(req);
 const [products,batches,expiry]=await Promise.all([
  pool.query("SELECT COUNT(*)::int total,COUNT(*) FILTER(WHERE d.status='active')::int active FROM pharmacy_product_details d WHERE d.company_id=$1",[cid]),
  pool.query("SELECT COALESCE(SUM(quantity_remaining),0)::int units FROM pharmacy_batches WHERE company_id=$1 AND expiry_date>=CURRENT_DATE",[cid]),
  pool.query("SELECT COUNT(*)::int total FROM pharmacy_batches WHERE company_id=$1 AND expiry_date BETWEEN CURRENT_DATE AND CURRENT_DATE+INTERVAL '90 days' AND quantity_remaining>0",[cid])
 ]);
 res.json({products:products.rows[0],stockUnits:batches.rows[0].units,expiringLots:expiry.rows[0].total});
});
app.get('/api/pharmacy/products',requirePermission("products.view"),pharmacySector,async(req,res)=>{
 const r=await pool.query("SELECT p.id,p.name,p.sku,p.purchase_price,p.suggested_price AS sale_price,d.active_ingredient,d.dosage,d.form,d.category,d.barcode,d.min_stock,d.prescription_required,d.status,COALESCE(SUM(b.quantity_remaining) FILTER(WHERE b.expiry_date>=CURRENT_DATE),0)::int stock FROM products p JOIN pharmacy_product_details d ON d.product_id=p.id AND d.company_id=p.company_id LEFT JOIN pharmacy_batches b ON b.product_id=p.id AND b.company_id=p.company_id WHERE p.company_id=$1 GROUP BY p.id,d.id ORDER BY p.name",[companyId(req)]);
 res.json(r.rows);
});
app.post('/api/pharmacy/products',requirePermission("products.manage"),pharmacySector,async(req,res)=>{
 const b=req.body||{},sku=String(b.sku||'').trim(),name=String(b.name||'').trim(),sale=Number(b.salePrice||0),purchase=Number(b.purchasePrice||0),min=Number(b.minStock||0);
 if(!sku||!name||sku.length>80||name.length>180||![sale,purchase,min].every(Number.isFinite)||sale<0||purchase<0||!Number.isInteger(min)||min<0)return res.status(400).json({error:"Référence, nom et prix/stock valides obligatoires."});
 const client=await pool.connect();
 try{
  await client.query('BEGIN');
  const p=await client.query("INSERT INTO products(company_id,name,sku,purchase_price,suggested_price,stock) VALUES($1,$2,$3,$4,$5,0) RETURNING id",[companyId(req),name,sku,purchase,sale]);
  await client.query("INSERT INTO pharmacy_product_details(company_id,product_id,active_ingredient,dosage,form,category,barcode,min_stock,prescription_required) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)",[companyId(req),p.rows[0].id,String(b.activeIngredient||''),String(b.dosage||''),String(b.form||''),String(b.category||''),String(b.barcode||''),min,!!b.prescriptionRequired]);
  await client.query('COMMIT');res.status(201).json({id:p.rows[0].id});
 }catch(e){await client.query('ROLLBACK');res.status(e.code==='23505'?409:500).json({error:e.code==='23505'?"Cette référence existe déjà.":"Enregistrement du médicament impossible."});}
 finally{client.release();}
});
app.get('/api/pharmacy/batches',requirePermission("products.view"),pharmacySector,async(req,res)=>{
 const r=await pool.query("SELECT b.id,b.batch_number,b.expiry_date,b.quantity_remaining AS quantity,CASE WHEN b.expiry_date<CURRENT_DATE THEN 'expired' WHEN b.quantity_remaining=0 THEN 'empty' ELSE 'available' END AS status,p.name AS product_name,p.sku FROM pharmacy_batches b JOIN products p ON p.id=b.product_id AND p.company_id=b.company_id WHERE b.company_id=$1 ORDER BY b.expiry_date,b.id",[companyId(req)]);
 res.json(r.rows);
});
app.post('/api/pharmacy/batches',requirePermission("products.manage"),pharmacySector,async(req,res)=>{
 const b=req.body||{},productId=Number(b.productId),batch=String(b.batchNumber||'').trim(),expiry=String(b.expiryDate||''),quantity=Number(b.quantity);
 if(!Number.isSafeInteger(productId)||productId<1||!batch||batch.length>100||!/^\d{4}-\d{2}-\d{2}$/.test(expiry)||!Number.isInteger(quantity)||quantity<1||quantity>100000000)return res.status(400).json({error:"Médicament, numéro de lot, date de péremption et quantité valides obligatoires."});
 const client=await pool.connect();
 try{
  await client.query('BEGIN');
  const product=await client.query("SELECT id,purchase_price,suggested_price FROM products p JOIN pharmacy_product_details d ON d.product_id=p.id AND d.company_id=p.company_id WHERE p.id=$1 AND p.company_id=$2",[productId,companyId(req)]);
  if(!product.rowCount)throw new Error("Le médicament n’appartient pas à cette pharmacie.");
  const ins=await client.query("INSERT INTO pharmacy_batches(company_id,product_id,batch_number,expiry_date,quantity_received,quantity_remaining,purchase_price,sale_price) VALUES($1,$2,$3,$4,$5,$5,$6,$7) RETURNING id",[companyId(req),productId,batch,expiry,quantity,product.rows[0].purchase_price,product.rows[0].suggested_price]);
  await client.query("INSERT INTO pharmacy_batch_movements(company_id,batch_id,movement_type,quantity,note,created_by) VALUES($1,$2,'receipt',$3,'Réception initiale',$4)",[companyId(req),ins.rows[0].id,quantity,req.session.user.id]);
  await client.query('COMMIT');res.status(201).json({id:ins.rows[0].id});
 }catch(e){await client.query('ROLLBACK');res.status(e.code==='23505'?409:400).json({error:e.code==='23505'?"Ce numéro de lot existe déjà.":e.message||"Enregistrement du lot impossible."});}
 finally{client.release();}
});




app.get('/api/pharmacy/suppliers',requirePermission("products.view"),pharmacySector,async(req,res)=>{
 const r=await pool.query("SELECT id,name,phone,email,address FROM suppliers WHERE company_id=$1 ORDER BY name",[companyId(req)]);res.json(r.rows);
});
app.post('/api/pharmacy/suppliers',requirePermission("products.manage"),pharmacySector,async(req,res)=>{
 const b=req.body||{},name=String(b.name||'').trim();
 if(!name||name.length>180)return res.status(400).json({error:"Le nom du fournisseur est obligatoire."});
 const r=await pool.query("INSERT INTO suppliers(company_id,name,phone,email,address) VALUES($1,$2,$3,$4,$5) RETURNING id,name,phone,email,address",[companyId(req),name,String(b.phone||'').trim(),String(b.email||'').trim(),String(b.address||'').trim()]);
 res.status(201).json(r.rows[0]);
});
app.get('/api/pharmacy/orders',requirePermission("products.view"),pharmacySector,async(req,res)=>{
 const r=await pool.query(`SELECT pu.id,pu.reference,pu.total,pu.paid,pu.created_at,s.name AS supplier_name,
  COALESCE(jsonb_agg(jsonb_build_object('product',pi.product_name,'quantity',pi.quantity,'unit_cost',pi.unit_cost,'line_total',pi.line_total)) FILTER(WHERE pi.id IS NOT NULL),'[]'::jsonb) AS items
  FROM purchases pu LEFT JOIN suppliers s ON s.id=pu.supplier_id AND s.company_id=pu.company_id
  LEFT JOIN purchase_items pi ON pi.purchase_id=pu.id AND pi.company_id=pu.company_id
  WHERE pu.company_id=$1 AND EXISTS(SELECT 1 FROM purchase_items x JOIN pharmacy_product_details d ON d.product_id=x.product_id AND d.company_id=x.company_id WHERE x.purchase_id=pu.id AND x.company_id=pu.company_id)
  GROUP BY pu.id,s.name ORDER BY pu.created_at DESC LIMIT 500`,[companyId(req)]);
 res.json(r.rows);
});
app.post('/api/pharmacy/orders',requirePermission("products.manage"),pharmacySector,async(req,res)=>{
 const b=req.body||{},supplierId=Number(b.supplierId),reference=String(b.reference||'').trim(),paid=Number(b.paid||0),items=Array.isArray(b.items)?b.items:[];
 if(!Number.isSafeInteger(supplierId)||supplierId<1||!items.length||items.length>50||!Number.isFinite(paid)||paid<0)return res.status(400).json({error:"Fournisseur, articles et paiement valides obligatoires."});
 const lines=items.map(x=>({productId:Number(x.productId),quantity:Number(x.quantity),unitCost:Number(x.unitCost),batchNumber:String(x.batchNumber||'').trim(),expiryDate:String(x.expiryDate||'')})).filter(x=>Number.isSafeInteger(x.productId)&&x.productId>0&&Number.isFinite(x.quantity)&&x.quantity>0&&x.quantity<=1000000&&Number.isFinite(x.unitCost)&&x.unitCost>=0&&x.batchNumber&&/^\d{4}-\d{2}-\d{2}$/.test(x.expiryDate));
 if(lines.length!==items.length)return res.status(400).json({error:"Vérifiez chaque produit, quantité, coût, numéro de lot et date de péremption."});
 const client=await pool.connect();
 try{
  await client.query('BEGIN');
  const supplier=await client.query("SELECT id,name FROM suppliers WHERE id=$1 AND company_id=$2",[supplierId,companyId(req)]);
  if(!supplier.rowCount)throw new Error("Ce fournisseur n’appartient pas à cette pharmacie.");
  const products=[];
  for(const line of lines){const p=await client.query("SELECT p.id,p.name,p.suggested_price FROM products p JOIN pharmacy_product_details d ON d.product_id=p.id AND d.company_id=p.company_id WHERE p.id=$1 AND p.company_id=$2 FOR UPDATE OF p",[line.productId,companyId(req)]);if(!p.rowCount)throw new Error("Un produit ne fait pas partie du catalogue de cette pharmacie.");products.push(p.rows[0]);}
  const total=lines.reduce((sum,x)=>sum+x.quantity*x.unitCost,0);
  if(paid>total)throw new Error("Le montant payé dépasse le montant de la commande.");
  const purchase=await client.query("INSERT INTO purchases(company_id,supplier_id,reference,total,paid,note,created_by) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id,reference,total,paid,created_at",[companyId(req),supplierId,reference||null,total,paid,String(b.note||''),req.session.user.id]);
  for(let i=0;i<lines.length;i++){
   const line=lines[i],product=products[i];
   await client.query("INSERT INTO purchase_items(company_id,purchase_id,product_id,product_name,quantity,unit_cost,line_total) VALUES($1,$2,$3,$4,$5,$6,$7)",[companyId(req),purchase.rows[0].id,line.productId,product.name,line.quantity,line.unitCost,line.quantity*line.unitCost]);
   const batch=await client.query("INSERT INTO pharmacy_batches(company_id,product_id,batch_number,expiry_date,quantity_received,quantity_remaining,purchase_price,sale_price,supplier_name) VALUES($1,$2,$3,$4,$5,$5,$6,$7,$8) RETURNING id",[companyId(req),line.productId,line.batchNumber,line.expiryDate,line.quantity,line.unitCost,product.suggested_price,supplier.rows[0].name]);
   await client.query("INSERT INTO pharmacy_batch_movements(company_id,batch_id,movement_type,quantity,note,created_by) VALUES($1,$2,'receipt',$3,$4,$5)",[companyId(req),batch.rows[0].id,line.quantity,'Réception '+(reference||purchase.rows[0].id),req.session.user.id]);
   await client.query("UPDATE products SET stock=(SELECT COALESCE(SUM(quantity_remaining),0) FROM pharmacy_batches WHERE company_id=$1 AND product_id=$2) WHERE id=$2 AND company_id=$1",[companyId(req),line.productId]);
  }
  await client.query('COMMIT');res.status(201).json(purchase.rows[0]);
 }catch(e){await client.query('ROLLBACK');res.status(400).json({error:e.code==='23505'?"Ce numéro de lot existe déjà pour ce produit.":e.message||"Réception impossible."});}
 finally{client.release();}
});

app.get('/api/pharmacy/cash',requirePermission("products.view"),pharmacySector,async(req,res)=>{
 const cid=companyId(req);
 const [sales,expenses]=await Promise.all([
  pool.query("SELECT COALESCE(SUM(total),0)::numeric(14,2) sales_total,COALESCE(SUM(paid),0)::numeric(14,2) collected,COALESCE(SUM(total-paid),0)::numeric(14,2) receivables FROM pharmacy_sales WHERE company_id=$1 AND created_at::date=CURRENT_DATE",[cid]),
  pool.query("SELECT COALESCE(SUM(amount),0)::numeric(14,2) total FROM expenses WHERE company_id=$1 AND created_at::date=CURRENT_DATE",[cid])
 ]);
 res.json({sales:sales.rows[0],expenses:expenses.rows[0].total,net: Number(sales.rows[0].collected)-Number(expenses.rows[0].total)});
});
app.get('/api/pharmacy/cash/expenses',requirePermission("products.view"),pharmacySector,async(req,res)=>{
 const r=await pool.query("SELECT id,label,amount,category,note,created_at FROM expenses WHERE company_id=$1 ORDER BY created_at DESC LIMIT 300",[companyId(req)]);res.json(r.rows);
});
app.post('/api/pharmacy/cash/expenses',requirePermission("products.manage"),pharmacySector,async(req,res)=>{
 const b=req.body||{},label=String(b.label||'').trim(),amount=Number(b.amount),category=String(b.category||'').trim(),note=String(b.note||'').trim();
 if(!label||label.length>180||!Number.isFinite(amount)||amount<=0||amount>1000000000000)return res.status(400).json({error:"Libellé et montant de dépense valides obligatoires."});
 const r=await pool.query("INSERT INTO expenses(company_id,label,amount,category,note,created_by) VALUES($1,$2,$3,$4,$5,$6) RETURNING id,label,amount,category,note,created_at",[companyId(req),label,amount,category||null,note||null,req.session.user.id]);
 res.status(201).json(r.rows[0]);
});

app.get('/api/pharmacy/reports',requirePermission("reports.view"),pharmacySector,async(req,res)=>{
 const cid=companyId(req);
 const [sales,stock,expiry,receivables]=await Promise.all([
  pool.query("SELECT COUNT(*)::int count,COALESCE(SUM(total),0)::numeric(14,2) total,COALESCE(SUM(paid),0)::numeric(14,2) collected FROM pharmacy_sales WHERE company_id=$1 AND created_at>=date_trunc('month',NOW())",[cid]),
  pool.query("SELECT COUNT(*)::int products,COALESCE(SUM(b.quantity_remaining*b.purchase_price),0)::numeric(14,2) valuation FROM pharmacy_batches b WHERE b.company_id=$1 AND b.expiry_date>=CURRENT_DATE",[cid]),
  pool.query("SELECT COUNT(*)::int lots,COALESCE(SUM(quantity_remaining),0)::numeric(14,3) units FROM pharmacy_batches WHERE company_id=$1 AND expiry_date BETWEEN CURRENT_DATE AND CURRENT_DATE+INTERVAL '90 days' AND quantity_remaining>0",[cid]),
  pool.query("SELECT COALESCE(SUM(total-paid),0)::numeric(14,2) total FROM pharmacy_sales WHERE company_id=$1",[cid])
 ]);
 res.json({sales:sales.rows[0],stock:stock.rows[0],expiring:expiry.rows[0],receivables:receivables.rows[0].total});
});

app.get('/api/pharmacy/sales',requirePermission("products.view"),pharmacySector,async(req,res)=>{
 const r=await pool.query(`SELECT s.id,s.receipt_no,s.customer_name,s.prescription_reference,s.total,s.paid,s.payment_method,s.created_at,
  COALESCE(jsonb_agg(jsonb_build_object('product',i.product_name,'quantity',i.quantity,'unit_price',i.unit_price,'line_total',i.line_total)) FILTER(WHERE i.id IS NOT NULL),'[]'::jsonb) AS items
  FROM pharmacy_sales s LEFT JOIN pharmacy_sale_items i ON i.sale_id=s.id AND i.company_id=s.company_id
  WHERE s.company_id=$1 GROUP BY s.id ORDER BY s.created_at DESC LIMIT 500`,[companyId(req)]);
 res.json(r.rows);
});
app.post('/api/pharmacy/sales',requirePermission("products.manage"),pharmacySector,async(req,res)=>{
 const b=req.body||{},items=Array.isArray(b.items)?b.items:[],customer=String(b.customerName||'').trim(),prescription=String(b.prescriptionReference||'').trim(),method=String(b.paymentMethod||'Espèces');
 const methods=['Espèces','Orange Money','MTN Mobile Money','Virement','Carte bancaire','Autre'];
 if(!items.length||items.length>50||!methods.includes(method)||customer.length>180||prescription.length>120)return res.status(400).json({error:"Vérifiez les articles, le client et le mode de paiement."});
 const normalized=[];
 for(const item of items){const productId=Number(item.productId),quantity=Number(item.quantity);if(!Number.isSafeInteger(productId)||productId<1||!Number.isFinite(quantity)||quantity<=0||quantity>100000)return res.status(400).json({error:"Un médicament ou une quantité est invalide."});if(normalized.some(x=>x.productId===productId))return res.status(400).json({error:"Ne répétez pas le même produit dans plusieurs lignes."});normalized.push({productId,quantity});}
 const client=await pool.connect();
 try{
  await client.query('BEGIN');
  const allocations=[];let total=0;
  for(const item of normalized){
   const p=await client.query(`SELECT p.id,p.name,p.suggested_price,d.prescription_required,d.status
    FROM products p JOIN pharmacy_product_details d ON d.product_id=p.id AND d.company_id=p.company_id
    WHERE p.id=$1 AND p.company_id=$2 FOR UPDATE OF p,d`,[item.productId,companyId(req)]);
   if(!p.rowCount||p.rows[0].status!=='active')throw new Error("Un médicament est absent, inactif ou rappelé.");
   if(p.rows[0].prescription_required&&!prescription)throw new Error("Une référence d’ordonnance est obligatoire pour cet article.");
   let remaining=item.quantity;
   const batches=await client.query(`SELECT id,batch_number,expiry_date,quantity_remaining,purchase_price
    FROM pharmacy_batches WHERE company_id=$1 AND product_id=$2 AND expiry_date>=CURRENT_DATE AND quantity_remaining>0
    ORDER BY expiry_date ASC,id ASC FOR UPDATE`,[companyId(req),item.productId]);
   for(const batch of batches.rows){
    if(remaining<=0)break;
    const take=Math.min(remaining,Number(batch.quantity_remaining));
    if(take>0){allocations.push({productId:item.productId,productName:p.rows[0].name,batchId:batch.id,batchNumber:batch.batch_number,quantity:take,unitPrice:Number(p.rows[0].suggested_price),purchasePrice:Number(batch.purchase_price)});remaining-=take;}
   }
   if(remaining>0)throw new Error("Stock valide insuffisant pour : "+p.rows[0].name+". Les lots expirés sont exclus.");
  }
  total=allocations.reduce((sum,x)=>sum+x.quantity*x.unitPrice,0);
  const paid=b.paid===''||b.paid==null?total:Number(b.paid);
  if(!Number.isFinite(paid)||paid<0||paid>total)throw new Error("Le montant payé doit être compris entre zéro et le total.");
  const receipt='PH-'+Date.now()+'-'+randomInt(1000,10000);
  const sale=await client.query("INSERT INTO pharmacy_sales(company_id,receipt_no,customer_name,prescription_reference,total,paid,payment_method,created_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id,receipt_no,total,paid,created_at",[companyId(req),receipt,customer,prescription||null,total,paid,method,req.session.user.id]);
  for(const line of allocations){
   await client.query("UPDATE pharmacy_batches SET quantity_remaining=quantity_remaining-$1 WHERE id=$2 AND company_id=$3",[line.quantity,line.batchId,companyId(req)]);
   await client.query("INSERT INTO pharmacy_sale_items(company_id,sale_id,product_id,batch_id,product_name,quantity,unit_price,purchase_price,line_total) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)",[companyId(req),sale.rows[0].id,line.productId,line.batchId,line.productName,line.quantity,line.unitPrice,line.purchasePrice,line.quantity*line.unitPrice]);
   await client.query("INSERT INTO pharmacy_batch_movements(company_id,batch_id,movement_type,quantity,note,created_by) VALUES($1,$2,'sale',$3,$4,$5)",[companyId(req),line.batchId,line.quantity,'Délivrance '+receipt,req.session.user.id]);
  }
  for(const id of [...new Set(allocations.map(x=>x.productId))])await client.query("UPDATE products SET stock=(SELECT COALESCE(SUM(quantity_remaining),0) FROM pharmacy_batches WHERE company_id=$1 AND product_id=$2) WHERE id=$2 AND company_id=$1",[companyId(req),id]);
  await client.query('COMMIT');res.status(201).json(sale.rows[0]);
 }catch(e){await client.query('ROLLBACK');res.status(400).json({error:e.message||"Vente pharmaceutique impossible."});}
 finally{client.release();}
});

app.get('/health', async (req,res) => { try { await pool.query('SELECT 1'); res.json({status:'ok',database:'connected'}); } catch(e) { res.status(503).json({status:'error',database:'unavailable'}); } });

app.get("*", (req, res) => res.sendFile(path.join(__dirname, "public", "index.html")));

async function start() {
  try {
    await initDb();
    app.listen(PORT, () => console.log(`ISMAGLOBAL écoute sur le port ${PORT}`));
  } catch (error) {
    console.error("Impossible d'initialiser PostgreSQL :", error);
    process.exit(1);
  }
}

process.on("SIGTERM", async () => {
  await pool.end();
  process.exit(0);
});

if (require.main === module) start();

module.exports = { app, pool, initDb };
