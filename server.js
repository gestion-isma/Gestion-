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

// Observer les erreurs asynchrones des connexions PostgreSQL inactives.
// Sans listener, un événement "error" du pool peut provoquer un arrêt brutal de Node.
pool.on("error", error => {
  console.error("Erreur inattendue sur une connexion PostgreSQL inactive :", error);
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
// Les mutations doivent provenir de la même origine (schéma + hôte) ; SameSite=Lax complète ce contrôle.
app.use('/api',(req,res,next)=>{
  if(['GET','HEAD','OPTIONS'].includes(req.method))return next();
  const origin=req.get('origin');
  const referer=req.get('referer');
  // Toutes les mutations de l'application sont initiées depuis le navigateur ISMAGLOBAL.
  // Refuser une requête sans origine empêche les clients tiers de contourner le contrôle CSRF.
  if(!origin&&!referer)return res.status(403).json({error:"Origine de requête manquante. Actualisez ISMAGLOBAL et réessayez."});
  try{
    const source=new URL(origin||referer);
    const requestHost=String(req.get('host')||'').toLowerCase();
    if(!['http:','https:'].includes(source.protocol)||source.protocol!==req.protocol+':'||source.host.toLowerCase()!==requestHost)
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

app.get("/market", (req,res) => { res.set("Cache-Control","no-store"); res.sendFile(path.join(__dirname,"public","market.html")); });
app.get("/market/boutique/:slug", (req,res) => { res.set("Cache-Control","no-store"); res.sendFile(path.join(__dirname,"public","market.html")); });
app.get("/market/manage", (req,res) => { res.set("Cache-Control","no-store"); res.sendFile(path.join(__dirname,"public","market-manage.html")); });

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
    const files = fs.readdirSync(directory).filter(name => /^\d+_[a-z0-9_-]+\.sql$/i.test(name)).sort((a,b)=>{const order=name=>name==="999_zz_product_codes_start_at_002.sql"?1000.5:name==="999_zzzzzzzzzzzz_product_variant_stock_lots.sql"?1006.5:name==="999_zzzzzzzzzzzzzzzz_product_serial_tracking.sql"?1006.75:Number(name.match(/^\d+/)[0]);return order(a)-order(b)||a.localeCompare(b);});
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
    const account = await client.query('INSERT INTO personal_accounts(email,full_name,password_hash) VALUES($1,$2,$3) RETURNING id',[email,name,hash]);
    const c = await client.query(`INSERT INTO companies(name, owner_name, email, status, plan) VALUES($1,$2,$3,'active','platform') RETURNING id`, ['ISMAGLOBAL Administration', name, 'platform-admin@gestora.internal']);
    const user = await client.query(`INSERT INTO users(company_id, full_name, email, password_hash, role, is_platform_admin, email_verified_at, personal_account_id) VALUES($1,$2,$3,$4,'Administrateur central',TRUE,NOW(),$5) RETURNING id`, [c.rows[0].id, name, email, hash, account.rows[0].id]);
    await client.query("INSERT INTO personal_account_memberships(personal_account_id,user_id,company_id,membership_type) VALUES($1,$2,$3,'owner')",[account.rows[0].id,user.rows[0].id,c.rows[0].id]);
    await client.query('COMMIT');
  } catch (e) { await client.query('ROLLBACK'); throw e; } finally { client.release(); }
}

const DUMMY_PASSWORD_HASH = bcrypt.hashSync(randomBytes(32).toString('hex'), 10);
const BUSINESS_SECTORS = {
  general: { label: "Commerce général", modules: ["products","stock","sales","invoices","customers","suppliers","purchases","expenses","cash","reports"] },
  food_retail: { label: "Alimentation et boissons", modules: ["products","stock","sales","invoices","customers","suppliers","purchases","expenses","cash","reports","lots","expiry_dates","units"] },
  fashion: { label: "Vêtements, chaussures et accessoires", modules: ["products","stock","sales","invoices","customers","suppliers","purchases","expenses","cash","reports","sizes","colors","variants"] },
  electronics: { label: "Électronique et électroménager", modules: ["products","stock","sales","invoices","customers","suppliers","purchases","expenses","cash","reports","serial_numbers","warranties","repairs"] },
  cosmetics: { label: "Cosmétique et beauté", modules: ["products","stock","sales","invoices","customers","suppliers","purchases","expenses","cash","reports","lots","expiry_dates"] },
  pharmacy: { label: "Pharmacie et parapharmacie", modules: ["products","stock","sales","invoices","customers","suppliers","purchases","expenses","cash","reports","lots","expiry_dates","traceability"] },
  automotive: { label: "Automobile et pièces détachées", modules: ["products","stock","sales","invoices","customers","suppliers","purchases","expenses","cash","reports","vehicles","serial_numbers","repairs"] },
  construction: { label: "Matériaux de construction", modules: ["products","stock","sales","invoices","customers","suppliers","purchases","expenses","cash","reports","units","bulk_pricing","deliveries"] },
  furniture: { label: "Meubles et équipements de maison", modules: ["products","stock","sales","invoices","customers","suppliers","purchases","expenses","cash","reports","variants","orders","deliveries"] },
  agriculture: { label: "Agriculture et intrants agricoles", modules: ["products","stock","sales","invoices","customers","suppliers","purchases","expenses","cash","reports","lots","units","harvests"] },
  wholesale: { label: "Commerce de gros et demi-gros", modules: ["products","stock","sales","invoices","customers","suppliers","purchases","expenses","cash","reports","bulk_pricing","multiple_units"] },
  supermarket: { label: "Supérette et supermarché", modules: ["products","stock","sales","invoices","customers","suppliers","purchases","expenses","cash","reports","barcode","lots","expiry_dates","pos"] },
  ecommerce: { label: "Commerce en ligne", modules: ["products","stock","sales","invoices","customers","suppliers","purchases","expenses","cash","reports","orders","deliveries","online_payments"] },
  services: { label: "Prestations de services", modules: ["customers","invoices","expenses","cash","reports","service_catalog","appointments","interventions"] }
};
// Seuls ces huit secteurs sont proposés aux nouveaux espaces. Les anciens profils restent reconnus pour préserver les données existantes.
const ACTIVE_BUSINESS_SECTOR_KEYS = ["general","food_retail","fashion","electronics","cosmetics","automotive","construction","furniture"];
const BUSINESS_ACTIVITIES = new Set(['retail','wholesale','online_sales','distribution','delivery','services','repair','equipment_rental','materials_trade','construction_projects','materials_delivery','labor_services']);
const normalizeBusinessActivities = (value, businessType) => {
  const incoming = Array.isArray(value) ? value : value == null || value === '' ? [] : [value];
  const activities = [...new Set(incoming.map(item => String(item).trim()).filter(Boolean))];
  if (activities.length > 8 || activities.some(item => !BUSINESS_ACTIVITIES.has(item))) throw Object.assign(new Error('Une ou plusieurs activités sélectionnées ne sont pas valides.'), { status: 400 });
  return activities;
};
const ACTIVITY_MODULES = {
  retail: [],
  wholesale: ["bulk_pricing","multiple_units"],
  online_sales: ["orders","deliveries","online_payments"],
  distribution: ["multiple_units","deliveries"],
  delivery: ["deliveries"],
  services: ["service_catalog","appointments","interventions"],
  repair: ["repairs","interventions"],
  equipment_rental: ["equipment_rental"],
  materials_trade: ["units","bulk_pricing"],
  construction_projects: ["construction_projects","interventions"],
  materials_delivery: ["deliveries"],
  labor_services: ["service_catalog","interventions"]
};
const buildBusinessConfig = (type, activities = []) => ({
  modules: [...new Set([...(BUSINESS_SECTORS[type]?.modules || BUSINESS_SECTORS.general.modules), ...activities.flatMap(activity => ACTIVITY_MODULES[activity] || [])])],
  activities: [...activities]
});

const safeUser = (u) => ({
  id: u.id,
  accountId: u.personal_account_id ? Number(u.personal_account_id) : null,
  companyId: u.company_id,
  companyName: u.company_name,
  businessType: u.business_type || 'general',
  businessSubtype: u.business_subtype || '',
  businessConfig: u.business_config && Array.isArray(u.business_config.modules) ? u.business_config : buildBusinessConfig(u.business_type || 'general'),
  name: u.full_name,
  email: u.email,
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
             u.platform_admin_type, u.company_id AS user_company_id, u.personal_account_id,
             a.active AS account_active, m.active AS membership_active, c.owner_user_id
      FROM users u
      JOIN companies c ON c.id = u.company_id
      LEFT JOIN personal_accounts a ON a.id = u.personal_account_id
      LEFT JOIN personal_account_memberships m
        ON m.user_id = u.id AND m.company_id = u.company_id AND m.personal_account_id = u.personal_account_id
      WHERE u.id = $1 AND u.company_id = $2
    `, [req.session.user.id, req.session.user.companyId]);
    if (!r.rowCount || !r.rows[0].user_active || !r.rows[0].account_active || !r.rows[0].membership_active || r.rows[0].status !== 'active') {
      req.session.destroy(() => {});
      return res.status(403).json({ error: "Votre compte ou votre espace entreprise est suspendu ou désactivé. Contactez l'administration ISMAGLOBAL." });
    }
    const current = r.rows[0];
    // Synchronise les autorisations courantes avec la session pour éviter les rôles obsolètes.
    req.session.user.role = current.user_role;
    req.session.user.accountId = Number(current.personal_account_id);
    req.session.user.isPlatformAdmin = Boolean(current.user_is_platform_admin);
    req.session.user.platformAdminType = current.platform_admin_type || 'owner';
    req.session.user.isCompanyOwner = Number(current.owner_user_id) === Number(req.session.user.id);
    const requestPath = String(req.originalUrl || req.path).split('?')[0];
    const allowedBillingPaths = new Set(['/api/subscription','/api/subscription/payments','/api/subscription/payment-requests','/api/subscription/redeem-code','/api/account/workspaces','/api/account/workspaces/switch']);
    const billingPath = allowedBillingPaths.has(requestPath);
    const now = Date.now();
    const inTrial = current.subscription_status === 'trialing' && current.trial_ends_at && new Date(current.trial_ends_at).getTime() > now;
    const periodEnd = current.current_period_end ? new Date(current.current_period_end).getTime() : NaN;
    const paidActive = current.subscription_status === 'active' && Number.isFinite(periodEnd) && periodEnd > now;
    // Une semaine de grâce après la fin d'un abonnement payé. Le statut peut déjà
    // être "suspended" si une ancienne version a suspendu l'espace dès l'échéance ;
    // le statut global de l'entreprise doit toutefois rester actif.
    const paidGrace = ['active','suspended'].includes(current.subscription_status) &&
      Number.isFinite(periodEnd) && now <= periodEnd + 7 * 24 * 60 * 60 * 1000;
    if (!req.session.user.isPlatformAdmin && !billingPath && !inTrial && !paidActive && !paidGrace) {
      if (['trialing','active'].includes(current.subscription_status)) {
        await pool.query("UPDATE companies SET subscription_status='suspended' WHERE id=$1 AND subscription_status IN ('trialing','active')",[req.session.user.companyId]);
      }
      return res.status(402).json({ error: "Votre période d'essai ou votre abonnement est terminé. Les fonctionnalités de gestion sont suspendues. Choisissez une formule et effectuez le paiement pour réactiver votre espace.", subscriptionRequired: true });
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
  '/api/register', '/api/register/verify', '/api/password/forgot', '/api/password/reset',
  '/api/login', '/api/logout', '/api/me', '/api/customer/register',
  '/api/customer/me', '/api/customer/profile', '/api/customer/orders', '/api/customer/service-requests',
  '/api/customer/market/orders', '/api/customer/market/service-requests'
]);
function isPublicMarketplacePath(requestPath) {
  if (['/api/market/shops','/api/market/listings','/api/market/orders','/api/market/services','/api/market/service-requests'].includes(requestPath)) return true;
  const parts=requestPath.split('/');
  if(parts.length===5&&parts[1]==='api'&&parts[2]==='market'&&parts[3]==='shops'&&parts[4].length>0)return true;
  if(parts.length===6&&parts[1]==='api'&&parts[2]==='market'&&parts[3]==='listings'&&
    Number.isSafeInteger(Number(parts[4]))&&Number(parts[4])>0&&parts[5]==='image')return true;
  return parts.length===6&&parts[1]==='api'&&parts[2]==='market'&&parts[3]==='orders'&&
    parts[4]==='track'&&parts[5].length>0;
}
app.use('/api', (req, res, next) => {
  const requestPath = String(req.originalUrl || req.path).split('?')[0];
  if (API_ACCESS_EXEMPT_PATHS.has(requestPath) || isPublicMarketplacePath(requestPath) || requestPath.startsWith('/api/platform/')) return next();
  return requireAuth(req, res, next);
});
const companyId = (req) => req.session.user.companyId;
const normalizeExpiryDate = (value) => {
  if (value === null || value === undefined || String(value).trim() === '') return null;
  const raw = String(value).trim();
  let year, month, day;
  let match = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:T.*)?$/.exec(raw);
  if (match) [, year, month, day] = match;
  else {
    match = /^(\d{1,2})[\/. -](\d{1,2})[\/. -](\d{4})$/.exec(raw);
    if (!match) throw new Error('Date d’expiration invalide. Utilisez AAAA-MM-JJ ou JJ/MM/AAAA.');
    [, day, month, year] = match;
  }
  year = Number(year); month = Number(month); day = Number(day);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (year < 1000 || date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day)
    throw new Error('La date d’expiration saisie n’existe pas.');
  const normalized = [String(year).padStart(4,'0'), String(month).padStart(2,'0'), String(day).padStart(2,'0')].join('-');
  if (normalized < new Date().toISOString().slice(0,10))
    throw new Error('Ce lot est déjà expiré. Choisissez une date égale ou postérieure à aujourd’hui.');
  return normalized;
};
const normalizeManufactureDate = (value) => {
  if (value === null || value === undefined || String(value).trim() === '') return null;
  const raw = String(value).trim();
  let year, month, day;
  let match = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:T.*)?$/.exec(raw);
  if (match) [, year, month, day] = match;
  else {
    match = /^(\d{1,2})[/. -](\d{1,2})[/. -](\d{4})$/.exec(raw);
    if (!match) throw new Error('Date de fabrication invalide. Utilisez AAAA-MM-JJ ou JJ/MM/AAAA.');
    [, day, month, year] = match;
  }
  year = Number(year); month = Number(month); day = Number(day);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (year < 1000 || date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day)
    throw new Error('La date de fabrication saisie n’existe pas.');
  return [String(year).padStart(4,'0'), String(month).padStart(2,'0'), String(day).padStart(2,'0')].join('-');
};
const cleanNumber = (value) => {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
};
// Les montants GNF sont des entiers sûrs JavaScript, jamais des valeurs flottantes.
// Les dépassements sont refusés avant toute écriture en base.
const safeGnfAmount = (value, label = 'Montant') => {
  const n = Number(value);
  if (!Number.isSafeInteger(n) || n < 0) throw new Error(label + ' invalide : saisissez un montant entier positif ou nul.');
  return n;
};
const safeGnfProduct = (amount, quantity, label = 'Montant') => {
  const a = safeGnfAmount(amount, label);
  const q = safeGnfAmount(quantity, 'Quantité');
  const result = a * q;
  if (!Number.isSafeInteger(result)) throw new Error(label + ' trop élevé : dépassement de capacité.');
  return result;
};
const safeGnfSum = (current, addition, label = 'Total') => {
  const a = safeGnfAmount(current, label);
  const b = safeGnfAmount(addition, label);
  const result = a + b;
  if (!Number.isSafeInteger(result)) throw new Error(label + ' trop élevé : dépassement de capacité.');
  return result;
};
async function claimFinancialOperation(client, cid, requestKey, operationType, payload) {
  const key = String(requestKey || '').trim();
  if (key.length < 8 || key.length > 120) throw Object.assign(new Error('Clé de requête invalide. Actualisez le formulaire et réessayez.'), { status: 400 });
  const fingerprint = createHash('sha256').update(JSON.stringify(payload)).digest('hex');
  const inserted = await client.query(
    `INSERT INTO financial_operation_requests(company_id,request_key,operation_type,request_fingerprint)
     VALUES($1,$2,$3,$4) ON CONFLICT(company_id,request_key) DO NOTHING RETURNING id`,
    [cid, key, operationType, fingerprint]
  );
  if (inserted.rowCount) return { duplicate: false, id: inserted.rows[0].id };
  const prior = await client.query(
    'SELECT operation_type,request_fingerprint,result FROM financial_operation_requests WHERE company_id=$1 AND request_key=$2 FOR UPDATE',
    [cid, key]
  );
  if (!prior.rowCount || prior.rows[0].operation_type !== operationType || prior.rows[0].request_fingerprint !== fingerprint)
    throw Object.assign(new Error('Cette clé a déjà été utilisée pour une autre opération. Actualisez le formulaire.'), { status: 409 });
  if (!prior.rows[0].result) throw Object.assign(new Error('Cette opération est déjà en cours. Actualisez la page avant de recommencer.'), { status: 409 });
  return { duplicate: true, result: prior.rows[0].result };
}
async function completeFinancialOperation(client, id, result) {
  await client.query('UPDATE financial_operation_requests SET result=$1::jsonb WHERE id=$2', [JSON.stringify(result), id]);
}
const publicUserQuery = `
  SELECT u.*, c.name AS company_name, c.status AS status, c.owner_user_id,
         c.business_type, c.business_subtype, c.business_config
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
  const { company,name,email,phone,address,password }=req.body||{};
  const businessType=String(req.body?.businessType||"general").trim();
  const businessSubtype=String(req.body?.businessSubtype||"").trim();
  let businessActivities=[];
  try { businessActivities=normalizeBusinessActivities(req.body?.businessActivities,businessType); } catch(error) { return res.status(error.status||400).json({error:error.message}); }
  const cleanEmail=normalizeEmail(email);
  const registrationIp=String(req.ip||req.socket?.remoteAddress||'unknown');
  const [ipLimit,emailLimit]=await Promise.all([
    consumeAuthRateLimit('register-ip',registrationIp,10,3600),
    validEmail(cleanEmail)?consumeAuthRateLimit('register-email',cleanEmail,3,3600):Promise.resolve({allowed:true,retryAfter:0})
  ]);
  if(!ipLimit.allowed||!emailLimit.allowed){
    res.set('Retry-After',String(Math.max(ipLimit.retryAfter,emailLimit.retryAfter)));
    return res.status(429).json({error:'Trop de demandes de création de compte. Réessayez plus tard.'});
  }
  if (![company,name,cleanEmail,password].every(v=>typeof v==="string"&&v.trim())) return res.status(400).json({error:"Entreprise, nom, e-mail et mot de passe sont obligatoires."});
  if (!validEmail(cleanEmail)) return res.status(400).json({error:"Veuillez saisir une adresse e-mail valide."});
  if (!ACTIVE_BUSINESS_SECTOR_KEYS.includes(businessType)) return res.status(400).json({error:"Sélectionnez un secteur d’activité valide."});
  if (businessSubtype.length>120) return res.status(400).json({error:"La précision du secteur ne doit pas dépasser 120 caractères."});
  if (company.trim().length>160||name.trim().length>120||String(phone||"").length>40||String(address||"").length>240)
    return res.status(400).json({error:"Certaines informations dépassent la longueur autorisée."});
  if (password.length<8||password.length>128) return res.status(400).json({error:"Le mot de passe doit contenir entre 8 et 128 caractères."});
  const client=await pool.connect();
  let committed=false;
  try {
    const passwordHash=await bcrypt.hash(password,12);
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock(hashtext($1))",["ismaglobal-customer:"+cleanEmail]);
    const [existing,existingCustomer]=await Promise.all([
      client.query("SELECT 1 FROM personal_accounts WHERE LOWER(email)=$1 LIMIT 1",[cleanEmail]),
      client.query("SELECT 1 FROM customer_accounts WHERE LOWER(email)=$1 LIMIT 1",[cleanEmail])
    ]);
    if(existing.rowCount||existingCustomer.rowCount){await client.query("ROLLBACK");return res.status(409).json({error:"Cette adresse e-mail possède déjà un compte ISMAGLOBAL. Connectez-vous avec le compte existant."});}
    const accountResult=await client.query("INSERT INTO personal_accounts(email,full_name,password_hash) VALUES($1,$2,$3) RETURNING id",[cleanEmail,name.trim(),passwordHash]);
    const companyResult=await client.query(
      "INSERT INTO companies(name,owner_name,email,phone,address,plan,subscription_status,billing_cycle,trial_ends_at,subscription_started_at,business_type,business_subtype,business_config) VALUES($1,$2,$3,$4,$5,'pro','trialing','monthly',NOW()+INTERVAL '21 days',NOW(),$6,$7,$8::jsonb) RETURNING id",
      [company.trim(),name.trim(),cleanEmail,String(phone||"").trim(),String(address||"").trim(),businessType,businessSubtype,JSON.stringify(buildBusinessConfig(businessType,businessActivities))]
    );
    const userResult=await client.query(
      "INSERT INTO users(company_id,full_name,email,password_hash,role,email_verified_at,personal_account_id) VALUES($1,$2,$3,$4,'Administrateur',NULL,$5) RETURNING id",
      [companyResult.rows[0].id,name.trim(),cleanEmail,passwordHash,accountResult.rows[0].id]
    );
    await client.query("UPDATE companies SET owner_user_id=$1 WHERE id=$2",[userResult.rows[0].id,companyResult.rows[0].id]);
    await client.query("INSERT INTO personal_account_memberships(personal_account_id,user_id,company_id,membership_type) VALUES($1,$2,$3,'owner')",[accountResult.rows[0].id,userResult.rows[0].id,companyResult.rows[0].id]);
    const full=await client.query(publicUserQuery+" WHERE u.id=$1",[userResult.rows[0].id]);
    await client.query("COMMIT");committed=true;
    req.session.regenerate(error=>{
      if(error)return res.status(500).json({error:"Votre espace est créé. Connectez-vous avec votre e-mail et votre mot de passe."});
      req.session.user=safeUser(full.rows[0]);
      req.session.save(saveError=>{
        if(saveError)return res.status(500).json({error:"Votre espace est créé. Connectez-vous avec votre e-mail et votre mot de passe."});
        res.status(201).json({user:req.session.user,redirect:"/",message:"Votre compte et votre espace ISMAGLOBAL ont été créés."});
      });
    });
  } catch(error) {
    if(!committed)await client.query("ROLLBACK").catch(()=>{});
    if(error.code==="23505")return res.status(409).json({error:"Cette adresse e-mail est déjà utilisée sur ISMAGLOBAL."});
    console.error("Erreur création compte :",error);
    res.status(500).json({error:"Impossible de créer le compte. Réessayez."});
  } finally { client.release(); }
});

app.post("/api/register/verify",async(req,res)=>{
  const email=normalizeEmail(req.body?.email),code=String(req.body?.code||"").trim();
  if(!validEmail(email)||!/^[0-9]{6}$/.test(code))return res.status(400).json({error:"Adresse e-mail ou code invalide."});
  const client=await pool.connect();
  let committed=false;
  try{
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock(hashtext($1))",["ismaglobal-customer:"+email]);
    const challenge=await getValidOtpForUpdate(client,email,"register",code);
    if(!challenge){await client.query("ROLLBACK");return res.status(400).json({error:"Code invalide ou expiré. Demandez un nouveau code."});}
    if(challenge===false){await client.query("COMMIT");committed=true;return res.status(400).json({error:"Code incorrect. Vérifiez le code reçu par e-mail."});}
    const payload=challenge.payload||{};
    if(!payload.company||!payload.name||!payload.passwordHash||!/^\$2[aby]\$/.test(payload.passwordHash)){
      await client.query("UPDATE auth_email_codes SET consumed_at=NOW(),payload=NULL WHERE id=$1",[challenge.id]);
      await client.query("COMMIT");committed=true;
      return res.status(400).json({error:"Cette demande de création est invalide. Recommencez l'inscription."});
    }
    const [existing,existingCustomer]=await Promise.all([
      client.query("SELECT 1 FROM personal_accounts WHERE LOWER(email)=$1 LIMIT 1",[email]),
      client.query("SELECT 1 FROM customer_accounts WHERE LOWER(email)=$1 LIMIT 1",[email])
    ]);
    if(existing.rowCount||existingCustomer.rowCount){
      await client.query("UPDATE auth_email_codes SET consumed_at=NOW(),payload=NULL WHERE email=$1 AND purpose='register' AND consumed_at IS NULL",[email]);
      await client.query("COMMIT");committed=true;
      return res.status(409).json({error:"Cette adresse e-mail possède déjà un compte. Connectez-vous pour créer un autre espace."});
    }
    const accountResult=await client.query("INSERT INTO personal_accounts(email,full_name,password_hash) VALUES($1,$2,$3) RETURNING id",[email,payload.name,payload.passwordHash]);
    const companyResult=await client.query(
      "INSERT INTO companies(name,owner_name,email,phone,address,plan,subscription_status,billing_cycle,trial_ends_at,subscription_started_at) VALUES($1,$2,$3,$4,$5,'pro','trialing','monthly',NOW()+INTERVAL '21 days',NOW()) RETURNING id",
      [payload.company,payload.name,email,payload.phone||"",payload.address||""]
    );
    const userResult=await client.query(
      "INSERT INTO users(company_id,full_name,email,password_hash,role,email_verified_at,personal_account_id) VALUES($1,$2,$3,$4,'Administrateur',NOW(),$5) RETURNING id",
      [companyResult.rows[0].id,payload.name,email,payload.passwordHash,accountResult.rows[0].id]
    );
    await client.query("UPDATE companies SET owner_user_id=$1 WHERE id=$2",[userResult.rows[0].id,companyResult.rows[0].id]);
    await client.query("INSERT INTO personal_account_memberships(personal_account_id,user_id,company_id,membership_type) VALUES($1,$2,$3,'owner')",[accountResult.rows[0].id,userResult.rows[0].id,companyResult.rows[0].id]);
    await client.query("UPDATE auth_email_codes SET consumed_at=NOW(),payload=NULL WHERE email=$1 AND purpose='register' AND consumed_at IS NULL",[email]);
    const full=await client.query(publicUserQuery+" WHERE u.id=$1",[userResult.rows[0].id]);
    await client.query("COMMIT");committed=true;
    req.session.regenerate(error=>{
      if(error)return res.status(500).json({error:"Votre adresse est vérifiée et le compte est créé. Connectez-vous avec votre e-mail et votre mot de passe."});
      req.session.user=safeUser(full.rows[0]);
      req.session.save(saveError=>{
        if(saveError)return res.status(500).json({error:"Votre compte est créé. Connectez-vous avec votre e-mail et votre mot de passe."});
        res.status(201).json({user:req.session.user,redirect:"/",message:"Votre adresse e-mail est vérifiée et votre espace ISMAGLOBAL est créé."});
      });
    });
  }catch(error){
    if(!committed)await client.query("ROLLBACK").catch(()=>{});
    if(error.code==="23505")return res.status(409).json({error:"Cette adresse e-mail est déjà utilisée sur ISMAGLOBAL."});
    console.error("Erreur vérification inscription :",error);
    res.status(500).json({error:"Impossible de terminer la création du compte. Réessayez."});
  }finally{client.release();}
});

app.post("/api/password/forgot",async(req,res)=>{
  if(!process.env.BREVO_API_KEY||!process.env.EMAIL_FROM||!process.env.OTP_PEPPER||process.env.OTP_PEPPER.length<32)
    return res.status(503).json({error:"Le service de récupération par e-mail est momentanément indisponible. Réessayez ultérieurement."});
  const email=normalizeEmail(req.body?.email);
  if(!validEmail(email))return res.status(400).json({error:"Veuillez saisir une adresse e-mail valide."});
  const genericMessage="Si un compte actif correspond à cette adresse, un code de réinitialisation vient d'être envoyé.";
  try{
    const [found,customerFound]=await Promise.all([
      pool.query("SELECT id FROM personal_accounts WHERE LOWER(email)=$1 AND active=TRUE LIMIT 1",[email]),
      pool.query("SELECT id FROM customer_accounts WHERE LOWER(email)=$1 AND active=TRUE LIMIT 1",[email])
    ]);
    if(found.rowCount||customerFound.rowCount){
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
    const account=await client.query("SELECT id FROM personal_accounts WHERE LOWER(email)=$1 AND active=TRUE LIMIT 1",[email]);
    const customerAccount=account.rowCount?null:await client.query("SELECT id FROM customer_accounts WHERE LOWER(email)=$1 AND active=TRUE LIMIT 1",[email]);
    if(!account.rowCount&&!customerAccount?.rowCount){await client.query("UPDATE auth_email_codes SET consumed_at=NOW() WHERE id=$1",[challenge.id]);await client.query("COMMIT");return res.status(400).json({error:"Impossible de réinitialiser ce compte."});}
    const hash=await bcrypt.hash(password,12);
    if(account.rowCount){
      const accountId=account.rows[0].id;
      await client.query("UPDATE personal_accounts SET password_hash=$1,updated_at=NOW() WHERE id=$2",[hash,accountId]);
      await client.query("UPDATE users SET password_hash=$1 WHERE personal_account_id=$2",[hash,accountId]);
      await client.query("DELETE FROM user_sessions WHERE sess->'user'->>'accountId'=$1 OR sess->'user'->>'id' IN (SELECT id::text FROM users WHERE personal_account_id=$1)",[String(accountId)]);
    }else{
      const customerId=customerAccount.rows[0].id;
      await client.query("UPDATE customer_accounts SET password_hash=$1,updated_at=NOW() WHERE id=$2",[hash,customerId]);
      await client.query("DELETE FROM user_sessions WHERE sess->'user'->>'accountType'='customer' AND sess->'user'->>'id'=$1",[String(customerId)]);
    }
    await client.query("UPDATE auth_email_codes SET consumed_at=NOW() WHERE email=$1 AND purpose='reset' AND consumed_at IS NULL",[email]);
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
      return res.status(401).json({error:"Adresse e-mail ou mot de passe incorrect."});
    const result=await pool.query(`
      SELECT u.*, a.id AS personal_account_id, c.name AS company_name, c.status AS status,
             c.owner_user_id, c.business_type, c.business_subtype, c.business_config
      FROM personal_accounts a
      JOIN personal_account_memberships m ON m.personal_account_id=a.id AND m.active=TRUE
      JOIN users u ON u.id=m.user_id AND u.personal_account_id=a.id AND u.company_id=m.company_id
      JOIN companies c ON c.id=m.company_id
      WHERE LOWER(a.email)=$1 AND a.active=TRUE AND u.active=TRUE AND c.status='active'
      ORDER BY (m.membership_type='owner') DESC, u.created_at ASC, u.id ASC
      LIMIT 1
    `,[email]);
    const user=result.rows[0];
    const accountResult=await pool.query("SELECT id,password_hash,active FROM personal_accounts WHERE LOWER(email)=$1 LIMIT 1",[email]);
    const account=accountResult.rows[0];
    const matches=await bcrypt.compare(password,account?.password_hash||DUMMY_PASSWORD_HASH);
    if(!account){
      const customerResult=await pool.query("SELECT id,full_name,email,phone,password_hash,active FROM customer_accounts WHERE LOWER(email)=$1 LIMIT 1",[email]);
      const customer=customerResult.rows[0];
      const customerMatches=await bcrypt.compare(password,customer?.password_hash||DUMMY_PASSWORD_HASH);
      if(!customer||!customer.active||!customerMatches)return res.status(401).json({error:"Adresse e-mail ou mot de passe incorrect."});
      await clearAuthRateLimit('login-email',email);
      req.session.regenerate(error=>{
        if(error)return res.status(500).json({error:"Impossible d'ouvrir la session."});
        req.session.user=safeCustomer(customer);
        req.session.save(saveError=>{if(saveError)return res.status(500).json({error:"Impossible d'enregistrer la session."});res.json({user:req.session.user});});
      });
      return;
    }
    if(!user||!account.active||!user.active||!matches)
      return res.status(401).json({error:"Adresse e-mail ou mot de passe incorrect."});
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
  if(req.session.user?.accountType==='customer'){
    try{const customer=await pool.query('SELECT id,full_name,email,phone,active FROM customer_accounts WHERE id=$1',[req.session.user.id]);
      if(!customer.rowCount||!customer.rows[0].active){req.session.destroy(()=>{});return res.json({user:null});}
      req.session.user=safeCustomer(customer.rows[0]);return res.json({user:req.session.user});
    }catch(error){console.error('Vérification de session client:',error);return res.status(503).json({error:'Impossible de vérifier votre session.'});}
  }
  if(!req.session.user?.id||!req.session.user?.companyId)return res.json({user:null});
  try{
    const result=await pool.query(publicUserQuery+`
      JOIN personal_account_memberships m ON m.user_id=u.id AND m.company_id=u.company_id AND m.personal_account_id=u.personal_account_id AND m.active=TRUE
      JOIN personal_accounts a ON a.id=u.personal_account_id AND a.active=TRUE
      WHERE u.id=$1 AND u.company_id=$2
    `,[req.session.user.id,req.session.user.companyId]);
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

// Gestion des espaces rattachés au compte personnel. Chaque espace garde son propre utilisateur et ses données.

app.get("/api/account/workspaces", async (req,res) => {
  try {
    const accountId=Number(req.session.user?.accountId);
    if(!Number.isSafeInteger(accountId)||accountId<1)return res.status(401).json({error:"Compte personnel introuvable. Reconnectez-vous."});
    const result=await pool.query(`
      SELECT c.id,c.name,c.status,c.subscription_status,c.business_type,c.business_subtype,
             u.id AS user_id,u.role,m.membership_type,m.active,
             (c.id=$2) AS current
      FROM personal_account_memberships m
      JOIN users u ON u.id=m.user_id AND u.personal_account_id=m.personal_account_id AND u.company_id=m.company_id
      JOIN companies c ON c.id=m.company_id
      WHERE m.personal_account_id=$1 AND m.active=TRUE AND u.active=TRUE
      ORDER BY (c.id=$2) DESC,c.created_at DESC,c.id DESC
    `,[accountId,Number(req.session.user.companyId)]);
    res.json(result.rows.map(row=>({
      id:row.id,name:row.name,status:row.status,subscriptionStatus:row.subscription_status,
      businessType:row.business_type||"general",businessSubtype:row.business_subtype||"",
      role:row.role,membershipType:row.membership_type,current:row.current
    })));
  } catch(error){console.error("Liste des espaces du compte :",error);res.status(500).json({error:"Impossible de charger vos espaces."});}
});

app.post("/api/account/workspaces", async (req,res) => {
  if(req.session.user?.isPlatformAdmin)return res.status(403).json({error:"Cette action n’est pas disponible pour l’administration centrale."});
  const accountId=Number(req.session.user?.accountId);
  const company=String(req.body?.company||"").trim();
  const businessType=String(req.body?.businessType||"general").trim();
  const businessSubtype=String(req.body?.businessSubtype||"").trim();
  let businessActivities=[];
  try { businessActivities=normalizeBusinessActivities(req.body?.businessActivities,businessType); } catch(error) { return res.status(error.status||400).json({error:error.message}); }
  const phone=String(req.body?.phone||"").trim();
  const address=String(req.body?.address||"").trim();
  if(!Number.isSafeInteger(accountId)||accountId<1)return res.status(401).json({error:"Compte personnel introuvable. Reconnectez-vous."});
  if(!company||company.length>160)return res.status(400).json({error:"Le nom de l’entreprise est obligatoire (160 caractères maximum)."});
  if(!ACTIVE_BUSINESS_SECTOR_KEYS.includes(businessType))return res.status(400).json({error:"Sélectionnez un secteur d’activité valide."});
  if(businessSubtype.length>120||phone.length>40||address.length>240)return res.status(400).json({error:"Certaines informations dépassent la longueur autorisée."});
  const client=await pool.connect();let committed=false;
  try{
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock($1)",[accountId]);
    const account=await client.query("SELECT id,email,full_name,password_hash,active FROM personal_accounts WHERE id=$1 FOR UPDATE",[accountId]);
    if(!account.rowCount||!account.rows[0].active){await client.query("ROLLBACK");return res.status(403).json({error:"Votre compte personnel est désactivé."});}
    const ownerName=String(req.session.user.name||account.rows[0].full_name||"Administrateur").trim().slice(0,120);
    const companyResult=await client.query(
      `INSERT INTO companies(name,owner_name,email,phone,address,plan,subscription_status,billing_cycle,trial_ends_at,subscription_started_at,business_type,business_subtype,business_config)
       VALUES($1,$2,$3,$4,$5,'pro','trialing','monthly',NOW()+INTERVAL '21 days',NOW(),$6,$7,$8::jsonb) RETURNING id`,
      [company,ownerName,account.rows[0].email,phone,address,businessType,businessSubtype,JSON.stringify(buildBusinessConfig(businessType,businessActivities))]
    );
    const userResult=await client.query(
      `INSERT INTO users(company_id,full_name,email,password_hash,role,email_verified_at,personal_account_id)
       VALUES($1,$2,$3,$4,'Administrateur',NOW(),$5) RETURNING id`,
      [companyResult.rows[0].id,ownerName,account.rows[0].email,account.rows[0].password_hash,accountId]
    );
    await client.query("UPDATE companies SET owner_user_id=$1 WHERE id=$2",[userResult.rows[0].id,companyResult.rows[0].id]);
    await client.query("INSERT INTO personal_account_memberships(personal_account_id,user_id,company_id,membership_type) VALUES($1,$2,$3,'owner')",[accountId,userResult.rows[0].id,companyResult.rows[0].id]);
    const full=await client.query(publicUserQuery+" WHERE u.id=$1",[userResult.rows[0].id]);
    await client.query("COMMIT");committed=true;
    req.session.regenerate(error=>{
      if(error)return res.status(201).json({workspaceCreated:true,message:"L’espace est créé. Reconnectez-vous pour l’ouvrir."});
      req.session.user=safeUser(full.rows[0]);
      req.session.save(saveError=>{
        if(saveError)return res.status(201).json({workspaceCreated:true,message:"L’espace est créé. Reconnectez-vous pour l’ouvrir."});
        res.status(201).json({user:req.session.user,workspace:{id:companyResult.rows[0].id,name:company},message:"Votre nouvel espace a été créé."});
      });
    });
  }catch(error){
    if(!committed)await client.query("ROLLBACK").catch(()=>{});
    console.error("Création d’un espace supplémentaire :",error);
    res.status(500).json({error:"Impossible de créer cet espace. Réessayez."});
  }finally{client.release();}
});

app.post("/api/account/workspaces/switch", async (req,res) => {
  if(req.session.user?.isPlatformAdmin)return res.status(403).json({error:"L’administration centrale utilise son portail dédié."});
  const accountId=Number(req.session.user?.accountId),companyIdValue=Number(req.body?.companyId);
  if(!Number.isSafeInteger(accountId)||accountId<1||!Number.isSafeInteger(companyIdValue)||companyIdValue<1)
    return res.status(400).json({error:"Sélection d’espace invalide."});
  try{
    const result=await pool.query(`
      SELECT u.*,a.id AS personal_account_id,c.name AS company_name,c.status AS status,c.owner_user_id,
             c.business_type,c.business_subtype,c.business_config
      FROM personal_account_memberships m
      JOIN personal_accounts a ON a.id=m.personal_account_id AND a.active=TRUE
      JOIN users u ON u.id=m.user_id AND u.personal_account_id=a.id AND u.company_id=m.company_id AND u.active=TRUE
      JOIN companies c ON c.id=m.company_id AND c.status='active'
      WHERE m.personal_account_id=$1 AND m.company_id=$2 AND m.active=TRUE
      LIMIT 1
    `,[accountId,companyIdValue]);
    if(!result.rowCount)return res.status(403).json({error:"Vous ne disposez pas d’un accès à cet espace."});
    const user=result.rows[0];
    req.session.regenerate(error=>{
      if(error)return res.status(500).json({error:"Impossible de sécuriser le changement d’espace."});
      req.session.user=safeUser(user);
      req.session.save(saveError=>{
        if(saveError)return res.status(500).json({error:"Impossible d’enregistrer le nouvel espace."});
        pool.query("INSERT INTO audit_logs(company_id,user_id,action,details) VALUES($1,$2,'security.workspace_switch',$3::jsonb)",[user.company_id,user.id,JSON.stringify({accountId,fromCompanyId:req.body?.fromCompanyId||null})]).catch(()=>{});
        res.json({user:req.session.user,message:"Vous êtes maintenant dans "+user.company_name+"."});
      });
    });
  }catch(error){console.error("Changement d’espace :",error);res.status(500).json({error:"Impossible de changer d’espace."});}
});

// Profil métier : chaque espace conserve son secteur et ses capacités spécialisées.
app.get("/api/business-profile", async (req,res) => {
  try {
    const result=await pool.query("SELECT business_type,business_subtype,business_config FROM companies WHERE id=$1",[companyId(req)]);
    if(!result.rowCount)return res.status(404).json({error:"Entreprise introuvable."});
    const row=result.rows[0];
    const config=row.business_config&&Array.isArray(row.business_config.modules)?row.business_config:buildBusinessConfig(row.business_type||"general");
    res.json({businessType:row.business_type||"general",businessSubtype:row.business_subtype||"",businessConfig:config,sectors:ACTIVE_BUSINESS_SECTOR_KEYS.map(value=>({value,label:BUSINESS_SECTORS[value].label,modules:BUSINESS_SECTORS[value].modules}))});
  } catch(error) { console.error("Lecture du profil métier :",error);res.status(500).json({error:"Impossible de charger le profil métier."}); }
});
app.patch("/api/business-profile", async (req,res) => {
  if(req.session.user?.isPlatformAdmin)return res.status(403).json({error:"Cette action n’est pas disponible depuis l’administration centrale."});
  if(!req.session.user?.isCompanyOwner&&!["Administrateur","Gérant"].includes(req.session.user?.role))return res.status(403).json({error:"Seul un administrateur autorisé peut modifier le secteur d’activité."});
  const businessType=String(req.body?.businessType||"").trim();
  const businessSubtype=String(req.body?.businessSubtype||"").trim();
  if(!ACTIVE_BUSINESS_SECTOR_KEYS.includes(businessType))return res.status(400).json({error:"Sélectionnez un secteur d’activité valide."});
  if(businessSubtype.length>120)return res.status(400).json({error:"La précision du secteur ne doit pas dépasser 120 caractères."});
  try {
    const businessActivities=normalizeBusinessActivities(req.body?.businessActivities,businessType);
    const config=buildBusinessConfig(businessType,businessActivities);
    const result=await pool.query("UPDATE companies SET business_type=$1,business_subtype=$2,business_config=$3::jsonb WHERE id=$4 RETURNING business_type,business_subtype,business_config",[businessType,businessSubtype,JSON.stringify(config),companyId(req)]);
    if(!result.rowCount)return res.status(404).json({error:"Entreprise introuvable."});
    Object.assign(req.session.user,{businessType:result.rows[0].business_type,businessSubtype:result.rows[0].business_subtype||"",businessConfig:result.rows[0].business_config||config});
    res.json({businessType:result.rows[0].business_type,businessSubtype:result.rows[0].business_subtype||"",businessConfig:result.rows[0].business_config||config,message:"Profil métier mis à jour."});
  } catch(error) { console.error("Mise à jour du profil métier :",error);res.status(error.status||500).json({error:error.status?error.message:"Impossible d’enregistrer le profil métier."}); }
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
  // La gestion MARKET exige une véritable appartenance à un espace entreprise actif.
  // Un compte clientèle seul (sans entreprise/membership) ne peut jamais créer une vitrine.
  if(permission==='market.manage' && !user.isPlatformAdmin) {
    if(!user.id || !user.companyId || !user.accountId) return false;
    const businessAccess=await pool.query(`
      SELECT 1
      FROM users u
      JOIN personal_accounts a ON a.id=u.personal_account_id AND a.active=TRUE
      JOIN personal_account_memberships m
        ON m.personal_account_id=a.id AND m.user_id=u.id AND m.company_id=u.company_id AND m.active=TRUE
      JOIN companies c ON c.id=u.company_id AND c.status='active'
      WHERE u.id=$1 AND u.company_id=$2 AND u.personal_account_id=$3
        AND u.active=TRUE AND c.business_type=ANY($4::text[])
      LIMIT 1
    `,[user.id,user.companyId,user.accountId,ACTIVE_BUSINESS_SECTOR_KEYS]);
    if(!businessAccess.rowCount) return false;
  }
  if(user.isPlatformAdmin || user.role==='Administrateur' || user.role==='Gérant') return true;
  const r=await pool.query('SELECT permissions FROM role_permissions WHERE company_id=$1 AND role=$2',[user.companyId,user.role]);
  const grants=r.rowCount ? r.rows[0].permissions : null;
  if(grants && Object.prototype.hasOwnProperty.call(grants,permission)) return grants[permission]===true;
  return (ROLE_DEFAULTS[user.role]||[]).includes('*') || (ROLE_DEFAULTS[user.role]||[]).includes(permission);
}
const safeCustomer = customer => ({id:Number(customer.id),customerId:Number(customer.id),accountType:'customer',name:customer.full_name,email:customer.email,phone:customer.phone||'',role:'Client'});
const requireCustomerAuth = async (req,res,next) => {
  if(req.session.user?.accountType!=='customer'||!req.session.user?.id)return res.status(401).json({error:'Connectez-vous à votre compte client.'});
  try{
    const result=await pool.query('SELECT id,full_name,email,phone,active FROM customer_accounts WHERE id=$1',[req.session.user.id]);
    if(!result.rowCount||!result.rows[0].active){req.session.destroy(()=>{});return res.status(401).json({error:'Votre compte client est désactivé.'});}
    req.customerAccount=result.rows[0];req.session.user=safeCustomer(result.rows[0]);return next();
  }catch(error){console.error('Vérification du compte client:',error);return res.status(503).json({error:'Vérification du compte client indisponible.'});}
};

// Comptes clientèle MARKET : identité autonome, sans société, secteur, stock ni droits vendeur.
app.post("/api/customer/register",async(req,res)=>{
  const name=String(req.body?.name||'').trim(),email=normalizeEmail(req.body?.email),phone=String(req.body?.phone||'').trim();
  const password=String(req.body?.password||''),ip=String(req.ip||req.socket?.remoteAddress||'unknown');
  if(name.length<2||name.length>120||!validEmail(email)||phone.length>40||password.length<8||password.length>128)
    return res.status(400).json({error:'Renseignez votre nom, un e-mail valide et un mot de passe de 8 à 128 caractères.'});
  try{
    const [ipLimit,emailLimit]=await Promise.all([
      consumeAuthRateLimit('customer-register-ip',ip,10,3600),
      consumeAuthRateLimit('customer-register-email',email,3,3600)
    ]);
    if(!ipLimit.allowed||!emailLimit.allowed){res.set('Retry-After',String(Math.max(ipLimit.retryAfter,emailLimit.retryAfter)));return res.status(429).json({error:'Trop de demandes de création de compte. Réessayez plus tard.'});}
    const client=await pool.connect();let committed=false;let customer;
    try{
      await client.query('BEGIN');
      await client.query('SELECT pg_advisory_xact_lock(hashtext($1))',['ismaglobal-customer:'+email]);
      const business=await client.query('SELECT 1 FROM personal_accounts WHERE LOWER(email)=$1 LIMIT 1',[email]);
      const existing=await client.query('SELECT 1 FROM customer_accounts WHERE LOWER(email)=$1 LIMIT 1',[email]);
      if(business.rowCount||existing.rowCount){await client.query('ROLLBACK');return res.status(409).json({error:'Cette adresse e-mail possède déjà un compte ISMAGLOBAL. Connectez-vous avec le compte existant.'});}
      const hash=await bcrypt.hash(password,12);
      const created=await client.query('INSERT INTO customer_accounts(full_name,email,phone,password_hash) VALUES($1,$2,$3,$4) RETURNING id,full_name,email,phone,active',[name,email,phone,hash]);
      customer=created.rows[0];await client.query('COMMIT');committed=true;
    }catch(error){if(!committed)await client.query('ROLLBACK').catch(()=>{});throw error;}finally{client.release();}
    req.session.regenerate(error=>{
      if(error)return res.status(500).json({error:'Votre compte client est créé. Connectez-vous avec votre e-mail.'});
      req.session.user=safeCustomer(customer);
      req.session.save(saveError=>{
        if(saveError)return res.status(500).json({error:'Votre compte client est créé. Connectez-vous avec votre e-mail.'});
        res.status(201).json({user:req.session.user,message:'Votre compte client MARKET est créé. Aucun espace entreprise n’a été créé.'});
      });
    });
  }catch(error){console.error('Création compte client:',error);res.status(500).json({error:'Impossible de créer le compte client. Réessayez.'});}
});

app.get("/api/customer/me",requireCustomerAuth,async(req,res)=>{
  res.set('Cache-Control','no-store');res.json({customer:safeCustomer(req.customerAccount)});
});
app.put("/api/customer/profile",requireCustomerAuth,async(req,res)=>{
  const name=String(req.body?.name||'').trim(),phone=String(req.body?.phone||'').trim();
  if(name.length<2||name.length>120||phone.length>40)return res.status(400).json({error:'Vérifiez votre nom et votre téléphone.'});
  try{
    const result=await pool.query('UPDATE customer_accounts SET full_name=$1,phone=$2,updated_at=NOW() WHERE id=$3 AND active=TRUE RETURNING id,full_name,email,phone',[name,phone,req.customerAccount.id]);
    req.session.user=safeCustomer(result.rows[0]);res.json({customer:req.session.user});
  }catch(error){console.error('Profil client:',error);res.status(500).json({error:'Impossible de mettre à jour votre profil.'});}
});
app.get("/api/customer/orders",requireCustomerAuth,async(req,res)=>{
  try{
    const result=await pool.query(`
      SELECT o.id,o.status,o.subtotal_gnf,o.delivery_method,o.delivery_address,o.merchant_note,o.created_at,
        COALESCE(NULLIF(s.display_name,''),c.name) AS shop_name,s.city,
        COALESCE(json_agg(json_build_object('title',i.product_title,'quantity',i.quantity,'unitPrice',i.unit_price_gnf,'lineTotal',i.line_total_gnf) ORDER BY i.id) FILTER(WHERE i.id IS NOT NULL),'[]'::json) AS items
      FROM market_orders o JOIN companies c ON c.id=o.company_id
      LEFT JOIN company_storefronts s ON s.company_id=o.company_id
      LEFT JOIN market_order_items i ON i.company_id=o.company_id AND i.order_id=o.id
      WHERE o.customer_account_id=$1
      GROUP BY o.id,c.name,s.display_name,s.city ORDER BY o.created_at DESC LIMIT 100
    `,[req.customerAccount.id]);
    res.set('Cache-Control','no-store');res.json({orders:result.rows});
  }catch(error){console.error('Historique commandes client:',error);res.status(500).json({error:'Impossible de charger vos commandes.'});}
});
app.get("/api/customer/service-requests",requireCustomerAuth,async(req,res)=>{
  try{
    const result=await pool.query(`
      SELECT r.id,r.status,r.customer_message,r.merchant_note,r.created_at,s.title AS service_title,
        COALESCE(NULLIF(f.display_name,''),c.name) AS shop_name
      FROM market_service_requests r JOIN market_services s ON s.id=r.service_id AND s.company_id=r.company_id
      JOIN companies c ON c.id=r.company_id LEFT JOIN company_storefronts f ON f.company_id=r.company_id
      WHERE r.customer_account_id=$1 ORDER BY r.created_at DESC LIMIT 100
    `,[req.customerAccount.id]);
    res.set('Cache-Control','no-store');res.json({requests:result.rows});
  }catch(error){console.error('Historique demandes client:',error);res.status(500).json({error:'Impossible de charger vos demandes de services.'});}
});

const requirePermission = permission => async (req,res,next) => {
  if(!req.session.user) return res.status(401).json({error:'Veuillez vous connecter.'});
  try { if(await hasPermission(req,permission)) return next(); return res.status(403).json({error:'Votre rôle ne possède pas cette permission.'}); }
  catch(e){ console.error('Permission:',e); return res.status(503).json({error:'Vérification des permissions indisponible.'}); }
};


app.get("/api/dashboard", requirePermission("dashboard.view"), async (req, res) => {
  try {
    const cid = companyId(req);
    const [productsResult, salesResult, lowStockResult] = await Promise.all([
      pool.query(`SELECT COUNT(*)::int AS count, COALESCE(SUM(stock), 0)::float8 AS units FROM products WHERE company_id = $1 AND deleted_at IS NULL`, [cid]),
      pool.query(`SELECT COUNT(*)::int AS count, COALESCE(SUM(total), 0)::float8 AS revenue, COALESCE(SUM(paid), 0)::float8 AS paid FROM (
                    SELECT total,paid,created_at FROM invoices WHERE company_id=$1 AND deleted_at IS NULL AND cancelled_at IS NULL
                    UNION ALL SELECT total,paid,created_at FROM quick_sales WHERE company_id=$1 AND cancelled_at IS NULL
                  ) sales WHERE (created_at AT TIME ZONE 'Africa/Conakry')::date=(NOW() AT TIME ZONE 'Africa/Conakry')::date`, [cid]),
      pool.query("SELECT COUNT(*)::int AS count FROM products WHERE company_id = $1 AND deleted_at IS NULL AND stock <= COALESCE(min_stock,5)", [cid])
    ]);
    res.json({ products: productsResult.rows[0], sales: salesResult.rows[0], lowStock: lowStockResult.rows[0].count });
  } catch (error) {
    console.error("Erreur tableau de bord :", error);
    res.status(500).json({ error: "Impossible de charger le tableau de bord." });
  }
});

// Catalogue public ISMAGLOBAL MARKET : seules les fiches publiées volontairement sont visibles.
app.get("/api/market/shops", async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT s.slug, COALESCE(NULLIF(s.display_name,''),c.name) AS name,
             s.description,s.city,s.public_address,s.logo_url,s.cover_url,s.delivery_available,s.pickup_available,
             c.business_type,
             COUNT(DISTINCT p.id)::int AS published_products
      FROM company_storefronts s
      JOIN companies c ON c.id=s.company_id AND c.status='active'
      LEFT JOIN market_listings l ON l.company_id=s.company_id
        AND l.public_enabled=TRUE AND l.status='published'
      LEFT JOIN products p ON p.id=l.product_id AND p.company_id=l.company_id AND p.deleted_at IS NULL AND ((p.stock>0 AND NOT EXISTS (SELECT 1 FROM product_variants vx WHERE vx.company_id=p.company_id AND vx.product_id=p.id AND vx.active=TRUE)) OR EXISTS (SELECT 1 FROM market_listing_variants mlv JOIN product_variants v ON v.id=mlv.variant_id AND v.company_id=mlv.company_id WHERE mlv.company_id=l.company_id AND mlv.listing_id=l.id AND mlv.public_enabled=TRUE AND v.active=TRUE AND v.stock>0))
      WHERE s.public_enabled=TRUE
      GROUP BY s.company_id,s.slug,s.display_name,c.name,s.description,s.city,
               s.public_address,s.logo_url,s.cover_url,s.delivery_available,s.pickup_available,c.business_type
      ORDER BY name
      LIMIT 100
    `);
    res.set("Cache-Control","public, max-age=30, stale-while-revalidate=60");
    res.json({shops:result.rows});
  } catch (error) {
    console.error("Marketplace shops:",error);
    res.status(500).json({error:"Impossible de charger les boutiques publiques."});
  }
});

app.get("/api/market/shops/:slug", async (req,res) => {
  const slug=String(req.params.slug||"").trim().toLowerCase();
  try {
    const result=await pool.query(`
      SELECT s.company_id,s.slug,COALESCE(NULLIF(s.display_name,''),c.name) AS name,
             s.description,s.contact_phone,s.public_address,s.city,s.logo_url,s.cover_url,
             s.delivery_available,s.pickup_available,c.business_type
      FROM company_storefronts s
      JOIN companies c ON c.id=s.company_id AND c.status='active'
      WHERE s.slug=$1 AND s.public_enabled=TRUE
    `,[slug]);
    if(!result.rowCount)return res.status(404).json({error:"Boutique introuvable."});
    const shop=result.rows[0];
    const products=await pool.query(`
      SELECT l.id AS listing_id,p.id AS product_id,COALESCE(l.public_title,p.name) AS title,l.public_description,l.featured,s.slug AS shop_slug,COALESCE(NULLIF(s.display_name,''),c.name) AS shop_name,
             COALESCE(l.public_category,p.category) AS category,
             COALESCE(l.public_price_gnf,p.suggested_price)::bigint AS price_gnf,
             p.stock,p.product_code,p.sku,mv.variant_id,mv.variant_label,mv.variant_sku,mv.variant_stock,mv.variant_price_gnf,mv.variant_image_id,
             (SELECT pi.id FROM product_images pi
              WHERE pi.company_id=p.company_id AND pi.product_id=p.id AND pi.is_primary=TRUE
              ORDER BY pi.id LIMIT 1) AS primary_image_id
      FROM market_listings l
      JOIN products p ON p.id=l.product_id AND p.company_id=l.company_id
      JOIN company_storefronts s ON s.company_id=l.company_id AND s.public_enabled=TRUE
      JOIN companies c ON c.id=l.company_id AND c.status='active'
      LEFT JOIN LATERAL (
        SELECT v.id AS variant_id,v.label AS variant_label,v.sku AS variant_sku,v.stock AS variant_stock,
               COALESCE(mlv.public_price_gnf,l.public_price_gnf,p.suggested_price)::bigint AS variant_price_gnf,
               (SELECT vi.id FROM product_variant_images vi WHERE vi.company_id=v.company_id AND vi.variant_id=v.id) AS variant_image_id
        FROM market_listing_variants mlv JOIN product_variants v ON v.id=mlv.variant_id AND v.company_id=mlv.company_id AND v.product_id=mlv.product_id
        WHERE mlv.company_id=l.company_id AND mlv.listing_id=l.id AND mlv.public_enabled=TRUE AND v.active=TRUE AND v.stock>0
        UNION ALL
        SELECT NULL::bigint,NULL::text,NULL::text,NULL::integer,COALESCE(l.public_price_gnf,p.suggested_price)::bigint,NULL::bigint
        WHERE NOT EXISTS(SELECT 1 FROM product_variants vx WHERE vx.company_id=p.company_id AND vx.product_id=p.id AND vx.active=TRUE)
      ) mv ON TRUE
      WHERE l.company_id=$1 AND l.public_enabled=TRUE AND l.status='published'
        AND p.deleted_at IS NULL AND (mv.variant_id IS NOT NULL OR (mv.variant_id IS NULL AND p.stock>0 AND NOT EXISTS (SELECT 1 FROM product_variants active_variant WHERE active_variant.company_id=p.company_id AND active_variant.product_id=p.id AND active_variant.active=TRUE)))
      ORDER BY l.featured DESC,l.sort_order,l.updated_at DESC
      LIMIT 200
    `,[shop.company_id]);
    delete shop.company_id;
    res.set("Cache-Control","public, max-age=20, stale-while-revalidate=40");
    res.json({shop,products:products.rows});
  } catch(error) {
    console.error("Marketplace storefront:",error);
    res.status(500).json({error:"Impossible de charger cette boutique."});
  }
});

app.get("/api/market/listings", async (req,res) => {
  const q=String(req.query.q||"").trim().slice(0,100);
  const sector=String(req.query.sector||"").trim().slice(0,40);
  const city=String(req.query.city||"").trim().slice(0,80);
  const limit=Math.min(60,Math.max(1,Number.parseInt(req.query.limit,10)||30));
  const offset=Math.min(10000,Math.max(0,Number.parseInt(req.query.offset,10)||0));
  try {
    const result=await pool.query(`
      SELECT l.id,l.featured,COALESCE(l.public_title,p.name) AS title,l.public_description,
             COALESCE(l.public_category,p.category) AS category,
             COALESCE(l.public_price_gnf,p.suggested_price)::bigint AS price_gnf,
             p.stock,p.product_code,p.sku,
             s.slug AS shop_slug,COALESCE(NULLIF(s.display_name,''),c.name) AS shop_name,
             s.city,c.business_type,
             mv.variant_id,mv.variant_label,mv.variant_sku,mv.variant_stock,
             mv.variant_price_gnf,mv.variant_image_id,
             (SELECT pi.id FROM product_images pi
              WHERE pi.company_id=p.company_id AND pi.product_id=p.id AND pi.is_primary=TRUE
              ORDER BY pi.id LIMIT 1) AS primary_image_id
      FROM market_listings l
      JOIN products p ON p.id=l.product_id AND p.company_id=l.company_id
      JOIN company_storefronts s ON s.company_id=l.company_id AND s.public_enabled=TRUE
      JOIN companies c ON c.id=l.company_id AND c.status='active'
      LEFT JOIN LATERAL (
        SELECT v.id AS variant_id,v.label AS variant_label,v.sku AS variant_sku,v.stock AS variant_stock,
               COALESCE(mlv.public_price_gnf,l.public_price_gnf,p.suggested_price)::bigint AS variant_price_gnf,
               (SELECT vi.id FROM product_variant_images vi WHERE vi.company_id=v.company_id AND vi.variant_id=v.id) AS variant_image_id
        FROM market_listing_variants mlv
        JOIN product_variants v ON v.id=mlv.variant_id AND v.company_id=mlv.company_id AND v.product_id=mlv.product_id
        WHERE mlv.company_id=l.company_id AND mlv.listing_id=l.id AND mlv.public_enabled=TRUE AND v.active=TRUE AND v.stock>0
        UNION ALL
        SELECT NULL::bigint,NULL::text,NULL::text,NULL::integer,
               COALESCE(l.public_price_gnf,p.suggested_price)::bigint,NULL::bigint
        WHERE NOT EXISTS(SELECT 1 FROM product_variants vx WHERE vx.company_id=p.company_id AND vx.product_id=p.id AND vx.active=TRUE)
      ) mv ON TRUE
      WHERE l.public_enabled=TRUE AND l.status='published'
        AND p.deleted_at IS NULL
        AND ($1='' OR (COALESCE(l.public_title,p.name) ILIKE '%'||$1||'%'
          OR COALESCE(l.public_description,'') ILIKE '%'||$1||'%'
          OR COALESCE(l.public_category,p.category,'') ILIKE '%'||$1||'%'))
        AND ($2='' OR c.business_type=$2)
        AND ($3='' OR COALESCE(s.city,'') ILIKE '%'||$3||'%')
        AND (mv.variant_id IS NOT NULL OR (mv.variant_id IS NULL AND p.stock>0 AND NOT EXISTS (SELECT 1 FROM product_variants active_variant WHERE active_variant.company_id=p.company_id AND active_variant.product_id=p.id AND active_variant.active=TRUE)))
      ORDER BY l.featured DESC,l.published_at DESC NULLS LAST,l.id DESC,mv.variant_id
      LIMIT $4 OFFSET $5
    `,[q,sector,city,limit,offset]);
    res.set("Cache-Control","public, max-age=15, stale-while-revalidate=30");
    res.json({listings:result.rows,limit,offset});
  } catch(error) {
    console.error("Marketplace listings:",error);
    res.status(500).json({error:"Impossible de charger les produits publics."});
  }
});

// Une photo du catalogue n'est publique que si le produit est actuellement publié.
app.get("/api/market/listings/:listingId/image", async (req,res) => {
  const listingId=Number(req.params.listingId),variantId=req.query.variantId==null?null:Number(req.query.variantId);
  if(!Number.isSafeInteger(listingId)||listingId<1||(variantId!==null&&(!Number.isSafeInteger(variantId)||variantId<1)))return res.status(400).end();
  try {
    const result=await pool.query(`
      SELECT CASE WHEN $2::bigint IS NOT NULL THEN vi.mime_type ELSE pi.mime_type END AS mime_type,
             CASE WHEN $2::bigint IS NOT NULL THEN vi.image_data ELSE pi.image_data END AS image_data
      FROM market_listings l
      JOIN products p ON p.id=l.product_id AND p.company_id=l.company_id
      LEFT JOIN market_listing_variants mlv ON mlv.company_id=l.company_id AND mlv.listing_id=l.id
        AND mlv.variant_id=$2 AND mlv.public_enabled=TRUE
      LEFT JOIN product_variant_images vi ON vi.company_id=mlv.company_id AND vi.product_id=mlv.product_id AND vi.variant_id=mlv.variant_id
      LEFT JOIN product_images pi ON pi.company_id=p.company_id AND pi.product_id=p.id AND pi.is_primary=TRUE
      JOIN company_storefronts s ON s.company_id=l.company_id AND s.public_enabled=TRUE
      JOIN companies c ON c.id=l.company_id AND c.status='active'
      WHERE l.id=$1 AND l.public_enabled=TRUE AND l.status='published'
        AND p.deleted_at IS NULL
        AND ($2::bigint IS NULL OR (mlv.variant_id IS NOT NULL AND vi.id IS NOT NULL))
      ORDER BY pi.id LIMIT 1
    `,[listingId,variantId]);
    if(!result.rowCount)return res.status(404).end();
    res.set("Cache-Control","public, max-age=300");
    res.type(result.rows[0].mime_type).send(result.rows[0].image_data);
  } catch(error) {
    console.error("Marketplace product image:",error);
    res.status(500).end();
  }
});

// Gestion privée de la vitrine et des publications : réservée aux administrateurs et gérants.
app.get("/api/market/manage", requirePermission("market.manage"), async (req,res) => {
  try {
    const cid=companyId(req);
    const [store,products]=await Promise.all([
      pool.query("SELECT slug,public_enabled,display_name,description,contact_phone,public_address,city,delivery_available,pickup_available,logo_url,cover_url FROM company_storefronts WHERE company_id=$1",[cid]),
      pool.query(`
        SELECT p.id,p.name,p.product_code,p.category,p.stock,p.suggested_price,
               COALESCE((SELECT json_agg(json_build_object('id',pi.id,'primary',pi.is_primary) ORDER BY pi.is_primary DESC,pi.id)
                 FROM product_images pi WHERE pi.company_id=p.company_id AND pi.product_id=p.id),'[]'::json) AS images,
               l.id AS listing_id,l.public_enabled AS listing_enabled,l.status,l.featured,
               l.public_title,l.public_description,l.public_category,l.public_price_gnf,
               COALESCE((SELECT json_agg(json_build_object(
                 'id',v.id,'label',v.label,'sku',v.sku,'stock',v.stock,
                 'image_id',(SELECT vi.id FROM product_variant_images vi WHERE vi.company_id=v.company_id AND vi.variant_id=v.id),
                 'market_enabled',COALESCE(mlv.public_enabled,FALSE),
                 'market_price_gnf',mlv.public_price_gnf
               ) ORDER BY v.label,v.id) FROM product_variants v
                 LEFT JOIN market_listing_variants mlv ON mlv.company_id=v.company_id AND mlv.variant_id=v.id AND mlv.listing_id=l.id
                 WHERE v.company_id=p.company_id AND v.product_id=p.id AND v.active=TRUE),'[]'::json) AS variants
        FROM products p
        LEFT JOIN market_listings l ON l.company_id=p.company_id AND l.product_id=p.id
        WHERE p.company_id=$1 AND p.deleted_at IS NULL
        ORDER BY p.name
        LIMIT 1000
      `,[cid])
    ]);
    res.set("Cache-Control","no-store");
    res.json({storefront:store.rows[0]||null,products:products.rows});
  } catch(error) {
    console.error("Marketplace manage:",error);
    res.status(500).json({error:"Impossible de charger les paramètres MARKET."});
  }
});

app.put("/api/market/manage/storefront", requirePermission("market.manage"), async (req,res) => {
  const body=req.body||{},cid=companyId(req);
  const slug=String(body.slug||"").trim().toLowerCase();
  const displayName=String(body.displayName||"").trim().slice(0,160);
  const description=String(body.description||"").trim().slice(0,1200);
  const phone=String(body.contactPhone||"").trim().slice(0,40);
  const address=String(body.publicAddress||"").trim().slice(0,240);
  const city=String(body.city||"").trim().slice(0,100);
  const logoUrl=String(body.logoUrl||"").trim().slice(0,1000);
  const coverUrl=String(body.coverUrl||"").trim().slice(0,1000);
  const validImageUrl=value=>{if(!value)return true;try{const u=new URL(value);return u.protocol==="https:";}catch(_){return false;}};
  if(!validImageUrl(logoUrl)||!validImageUrl(coverUrl))return res.status(400).json({error:"Les images doivent utiliser une adresse HTTPS valide."});
  const enabled=body.publicEnabled===true;
  if(!/^[a-z0-9](?:[a-z0-9-]{1,78}[a-z0-9])$/.test(slug))return res.status(400).json({error:"Identifiant public invalide : utilisez 3 à 80 caractères, lettres sans accents, chiffres et tirets."});
  try {
    const result=await pool.query(`
      INSERT INTO company_storefronts(company_id,slug,public_enabled,display_name,description,contact_phone,public_address,city,delivery_available,pickup_available,logo_url,cover_url)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
      ON CONFLICT(company_id) DO UPDATE SET slug=EXCLUDED.slug,public_enabled=EXCLUDED.public_enabled,
        display_name=EXCLUDED.display_name,description=EXCLUDED.description,contact_phone=EXCLUDED.contact_phone,
        public_address=EXCLUDED.public_address,city=EXCLUDED.city,delivery_available=EXCLUDED.delivery_available,
        pickup_available=EXCLUDED.pickup_available,logo_url=EXCLUDED.logo_url,cover_url=EXCLUDED.cover_url,updated_at=NOW()
      RETURNING slug,public_enabled,display_name,description,contact_phone,public_address,city,delivery_available,pickup_available,logo_url,cover_url
    `,[cid,slug,enabled,displayName,description,phone,address,city,body.deliveryAvailable===true,body.pickupAvailable!==false,logoUrl,coverUrl]);
    res.set("Cache-Control","no-store");
    res.json({storefront:result.rows[0]});
  } catch(error) {
    if(error.code==="23505")return res.status(409).json({error:"Cet identifiant de boutique est déjà utilisé."});
    console.error("Marketplace storefront save:",error);
    res.status(500).json({error:"Impossible d'enregistrer la vitrine."});
  }
});

app.put("/api/market/manage/listings/:productId", requirePermission("market.manage"), async (req,res) => {
  const cid=companyId(req),productId=Number(req.params.productId),body=req.body||{};
  if(!Number.isSafeInteger(productId)||productId<1)return res.status(400).json({error:"Produit invalide."});
  const title=String(body.title||"").trim().slice(0,200);
  const description=body.description===undefined?null:String(body.description||"").trim().slice(0,1200);
  const category=body.category===undefined?null:String(body.category||"").trim().slice(0,100);
  const price=body.priceGnf===null||body.priceGnf===""?null:Number(body.priceGnf),publish=body.publish===true;
  if(price!==null&&(!Number.isSafeInteger(price)||price<0))return res.status(400).json({error:"Le prix public doit être un montant entier en GNF."});
  const variantItems=Array.isArray(body.variants)?body.variants:null;
  if(variantItems&&variantItems.length>200)return res.status(400).json({error:"Trop de variantes à publier."});
  const selected=variantItems?variantItems.filter(x=>x?.publish===true):[];
  const ids=selected.map(x=>Number(x.id));
  if(ids.some(id=>!Number.isSafeInteger(id)||id<1)||new Set(ids).size!==ids.length)return res.status(400).json({error:"Une variante sélectionnée est invalide ou répétée."});
  for(const item of selected){const vPrice=item.priceGnf===null||item.priceGnf===""?price:Number(item.priceGnf);if(vPrice!==null&&(!Number.isSafeInteger(vPrice)||vPrice<0))return res.status(400).json({error:"Le prix public de chaque variante doit être un montant entier en GNF."});}
  const client=await pool.connect();
  try{
    await client.query("BEGIN");
    const store=await client.query("SELECT public_enabled FROM company_storefronts WHERE company_id=$1",[cid]);
    if(publish&&(!store.rowCount||!store.rows[0].public_enabled))throw new Error("Activez d'abord votre vitrine publique.");
    const product=await client.query("SELECT id FROM products WHERE id=$1 AND company_id=$2 AND deleted_at IS NULL FOR UPDATE",[productId,cid]);
    if(!product.rowCount){await client.query("ROLLBACK");return res.status(404).json({error:"Produit introuvable dans votre entreprise."});}
    if(publish&&variantItems){
      const valid=await client.query(`SELECT v.id FROM product_variants v
        WHERE v.company_id=$1 AND v.product_id=$2 AND v.active=TRUE AND v.id=ANY($3::bigint[])
          AND EXISTS(SELECT 1 FROM product_variant_images vi WHERE vi.company_id=v.company_id AND vi.product_id=v.product_id AND vi.variant_id=v.id)`,
        [cid,productId,ids]);
      if(valid.rowCount!==ids.length)throw new Error("Chaque variante publiée doit être active et posséder sa propre photo principale.");
    }
    const result=await client.query(`
      INSERT INTO market_listings(company_id,product_id,public_enabled,status,public_title,public_description,public_category,public_price_gnf,featured,published_at)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,CASE WHEN $3 THEN NOW() ELSE NULL END)
      ON CONFLICT(company_id,product_id) DO UPDATE SET public_enabled=EXCLUDED.public_enabled,status=EXCLUDED.status,
        public_title=EXCLUDED.public_title,public_description=COALESCE(EXCLUDED.public_description,market_listings.public_description),
        public_category=COALESCE(EXCLUDED.public_category,market_listings.public_category),public_price_gnf=EXCLUDED.public_price_gnf,
        featured=EXCLUDED.featured,published_at=CASE WHEN EXCLUDED.public_enabled THEN COALESCE(market_listings.published_at,NOW()) ELSE NULL END,updated_at=NOW()
      RETURNING id,product_id,public_enabled,status,featured
    `,[cid,productId,publish,publish?"published":"draft",title,description,category,price,body.featured===true]);
    if(variantItems){
      for(const item of selected){
        const vPrice=item.priceGnf===null||item.priceGnf===""?price:Number(item.priceGnf);
        await client.query(`INSERT INTO market_listing_variants(company_id,product_id,listing_id,variant_id,public_enabled,public_price_gnf)
          VALUES($1,$2,$3,$4,TRUE,$5)
          ON CONFLICT(company_id,variant_id) DO UPDATE SET listing_id=EXCLUDED.listing_id,public_enabled=TRUE,public_price_gnf=EXCLUDED.public_price_gnf,updated_at=NOW()`,
          [cid,productId,result.rows[0].id,Number(item.id),vPrice]);
      }
      await client.query("UPDATE market_listing_variants SET public_enabled=FALSE,updated_at=NOW() WHERE company_id=$1 AND listing_id=$2 AND NOT(variant_id=ANY($3::bigint[]))",
        [cid,result.rows[0].id,ids]);
    }
    await client.query("COMMIT");
    res.json({listing:result.rows[0],publishedVariants:ids.length});
  }catch(error){
    await client.query("ROLLBACK").catch(()=>{});
    if(error.message&&/vitrine publique|photo principale|variante/i.test(error.message))return res.status(400).json({error:error.message});
    console.error("Marketplace listing save:",error);
    res.status(500).json({error:"Impossible d'enregistrer cette publication."});
  }finally{client.release();}
});

// Services MARKET : prestations indépendantes du catalogue physique et sans incidence sur le stock.
app.get("/api/market/services",async(req,res)=>{
  const q=String(req.query.q||"").trim().slice(0,100),city=String(req.query.city||"").trim().slice(0,80),shop=String(req.query.shop||"").trim().toLowerCase().slice(0,80);
  try{
    const result=await pool.query(`
      SELECT s.id,s.title,s.description,s.category,s.pricing_mode,s.price_gnf,
             f.slug AS shop_slug,COALESCE(NULLIF(f.display_name,''),c.name) AS shop_name,f.city,c.business_type
      FROM market_services s JOIN companies c ON c.id=s.company_id AND c.status='active'
      LEFT JOIN company_storefronts f ON f.company_id=s.company_id AND f.public_enabled=TRUE
      WHERE s.public_enabled=TRUE AND s.status='published'
        AND ($1='' OR (s.title ILIKE '%'||$1||'%' OR s.description ILIKE '%'||$1||'%' OR s.category ILIKE '%'||$1||'%'))
        AND ($2='' OR COALESCE(f.city,'') ILIKE '%'||$2||'%')
        AND ($3='' OR f.slug=$3)
      ORDER BY s.updated_at DESC LIMIT 100
    `,[q,city,shop]);
    res.set("Cache-Control","public, max-age=20, stale-while-revalidate=40");
    res.json({services:result.rows});
  }catch(error){console.error("Marketplace services:",error);res.status(500).json({error:"Impossible de charger les services."});}
});
const createMarketServiceRequest=async(req,res)=>{
  const serviceId=Number(req.body?.serviceId),name=String(req.body?.customerName||"").trim().slice(0,120),
    phone=String(req.body?.customerPhone||"").trim().slice(0,40),message=String(req.body?.message||"").trim().slice(0,1200);
  if(!Number.isSafeInteger(serviceId)||serviceId<1||name.length<2||phone.length<6)
    return res.status(400).json({error:"Indiquez le service, votre nom et un téléphone valide."});
  try{
    const rate=await consumeAuthRateLimit("market-service-request-ip",String(req.ip||req.socket?.remoteAddress||"unknown"),8,900);
    if(!rate.allowed)return res.status(429).json({error:"Trop de demandes. Réessayez dans quelques minutes."});
    const service=await pool.query("SELECT id,company_id FROM market_services WHERE id=$1 AND public_enabled=TRUE AND status='published'",[serviceId]);
    if(!service.rowCount)return res.status(404).json({error:"Ce service n'est plus disponible."});
    const customerAccountId=req.session.user?.accountType==='customer'?Number(req.session.user.id):null;
    if(req.session.user?.accountType==='customer'){
      const validCustomer=await pool.query("SELECT id FROM customer_accounts WHERE id=$1 AND active=TRUE",[customerAccountId]);
      if(!validCustomer.rowCount)return res.status(401).json({error:"Votre compte client n'est plus actif. Reconnectez-vous."});
    }
    const result=await pool.query(`INSERT INTO market_service_requests(company_id,customer_account_id,service_id,customer_name,customer_phone,customer_message)
      VALUES($1,$2,$3,$4,$5,$6) RETURNING id,status,created_at`,
      [service.rows[0].company_id,customerAccountId,serviceId,name,phone,message]);
    res.status(201).json({request:result.rows[0],confirmationRequired:true});
  }catch(error){console.error("Marketplace service request:",error);res.status(500).json({error:"Impossible d'envoyer votre demande."});}
};
app.post("/api/market/service-requests",createMarketServiceRequest);
app.post("/api/customer/market/service-requests",requireCustomerAuth,createMarketServiceRequest);

app.get("/api/market/manage/services",requirePermission("market.manage"),async(req,res)=>{
  try{
    const result=await pool.query("SELECT id,title,description,category,pricing_mode,price_gnf,public_enabled,status FROM market_services WHERE company_id=$1 ORDER BY updated_at DESC",[companyId(req)]);
    res.set("Cache-Control","no-store");res.json({services:result.rows});
  }catch(error){console.error("Market manage services:",error);res.status(500).json({error:"Impossible de charger vos services."});}
});
app.post("/api/market/manage/services",requirePermission("market.manage"),async(req,res)=>{
  const b=req.body||{},title=String(b.title||"").trim().slice(0,160),description=String(b.description||"").trim().slice(0,1200),
    category=String(b.category||"Service").trim().slice(0,100)||"Service",mode=String(b.pricingMode||"quote"),
    price=b.priceGnf===""||b.priceGnf===null||b.priceGnf===undefined?null:Number(b.priceGnf),publish=b.publish===true;
  if(title.length<2||!["fixed","from","quote"].includes(mode)||(mode!=="quote"&&(!Number.isSafeInteger(price)||price<0)))
    return res.status(400).json({error:"Vérifiez le titre et le tarif du service."});
  try{
    const r=await pool.query(`INSERT INTO market_services(company_id,title,description,category,pricing_mode,price_gnf,public_enabled,status)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
      [companyId(req),title,description,category,mode,price,publish,publish?"published":"draft"]);
    res.status(201).json({service:r.rows[0]});
  }catch(error){console.error("Market service create:",error);res.status(500).json({error:"Impossible d'enregistrer ce service."});}
});
app.put("/api/market/manage/services/:serviceId",requirePermission("market.manage"),async(req,res)=>{
  const id=Number(req.params.serviceId),b=req.body||{},title=String(b.title||"").trim().slice(0,160),
    description=String(b.description||"").trim().slice(0,1200),category=String(b.category||"Service").trim().slice(0,100)||"Service",
    mode=String(b.pricingMode||"quote"),price=b.priceGnf===""||b.priceGnf===null||b.priceGnf===undefined?null:Number(b.priceGnf),publish=b.publish===true;
  if(!Number.isSafeInteger(id)||id<1||title.length<2||!["fixed","from","quote"].includes(mode)||(mode!=="quote"&&(!Number.isSafeInteger(price)||price<0)))
    return res.status(400).json({error:"Vérifiez les informations du service."});
  try{
    const r=await pool.query(`UPDATE market_services SET title=$1,description=$2,category=$3,pricing_mode=$4,price_gnf=$5,
      public_enabled=$6,status=$7,updated_at=NOW() WHERE id=$8 AND company_id=$9 RETURNING *`,
      [title,description,category,mode,price,publish,publish?"published":"draft",id,companyId(req)]);
    if(!r.rowCount)return res.status(404).json({error:"Service introuvable dans votre entreprise."});
    res.json({service:r.rows[0]});
  }catch(error){console.error("Market service update:",error);res.status(500).json({error:"Impossible de modifier ce service."});}
});
app.get("/api/market/manage/service-requests",requirePermission("market.manage"),async(req,res)=>{
  try{
    const r=await pool.query(`SELECT r.id,r.service_id,r.customer_name,r.customer_phone,r.customer_message,r.status,r.merchant_note,r.created_at,s.title AS service_title
      FROM market_service_requests r JOIN market_services s ON s.id=r.service_id AND s.company_id=r.company_id
      WHERE r.company_id=$1 ORDER BY r.created_at DESC LIMIT 200`,[companyId(req)]);
    res.set("Cache-Control","no-store");res.json({requests:r.rows});
  }catch(error){console.error("Market service requests:",error);res.status(500).json({error:"Impossible de charger les demandes de services."});}
});
app.put("/api/market/manage/service-requests/:requestId",requirePermission("market.manage"),async(req,res)=>{
  const id=Number(req.params.requestId),status=String(req.body?.status||""),note=String(req.body?.note||"").trim().slice(0,1000);
  if(!Number.isSafeInteger(id)||id<1||!["accepted","contacted","quoted","declined","completed"].includes(status))
    return res.status(400).json({error:"Statut de demande invalide."});
  try{
    const r=await pool.query("UPDATE market_service_requests SET status=$1,merchant_note=$2,updated_at=NOW() WHERE id=$3 AND company_id=$4 RETURNING id,status",
      [status,note,id,companyId(req)]);
    if(!r.rowCount)return res.status(404).json({error:"Demande introuvable dans votre entreprise."});
    res.json({request:r.rows[0]});
  }catch(error){console.error("Market service request update:",error);res.status(500).json({error:"Impossible de mettre à jour la demande."});}
});

// Commandes MARKET : une commande distincte par entreprise, sans paiement ni mouvement de stock à cette étape.
const createMarketOrders = async (req,res) => {
  const body=req.body||{},checkoutKey=String(body.checkoutKey||"").trim(),trackingToken=String(body.trackingToken||"").trim();
  const customerName=String(body.customerName||"").trim().slice(0,120),customerPhone=String(body.customerPhone||"").trim().slice(0,40);
  const deliveryMethod=String(body.deliveryMethod||"pickup"),deliveryAddress=String(body.deliveryAddress||"").trim().slice(0,300),customerNote=String(body.customerNote||"").trim().slice(0,1000);
  const rawItems=Array.isArray(body.items)?body.items:[];
  if(checkoutKey.length<16||checkoutKey.length>120||trackingToken.length<32||trackingToken.length>128)return res.status(400).json({error:"Session de commande invalide. Actualisez le panier."});
  if(customerName.length<2||customerPhone.length<6)return res.status(400).json({error:"Renseignez votre nom et un numéro de téléphone valide."});
  if(!["pickup","delivery"].includes(deliveryMethod))return res.status(400).json({error:"Mode de réception invalide."});
  if(deliveryMethod==="delivery"&&deliveryAddress.length<5)return res.status(400).json({error:"Précisez l'adresse ou le quartier de livraison."});
  if(!rawItems.length||rawItems.length>30)return res.status(400).json({error:"Votre panier doit contenir entre 1 et 30 références."});
  const itemsMap=new Map();
  for(const item of rawItems){
    const listingId=Number(item?.listingId),variantId=item?.variantId==null||item.variantId===""?null:Number(item.variantId),quantity=Number(item?.quantity);
    if(!Number.isSafeInteger(listingId)||listingId<1||(variantId!==null&&(!Number.isSafeInteger(variantId)||variantId<1))||!Number.isSafeInteger(quantity)||quantity<1||quantity>100)return res.status(400).json({error:"Un produit, une variante ou une quantité du panier est invalide."});
    const key=listingId+":"+(variantId||0),current=itemsMap.get(key);itemsMap.set(key,{listingId,variantId,quantity:(current?.quantity||0)+quantity});
  }
  if([...itemsMap.values()].some(x=>x.quantity>100))return res.status(400).json({error:"La quantité demandée est trop élevée."});
  const normalizedItems=[...itemsMap.values()].sort((a,b)=>a.listingId-b.listingId||(a.variantId||0)-(b.variantId||0));
  const requestFingerprint=createHash("sha256").update(JSON.stringify({customerName,customerPhone,deliveryMethod,deliveryAddress,customerNote,items:normalizedItems})).digest("hex");
  const trackingHash=createHash("sha256").update(trackingToken).digest("hex");
  try{const rate=await consumeAuthRateLimit("market-checkout-ip",String(req.ip||req.socket?.remoteAddress||"unknown"),12,900);if(!rate.allowed)return res.status(429).json({error:"Trop de demandes de commande. Réessayez dans quelques minutes."});}
  catch(error){console.error("Marketplace checkout rate limit:",error);return res.status(503).json({error:"Le service de commande est temporairement indisponible."});}
  const client=await pool.connect();
  try{
    await client.query("BEGIN");
    const prior=await client.query("SELECT id,company_id,status,subtotal_gnf,created_at FROM market_orders WHERE checkout_key=$1 AND tracking_token_hash=$2 ORDER BY id",[checkoutKey,trackingHash]);
    if(prior.rowCount){
      const fingerprint=await client.query("SELECT bool_and(request_fingerprint=$3) AS matches FROM market_orders WHERE checkout_key=$1 AND tracking_token_hash=$2",[checkoutKey,trackingHash,requestFingerprint]);
      if(!fingerprint.rows[0]?.matches){await client.query("ROLLBACK");return res.status(409).json({error:"Cette référence de commande a déjà été utilisée pour un autre panier."});}
      await client.query("COMMIT");return res.json({orders:prior.rows,trackingToken,duplicate:true});
    }
    const listingIds=[...new Set(normalizedItems.map(x=>x.listingId))];
    const locked=await client.query(`
      SELECT l.id AS listing_id,l.company_id,l.product_id,COALESCE(l.public_title,p.name) AS title,
        COALESCE(l.public_price_gnf,p.suggested_price)::bigint AS price_gnf,p.stock,p.attributes,
        s.delivery_available,s.pickup_available,c.status AS company_status
      FROM market_listings l JOIN products p ON p.id=l.product_id AND p.company_id=l.company_id
      JOIN company_storefronts s ON s.company_id=l.company_id AND s.public_enabled=TRUE
      JOIN companies c ON c.id=l.company_id
      WHERE l.id=ANY($1::bigint[]) AND l.public_enabled=TRUE AND l.status='published'
        AND p.deleted_at IS NULL AND c.status='active'
      ORDER BY l.company_id,l.product_id FOR UPDATE OF p
    `,[listingIds]);
    const byListing=new Map(locked.rows.map(row=>[Number(row.listing_id),row]));
    if(byListing.size!==listingIds.length)throw new Error("Un ou plusieurs produits ne sont plus publiés ou disponibles. Actualisez votre panier.");
    const prepared=[],stockNeeds=new Map();
    for(const item of normalizedItems){
      const row=byListing.get(item.listingId);
      if(deliveryMethod==="delivery"&&!row.delivery_available)throw new Error("Une boutique de votre panier ne propose pas la livraison. Choisissez le retrait ou retirez ses produits.");
      if(deliveryMethod==="pickup"&&!row.pickup_available)throw new Error("Une boutique de votre panier ne propose pas le retrait. Contactez-la avant de commander.");
      let price=Number(row.price_gnf),variantLabel=null,variantId=null,stockKey="p:"+row.company_id+":"+row.product_id,available=Number(row.stock);
      if(item.variantId){
        const variant=await client.query(`
          SELECT v.id,v.label,v.sku,v.stock,COALESCE(mlv.public_price_gnf,l.public_price_gnf,p.suggested_price)::bigint AS price_gnf
          FROM product_variants v
          JOIN market_listing_variants mlv ON mlv.company_id=v.company_id AND mlv.product_id=v.product_id AND mlv.variant_id=v.id
          JOIN market_listings l ON l.id=mlv.listing_id AND l.company_id=mlv.company_id
          JOIN products p ON p.id=l.product_id AND p.company_id=l.company_id
          WHERE v.id=$1 AND v.company_id=$2 AND v.product_id=$3 AND l.id=$4
            AND v.active=TRUE AND mlv.public_enabled=TRUE AND l.public_enabled=TRUE AND l.status='published'
          FOR UPDATE OF v
        `,[item.variantId,row.company_id,row.product_id,item.listingId]);
        if(!variant.rowCount)throw new Error("La couleur ou la variante choisie n'est plus publiée. Actualisez le panier.");
        variantId=Number(variant.rows[0].id);variantLabel=String(variant.rows[0].label||variant.rows[0].sku||"Variante");
        price=Number(variant.rows[0].price_gnf);available=Number(variant.rows[0].stock);stockKey="v:"+row.company_id+":"+variantId;
      }else{
        const active=await client.query("SELECT 1 FROM product_variants WHERE company_id=$1 AND product_id=$2 AND active=TRUE LIMIT 1",[row.company_id,row.product_id]);
        if(active.rowCount)throw new Error("Choisissez la couleur, la taille ou la variante exacte avant d'envoyer la demande.");
      }
      if(!Number.isSafeInteger(price)||price<0)throw new Error("Le prix public d'un produit est invalide. Contactez la boutique.");
      const needed=(stockNeeds.get(stockKey)||0)+item.quantity;stockNeeds.set(stockKey,needed);
      if(needed>available)throw new Error("Stock insuffisant pour "+row.title+(variantLabel?" ("+variantLabel+")":"")+". La boutique doit confirmer la disponibilité.");
      if(row.attributes?.track_serials)throw new Error("Un produit suivi par IMEI ou numéro de série nécessite une validation individuelle en boutique.");
      prepared.push({...item,row,variantId,variantLabel,price,lineTotal:safeGnfProduct(price,item.quantity,'Montant de la demande MARKET')});
    }
    const grouped=new Map();
    for(const line of prepared){const cid=Number(line.row.company_id);if(!grouped.has(cid))grouped.set(cid,[]);grouped.get(cid).push(line);}
    const orders=[];
    for(const [cid,lines] of grouped){
      const subtotal=lines.reduce((sum,line)=>safeGnfSum(sum,line.lineTotal,'Total de la commande MARKET'),0);
      if(!Number.isSafeInteger(subtotal)||subtotal<0)throw new Error("Le total de la commande est invalide.");
      const customerAccountId=req.session.user?.accountType==='customer'?Number(req.session.user.id):null;
      if(req.session.user?.accountType==='customer'){const validCustomer=await client.query("SELECT id FROM customer_accounts WHERE id=$1 AND active=TRUE",[customerAccountId]);if(!validCustomer.rowCount)throw new Error("Votre compte client n'est plus actif. Reconnectez-vous.");}
      const order=await client.query(`
        INSERT INTO market_orders(company_id,customer_account_id,checkout_key,tracking_token_hash,request_fingerprint,customer_name,customer_phone,delivery_method,delivery_address,customer_note,subtotal_gnf,status)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'pending') RETURNING id,company_id,status,subtotal_gnf,created_at
      `,[cid,customerAccountId,checkoutKey,trackingHash,requestFingerprint,customerName,customerPhone,deliveryMethod,deliveryMethod==="delivery"?deliveryAddress:null,customerNote,subtotal]);
      for(const line of lines){
        const title=line.variantLabel?line.row.title+" — "+line.variantLabel:line.row.title;
        await client.query(`
          INSERT INTO market_order_items(company_id,order_id,product_id,listing_id,variant_id,product_title,quantity,unit_price_gnf,line_total_gnf)
          VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)
        `,[cid,order.rows[0].id,line.row.product_id,line.listingId,line.variantId,title,line.quantity,line.price,line.lineTotal]);
      }
      orders.push(order.rows[0]);
    }
    await client.query("COMMIT");res.status(201).json({orders,trackingToken,confirmationRequired:true});
  }catch(error){
    await client.query("ROLLBACK").catch(()=>{});
    if(error.code==="23505"){
      const existing=await client.query("SELECT id,company_id,status,subtotal_gnf,created_at,request_fingerprint FROM market_orders WHERE checkout_key=$1 AND tracking_token_hash=$2 ORDER BY id",[checkoutKey,trackingHash]).catch(()=>({rows:[]}));
      if(existing.rows.length){if(existing.rows.some(row=>row.request_fingerprint!==requestFingerprint))return res.status(409).json({error:"Cette référence de commande a déjà été utilisée pour un autre panier."});return res.json({orders:existing.rows.map(({id,company_id,status,subtotal_gnf,created_at})=>({id,company_id,status,subtotal_gnf,created_at})),trackingToken,duplicate:true});}
      return res.status(409).json({error:"Cette commande est déjà en cours de traitement. Consultez son suivi."});
    }
    if(error.message&&/panier|Stock insuffisant|prix public|variante|couleur|taille|IMEI|numéro de série|quantité|commande|boutique|livraison|retrait/i.test(error.message))return res.status(400).json({error:error.message});
    console.error("Marketplace order:",error);res.status(500).json({error:"Impossible d'envoyer votre demande de commande."});
  }finally{client.release();}
};
app.post("/api/market/orders",createMarketOrders);
app.post("/api/customer/market/orders",requireCustomerAuth,createMarketOrders);

app.get("/api/market/orders/track/:token",async(req,res)=>{
  const token=String(req.params.token||"");
  if(token.length<32||token.length>128)return res.status(404).json({error:"Suivi introuvable."});
  const hash=createHash("sha256").update(token).digest("hex");
  try{
    const result=await pool.query(`
      SELECT o.id,o.status,o.subtotal_gnf,o.delivery_method,o.delivery_address,o.merchant_note,o.created_at,
             COALESCE(NULLIF(s.display_name,''),c.name) AS shop_name,s.city,
             COALESCE(json_agg(json_build_object('title',i.product_title,'quantity',i.quantity,'unitPrice',i.unit_price_gnf,'lineTotal',i.line_total_gnf) ORDER BY i.id)
               FILTER(WHERE i.id IS NOT NULL),'[]'::json) AS items
      FROM market_orders o
      JOIN companies c ON c.id=o.company_id
      LEFT JOIN company_storefronts s ON s.company_id=o.company_id
      LEFT JOIN market_order_items i ON i.company_id=o.company_id AND i.order_id=o.id
      WHERE o.tracking_token_hash=$1
      GROUP BY o.id,s.display_name,c.name,s.city
      ORDER BY o.id
    `,[hash]);
    if(!result.rowCount)return res.status(404).json({error:"Aucune commande ne correspond à ce code de suivi."});
    res.set("Cache-Control","no-store");
    res.json({orders:result.rows});
  }catch(error){console.error("Marketplace order tracking:",error);res.status(500).json({error:"Impossible de consulter ce suivi."});}
});

app.get("/api/market/manage/orders",requirePermission("market.manage"),async(req,res)=>{
  try{
    const result=await pool.query(`
      SELECT o.id,o.customer_name,o.customer_phone,o.delivery_method,o.delivery_address,o.customer_note,
             o.subtotal_gnf,o.status,o.merchant_note,o.created_at,o.contacted_at,
             COALESCE(json_agg(json_build_object('title',i.product_title,'quantity',i.quantity,'unitPrice',i.unit_price_gnf,'lineTotal',i.line_total_gnf) ORDER BY i.id)
               FILTER(WHERE i.id IS NOT NULL),'[]'::json) AS items
      FROM market_orders o LEFT JOIN market_order_items i
        ON i.company_id=o.company_id AND i.order_id=o.id
      WHERE o.company_id=$1
      GROUP BY o.id ORDER BY o.created_at DESC LIMIT 200
    `,[companyId(req)]);
    res.set("Cache-Control","no-store");
    res.json({orders:result.rows});
  }catch(error){console.error("Marketplace merchant orders:",error);res.status(500).json({error:"Impossible de charger les commandes MARKET."});}
});

app.put("/api/market/manage/orders/:orderId",requirePermission("market.manage"),async(req,res)=>{
  const orderId=Number(req.params.orderId),status=String(req.body?.status||"");
  const note=String(req.body?.note||"").trim().slice(0,500);
  if(!Number.isSafeInteger(orderId)||orderId<1)return res.status(400).json({error:"Commande invalide."});
  if(!["accepted","contacted","declined"].includes(status))return res.status(400).json({error:"Statut de commande invalide."});
  if(status==="declined"&&!note)return res.status(400).json({error:"Indiquez le motif du refus."});
  try{
    const result=await pool.query(`
      UPDATE market_orders SET status=$1,merchant_note=$2,
        contacted_at=CASE WHEN $1='contacted' THEN NOW() ELSE contacted_at END,updated_at=NOW()
      WHERE id=$3 AND company_id=$4 AND status='pending'
      RETURNING id,status,merchant_note,contacted_at
    `,[status,note||null,orderId,companyId(req)]);
    if(!result.rowCount)return res.status(409).json({error:"Commande introuvable ou déjà traitée."});
    res.json({order:result.rows[0]});
  }catch(error){console.error("Marketplace order update:",error);res.status(500).json({error:"Impossible de mettre à jour cette commande."});}
});

app.get("/api/products", requirePermission("products.view"), async (req, res) => {
  try {
    const result = await pool.query(`SELECT p.*,
      (SELECT pi.id FROM product_images pi WHERE pi.company_id=p.company_id AND pi.product_id=p.id AND pi.is_primary=true ORDER BY pi.id LIMIT 1) AS primary_image_id,
      COALESCE((SELECT json_agg(vv ORDER BY vv.sku,vv.id) FROM (SELECT v.*, (SELECT vi.id FROM product_variant_images vi WHERE vi.company_id=v.company_id AND vi.product_id=v.product_id AND vi.variant_id=v.id) AS image_id FROM product_variants v WHERE v.company_id=p.company_id AND v.product_id=p.id AND v.active=true) vv),'[]'::json) AS variants
      FROM products p WHERE p.company_id = $1 AND p.deleted_at IS NULL ORDER BY p.name`, [companyId(req)]);
    res.json(result.rows);
  } catch (error) {
    console.error("Erreur liste produits :", error);
    res.status(500).json({ error: "Impossible de charger les produits." });
  }
});


app.get("/api/products/:id/images", requirePermission("products.view"), async (req,res) => {
  const productId=Number(req.params.id);
  if(!Number.isSafeInteger(productId)||productId<1)return res.status(400).json({error:"Produit invalide."});
  try{
    const rows=await pool.query("SELECT id,mime_type,is_primary,created_at FROM product_images WHERE company_id=$1 AND product_id=$2 ORDER BY is_primary DESC,id",[companyId(req),productId]);
    res.json(rows.rows.map(row=>({...row,url:`/api/products/${productId}/images/${row.id}`})));
  }catch(error){console.error("Photos du produit :",error);res.status(500).json({error:"Impossible de charger les photos du produit."});}
});
app.get("/api/products/:id/images/:imageId", requirePermission("products.view"), async (req,res) => {
  const productId=Number(req.params.id),imageId=Number(req.params.imageId);
  if(!Number.isSafeInteger(productId)||productId<1||!Number.isSafeInteger(imageId)||imageId<1)return res.status(400).end();
  try{
    const row=await pool.query("SELECT mime_type,image_data FROM product_images WHERE id=$1 AND company_id=$2 AND product_id=$3",[imageId,companyId(req),productId]);
    if(!row.rowCount)return res.status(404).end();
    res.set("Cache-Control","private, max-age=86400");
    res.type(row.rows[0].mime_type).send(row.rows[0].image_data);
  }catch(error){console.error("Lecture photo produit :",error);res.status(500).end();}
});
app.post("/api/products/:id/images", requirePermission("products.manage"), async (req,res) => {
  const productId=Number(req.params.id),images=Array.isArray(req.body?.images)?req.body.images:[];
  if(!Number.isSafeInteger(productId)||productId<1)return res.status(400).json({error:"Produit invalide."});
  if(!images.length||images.length>5)return res.status(400).json({error:"Ajoutez entre 1 et 5 photos par envoi."});
  const prepared=[];
  for(const dataUrl of images){
    if(typeof dataUrl!=="string")return res.status(400).json({error:"Format de photo invalide."});
    const match=/^data:(image\/(?:webp|jpeg|png));base64,([A-Za-z0-9+/]+={0,2})$/.exec(dataUrl);
    if(!match)return res.status(400).json({error:"Format accepté : JPG, PNG ou WebP."});
    const bytes=Buffer.from(match[2],"base64");
    if(!bytes.length||bytes.length>500*1024)return res.status(413).json({error:"Chaque photo optimisée doit faire 500 Ko maximum."});
    prepared.push({mime:match[1],bytes});
  }
  const client=await pool.connect();
  try{
    await client.query("BEGIN");
    const cid=companyId(req);
    const product=await client.query("SELECT id FROM products WHERE id=$1 AND company_id=$2 AND deleted_at IS NULL FOR UPDATE",[productId,cid]);
    if(!product.rowCount)throw Object.assign(new Error("Produit introuvable dans votre entreprise."),{status:404});
    const count=await client.query("SELECT COUNT(*)::int AS count FROM product_images WHERE company_id=$1 AND product_id=$2",[cid,productId]);
    if(count.rows[0].count+prepared.length>5)throw Object.assign(new Error("Un produit peut contenir au maximum 5 photos."),{status:400});
    const saved=[];
    for(let i=0;i<prepared.length;i++){
      const item=prepared[i],primary=count.rows[0].count===0&&i===0;
      const row=await client.query("INSERT INTO product_images(company_id,product_id,mime_type,image_data,is_primary) VALUES($1,$2,$3,$4,$5) RETURNING id,mime_type,is_primary,created_at",[cid,productId,item.mime,item.bytes,primary]);
      saved.push({...row.rows[0],url:`/api/products/${productId}/images/${row.rows[0].id}`});
    }
    await client.query("COMMIT");
    res.status(201).json(saved);
  }catch(error){
    await client.query("ROLLBACK").catch(()=>{});
    res.status(error.status||500).json({error:error.status?error.message:"Impossible d’enregistrer les photos du produit."});
  }finally{client.release();}
});
app.put("/api/products/:id/images/:imageId/primary", requirePermission("products.manage"), async (req,res) => {
  const productId=Number(req.params.id),imageId=Number(req.params.imageId),cid=companyId(req);
  if(!Number.isSafeInteger(productId)||productId<1||!Number.isSafeInteger(imageId)||imageId<1)return res.status(400).json({error:"Photo invalide."});
  const client=await pool.connect();
  try{
    await client.query("BEGIN");
    const selected=await client.query("SELECT id FROM product_images WHERE id=$1 AND company_id=$2 AND product_id=$3",[imageId,cid,productId]);
    if(!selected.rowCount)throw Object.assign(new Error("Photo introuvable."),{status:404});
    await client.query("UPDATE product_images SET is_primary=false WHERE company_id=$1 AND product_id=$2",[cid,productId]);
    await client.query("UPDATE product_images SET is_primary=true WHERE id=$1 AND company_id=$2 AND product_id=$3",[imageId,cid,productId]);
    await client.query("COMMIT");res.json({success:true});
  }catch(error){await client.query("ROLLBACK").catch(()=>{});res.status(error.status||500).json({error:error.status?error.message:"Impossible de définir la photo principale."});}
  finally{client.release();}
});
app.delete("/api/products/:id/images/:imageId", requirePermission("products.manage"), async (req,res) => {
  const productId=Number(req.params.id),imageId=Number(req.params.imageId),cid=companyId(req);
  if(!Number.isSafeInteger(productId)||productId<1||!Number.isSafeInteger(imageId)||imageId<1)return res.status(400).json({error:"Photo invalide."});
  const client=await pool.connect();
  try{
    await client.query("BEGIN");
    const removed=await client.query("DELETE FROM product_images WHERE id=$1 AND company_id=$2 AND product_id=$3 RETURNING is_primary",[imageId,cid,productId]);
    if(!removed.rowCount)throw Object.assign(new Error("Photo introuvable."),{status:404});
    if(removed.rows[0].is_primary){
      const next=await client.query("SELECT id FROM product_images WHERE company_id=$1 AND product_id=$2 ORDER BY id LIMIT 1",[cid,productId]);
      if(next.rowCount)await client.query("UPDATE product_images SET is_primary=true WHERE id=$1",[next.rows[0].id]);
    }
    await client.query("COMMIT");res.json({success:true});
  }catch(error){await client.query("ROLLBACK").catch(()=>{});res.status(error.status||500).json({error:error.status?error.message:"Impossible de supprimer cette photo."});}
  finally{client.release();}
});

app.get("/api/products/:id/variants/:variantId/image",requirePermission("products.view"),async(req,res)=>{
 const productId=Number(req.params.id),variantId=Number(req.params.variantId);
 if(!Number.isSafeInteger(productId)||productId<1||!Number.isSafeInteger(variantId)||variantId<1)return res.status(400).end();
 try{
  const r=await pool.query("SELECT mime_type,image_data FROM product_variant_images WHERE company_id=$1 AND product_id=$2 AND variant_id=$3",[companyId(req),productId,variantId]);
  if(!r.rowCount)return res.status(404).end();
  res.set("Cache-Control","private, max-age=86400");res.type(r.rows[0].mime_type).send(r.rows[0].image_data);
 }catch(e){console.error("Photo de variante :",e);res.status(500).end();}
});
app.put("/api/products/:id/variants/:variantId/image",requirePermission("products.manage"),async(req,res)=>{
 const productId=Number(req.params.id),variantId=Number(req.params.variantId),dataUrl=req.body?.image;
 if(!Number.isSafeInteger(productId)||productId<1||!Number.isSafeInteger(variantId)||variantId<1)return res.status(400).json({error:"Variante invalide."});
 if(typeof dataUrl!=="string")return res.status(400).json({error:"Sélectionnez une photo pour cette variante."});
 const match=/^data:(image\/(?:webp|jpeg|png));base64,([A-Za-z0-9+/]+={0,2})$/.exec(dataUrl);
 if(!match)return res.status(400).json({error:"Format accepté : JPG, PNG ou WebP."});
 const bytes=Buffer.from(match[2],"base64");
 if(!bytes.length||bytes.length>500*1024)return res.status(413).json({error:"La photo optimisée doit faire 500 Ko maximum."});
 try{
  const variant=await pool.query("SELECT id FROM product_variants WHERE id=$1 AND company_id=$2 AND product_id=$3 AND active=true",[variantId,companyId(req),productId]);
  if(!variant.rowCount)return res.status(404).json({error:"Variante introuvable dans votre entreprise."});
  await pool.query("INSERT INTO product_variant_images(company_id,product_id,variant_id,mime_type,image_data) VALUES($1,$2,$3,$4,$5) ON CONFLICT(company_id,variant_id) DO UPDATE SET mime_type=EXCLUDED.mime_type,image_data=EXCLUDED.image_data,created_at=NOW()",[companyId(req),productId,variantId,match[1],bytes]);
  res.json({success:true,imageUrl:"/api/products/"+productId+"/variants/"+variantId+"/image"});
 }catch(e){console.error("Enregistrement photo variante :",e);res.status(500).json({error:"Impossible d’enregistrer la photo de cette variante."});}
});
app.get("/api/products/:id/variants",requirePermission("products.view"),async(req,res)=>{
 const r=await pool.query("SELECT * FROM product_variants WHERE company_id=$1 AND product_id=$2 AND active=true ORDER BY sku,id",[companyId(req),Number(req.params.id)]);
 res.json(r.rows);
});
app.put("/api/products/:id/variants",requirePermission("products.manage"),async(req,res)=>{
 const productId=Number(req.params.id),items=Array.isArray(req.body?.variants)?req.body.variants:[];
 if(!Number.isInteger(productId)||productId<=0||items.length>200)return res.status(400).json({error:"Produit ou liste de variantes invalide."});
 const c=await pool.connect();
 try{
  await c.query("BEGIN");
  const cid=companyId(req);
  const product=await c.query("SELECT id FROM products WHERE id=$1 AND company_id=$2 AND deleted_at IS NULL FOR UPDATE",[productId,cid]);
  if(!product.rowCount)throw new Error("Produit introuvable dans cette entreprise.");
  const seen=new Set(),saved=[];
  for(const item of items){
   const sku=String(item.sku||"").trim().slice(0,80),label=String(item.label||"").trim().slice(0,120);
   const stock=Number(item.stock??0),minStock=Number(item.minStock??0);
   if(!label||!sku||seen.has(sku.toLowerCase())||![stock,minStock].every(Number.isSafeInteger)||stock<0||minStock<0)throw new Error("Chaque variante doit avoir un libellé, une référence unique et des quantités entières positives ou nulles.");
   seen.add(sku.toLowerCase());
   const optionValues=item.optionValues&&typeof item.optionValues==="object"&&!Array.isArray(item.optionValues)?item.optionValues:{};
   let row;
   if(item.id){
    row=await c.query("UPDATE product_variants SET sku=$1,label=$2,option_values=$3::jsonb,min_stock=$4,active=true,updated_at=NOW() WHERE id=$5 AND company_id=$6 AND product_id=$7 RETURNING *",[sku,label,JSON.stringify(optionValues),minStock,Number(item.id),cid,productId]);
    if(!row.rowCount)throw new Error("Une variante sélectionnée n’appartient pas à ce produit.");
    if(Number(row.rows[0].stock)!==stock)throw new Error("Le stock d’une variante existante se modifie uniquement depuis Gestion du stock, pas depuis le catalogue.");
   }else{
    row=await c.query("INSERT INTO product_variants(company_id,product_id,sku,label,option_values,stock,min_stock,purchase_price,sale_price) VALUES($1,$2,$3,$4,$5::jsonb,0,$6,0,0) RETURNING *",[cid,productId,sku,label,JSON.stringify(optionValues),minStock]);
   }
   saved.push(row.rows[0]);
  }
  const savedIds=saved.map(x=>Number(x.id));
  const omitted=await c.query("SELECT COUNT(*)::int AS count FROM product_variants WHERE company_id=$1 AND product_id=$2 AND active=true AND NOT(id=ANY($3::bigint[])) AND stock>0",[cid,productId,savedIds]);
  if(omitted.rows[0].count)throw new Error("Impossible de retirer une variante qui possède encore du stock. Écoulez ou ajustez son stock depuis Gestion du stock avant de la retirer.");
  await c.query("UPDATE product_variants SET active=false,updated_at=NOW() WHERE company_id=$1 AND product_id=$2 AND active=true AND NOT(id=ANY($3::bigint[]))",[cid,productId,savedIds]);
  await c.query("COMMIT");res.json(saved);
 }catch(e){await c.query("ROLLBACK").catch(()=>{});res.status(400).json({error:e.message||"Impossible d’enregistrer les variantes."});}
 finally{c.release();}
});
function resolveProductUnit(product, requestedCode) {
  const config=product?.attributes?.unitConfig;
  const base={code:String(config?.baseUnit?.code||'unit'),label:String(config?.baseUnit?.label||'Unité'),factor:1};
  if(!config)return base;
  const options=[base,config.purchaseUnit,config.saleUnit,...(config.additionalUnits||[])].filter(Boolean);
  const code=String(requestedCode||base.code);
  const unit=options.find(x=>String(x.code)===code);
  if(!unit)throw new Error('Unité non autorisée pour ce produit. Actualisez la fiche produit.');
  const factor=Number(unit.factor);
  if(!Number.isSafeInteger(factor)||factor<1||factor>100000000)throw new Error('Coefficient de conversion invalide.');
  const salePrice=unit.salePrice==null?null:Number(unit.salePrice);if(salePrice!==null&&(!Number.isSafeInteger(salePrice)||salePrice<0))throw new Error('Prix de vente du conditionnement invalide.');return {code:String(unit.code),label:String(unit.label||unit.code),factor,salePrice};
}
function getProductUnitConfig(attributes) {
  const cfg=attributes?.unitConfig;
  if(!cfg)return null;
  const clean=(unit)=>{const result={code:String(unit?.code||'').trim().toLowerCase().replace(/[^a-z0-9_-]/g,'').slice(0,30),label:String(unit?.label||'').trim().slice(0,40),factor:Number(unit?.factor),salePrice:unit?.salePrice==null?null:Number(unit.salePrice)};if(result.salePrice!==null&&(!Number.isSafeInteger(result.salePrice)||result.salePrice<0))throw new Error('Le prix de vente de chaque conditionnement doit être un montant entier positif ou nul en GNF.');if(unit?.parentLabel!==undefined){result.parentLabel=String(unit.parentLabel||'').trim().slice(0,40);result.quantityInParent=Number(unit.quantityInParent);if(!result.parentLabel||!Number.isSafeInteger(result.quantityInParent)||result.quantityInParent<1||result.quantityInParent>100000000)throw new Error('Le contenu de cet emballage est invalide.');}return result;};
  const base=clean({...cfg.baseUnit,factor:1}),purchase=clean(cfg.purchaseUnit),sale=clean(cfg.saleUnit);
  const additional=Array.isArray(cfg.additionalUnits)?cfg.additionalUnits.map(clean):[];
  if(additional.length>20)throw new Error('Vous pouvez définir au maximum 20 unités supplémentaires.');
  const all=[base,purchase,sale,...additional];
  if(all.some(u=>!u.code||!u.label||!Number.isSafeInteger(u.factor)||u.factor<1||u.factor>100000000))
    throw new Error('Configurez correctement les unités et leurs coefficients.');
  for(let i=0;i<all.length;i++)for(let j=i+1;j<all.length;j++)if(all[i].code===all[j].code&&(all[i].label!==all[j].label||all[i].factor!==all[j].factor))
    throw new Error('Un même code unité ne peut pas désigner deux conversions différentes.');
  if((base.code===purchase.code&&(base.label!==purchase.label||purchase.factor!==1))||
     (base.code===sale.code&&(base.label!==sale.label||sale.factor!==1))||
     (purchase.code===sale.code&&(purchase.label!==sale.label||purchase.factor!==sale.factor)))
    throw new Error('Une unité partagée doit conserver le même libellé et le même coefficient de conversion.');
  return {baseUnit:base,purchaseUnit:purchase,saleUnit:sale,additionalUnits:additional};
}

app.post("/api/products/save", requirePermission("products.manage"), async (req,res) => {
  const body=req.body||{}, productId=body.id?Number(body.id):null;
  const {name,productCode,sku,category,barcode,minStock,purchasePrice,suggestedPrice}=body;
  const min=Number(minStock??5),purchase=Number(purchasePrice??0),sale=Number(suggestedPrice??0);
  const cleanName=String(name||"").trim(),finalSku=String(sku||"").trim(),cleanBarcode=String(barcode||"").trim();
  let attributes=body.attributes&&typeof body.attributes==="object"&&!Array.isArray(body.attributes)?body.attributes:{};
  const variants=Array.isArray(body.variants)?body.variants:null;
  if(productId!==null&&(!Number.isSafeInteger(productId)||productId<1))return res.status(400).json({error:"Identifiant de produit invalide."});
  if(!cleanName||cleanName.length>200)return res.status(400).json({error:"Le nom du produit est obligatoire (200 caractères maximum)."});
  if(![min,purchase,sale].every(Number.isSafeInteger)||[min,purchase,sale].some(v=>v<0))return res.status(400).json({error:"Le seuil et les prix doivent être des nombres entiers positifs ou nuls (GNF sans décimales)."});
  if(cleanBarcode.length>100)return res.status(400).json({error:"Le code-barres ne doit pas dépasser 100 caractères."});
  if(variants&&variants.length>200)return res.status(400).json({error:"Un produit ne peut pas dépasser 200 variantes."});
  try{
    if(attributes.unitConfig)attributes.unitConfig=getProductUnitConfig(attributes);
    const info=attributes.productInfo&&typeof attributes.productInfo==="object"?attributes.productInfo:{};
    attributes.productInfo={
      brand:String(info.brand||"").trim().slice(0,100),
      manufacturer:String(info.manufacturer||"").trim().slice(0,120),
      description:String(info.description||"").trim().slice(0,2000),
      warranty:String(info.warranty||"").trim().slice(0,120)
    };
  }catch(e){return res.status(400).json({error:e.message});}
  const client=await pool.connect();
  try{
    await client.query("BEGIN");
    const cid=companyId(req);
    let savedProduct,finalCode;
    if(productId){
      const current=await client.query("SELECT product_code,sku,attributes FROM products WHERE id=$1 AND company_id=$2 AND deleted_at IS NULL FOR UPDATE",[productId,cid]);
      if(!current.rowCount)throw Object.assign(new Error("Produit introuvable."),{status:404});
      const previousUnit=current.rows[0].attributes?.unitConfig?.baseUnit||null;
      const nextUnit=attributes.unitConfig?.baseUnit||null;
      if((previousUnit||nextUnit)&&(!previousUnit||!nextUnit||String(previousUnit.code)!==String(nextUnit.code)||String(previousUnit.label)!==String(nextUnit.label))){
        const history=await client.query(`SELECT EXISTS(
          SELECT 1 FROM stock_movements WHERE company_id=$1 AND product_id=$2
          UNION ALL SELECT 1 FROM stock_lots WHERE company_id=$1 AND product_id=$2
          UNION ALL SELECT 1 FROM quick_sale_items i JOIN quick_sales s ON s.id=i.sale_id WHERE s.company_id=$1 AND i.product_id=$2
          UNION ALL SELECT 1 FROM invoice_items i JOIN invoices v ON v.id=i.invoice_id WHERE v.company_id=$1 AND i.product_id=$2
          UNION ALL SELECT 1 FROM purchase_items i JOIN purchases p ON p.id=i.purchase_id WHERE p.company_id=$1 AND i.product_id=$2
        ) AS has_history`,[cid,productId]);
        if(history.rows[0]?.has_history)throw Object.assign(new Error("L’unité de référence ne peut plus être modifiée ou supprimée : ce produit possède déjà un historique de stock, d’achat ou de vente. Conservez son unité actuelle pour protéger les anciennes opérations."),{status:409});
      }
      finalCode=String(productCode===undefined?current.rows[0].product_code:productCode||"").trim();
      if(!finalCode)throw Object.assign(new Error("Le code produit est obligatoire."),{status:400});
      const duplicate=await client.query("SELECT 1 FROM products WHERE company_id=$1 AND id<>$2 AND deleted_at IS NULL AND (LOWER(BTRIM(product_code))=LOWER($3) OR ($4<>'' AND LOWER(BTRIM(COALESCE(sku,'')))=LOWER($4)) OR ($5<>'' AND LOWER(BTRIM(COALESCE(barcode,'')))=LOWER($5))) LIMIT 1",[cid,productId,finalCode,finalSku,cleanBarcode]);
      if(duplicate.rowCount)throw Object.assign(new Error("Ce code produit, cette référence ou ce code-barres existe déjà dans votre entreprise."),{status:409});
      const updated=await client.query("UPDATE products SET product_code=$1,name=$2,sku=$3,category=$4,barcode=$5,min_stock=$6,purchase_price=$7,suggested_price=$8,attributes=$9::jsonb WHERE id=$10 AND company_id=$11 AND deleted_at IS NULL RETURNING *",[finalCode,cleanName,finalSku,String(category||"").trim().slice(0,120),cleanBarcode||null,min,purchase,sale,JSON.stringify(attributes),productId,cid]);
      savedProduct=updated.rows[0];
    }else{
      const company=await client.query("SELECT next_product_code FROM companies WHERE id=$1 FOR UPDATE",[cid]);
      if(!company.rowCount)throw new Error("Entreprise introuvable.");
      let sequence=Math.max(2,Number(company.rows[0].next_product_code)||2);
      finalCode=String(productCode||"").trim();
      if(!finalCode){
        let candidate=String(sequence).padStart(3,"0");
        let exists=await client.query("SELECT 1 FROM products WHERE company_id=$1 AND deleted_at IS NULL AND LOWER(BTRIM(product_code))=LOWER($2) LIMIT 1",[cid,candidate]);
        while(exists.rowCount){sequence++;candidate=String(sequence).padStart(3,"0");exists=await client.query("SELECT 1 FROM products WHERE company_id=$1 AND deleted_at IS NULL AND LOWER(BTRIM(product_code))=LOWER($2) LIMIT 1",[cid,candidate]);}
        finalCode=candidate;
      }
      const duplicate=await client.query("SELECT 1 FROM products WHERE company_id=$1 AND deleted_at IS NULL AND (LOWER(BTRIM(product_code))=LOWER($2) OR ($3<>'' AND LOWER(BTRIM(COALESCE(sku,'')))=LOWER($3)) OR ($4<>'' AND LOWER(BTRIM(COALESCE(barcode,'')))=LOWER($4))) LIMIT 1",[cid,finalCode,finalSku,cleanBarcode]);
      if(duplicate.rowCount)throw Object.assign(new Error("Ce code produit, cette référence ou ce code-barres existe déjà dans votre entreprise."),{status:409});
      await client.query("UPDATE companies SET next_product_code=$1 WHERE id=$2",[sequence+1,cid]);
      const inserted=await client.query("INSERT INTO products(company_id,product_code,name,sku,category,barcode,min_stock,purchase_price,suggested_price,stock,attributes) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,0,$10::jsonb) RETURNING *",[cid,finalCode,cleanName,finalSku,String(category||"").trim().slice(0,120),cleanBarcode||null,min,purchase,sale,JSON.stringify(attributes)]);
      savedProduct=inserted.rows[0];
    }
    if(variants){
      const seen=new Set(),saved=[];
      for(const item of variants){
        const vSku=String(item.sku||"").trim().slice(0,80),label=String(item.label||"").trim().slice(0,120);
        const stock=Number(item.stock??0),vMin=Number(item.minStock??0);
        if(!label||!vSku||seen.has(vSku.toLowerCase())||![stock,vMin].every(Number.isSafeInteger)||[stock,vMin].some(v=>v<0))throw Object.assign(new Error("Chaque variante doit avoir un libellé, une référence unique et des quantités entières positives ou nulles."),{status:400});
        seen.add(vSku.toLowerCase());
        const optionValues=item.optionValues&&typeof item.optionValues==="object"&&!Array.isArray(item.optionValues)?item.optionValues:{};
        let row;
        if(item.id){
          row=await client.query("UPDATE product_variants SET sku=$1,label=$2,option_values=$3::jsonb,min_stock=$4,active=true,updated_at=NOW() WHERE id=$5 AND company_id=$6 AND product_id=$7 RETURNING *",[vSku,label,JSON.stringify(optionValues),vMin,Number(item.id),cid,savedProduct.id]);
          if(!row.rowCount)throw Object.assign(new Error("Une variante sélectionnée n’appartient pas à ce produit."),{status:400});
          if(Number(row.rows[0].stock)!==stock)throw Object.assign(new Error("Le stock d’une variante existante se modifie uniquement depuis Gestion du stock."),{status:400});
        }else{
          row=await client.query("INSERT INTO product_variants(company_id,product_id,sku,label,option_values,stock,min_stock,purchase_price,sale_price) VALUES($1,$2,$3,$4,$5::jsonb,0,$6,0,0) RETURNING *",[cid,savedProduct.id,vSku,label,JSON.stringify(optionValues),vMin]);
        }
        saved.push(row.rows[0]);
      }
      const savedIds=saved.map(x=>Number(x.id));
      const omitted=await client.query("SELECT COUNT(*)::int AS count FROM product_variants WHERE company_id=$1 AND product_id=$2 AND active=true AND NOT(id=ANY($3::bigint[])) AND stock>0",[cid,savedProduct.id,savedIds]);
      if(omitted.rows[0].count)throw Object.assign(new Error("Impossible de retirer une variante qui possède encore du stock. Écoulez ou ajustez son stock depuis Gestion du stock avant de la retirer."),{status:409});
      await client.query("UPDATE product_variants SET active=false,updated_at=NOW() WHERE company_id=$1 AND product_id=$2 AND active=true AND NOT(id=ANY($3::bigint[]))",[cid,savedProduct.id,savedIds]);
    }
    await client.query("COMMIT");
    res.status(productId?200:201).json({...savedProduct,variants:variants?savedProduct.variants:undefined,stock_managed_separately:true});
  }catch(error){
    await client.query("ROLLBACK").catch(()=>{});
    console.error("Enregistrement complet du produit :",error);
    res.status(error.status|| (error.code==="23505"?409:500)).json({error:error.status?error.message:error.code==="23505"?"Ce code produit, cette référence ou ce code-barres existe déjà.":"Impossible d’enregistrer le produit et ses variantes."});
  }finally{client.release();}
});

app.post("/api/products", requirePermission("products.manage"), async (req, res) => {
  const { name, productCode, sku, category, barcode, minStock, purchasePrice, suggestedPrice, attributes } = req.body || {};
  const min=Number(minStock??5),purchase=Number(purchasePrice??0),sale=Number(suggestedPrice??0);
  try{if(attributes?.unitConfig)attributes.unitConfig=getProductUnitConfig(attributes);}catch(e){return res.status(400).json({error:e.message});}
  if(!String(name||"").trim())return res.status(400).json({error:"Le nom du produit est obligatoire."});
  if(![min,purchase,sale].every(Number.isSafeInteger)||min<0||purchase<0||sale<0)
    return res.status(400).json({error:"Le seuil et les prix doivent être des nombres entiers positifs ou nuls (GNF sans décimales)."});
  const client=await pool.connect();
  try{
    await client.query("BEGIN");
    const cid=companyId(req);
    const company=await client.query("SELECT next_product_code FROM companies WHERE id=$1 FOR UPDATE",[cid]);
    if(!company.rowCount)throw new Error("Entreprise introuvable.");
    let sequence=Math.max(2,Number(company.rows[0].next_product_code)||2);
    let generatedCode=String(sequence).padStart(3,"0");
    if(!productCode){
      let generatedExists=await client.query("SELECT 1 FROM products WHERE company_id=$1 AND deleted_at IS NULL AND LOWER(BTRIM(product_code))=LOWER($2) LIMIT 1",[cid,generatedCode]);
      while(generatedExists.rowCount){sequence++;generatedCode=String(sequence).padStart(3,"0");generatedExists=await client.query("SELECT 1 FROM products WHERE company_id=$1 AND deleted_at IS NULL AND LOWER(BTRIM(product_code))=LOWER($2) LIMIT 1",[cid,generatedCode]);}
    }
    const finalCode=String(productCode||generatedCode).trim();
    const finalSku=String(sku||"").trim();
    if(!finalCode){await client.query("ROLLBACK");return res.status(400).json({error:"Le code produit est obligatoire."});}
    const duplicate=await client.query("SELECT 1 FROM products WHERE company_id=$1 AND deleted_at IS NULL AND (LOWER(BTRIM(product_code))=LOWER($2) OR ($3<>'' AND LOWER(BTRIM(COALESCE(sku,'')))=LOWER($3))) LIMIT 1",[cid,finalCode,finalSku]);
    if(duplicate.rowCount){await client.query("ROLLBACK");return res.status(409).json({error:"Ce code produit ou cette référence existe déjà dans votre entreprise."});}
    await client.query("UPDATE companies SET next_product_code=$1 WHERE id=$2",[sequence+1,cid]);
    const result=await client.query(
      `INSERT INTO products(company_id,product_code,name,sku,category,barcode,min_stock,purchase_price,suggested_price,stock,attributes)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,0,$10::jsonb) RETURNING *`,
      [cid,finalCode,String(name).trim(),finalSku,String(category||""),barcode||null,min,purchase,sale,JSON.stringify(attributes&&typeof attributes==="object"&&!Array.isArray(attributes)?attributes:{})]
    );
    await client.query("COMMIT");
    res.status(201).json(result.rows[0]);
  }catch(error){
    await client.query("ROLLBACK").catch(()=>{});
    console.error("Erreur ajout produit :",error);
    res.status(500).json({error:"Impossible d'enregistrer le produit."});
  }finally{client.release();}
});

app.put("/api/products/:id", requirePermission("products.manage"), async (req, res) => {
  const {name,productCode,sku,category,barcode,minStock,purchasePrice,suggestedPrice,attributes}=req.body||{};
  try{if(attributes?.unitConfig)attributes.unitConfig=getProductUnitConfig(attributes);}catch(e){return res.status(400).json({error:e.message});}
  if(!String(name||"").trim())return res.status(400).json({error:"Le nom du produit est obligatoire."});
  const min=Number(minStock??5),purchase=Number(purchasePrice??0),sale=Number(suggestedPrice??0);
  if(![min,purchase,sale].every(Number.isFinite)||![min,purchase,sale].every(Number.isInteger)||min<0||purchase<0||sale<0)
    return res.status(400).json({error:"Vérifiez le seuil de stock et les prix."});
  try{
    const cid=companyId(req);
    const client=await pool.connect();
    let result;
    try{
      await client.query("BEGIN");
      await client.query("SELECT id FROM companies WHERE id=$1 FOR UPDATE",[cid]);
      const current=await client.query("SELECT product_code,sku FROM products WHERE id=$1 AND company_id=$2 AND deleted_at IS NULL FOR UPDATE",[Number(req.params.id),cid]);
      if(!current.rowCount){await client.query("ROLLBACK");return res.status(404).json({error:"Produit introuvable."});}
      const finalCode=String(productCode===undefined?current.rows[0].product_code:productCode||"").trim();
      const finalSku=String(sku===undefined?current.rows[0].sku||"":sku||"").trim();
      if(!finalCode){await client.query("ROLLBACK");return res.status(400).json({error:"Le code produit est obligatoire."});}
      const duplicate=await client.query("SELECT 1 FROM products WHERE company_id=$1 AND id<>$2 AND deleted_at IS NULL AND (LOWER(BTRIM(product_code))=LOWER($3) OR ($4<>'' AND LOWER(BTRIM(COALESCE(sku,'')))=LOWER($4))) LIMIT 1",[cid,Number(req.params.id),finalCode,finalSku]);
      if(duplicate.rowCount){await client.query("ROLLBACK");return res.status(409).json({error:"Ce code produit ou cette référence existe déjà dans votre entreprise."});}
      result=await client.query(
        `UPDATE products SET product_code=$1,name=$2,sku=$3,category=$4,barcode=$5,min_stock=$6,purchase_price=$7,suggested_price=$8,attributes=$9::jsonb
         WHERE id=$10 AND company_id=$11 AND deleted_at IS NULL RETURNING id`,
        [finalCode,String(name).trim(),finalSku,String(category||""),barcode||null,min,purchase,sale,JSON.stringify(attributes&&typeof attributes==="object"&&!Array.isArray(attributes)?attributes:{}),Number(req.params.id),cid]
      );
      await client.query("COMMIT");
    }catch(error){await client.query("ROLLBACK").catch(()=>{});throw error;}
    finally{client.release();}
    if(!result.rowCount)return res.status(404).json({error:"Produit introuvable."});
    res.json({ok:true,stock_managed_separately:true});
  }catch(error){
    console.error("Erreur modification produit :",error);
    if(error.code==="23505")return res.status(409).json({error:"Ce code produit ou cette référence existe déjà."});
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

async function consumeStockLots(client, companyIdValue, productId, quantity, productName, poolStock, fallbackUnitCost = 0, variantId = null, packaging = null) {
  // Chaque variante et le stock général possèdent leurs propres lots.
  // IS NOT DISTINCT FROM permet aussi de cibler explicitement les lots sans variante (NULL).
  const lots = await client.query(
    `SELECT id, quantity_remaining, unit_cost FROM stock_lots
     WHERE company_id=$1 AND product_id=$2 AND variant_id IS NOT DISTINCT FROM $3
       AND quantity_remaining>0 AND (expires_at IS NULL OR expires_at>=CURRENT_DATE)
       AND ($4::text IS NULL OR (unit_code=$4 AND unit_factor=$5))
     ORDER BY expires_at ASC NULLS LAST, received_at ASC, id ASC
     FOR UPDATE`,
    [companyIdValue, productId, variantId, packaging?.unitCode || null, packaging?.unitFactor || null]
  );
  const lotBalance = await client.query(
    'SELECT COALESCE(SUM(quantity_remaining),0) AS quantity FROM stock_lots WHERE company_id=$1 AND product_id=$2 AND variant_id IS NOT DISTINCT FROM $3',
    [companyIdValue, productId, variantId]
  );
  const untrackedPoolStock = Math.max(0, Number(poolStock || 0) - Number(lotBalance.rows[0]?.quantity || 0));
  let remaining = Number(quantity), totalCost = 0;
  const allocations = [];
  for (const lot of lots.rows) {
    if (remaining <= 0.000001) break;
    const used = Math.min(Number(lot.quantity_remaining), remaining);
    totalCost += used * Number(lot.unit_cost || 0);
    allocations.push({ lotId: lot.id, quantity: used, unitCost: Number(lot.unit_cost || 0) });
    await client.query('UPDATE stock_lots SET quantity_remaining=quantity_remaining-$1 WHERE id=$2 AND company_id=$3',[used,lot.id,companyIdValue]);
    remaining -= used;
  }
  if (packaging && Number(lotBalance.rows[0]?.quantity || 0) > 0 && remaining > 0.000001) throw new Error('Stock insuffisant dans les livraisons ayant le conditionnement « '+packaging.unitCode+' » avec un contenu de '+packaging.unitFactor+' unité(s) de référence pour '+productName+'. Choisissez le contenu correspondant à une livraison disponible.');
  if (remaining > untrackedPoolStock + 0.000001) throw new Error('Stock non expiré insuffisant pour '+productName+'. Vérifiez les lots et le stock général ou ceux de la variante.');
  if (remaining > 0.000001) totalCost += remaining * Number(fallbackUnitCost || 0);
  return { totalCost, averageUnitCost: totalCost / Number(quantity), allocations };
}

app.post("/api/invoices", requirePermission("invoices.create"), async (req, res) => {
  const { customerName, customerId = null, dueDate = null, discount = 0, paid = 0, paymentMethod = "Espèces", items } = req.body || {};
  const allowedPaymentMethods=['Espèces','Orange Money','MTN Mobile Money','Visa','Mastercard','Virement','Autre'];
  if(!allowedPaymentMethods.includes(paymentMethod))return res.status(400).json({error:"Mode de paiement invalide."});
  if(dueDate!==null&&dueDate!==''&&(!/^\d{4}-\d{2}-\d{2}$/.test(String(dueDate))||Number.isNaN(Date.parse(String(dueDate)+'T00:00:00Z'))||new Date(String(dueDate)+'T00:00:00Z').toISOString().slice(0,10)!==String(dueDate)))return res.status(400).json({error:"La date d’échéance est invalide."});
  const requestKey = String(req.body?.requestKey || '').trim();
  if (!requestKey || requestKey.length > 100) return res.status(400).json({ error: "Clé de requête invalide. Veuillez réessayer." });
  if (!Array.isArray(items) || !items.length) return res.status(400).json({ error: "Ajoutez au moins un produit à la facture." });
  const cid = companyId(req);
  const invoicePrefs=await pool.query("SELECT require_customer_on_invoice FROM company_settings WHERE company_id=$1",[cid]);
  if(invoicePrefs.rows[0]?.require_customer_on_invoice&&!String(customerName||"").trim()&&!customerId)return res.status(400).json({error:"Le paramétrage exige un nom de client sur chaque facture."});
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const prior = await client.query("SELECT id, invoice_no, subtotal, discount, total, paid FROM invoices WHERE company_id=$1 AND idempotency_key=$2", [cid, requestKey]);
    if (prior.rowCount) { await client.query("COMMIT"); const x=prior.rows[0]; return res.json({ id:x.id, invoiceNo:x.invoice_no, subtotal:Number(x.subtotal), discount:Number(x.discount), total:Number(x.total), paid:Number(x.paid), remaining:Number(x.total)-Number(x.paid), duplicate:true }); }
    const prepared = [];
    const quantitiesByProduct = new Map();
    const quantitiesByVariant = new Map();
    const quantitiesByProductStandard = new Map();
    let subtotal = 0;

    for (const item of items) {
      const productId = Number(item.productId);
      const qty = Number(item.quantity);
      const price = Number(item.unitPrice);
      if (!Number.isInteger(productId) || productId <= 0 || !Number.isInteger(qty) || qty <= 0 || !Number.isInteger(price) || price < 0) {
        throw new Error("Vérifiez les produits, quantités et prix.");
      }
      const productResult = await client.query("SELECT * FROM products WHERE id = $1 AND company_id = $2 FOR UPDATE", [productId, cid]);
      const product = productResult.rows[0];
      if (!product || product.deleted_at) throw new Error("Un produit sélectionné est introuvable.");
      const configuredUnit=resolveProductUnit(product,item.unitCode);
      const requestedFactor=item.unitFactor===undefined||item.unitFactor===null||item.unitFactor===""?configuredUnit.factor:Number(item.unitFactor);
      if(!Number.isSafeInteger(requestedFactor)||requestedFactor<1||requestedFactor>100000000)throw new Error("Contenu du conditionnement vendu invalide.");
      const unit={...configuredUnit,factor:requestedFactor};
      const stockQty=qty*unit.factor;
      if(!Number.isSafeInteger(stockQty)||stockQty<=0||stockQty>2147483647)throw new Error("Quantité convertie invalide ou trop élevée.");
      const variantId=item.variantId?Number(item.variantId):null;
      let variant=null;
      if(variantId){
        const vr=await client.query("SELECT * FROM product_variants WHERE id=$1 AND company_id=$2 AND product_id=$3 AND active=true FOR UPDATE",[variantId,cid,productId]);
        variant=vr.rows[0];if(!variant)throw new Error("La variante sélectionnée est introuvable.");
      }else{
        const active=await client.query("SELECT COUNT(*)::int AS count,COALESCE(SUM(stock),0)::int AS variant_stock FROM product_variants WHERE company_id=$1 AND product_id=$2 AND active=true",[cid,productId]);
        if(active.rows[0].count>0){
          const standardTotal=(quantitiesByProductStandard.get(productId)||0)+stockQty;
          const generalStock=Math.max(0,Number(product.stock)-Number(active.rows[0].variant_stock));
          quantitiesByProductStandard.set(productId,standardTotal);
          if(standardTotal>generalStock)throw new Error("Stock général insuffisant pour "+product.name+". Choisissez une variante ou réceptionnez le stock correspondant.");
        }
      }
      const rawSerials=Array.isArray(item.serialNumbers)?item.serialNumbers:String(item.serialNumbers||'').split(/[\\n,;]+/);
      const serialNumbers=[...new Set(rawSerials.map(x=>String(x||'').trim()).filter(Boolean))];
      if((serialNumbers.length||product.attributes?.track_serials)&&unit.factor!==1)throw new Error("Les appareils suivis par IMEI doivent être vendus à l’unité de référence.");
      if(serialNumbers.length&&serialNumbers.length!==stockQty)throw new Error("Le nombre de numéros de série/IMEI doit correspondre à la quantité convertie pour "+product.name+".");
      if(product.attributes?.track_serials&&serialNumbers.length!==stockQty)throw new Error("Saisissez un numéro de série/IMEI pour chaque unité de "+product.name+".");
      let serialRows=[];
      if(serialNumbers.length){const sr=await client.query("SELECT id,serial_number FROM product_serials WHERE company_id=$1 AND product_id=$2 AND variant_id IS NOT DISTINCT FROM $3 AND normalized_serial=ANY($4::text[]) AND status='available' FOR UPDATE",[cid,productId,variantId,serialNumbers.map(x=>x.toUpperCase().replace(/[^A-Z0-9]/g,''))]);if(sr.rowCount!==serialNumbers.length)throw new Error("Un ou plusieurs numéros de série/IMEI sont inconnus, déjà vendus ou associés à une autre variante de "+product.name+".");serialRows=sr.rows;}
      const expectedPrice=(variant?Number(variant.sale_price):(unit.salePrice==null?Number(product.suggested_price||0)*unit.factor:unit.salePrice));
      if (Math.abs(price - expectedPrice) > 0.0001 && !(await hasPermission(req, "invoices.price_override"))) throw new Error("Votre rôle ne peut pas modifier le prix de vente conseillé.");
      const lineTotal = safeGnfProduct(price, qty, 'Montant de la ligne de facture');
      subtotal = safeGnfSum(subtotal, lineTotal, 'Sous-total de la facture');
      prepared.push({ product, variant, qty, stockQty, unit, price, lineTotal, serialRows });
      quantitiesByProduct.set(productId, (quantitiesByProduct.get(productId) || 0) + stockQty);
      if(variant){const variantTotal=(quantitiesByVariant.get(variantId)||0)+stockQty;quantitiesByVariant.set(variantId,variantTotal);if(variantTotal>Number(variant.stock))throw new Error("Stock insuffisant pour "+product.name+" — "+variant.label+". Disponible : "+variant.stock+".");}
    }

    for (const [productId, totalQty] of quantitiesByProduct.entries()) {
      const product = prepared.find(x => x.product.id === productId).product;
      if (Number(product.stock) < totalQty) {
        throw new Error(`Stock insuffisant pour ${product.name}. Disponible : ${product.stock}.`);
      }
    }

    const reduction = safeGnfAmount(discount, 'Remise');
    if(reduction>subtotal)throw new Error("La remise doit être un montant entier compris entre 0 et le sous-total.");
    const total = subtotal - reduction;
    const received = safeGnfAmount(paid, 'Montant payé');
    if(received>total)throw new Error("Le montant payé doit être un montant entier compris entre 0 et le total.");
    const prefixResult = await client.query('SELECT COALESCE(invoice_prefix, $2) AS prefix FROM company_settings WHERE company_id=$1', [cid, 'GES']);
    const invoicePrefix = String(prefixResult.rows[0]?.prefix || 'GES').replace(/[^a-zA-Z0-9_-]/g,'').slice(0,12) || 'GES';
    const invoiceNo = `${invoicePrefix}-${Date.now()}-${randomBytes(3).toString("hex").toUpperCase()}`;
    let resolvedCustomerId=null,resolvedCustomerName=String(customerName||"Client comptoir").trim()||"Client comptoir";
    if(customerId!==null&&customerId!==""){
      const customer=await client.query("SELECT id,name FROM customers WHERE id=$1 AND company_id=$2 AND deleted_at IS NULL FOR SHARE",[Number(customerId),cid]);
      if(!customer.rowCount)throw new Error("Le client sélectionné est introuvable dans cette entreprise.");
      resolvedCustomerId=customer.rows[0].id;resolvedCustomerName=customer.rows[0].name;
    }else if(resolvedCustomerName!=="Client comptoir"){
      const matches=await client.query("SELECT id,name FROM customers WHERE company_id=$1 AND deleted_at IS NULL AND LOWER(BTRIM(name))=LOWER(BTRIM($2)) ORDER BY id LIMIT 2",[cid,resolvedCustomerName]);
      if(matches.rowCount===1){resolvedCustomerId=matches.rows[0].id;resolvedCustomerName=matches.rows[0].name;}
    }
    const invoiceResult = await client.query(
      `INSERT INTO invoices (company_id, invoice_no, customer_name, customer_id, due_date, subtotal, discount, total, paid, payment_method, created_by, idempotency_key)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12) RETURNING id`,
      [cid, invoiceNo, resolvedCustomerName, resolvedCustomerId, dueDate||null, subtotal, reduction, total, received, paymentMethod, req.session.user.id, requestKey]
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

    const actualUnitCostByBucket = new Map();
    const stockBuckets = new Map();
    for (const line of prepared) {
      const variantId = line.variant ? Number(line.variant.id) : null;
      const key = Number(line.product.id)+":"+(variantId===null?"general":variantId)+":"+line.unit.label+":"+line.unit.factor;
      const bucket = stockBuckets.get(key) || { product:line.product, variant:line.variant, variantId, unitCode:line.unit.label, unitFactor:line.unit.factor, quantity:0 };
      bucket.quantity += Number(line.stockQty);
      stockBuckets.set(key,bucket);
    }
    const standardProductIds=[...new Set([...stockBuckets.values()].filter(bucket=>bucket.variantId===null).map(bucket=>Number(bucket.product.id)))];
    const variantStockTotals=new Map();
    if(standardProductIds.length){
      const variantTotals=await client.query("SELECT product_id,COALESCE(SUM(stock),0)::numeric AS variant_stock FROM product_variants WHERE company_id=$1 AND product_id=ANY($2::int[]) AND active=true GROUP BY product_id",[cid,standardProductIds]);
      for(const row of variantTotals.rows)variantStockTotals.set(Number(row.product_id),Number(row.variant_stock||0));
    }
    for (const [key,bucket] of stockBuckets) {
      const productId=Number(bucket.product.id);
      const poolStock=bucket.variant
        ? Number(bucket.variant.stock)
        : Math.max(0,Number(bucket.product.stock)-Number(variantStockTotals.get(productId)||0));
      const fallbackCost=bucket.variant?.purchase_price??bucket.product.purchase_price;
      const consumption=await consumeStockLots(client,cid,productId,bucket.quantity,bucket.product.name,poolStock,fallbackCost,bucket.variantId,{unitCode:bucket.unitCode,unitFactor:bucket.unitFactor});
      actualUnitCostByBucket.set(key,consumption.averageUnitCost);
      for(const allocation of consumption.allocations)await client.query(`INSERT INTO sale_lot_consumptions(company_id,sale_type,sale_id,product_id,stock_lot_id,quantity,unit_cost) VALUES($1,'invoice',$2,$3,$4,$5,$6)`,[cid,invoiceId,productId,allocation.lotId,allocation.quantity,allocation.unitCost]);
    }
    for (const [productId, totalQty] of quantitiesByProduct.entries()) {
      const product = prepared.find(x => Number(x.product.id) === Number(productId)).product;
      await client.query("UPDATE products SET stock = stock - $1 WHERE id = $2 AND company_id = $3", [totalQty, productId, cid]);
      for(const line of prepared.filter(x=>Number(x.product.id)===Number(productId)&&x.variant))await client.query("UPDATE product_variants SET stock=stock-$1,updated_at=NOW() WHERE id=$2 AND company_id=$3",[line.stockQty,line.variant.id,cid]);
      await client.query(`INSERT INTO stock_movements(company_id,product_id,movement_type,quantity,note,created_by) VALUES($1,$2,'sale',$3,$4,$5)`, [cid, productId, totalQty, 'Sortie liée à une facture', req.session.user.id]);
    }
    for (const line of prepared) {
      for(const serial of line.serialRows||[]){await client.query("UPDATE product_serials SET status='sold',sold_at=NOW(),updated_at=NOW() WHERE id=$1 AND company_id=$2",[serial.id,cid]);await client.query("INSERT INTO sale_serials(company_id,sale_type,sale_id,product_id,serial_id) VALUES($1,'invoice',$2,$3,$4)",[cid,invoiceId,line.product.id,serial.id]);}
      await client.query(
        `INSERT INTO invoice_items (invoice_id, company_id, product_id, variant_id, product_name, quantity, unit_price, purchase_price, line_total, stock_quantity, unit_code, unit_factor)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
        [invoiceId, cid, line.product.id, line.variant?.id||null, line.variant?line.product.name+" — "+line.variant.label:line.product.name, line.qty, line.price, (actualUnitCostByBucket.get(Number(line.product.id)+":"+(line.variant?Number(line.variant.id):"general")+":"+line.unit.label+":"+line.unit.factor) ?? line.variant?.purchase_price ?? line.product.purchase_price), line.lineTotal, line.stockQty, line.unit.label, line.unit.factor]
      );
    }

    await client.query("COMMIT");
    res.json({ id: invoiceId, invoiceNo, subtotal, discount: reduction, total, paid: received, remaining: total - received });
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    if (error.code === "23505") return res.status(409).json({ error: "Impossible de créer cette facture. Réessayez." });
    if (error.message && /Stock insuffisant|Vérifiez|introuvable|montant|remise/i.test(error.message)) return res.status(400).json({ error: error.message });
    console.error("Erreur création facture :", error);
    res.status(500).json({ error: "Échec de création de la facture." });
  } finally {
    client.release();
  }
});

// Corbeille multi-modules : archivage réversible et isolation stricte par entreprise.
app.post('/api/trash/:type/:id/archive', requirePermission('audit.view'), async(req,res)=>{
 const table=trashTables[req.params.type];if(!table)return res.status(400).json({error:'Type invalide.'});
 if(table==='invoices'){const sale=await pool.query('SELECT cancelled_at FROM invoices WHERE id=$1 AND company_id=$2 AND deleted_at IS NULL',[Number(req.params.id),companyId(req)]);if(!sale.rowCount)return res.status(404).json({error:'Facture introuvable.'});if(!sale.rows[0].cancelled_at)return res.status(409).json({error:'Annulez d’abord la vente. Une facture active ne peut pas être archivée.'});}
 const r=await pool.query(`UPDATE ${table} SET deleted_at=NOW(),deleted_by=$3 WHERE id=$1 AND company_id=$2 AND deleted_at IS NULL RETURNING id`,[Number(req.params.id),companyId(req),req.session.user.id]);if(!r.rowCount)return res.status(404).json({error:'Élément introuvable.'});res.json({ok:true})
});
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
      return res.status(409).json({error:'Suppression définitive impossible : les factures, même annulées, sont conservées pour la traçabilité comptable.'});
    }
    if(table==='purchases'){
      const item=await pool.query('SELECT id FROM purchases WHERE id=$1 AND company_id=$2 AND deleted_at IS NOT NULL',[Number(req.params.id),companyId(req)]);
      if(!item.rowCount)return res.status(404).json({error:'Achat introuvable dans la corbeille.'});
      return res.status(409).json({error:'Suppression définitive impossible : les achats sont conservés pour la traçabilité des approvisionnements et des paiements.'});
    }
    if(table==='expenses')return res.status(409).json({error:'Suppression définitive impossible : les dépenses sont conservées pour la traçabilité des sorties d’argent et de caisse.'});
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
        if(table==='invoices'||table==='purchases'||table==='expenses'){protectedCount++;continue;}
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
  if (req.session.user.isPlatformAdmin || !['Administrateur','Gérant'].includes(req.session.user.role)) return res.status(403).json({ error: "Permission insuffisante pour cet espace d'entreprise." });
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
    res.status(201).json({ok:true,payment:r.rows[0],message:'Demande envoyée. Après vérification réelle du dépôt par l’administration, votre abonnement sera activé automatiquement. Aucun code d’activation ne sera nécessaire.'});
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
  const client=await pool.connect();
  try {
    await client.query('BEGIN');
    const passwordHash=await bcrypt.hash(password,12);
    const account=await client.query('INSERT INTO personal_accounts(email,full_name,password_hash) VALUES($1,$2,$3) RETURNING id',[email,name,passwordHash]);
    const result=await client.query(
      "INSERT INTO users(company_id,full_name,email,password_hash,role,is_platform_admin,platform_admin_type,active,email_verified_at,personal_account_id) VALUES($1,$2,$3,$4,'Administrateur secondaire',TRUE,'secondary',TRUE,NOW(),$5) RETURNING id,full_name,email,active,created_at",
      [req.session.user.companyId,name,email,passwordHash,account.rows[0].id]
    );
    await client.query("INSERT INTO personal_account_memberships(personal_account_id,user_id,company_id,membership_type) VALUES($1,$2,$3,'member')",[account.rows[0].id,result.rows[0].id,req.session.user.companyId]);
    await client.query('COMMIT');
    await pool.query("INSERT INTO audit_logs(company_id,user_id,action,details) VALUES($1,$2,'platform.secondary_admin.created',$3)",
      [req.session.user.companyId,req.session.user.id,JSON.stringify({secondaryAdminId:result.rows[0].id,email})]);
    res.status(201).json(result.rows[0]);
  } catch(error) {
    await client.query('ROLLBACK').catch(()=>{});
    if(error.code==='23505') return res.status(409).json({error:"Cette adresse e-mail est déjà utilisée."});
    console.error("Création administrateur secondaire :",error);
    res.status(500).json({error:"Impossible de créer cet administrateur secondaire."});
  } finally {client.release();}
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


/* Gestion des comptes des entreprises — réservée au propriétaire fondateur. */
app.get('/api/platform/users', requirePlatformOwner, async (req,res) => {
  try {
    const result = await pool.query(`SELECT u.id,u.personal_account_id,u.full_name,u.email,u.role,u.active,c.id AS company_id,c.name AS company_name,COALESCE(a.active,FALSE) AS account_active FROM users u JOIN companies c ON c.id=u.company_id LEFT JOIN personal_accounts a ON a.id=u.personal_account_id WHERE u.is_platform_admin=FALSE AND c.plan<>'platform' ORDER BY c.name ASC,u.full_name ASC`);
    res.set('Cache-Control','no-store'); res.json(result.rows);
  } catch(error) { console.error('Liste des utilisateurs plateforme :',error); res.status(500).json({error:'Impossible de charger les utilisateurs.'}); }
});
app.post('/api/platform/users/:id/password-reset', requirePlatformOwner, async (req,res) => {
  const id=Number(req.params.id);
  if(!Number.isSafeInteger(id)||id<=0) return res.status(400).json({error:'Identifiant utilisateur invalide.'});
  try {
    const found=await pool.query(`SELECT u.id,a.email,a.active AS account_active FROM users u JOIN personal_accounts a ON a.id=u.personal_account_id JOIN companies c ON c.id=u.company_id WHERE u.id=$1 AND u.is_platform_admin=FALSE AND c.plan<>'platform'`,[id]);
    if(!found.rowCount||!found.rows[0].account_active) return res.status(404).json({error:'Compte utilisateur actif introuvable.'});
    const sent=await createAndSendOtp({email:found.rows[0].email,purpose:'reset',ip:req.ip});
    if(sent.limited) return res.status(429).json({error:'Limite de demandes atteinte. Réessayez plus tard.'});
    await pool.query("INSERT INTO audit_logs(company_id,user_id,action,details) VALUES($1,$2,'platform.user.password_reset_requested',$3)",[req.session.user.companyId,req.session.user.id,JSON.stringify({targetUserId:id,email:found.rows[0].email})]);
    res.json({ok:true,message:'Code de réinitialisation envoyé à l’adresse e-mail du compte.'});
  } catch(error) {
    if(['BREVO_NOT_CONFIGURED','OTP_PEPPER_NOT_CONFIGURED','EMAIL_DELIVERY_FAILED'].includes(error.message)) return authDeliveryError(error,res);
    console.error('Réinitialisation assistée du mot de passe :',error); res.status(500).json({error:'Impossible d’envoyer le code de réinitialisation.'});
  }
});
app.patch('/api/platform/users/:id/status', requirePlatformOwner, async (req,res) => {
  const id=Number(req.params.id),active=req.body?.active;
  if(!Number.isSafeInteger(id)||id<=0||typeof active!=='boolean') return res.status(400).json({error:'Demande de statut invalide.'});
  const client=await pool.connect();
  try {
    await client.query('BEGIN');
    const result=await client.query(`UPDATE users u SET active=$1 FROM companies c WHERE u.company_id=c.id AND u.id=$2 AND u.is_platform_admin=FALSE AND c.plan<>'platform' RETURNING u.id,u.full_name,u.email,u.active,u.company_id`,[active,id]);
    if(!result.rowCount){await client.query('ROLLBACK');return res.status(404).json({error:'Utilisateur introuvable.'});}
    if(!active) await client.query("DELETE FROM user_sessions WHERE sess->'user'->>'id'=$1",[String(id)]);
    await client.query('INSERT INTO audit_logs(company_id,user_id,action,details) VALUES($1,$2,$3,$4)',[req.session.user.companyId,req.session.user.id,active?'platform.user.reactivated':'platform.user.suspended',JSON.stringify({targetUserId:id,email:result.rows[0].email,companyId:result.rows[0].company_id})]);
    await client.query('COMMIT'); res.json(result.rows[0]);
  } catch(error) { await client.query('ROLLBACK').catch(()=>{}); console.error('Modification du statut utilisateur :',error); res.status(500).json({error:'Impossible de modifier le statut de cet utilisateur.'}); }
  finally {client.release();}
});

// Administration centrale : liste, activation, suspension et désactivation des espaces.
app.get('/api/platform/companies', requirePlatformAdmin, async (req,res) => {
  const r = await pool.query(`SELECT c.id,c.name,c.owner_name,c.email,c.phone,c.status,c.plan,c.created_at,
    c.subscription_status,c.billing_cycle,c.trial_ends_at,c.current_period_end,c.subscription_price_gnf,
    (COALESCE(cs.logo_url,'') <> '') AS has_logo,
    (COALESCE(cs.company_photo_url,'') <> '') AS has_photo,
    COUNT(u.id)::int AS users_count FROM companies c
    LEFT JOIN company_settings cs ON cs.company_id=c.id
    LEFT JOIN users u ON u.company_id=c.id AND u.is_platform_admin=FALSE
    WHERE c.plan <> 'platform' GROUP BY c.id,cs.logo_url,cs.company_photo_url ORDER BY c.created_at DESC`);
  res.json(r.rows);
});
app.get('/api/platform/companies/:id/logo',requirePlatformAdmin,async(req,res)=>{
 const id=Number(req.params.id);
 if(!Number.isSafeInteger(id)||id<=0)return res.status(400).end();
 const r=await pool.query(`SELECT cs.logo_url FROM companies c LEFT JOIN company_settings cs ON cs.company_id=c.id WHERE c.id=$1 AND c.plan<>'platform'`,[id]);
 const value=r.rows[0]?.logo_url||'';
 if(!value)return res.status(404).end();
 if(value.startsWith('https://'))return res.redirect(302,value);
 const match=/^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(value);
 if(!match)return res.status(404).end();
 const bytes=Buffer.from(match[2],'base64');
 res.set('Cache-Control','private, max-age=300');
 res.set('X-Content-Type-Options','nosniff');
 res.type('image/'+match[1]).send(bytes);
});
app.get('/api/platform/companies/:id/photo',requirePlatformAdmin,async(req,res)=>{
 const id=Number(req.params.id);
 if(!Number.isSafeInteger(id)||id<=0)return res.status(400).end();
 const r=await pool.query(`SELECT cs.company_photo_url FROM companies c LEFT JOIN company_settings cs ON cs.company_id=c.id WHERE c.id=$1 AND c.plan<>'platform'`,[id]);
 const value=r.rows[0]?.company_photo_url||'';
 if(!value)return res.status(404).end();
 if(value.startsWith('https://'))return res.redirect(302,value);
 const match=/^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(value);
 if(!match)return res.status(404).end();
 const bytes=Buffer.from(match[2],'base64');
 res.set('Cache-Control','private, max-age=300');
 res.set('X-Content-Type-Options','nosniff');
 res.type('image/'+match[1]).send(bytes);
});
app.patch('/api/platform/companies/:id/status', requirePlatformAdmin, async (req,res) => {
  const id=Number(req.params.id), status=String(req.body?.status||'');
  if(!Number.isSafeInteger(id)||id<=0)return res.status(400).json({error:'Identifiant entreprise invalide.'});
  if(!['active','suspended','disabled'].includes(status))return res.status(400).json({error:'Statut invalide.'});
  const client=await pool.connect();
  try{
    await client.query('BEGIN');
    const r=await client.query(`UPDATE companies SET status=$1 WHERE id=$2 AND plan<>'platform' RETURNING id,name,status`,[status,id]);
    if(!r.rowCount){await client.query('ROLLBACK');return res.status(404).json({error:'Entreprise introuvable.'});}
    await client.query(`INSERT INTO audit_logs(company_id,user_id,action,details) VALUES($1,$2,'platform.company.status_changed',$3)`,
      [req.session.user.companyId,req.session.user.id,JSON.stringify({companyId:id,companyName:r.rows[0].name,status})]);
    await client.query('COMMIT');
    res.json(r.rows[0]);
  }catch(error){
    await client.query('ROLLBACK').catch(()=>{});
    console.error('Changement de statut entreprise :',error);
    res.status(500).json({error:'Impossible de modifier le statut de cette entreprise.'});
  }finally{client.release();}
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
app.get('/api/sales-history',requirePermission('invoices.view'),async(req,res)=>{const r=await pool.query(`SELECT * FROM (SELECT 'Vente rapide' sale_type,id,'VR-'||id::text reference,'Client comptoir' customer_name,total,paid,payment_method,created_at,(SELECT string_agg(product_name||' × '||round(quantity)::text||' '||COALESCE(unit_code,'unité'),' · ') FROM quick_sale_items qi WHERE qi.sale_id=qs.id) items,cancelled_at FROM quick_sales qs WHERE company_id=$1 UNION ALL SELECT 'Facture',id,invoice_no,customer_name,total,paid,payment_method,created_at,(SELECT string_agg(product_name||' × '||round(quantity)::text,' · ') FROM invoice_items ii WHERE ii.invoice_id=i.id),cancelled_at FROM invoices i WHERE company_id=$1 AND deleted_at IS NULL) history ORDER BY created_at DESC LIMIT 200`,[companyId(req)]);res.json(r.rows)});
// Ventes rapides : transaction atomique, stock décrémenté une seule fois, sans facture A4.
app.get('/api/quick-sales',requirePermission('invoices.view'),async(req,res)=>{const r=await pool.query(`SELECT s.*,u.full_name cashier, (SELECT json_agg(json_build_object('product_name',i.product_name,'quantity',i.quantity,'unit_code',i.unit_code,'unit_factor',i.unit_factor,'unit_price',i.unit_price,'line_total',i.line_total)) FROM quick_sale_items i WHERE i.sale_id=s.id) items FROM quick_sales s LEFT JOIN users u ON u.id=s.created_by WHERE s.company_id=$1 ORDER BY s.created_at DESC LIMIT 150`,[companyId(req)]);res.json(r.rows)});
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
     const oldItems=await client.query('SELECT product_name AS name,quantity,unit_code AS "unitCode",unit_factor AS "unitFactor",unit_price AS "unitPrice",line_total AS "lineTotal" FROM quick_sale_items WHERE sale_id=$1 ORDER BY id',[prior.rows[0].id]);
     await client.query('COMMIT');
     return res.json({sale:prior.rows[0],items:oldItems.rows,duplicate:true});
   }
   let total=0;
   const lines=[];
   const quantitiesByProduct=new Map();
   const quantitiesByVariant=new Map();
   const quantitiesByProductStandard=new Map();
   // Verrouiller les produits dans un ordre déterministe évite les interblocages
   // entre ventes simultanées contenant les mêmes produits dans un ordre différent.
   const productIds=[...new Set(items.map(it=>Number(it?.productId)).filter(id=>Number.isInteger(id)&&id>0))].sort((a,b)=>a-b);
   const lockedProducts=await client.query(
     'SELECT id,name,stock,suggested_price,purchase_price,attributes FROM products WHERE id=ANY($1::int[]) AND company_id=$2 AND deleted_at IS NULL ORDER BY id FOR UPDATE',
     [productIds,cid]
   );
   const productsById=new Map(lockedProducts.rows.map(product=>[Number(product.id),product]));
   for(const it of items){
     const id=Number(it.productId),qty=Number(it.quantity),requestedPrice=Number(it.unitPrice);
     if(!Number.isInteger(id)||id<=0||!Number.isInteger(qty)||qty<=0||!Number.isInteger(requestedPrice)||requestedPrice<=0)
       throw new Error('Produit, quantité ou prix invalide.');
     const p=productsById.get(id);
     if(!p)throw new Error('Produit introuvable.');
     const configuredUnit=resolveProductUnit(p,it.unitCode);
     const requestedFactor=it.unitFactor===undefined||it.unitFactor===null||it.unitFactor===""?configuredUnit.factor:Number(it.unitFactor);
     if(!Number.isSafeInteger(requestedFactor)||requestedFactor<1||requestedFactor>100000000)throw new Error("Contenu du conditionnement vendu invalide.");
     const unit={...configuredUnit,factor:requestedFactor};
     const stockQty=qty*unit.factor;
     if(!Number.isSafeInteger(stockQty)||stockQty<=0||stockQty>2147483647)throw new Error('Quantité convertie invalide ou trop élevée.');
     const variantId=it.variantId?Number(it.variantId):null;let variant=null;
     if(variantId){const vr=await client.query("SELECT * FROM product_variants WHERE id=$1 AND company_id=$2 AND product_id=$3 AND active=true FOR UPDATE",[variantId,cid,id]);variant=vr.rows[0];if(!variant)throw new Error('Variante introuvable.');const variantTotal=(quantitiesByVariant.get(variantId)||0)+stockQty;quantitiesByVariant.set(variantId,variantTotal);if(variantTotal>Number(variant.stock))throw new Error('Stock insuffisant pour '+p.name+' — '+variant.label+'. Disponible : '+variant.stock+'.');}
     else{const active=await client.query("SELECT COUNT(*)::int AS count,COALESCE(SUM(stock),0)::int AS variant_stock FROM product_variants WHERE company_id=$1 AND product_id=$2 AND active=true",[cid,id]);if(active.rows[0].count>0){const standardTotal=(quantitiesByProductStandard.get(id)||0)+stockQty,generalStock=Math.max(0,Number(p.stock)-Number(active.rows[0].variant_stock));quantitiesByProductStandard.set(id,standardTotal);if(standardTotal>generalStock)throw new Error('Stock général insuffisant pour '+p.name+'. Choisissez une variante ou réceptionnez le stock correspondant.');}}
     const rawSerials=Array.isArray(it.serialNumbers)?it.serialNumbers:String(it.serialNumbers||'').split(/[\\n,;]+/);
     const serialNumbers=[...new Set(rawSerials.map(x=>String(x||'').trim()).filter(Boolean))];
     if((serialNumbers.length||p.attributes?.track_serials)&&unit.factor!==1)throw new Error('Les appareils suivis par IMEI doivent être vendus à l’unité de référence.');
     if(serialNumbers.length&&serialNumbers.length!==stockQty)throw new Error('Le nombre de numéros de série/IMEI doit correspondre à la quantité convertie pour '+p.name+'.');
     if(p.attributes?.track_serials&&serialNumbers.length!==stockQty)throw new Error('Saisissez un numéro de série/IMEI pour chaque unité de '+p.name+'.');
     let serialRows=[];
     if(serialNumbers.length){const sr=await client.query("SELECT id,serial_number FROM product_serials WHERE company_id=$1 AND product_id=$2 AND variant_id IS NOT DISTINCT FROM $3 AND normalized_serial=ANY($4::text[]) AND status='available' FOR UPDATE",[cid,id,variantId,serialNumbers.map(x=>x.toUpperCase().replace(/[^A-Z0-9]/g,''))]);if(sr.rowCount!==serialNumbers.length)throw new Error('Un ou plusieurs numéros de série/IMEI sont inconnus, déjà vendus ou associés à une autre variante de '+p.name+'.');serialRows=sr.rows;}
     const expected=(variant?Number(variant.sale_price):(unit.salePrice==null?Number(p.suggested_price||0)*unit.factor:unit.salePrice));
     if(Math.abs(requestedPrice-expected)>0.0001&&!(await hasPermission(req,'invoices.price_override')))throw new Error('Votre rôle ne peut pas modifier le prix de vente conseillé.');
     const lineTotal=safeGnfProduct(requestedPrice,qty,'Montant de la vente rapide');
     total=safeGnfSum(total,lineTotal,'Total de la vente rapide');
     lines.push({p,variant,qty,stockQty,unit,price:requestedPrice,lineTotal,serialRows});
     quantitiesByProduct.set(id,(quantitiesByProduct.get(id)||0)+stockQty);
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
   const actualUnitCostByBucket=new Map();
   const stockBuckets=new Map();
   for(const line of lines){
     const variantId=line.variant?Number(line.variant.id):null;
     const key=Number(line.p.id)+":"+(variantId===null?"general":variantId)+":"+line.unit.label+":"+line.unit.factor;
     const bucket=stockBuckets.get(key)||{product:line.p,variant:line.variant,variantId,unitCode:line.unit.label,unitFactor:line.unit.factor,quantity:0};
     bucket.quantity+=Number(line.stockQty);
     stockBuckets.set(key,bucket);
   }
   const standardProductIds=[...new Set([...stockBuckets.values()].filter(bucket=>bucket.variantId===null).map(bucket=>Number(bucket.product.id)))];
   const variantStockTotals=new Map();
   if(standardProductIds.length){
     const variantTotals=await client.query("SELECT product_id,COALESCE(SUM(stock),0)::numeric AS variant_stock FROM product_variants WHERE company_id=$1 AND product_id=ANY($2::int[]) AND active=true GROUP BY product_id",[cid,standardProductIds]);
     for(const row of variantTotals.rows)variantStockTotals.set(Number(row.product_id),Number(row.variant_stock||0));
   }
   for(const [key,bucket] of stockBuckets){
     const id=Number(bucket.product.id);
     const poolStock=bucket.variant?Number(bucket.variant.stock):Math.max(0,Number(bucket.product.stock)-Number(variantStockTotals.get(id)||0));
     const fallbackCost=bucket.variant?.purchase_price??bucket.product.purchase_price;
     const consumption=await consumeStockLots(client,cid,id,bucket.quantity,bucket.product.name,poolStock,fallbackCost,bucket.variantId,{unitCode:bucket.unitCode,unitFactor:bucket.unitFactor});
     actualUnitCostByBucket.set(key,consumption.averageUnitCost);
     for(const allocation of consumption.allocations)await client.query(`INSERT INTO sale_lot_consumptions(company_id,sale_type,sale_id,product_id,stock_lot_id,quantity,unit_cost) VALUES($1,'quick_sale',$2,$3,$4,$5,$6)`,[cid,sale.rows[0].id,id,allocation.lotId,allocation.quantity,allocation.unitCost]);
   }
   for(const [id,qty] of quantitiesByProduct){
     const product=lines.find(x=>Number(x.p.id)===Number(id)).p;
     await client.query('UPDATE products SET stock=stock-$1 WHERE id=$2 AND company_id=$3',[qty,id,cid]);
     for(const line of lines.filter(x=>Number(x.p.id)===Number(id)&&x.variant))await client.query("UPDATE product_variants SET stock=stock-$1,updated_at=NOW() WHERE id=$2 AND company_id=$3",[line.stockQty,line.variant.id,cid]);
     await client.query(`INSERT INTO stock_movements(company_id,product_id,movement_type,quantity,note,created_by) VALUES($1,$2,'sale',$3,$4,$5)`,
       [cid,id,qty,'Vente rapide #'+sale.rows[0].id,req.session.user.id]);
   }
   for(const x of lines){
     for(const serial of x.serialRows||[]){await client.query("UPDATE product_serials SET status='sold',sold_at=NOW(),updated_at=NOW() WHERE id=$1 AND company_id=$2",[serial.id,cid]);await client.query("INSERT INTO sale_serials(company_id,sale_type,sale_id,product_id,serial_id) VALUES($1,'quick_sale',$2,$3,$4)",[cid,sale.rows[0].id,x.p.id,serial.id]);}
     await client.query('INSERT INTO quick_sale_items(sale_id,company_id,product_id,variant_id,product_name,quantity,unit_price,purchase_price,line_total,stock_quantity,unit_code,unit_factor) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)',
       [sale.rows[0].id,cid,x.p.id,x.variant?.id||null,x.variant?x.p.name+' — '+x.variant.label:x.p.name,x.qty,x.price,(actualUnitCostByBucket.get(Number(x.p.id)+":"+(x.variant?Number(x.variant.id):"general")+":"+x.unit.label+":"+x.unit.factor)??x.variant?.purchase_price??Number(x.p.purchase_price||0)),x.lineTotal,x.stockQty,x.unit.label,x.unit.factor]);
   }
   await client.query("INSERT INTO audit_logs(company_id,user_id,action,details) VALUES($1,$2,'quick_sale.create',$3)",
     [cid,req.session.user.id,JSON.stringify({saleId:sale.rows[0].id,total,requestKey})]);
   await client.query('COMMIT');
   res.status(201).json({sale:sale.rows[0],items:lines.map(x=>({name:x.p.name,quantity:x.qty,unitPrice:x.price,lineTotal:x.lineTotal}))});
 }catch(e){
   await client.query('ROLLBACK').catch(()=>{});
   if(e.code==='23505')return res.status(409).json({error:'Cette vente a peut-être déjà été enregistrée. Actualisez l’historique avant de réessayer.'});
   if(e.message&&/Produit|Stock insuffisant|prix|mode de paiement|IMEI|numéro de série|variante/i.test(e.message))return res.status(400).json({error:e.message});
   console.error('Vente rapide :',e);
   res.status(500).json({error:'Impossible d’enregistrer cette vente.'});
 }finally{client.release();}
});


 // Annulation des ventes : restitution du stock et des lots dans une transaction unique.
 app.post('/api/sales/:type/:id/cancel',requirePermission('invoices.create'),async(req,res)=>{
  const type=String(req.params.type||''),dbType=type==='quick-sale'?'quick_sale':type,id=Number(req.params.id),cid=companyId(req),reason=String(req.body?.reason||'').trim().slice(0,500);
  if(!['invoice','quick-sale'].includes(type)||!Number.isInteger(id)||id<=0)return res.status(400).json({error:'Vente invalide.'});
  if(!['Administrateur','Gérant'].includes(req.session.user.role))return res.status(403).json({error:'L’annulation des ventes est réservée à l’administrateur ou au gérant.'});
  if(!reason)return res.status(400).json({error:'Le motif d’annulation est obligatoire.'});
  const c=await pool.connect();
  try{
   await c.query('BEGIN');const table=type==='invoice'?'invoices':'quick_sales';
   const sr=await c.query(`SELECT * FROM ${table} WHERE id=$1 AND company_id=$2 FOR UPDATE`,[id,cid]);
   if(!sr.rowCount)throw new Error('Vente introuvable.');const sale=sr.rows[0];
   if(sale.cancelled_at)throw new Error('Cette vente est déjà annulée. Le stock ne sera pas restauré une deuxième fois.');
   let items=[],cashRefund=0,externalRefund=0,refundDetails=[];
   if(type==='invoice'){
    items=(await c.query('SELECT product_id,product_name,quantity,COALESCE(stock_quantity,quantity) AS stock_quantity,variant_id,purchase_price FROM invoice_items WHERE invoice_id=$1 AND company_id=$2 ORDER BY id',[id,cid])).rows;
    const ps=await c.query('SELECT amount,method FROM invoice_payments WHERE invoice_id=$1 AND company_id=$2 ORDER BY id',[id,cid]);
    if(ps.rowCount){for(const p of ps.rows){const n=Number(p.amount);if(p.method==='Espèces')cashRefund+=n;else externalRefund+=n;refundDetails.push({method:p.method,amount:n});}}
    else if(Number(sale.paid)>0){if(sale.payment_method==='Espèces')cashRefund=Number(sale.paid);else externalRefund=Number(sale.paid);refundDetails.push({method:sale.payment_method,amount:Number(sale.paid)});}
   }else{
    items=(await c.query('SELECT product_id,product_name,quantity,COALESCE(stock_quantity,quantity) AS stock_quantity,variant_id,purchase_price FROM quick_sale_items WHERE sale_id=$1 AND company_id=$2 ORDER BY id',[id,cid])).rows;
    if(Number(sale.paid)>0){if(sale.payment_method==='Espèces')cashRefund=Number(sale.paid);else externalRefund=Number(sale.paid);refundDetails.push({method:sale.payment_method,amount:Number(sale.paid)});}
   }
   if(!items.length)throw new Error('Aucun article associé à cette vente : annulation bloquée.');
   if(!Number.isSafeInteger(cashRefund)||cashRefund<0||cashRefund>999999999999||!Number.isSafeInteger(externalRefund)||externalRefund<0||externalRefund>999999999999)throw new Error('Le total du remboursement dépasse la limite financière autorisée. Vérifiez les paiements associés à cette vente.');
   if(externalRefund>0&&req.body?.refundConfirmed!==true)throw new Error('Confirmez que le remboursement du paiement électronique a bien été effectué au client.');
   let cashSessionId=null;
   if(cashRefund>0){const till=await c.query('SELECT id FROM cash_sessions WHERE company_id=$1 AND closed_at IS NULL ORDER BY id DESC LIMIT 1 FOR UPDATE',[cid]);if(!till.rowCount)throw new Error('Ouvrez une caisse avant d’annuler cette vente payée en espèces.');cashSessionId=till.rows[0].id;await c.query("INSERT INTO cash_movements(company_id,cash_session_id,movement_type,label,amount,created_by) VALUES($1,$2,'out',$3,$4,$5)",[cid,cashSessionId,'Remboursement annulation '+(type==='invoice'?'facture ':'vente rapide #')+id,cashRefund,req.session.user.id]);}
   const grouped=new Map();for(const item of items){const pid=Number(item.product_id),g=grouped.get(pid)||{quantity:0,items:[]};g.quantity+=Number(item.stock_quantity??item.quantity);g.items.push(item);grouped.set(pid,g);}
   // Même ordre de verrouillage que les ventes : limite les deadlocks quand
   // plusieurs annulations portent sur des ventes multi-produits communes.
   const orderedGroups=[...grouped.entries()].sort((a,b)=>a[0]-b[0]);
   for(const [pid,g] of orderedGroups){
    const p=await c.query('SELECT id FROM products WHERE id=$1 AND company_id=$2 FOR UPDATE',[pid,cid]);if(!p.rowCount)throw new Error('Un produit associé à cette vente est introuvable. Contactez le support.');
    await c.query('UPDATE products SET stock=stock+$1 WHERE id=$2 AND company_id=$3',[g.quantity,pid,cid]);
    for(const item of g.items.filter(x=>x.variant_id))await c.query("UPDATE product_variants SET stock=stock+$1,updated_at=NOW() WHERE id=$2 AND company_id=$3",[Number(item.stock_quantity??item.quantity),Number(item.variant_id),cid]);
   }
   await c.query(`UPDATE stock_lots sl SET quantity_remaining=sl.quantity_remaining+slc.quantity
     FROM sale_lot_consumptions slc WHERE slc.company_id=$1 AND slc.sale_type=$2 AND slc.sale_id=$3
     AND slc.stock_lot_id=sl.id AND sl.company_id=$1`,[cid,dbType,id]);
   // Une annulation est un mouvement entrant à part entière, conservé dans le journal.
   const saleLabel=type==='invoice'?'facture '+(sale.invoice_no||'#'+id):'vente rapide #'+id;
   for(const [pid,g] of grouped){
    await c.query(`INSERT INTO stock_movements(company_id,product_id,movement_type,quantity,note,created_by)
      VALUES($1,$2,'return',$3,$4,$5)`,[cid,pid,g.quantity,'Annulation '+saleLabel+' · '+reason,req.session.user.id]);
   }
   await c.query("UPDATE product_serials ps SET status='available',sold_at=NULL,updated_at=NOW() FROM sale_serials ss WHERE ss.company_id=$1 AND ss.sale_type=$2 AND ss.sale_id=$3 AND ss.serial_id=ps.id AND ss.returned_at IS NULL",[cid,dbType,id]);
   await c.query("UPDATE sale_serials SET returned_at=NOW() WHERE company_id=$1 AND sale_type=$2 AND sale_id=$3 AND returned_at IS NULL",[cid,dbType,id]);
   await c.query(`UPDATE ${table} SET cancelled_at=NOW(),cancelled_by=$1,cancellation_reason=$2 WHERE id=$3 AND company_id=$4`,[req.session.user.id,reason,id,cid]);
   await c.query("INSERT INTO sale_cancellations(company_id,sale_type,sale_id,reason,cancelled_by,cash_refund_amount,external_refund_amount,refund_details,cash_session_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9)",[cid,dbType,id,reason,req.session.user.id,cashRefund,externalRefund,JSON.stringify(refundDetails),cashSessionId]);
   await c.query("INSERT INTO audit_logs(company_id,user_id,action,details) VALUES($1,$2,'sale.cancel',$3)",[cid,req.session.user.id,JSON.stringify({type,saleId:id,reason,cashRefund,externalRefund})]);
   await c.query('COMMIT');res.json({ok:true,stockRestored:true,cashRefund,externalRefund,message:'Vente annulée. Les quantités ont été réintégrées au stock général des produits.'});
  }catch(e){await c.query('ROLLBACK').catch(()=>{});res.status(409).json({error:e.message||'Impossible d’annuler cette vente.'});}finally{c.release();}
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
app.post('/api/expenses',requirePermission('expenses.manage'),async(req,res)=>{
 const {label,amount,category,note}=req.body||{},n=Number(amount),paymentMethod=String(req.body?.paymentMethod||'Espèces'),requestKey=String(req.body?.requestKey||'').trim();
 const allowed=['Espèces','Orange Money','MTN Mobile Money','Visa','Mastercard','Virement','Autre'];
 if(!String(label||'').trim()||!Number.isSafeInteger(n)||n<=0||n>999999999999||!allowed.includes(paymentMethod))return res.status(400).json({error:'Libellé, montant entier positif et mode de paiement valides obligatoires.'});
 if(requestKey.length<8||requestKey.length>120)return res.status(400).json({error:'Clé de requête invalide. Actualisez le formulaire et réessayez.'});
 const payload={label:String(label).trim(),amount:n,category:String(category||'Autre'),note:String(note||''),paymentMethod};
 const c=await pool.connect();
 try{
   await c.query('BEGIN');const cid=companyId(req);
   const claim=await claimFinancialOperation(c,cid,requestKey,'expense.create',payload);
   if(claim.duplicate){await c.query('COMMIT');return res.status(200).json({...claim.result,duplicate:true});}
   let cashSessionId=null;
   if(paymentMethod==='Espèces'){
     const till=await c.query('SELECT id FROM cash_sessions WHERE company_id=$1 AND closed_at IS NULL ORDER BY id DESC LIMIT 1 FOR UPDATE',[cid]);
     if(!till.rowCount)throw new Error("Ouvrez la caisse avant d'enregistrer une dépense en espèces.");
     cashSessionId=till.rows[0].id;
   }
   const result=await c.query('INSERT INTO expenses(company_id,label,amount,category,note,created_by,payment_method,cash_session_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *',[cid,String(label).trim(),n,category||'Autre',note||'',req.session.user.id,paymentMethod,cashSessionId]);
   if(paymentMethod==='Espèces')await c.query("INSERT INTO cash_movements(company_id,cash_session_id,movement_type,label,amount,created_by) VALUES($1,$2,'out',$3,$4,$5)",[cid,cashSessionId,'Dépense : '+String(label).trim(),n,req.session.user.id]);
   await completeFinancialOperation(c,claim.id,result.rows[0]);
   await c.query('COMMIT');await audit(req,'expense.create',{id:result.rows[0].id,amount:n,paymentMethod});res.status(201).json(result.rows[0]);
 }catch(e){await c.query('ROLLBACK').catch(()=>{});res.status(e.status||400).json({error:e.message||'Impossible d’enregistrer la dépense.'});}
 finally{c.release();}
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

app.get('/api/stock/serials',requirePermission('stock.view'),async(req,res)=>{const r=await pool.query("SELECT s.id,s.product_id,s.variant_id,s.serial_number,s.status,s.received_at,s.sold_at,p.name product_name,v.label variant_label FROM product_serials s JOIN products p ON p.id=s.product_id LEFT JOIN product_variants v ON v.id=s.variant_id WHERE s.company_id=$1 AND p.deleted_at IS NULL ORDER BY s.received_at DESC,s.id DESC LIMIT 2000",[companyId(req)]);res.json(r.rows);});
app.get('/api/sales/packaging-options',requirePermission('invoices.view'),async(req,res)=>{try{const productId=Number(req.query.productId),variantId=req.query.variantId&&req.query.variantId!=='0'?Number(req.query.variantId):null,unitCode=String(req.query.unitCode||'').trim();if(!Number.isInteger(productId)||productId<=0||!unitCode)return res.status(400).json({error:'Produit et conditionnement requis.'});const r=await pool.query(`SELECT unit_code,unit_factor,SUM(quantity_remaining)::bigint AS quantity_remaining FROM stock_lots WHERE company_id=$1 AND product_id=$2 AND variant_id IS NOT DISTINCT FROM $3 AND unit_code=$4 AND quantity_remaining>0 AND (expires_at IS NULL OR expires_at>=CURRENT_DATE) GROUP BY unit_code,unit_factor ORDER BY unit_factor`,[companyId(req),productId,variantId,unitCode]);res.json(r.rows)}catch(error){console.error('Erreur des conditionnements disponibles à la vente :',error);res.status(500).json({error:'Impossible de charger les conditionnements disponibles.'})}});\napp.get('/api/stock/lots',requirePermission('stock.view'),async(req,res)=>{const r=await pool.query(`SELECT l.*,p.name product_name,p.product_code FROM stock_lots l JOIN products p ON p.id=l.product_id WHERE l.company_id=$1 AND p.deleted_at IS NULL ORDER BY l.expires_at ASC NULLS LAST,l.received_at DESC`,[companyId(req)]);res.json(r.rows)});
app.post('/api/stock/lots',requirePermission('stock.manage'),async(req,res)=>{
 const productCode=String(req.body.productCode||'').trim(),productId=Number(req.body.productId),variantId=Number(req.body.variantId)||null;
 const quantity=Number(req.body.quantity),unitCost=Number(req.body.unitCost||0),reference=String(req.body.reference||'').trim().slice(0,160),batchNumber=String(req.body.batchNumber||'').trim().slice(0,100);

 const requestKey=String(req.body.requestKey||'').trim();
 if(requestKey.length<8||requestKey.length>120)return res.status(400).json({error:'Clé de réception invalide. Actualisez le formulaire et réessayez.'});
 if((!productCode&&(!Number.isInteger(productId)||productId<=0))||!Number.isInteger(quantity)||quantity<=0||!Number.isInteger(unitCost)||unitCost<0)return res.status(400).json({error:'Code produit, quantité et prix invalides.'});
 let expiry=null,manufactured=null;try{expiry=normalizeExpiryDate(req.body.expiryDate);manufactured=normalizeManufactureDate(req.body.manufactureDate);}catch(e){return res.status(400).json({error:e.message});}if(expiry&&manufactured&&expiry<manufactured)return res.status(400).json({error:'La date d’expiration doit être postérieure à la date de fabrication.'});
 const cid=companyId(req),fingerprint=createHash('sha256').update(JSON.stringify({productCode,productId:productCode?null:productId,variantId,quantity,unitCost,expiry,manufactured,batchNumber,reference,unitCode:req.body.unitCode||null,unitFactor:req.body.unitFactor??null,serialNumbers:req.body.serialNumbers||[]})).digest('hex');
 const c=await pool.connect();
 try{
  await c.query('BEGIN');
  const claim=await c.query("INSERT INTO stock_operation_requests(company_id,request_key,operation_type,request_fingerprint) VALUES($1,$2,'receipt',$3) ON CONFLICT(company_id,request_key) DO NOTHING RETURNING id",[cid,requestKey,fingerprint]);
  if(!claim.rowCount){
   const prior=await c.query('SELECT operation_type,request_fingerprint,result FROM stock_operation_requests WHERE company_id=$1 AND request_key=$2',[cid,requestKey]);
   if(!prior.rowCount||prior.rows[0].operation_type!=='receipt'||prior.rows[0].request_fingerprint!==fingerprint)throw Object.assign(new Error('Cette clé a déjà été utilisée pour une autre opération. Actualisez le formulaire.'),{status:409});
   if(!prior.rows[0].result)throw Object.assign(new Error('Cette réception est déjà en cours. Actualisez la page.'),{status:409});
   await c.query('COMMIT');return res.json({...prior.rows[0].result,duplicate:true});
  }
  const p=await c.query('SELECT id,attributes FROM products WHERE '+(productCode?'product_code=$1':'id=$1')+' AND company_id=$2 AND deleted_at IS NULL FOR UPDATE',[productCode||productId,cid]);
  if(!p.rowCount)throw new Error('Aucun produit ne correspond à ce code dans votre catalogue.');
  const resolvedProductId=p.rows[0].id;
  let productAttributes=p.rows[0].attributes||{};
  if(!productAttributes.unitConfig){
   productAttributes={...productAttributes,unitConfig:{baseUnit:{code:"unit",label:"Unité",factor:1},purchaseUnit:{code:"unit",label:"Unité",factor:1},saleUnit:{code:"unit",label:"Unité",factor:1},additionalUnits:[]}};
  }
  if(productAttributes.batch_tracking&&!batchNumber)throw new Error('Le numéro de lot est obligatoire pour ce produit.');
  if(productAttributes.expiry_tracking&&!expiry)throw new Error('La date d’expiration est obligatoire pour ce produit.');
  const configuredUnit=resolveProductUnit({attributes:productAttributes},req.body.unitCode);
  const requestedFactor=req.body.unitFactor===undefined||req.body.unitFactor===null||req.body.unitFactor===''?configuredUnit.factor:Number(req.body.unitFactor);
  if(!Number.isSafeInteger(requestedFactor)||requestedFactor<1||requestedFactor>100000000)throw new Error('Le contenu du conditionnement reçu doit être un nombre entier supérieur à zéro.');
  const unit={...configuredUnit,factor:requestedFactor};
  const stockQuantity=quantity*unit.factor;
  if(!Number.isSafeInteger(stockQuantity)||stockQuantity<=0||stockQuantity>2147483647)throw new Error('Quantité convertie invalide ou trop élevée.');
  const baseUnitCost=Math.round(unitCost/unit.factor);
  const rawSerials=Array.isArray(req.body.serialNumbers)?req.body.serialNumbers:String(req.body.serialNumbers||'').split(/[\\n,;]+/);
  const serialNumbers=[...new Set(rawSerials.map(x=>String(x||'').trim()).filter(Boolean))];
  if((serialNumbers.length||p.rows[0].attributes?.track_serials)&&unit.factor!==1)throw new Error('Les appareils suivis par IMEI doivent être réceptionnés à l’unité de référence.');
  if(serialNumbers.length&&serialNumbers.length!==stockQuantity)throw new Error("Le nombre de numéros de série/IMEI doit correspondre à la quantité convertie.");
  if(p.rows[0].attributes?.track_serials&&serialNumbers.length!==stockQuantity)throw new Error("Saisissez le numéro de série/IMEI de chaque appareil reçu.");
  let resolvedVariantId=null;
  if(variantId){const v=await c.query("SELECT id FROM product_variants WHERE id=$1 AND company_id=$2 AND product_id=$3 AND active=true FOR UPDATE",[variantId,cid,resolvedProductId]);if(!v.rowCount)throw new Error("Cette variante n’appartient pas au produit sélectionné.");resolvedVariantId=variantId;}
  const lot=await c.query('INSERT INTO stock_lots(company_id,product_id,variant_id,quantity_received,quantity_remaining,unit_cost,expires_at,reference,batch_number,manufactured_at,created_by,entered_quantity,unit_code,unit_factor) VALUES($1,$2,$3,$4,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING *',[cid,resolvedProductId,resolvedVariantId,stockQuantity,baseUnitCost,expiry,reference,batchNumber,manufactured,req.session.user.id,quantity,unit.label,unit.factor]);
  if(resolvedVariantId)await c.query("UPDATE product_variants SET stock=stock+$1,purchase_price=$2,updated_at=NOW() WHERE id=$3 AND company_id=$4",[stockQuantity,baseUnitCost,resolvedVariantId,cid]);
  if(serialNumbers.length){for(const serialNumber of serialNumbers){const normalized=serialNumber.toUpperCase().replace(/[^A-Z0-9]/g,'');if(!normalized)throw new Error('Numéro de série/IMEI invalide.');await c.query("INSERT INTO product_serials(company_id,product_id,variant_id,serial_number,normalized_serial,status,received_at) VALUES($1,$2,$3,$4,$5,'available',NOW())",[cid,resolvedProductId,resolvedVariantId,serialNumber,normalized]);}}
  const updated=await c.query('UPDATE products SET stock=stock+$1,purchase_price=$2 WHERE id=$3 AND company_id=$4 RETURNING stock',[stockQuantity,baseUnitCost,resolvedProductId,cid]);
  await c.query("INSERT INTO stock_movements(company_id,product_id,movement_type,quantity,note,created_by,entered_quantity,unit_code,unit_factor) VALUES($1,$2,'receipt',$3,$4,$5,$6,$7,$8)",[cid,resolvedProductId,stockQuantity,'Réception de stock'+(expiry?' — expiration '+expiry:''),req.session.user.id,quantity,unit.label,unit.factor]);
  const result={...lot.rows[0],stock:Number(updated.rows[0].stock)};
  await c.query('UPDATE stock_operation_requests SET result=$1::jsonb WHERE id=$2',[JSON.stringify(result),claim.rows[0].id]);
  await c.query('COMMIT');res.status(201).json(result);
 }catch(e){await c.query('ROLLBACK').catch(()=>{});res.status(e.status||400).json({error:e.message});}
 finally{c.release();}
});
app.post('/api/stock/adjustments',requirePermission('stock.manage'),async(req,res)=>{
  const {productId,variantId,quantity,reason,expiryDate,reference}=req.body||{};
  const requestKey=String(req.body?.requestKey||'').trim();
  const delta=Number(quantity),pid=Number(productId),hasVariant=variantId!==undefined&&variantId!==null&&variantId!=='',vid=hasVariant?Number(variantId):null,why=String(reason||'').trim().slice(0,500);
  let expiry=null;
  if(requestKey.length<8||requestKey.length>120)return res.status(400).json({error:'Clé d’ajustement invalide.'});
  if(!Number.isSafeInteger(pid)||pid<=0||!Number.isSafeInteger(delta)||delta===0||Math.abs(delta)>2147483647||(hasVariant&&(!Number.isSafeInteger(vid)||vid<=0))||!why)return res.status(400).json({error:'Produit, variante, écart entier valide et motif obligatoires.'});
  try{if(delta>0)expiry=normalizeExpiryDate(expiryDate);}catch(e){return res.status(e.status||400).json({error:e.message});}
  const cid=companyId(req),fingerprint=createHash('sha256').update(JSON.stringify({pid,vid,delta,why,expiryDate:delta>0?expiryDate:null,reference:String(reference||'').trim()})).digest('hex');
  const c=await pool.connect();
  try{
   await c.query('BEGIN');
   const claim=await c.query("INSERT INTO stock_operation_requests(company_id,request_key,operation_type,request_fingerprint) VALUES($1,$2,'adjustment',$3) ON CONFLICT(company_id,request_key) DO NOTHING RETURNING id",[cid,requestKey,fingerprint]);
   if(!claim.rowCount){const prior=await c.query('SELECT operation_type,request_fingerprint,result FROM stock_operation_requests WHERE company_id=$1 AND request_key=$2',[cid,requestKey]);if(!prior.rowCount||prior.rows[0].operation_type!=='adjustment'||prior.rows[0].request_fingerprint!==fingerprint)throw Object.assign(new Error('Cette clé a déjà été utilisée pour une autre opération.'),{status:409});if(!prior.rows[0].result)throw Object.assign(new Error('Cet ajustement est déjà en cours.'),{status:409});await c.query('COMMIT');return res.json({...prior.rows[0].result,duplicate:true});}
   const pr=await c.query('SELECT id,stock,purchase_price FROM products WHERE id=$1 AND company_id=$2 AND deleted_at IS NULL FOR UPDATE',[pid,cid]);
   if(!pr.rowCount)throw new Error('Produit introuvable.');
   const currentStock=Number(pr.rows[0].stock),next=currentStock+delta;
   if(!Number.isSafeInteger(currentStock)||currentStock<0||!Number.isSafeInteger(next)||next<0||next>2147483647)throw new Error('Le stock du produit doit rester compris entre 0 et 2 147 483 647 unités.');
   let variant=null,variantLabel='';
   if(vid){
    const vr=await c.query('SELECT id,stock,purchase_price,label FROM product_variants WHERE id=$1 AND company_id=$2 AND product_id=$3 AND active=true FOR UPDATE',[vid,cid,pid]);
    variant=vr.rows[0];if(!variant)throw new Error('Variante introuvable dans ce produit.');
    variantLabel=variant.label;
    const nextVariantStock=Number(variant.stock)+delta;
    if(!Number.isSafeInteger(nextVariantStock)||nextVariantStock<0||nextVariantStock>2147483647)throw new Error('Le stock de cette variante doit rester compris entre 0 et 2 147 483 647 unités.');
    if(delta>0){
     await c.query('INSERT INTO stock_lots(company_id,product_id,variant_id,quantity_received,quantity_remaining,unit_cost,expires_at,reference,created_by) VALUES($1,$2,$3,$4,$4,$5,$6,$7,$8)',[cid,pid,vid,delta,Number(variant.purchase_price||pr.rows[0].purchase_price)||0,expiry,String(reference||'').trim()||'Ajustement positif',req.session.user.id]);
    }else{
     const balance=await c.query('SELECT COALESCE(SUM(quantity_remaining),0)::numeric AS quantity FROM stock_lots WHERE company_id=$1 AND product_id=$2 AND variant_id=$3',[cid,pid,vid]);
     const tracked=Number(balance.rows[0].quantity||0),general=Math.max(0,Number(variant.stock)-tracked);
     let remaining=Math.max(0,Math.abs(delta)-general);
     if(remaining>0){const lots=await c.query('SELECT id,quantity_remaining FROM stock_lots WHERE company_id=$1 AND product_id=$2 AND variant_id=$3 AND quantity_remaining>0 ORDER BY (expires_at IS NULL) ASC,expires_at ASC,received_at ASC,id ASC FOR UPDATE',[cid,pid,vid]);for(const lot of lots.rows){if(remaining<=0)break;const used=Math.min(Number(lot.quantity_remaining),remaining);await c.query('UPDATE stock_lots SET quantity_remaining=quantity_remaining-$1 WHERE id=$2 AND company_id=$3',[used,lot.id,cid]);remaining-=used;}}
     if(remaining>0)throw new Error('Stock insuffisant pour cette variante. Aucun changement effectué.');
    }
    await c.query('UPDATE product_variants SET stock=stock+$1,updated_at=NOW() WHERE id=$2 AND company_id=$3',[delta,vid,cid]);
   }else if(delta>0){
    await c.query('INSERT INTO stock_lots(company_id,product_id,quantity_received,quantity_remaining,unit_cost,expires_at,reference,created_by) VALUES($1,$2,$3,$3,$4,$5,$6,$7)',[cid,pid,delta,Number(pr.rows[0].purchase_price)||0,expiry,String(reference||'').trim()||'Ajustement positif',req.session.user.id]);
   }else{
    const variants=await c.query('SELECT COALESCE(SUM(stock),0)::int AS quantity FROM product_variants WHERE company_id=$1 AND product_id=$2 AND active=true',[cid,pid]);
    const generalStock=Math.max(0,currentStock-Number(variants.rows[0].quantity||0));
    const balance=await c.query('SELECT COALESCE(SUM(quantity_remaining),0)::numeric AS quantity FROM stock_lots WHERE company_id=$1 AND product_id=$2 AND variant_id IS NULL',[cid,pid]);
    const tracked=Number(balance.rows[0].quantity||0),general=Math.max(0,generalStock-tracked);
    let remaining=Math.max(0,Math.abs(delta)-general);
    if(remaining>0){const lots=await c.query('SELECT id,quantity_remaining FROM stock_lots WHERE company_id=$1 AND product_id=$2 AND variant_id IS NULL AND quantity_remaining>0 ORDER BY (expires_at IS NULL) ASC,expires_at ASC,received_at ASC,id ASC FOR UPDATE',[cid,pid]);for(const lot of lots.rows){if(remaining<=0)break;const used=Math.min(Number(lot.quantity_remaining),remaining);await c.query('UPDATE stock_lots SET quantity_remaining=quantity_remaining-$1 WHERE id=$2 AND company_id=$3',[used,lot.id,cid]);remaining-=used;}}
    if(remaining>0)throw new Error('Stock insuffisant pour cet ajustement. Aucun changement effectué.');
   }
   await c.query('UPDATE products SET stock=$1 WHERE id=$2 AND company_id=$3',[next,pid,cid]);
   await c.query("INSERT INTO stock_movements(company_id,product_id,movement_type,quantity,note,created_by) VALUES($1,$2,'adjustment',$3,$4,$5)",[cid,pid,delta,why+(variantLabel?' — '+variantLabel:'')+(delta>0&&expiry?' — expiration '+expiry:''),req.session.user.id]);
   const result={ok:true,stock:next,variantStock:variant?Number(variant.stock)+delta:null};
   await c.query('UPDATE stock_operation_requests SET result=$1::jsonb WHERE company_id=$2 AND request_key=$3',[JSON.stringify(result),cid,requestKey]);
   await c.query('COMMIT');res.json(result);
  }catch(e){await c.query('ROLLBACK').catch(()=>{});res.status(400).json({error:e.message});}
  finally{c.release();}
 });
app.get('/api/stock/movements',requirePermission('stock.view'),async(req,res)=>{const r=await pool.query(`SELECT sm.*,p.name product_name FROM stock_movements sm JOIN products p ON p.id=sm.product_id WHERE sm.company_id=$1 ORDER BY sm.created_at DESC LIMIT 300`,[companyId(req)]);res.json(r.rows)});

 // Synthèse des comptes clients : une facture est rattachée au client par son nom, comme dans le facturier actuel.
 app.get('/api/customers/invoices',requirePermission('customers.view'),async(req,res)=>{
  try{const r=await pool.query(`SELECT id,invoice_no,customer_name,total,paid,due_date,created_at,cancelled_at FROM invoices WHERE company_id=$1 AND deleted_at IS NULL ORDER BY created_at DESC LIMIT 1000`,[companyId(req)]);res.json(r.rows)}
  catch(e){console.error('Factures clients :',e);res.status(500).json({error:'Impossible de charger les factures clients.'})}
 });
 app.get('/api/customers/summary',requirePermission('customers.view'),async(req,res)=>{
  try{const cid=companyId(req);const r=await pool.query(`SELECT c.id,c.name,c.phone,c.email,c.address,c.created_at,
   COALESCE(i.total,0)::numeric total,COALESCE(i.paid,0)::numeric paid,
   GREATEST(COALESCE(i.total,0)-COALESCE(i.paid,0),0)::numeric balance,i.last_invoice_at,
   COALESCE(i.invoice_count,0)::int invoice_count
   FROM customers c LEFT JOIN LATERAL(
    SELECT SUM(total) total,SUM(paid) paid,MAX(created_at) last_invoice_at,COUNT(*) invoice_count
    FROM invoices WHERE company_id=$1 AND deleted_at IS NULL AND cancelled_at IS NULL
     AND (customer_id=c.id OR (customer_id IS NULL AND LOWER(BTRIM(COALESCE(customer_name,'')))=LOWER(BTRIM(c.name)) AND (SELECT COUNT(*) FROM customers c2 WHERE c2.company_id=$1 AND c2.deleted_at IS NULL AND LOWER(BTRIM(c2.name))=LOWER(BTRIM(c.name)))=1))
   ) i ON TRUE WHERE c.company_id=$1 AND c.deleted_at IS NULL ORDER BY c.name`,[cid]);res.json(r.rows);
  }catch(e){console.error('Synthèse clients :',e);res.status(500).json({error:'Impossible de calculer les comptes clients.'})}
 });
 app.get('/api/customer-payments',requirePermission('customers.view'),async(req,res)=>{
  try{const from=/^\d{4}-\d{2}-\d{2}$/.test(String(req.query.from||''))?req.query.from:null,to=/^\d{4}-\d{2}-\d{2}$/.test(String(req.query.to||''))?req.query.to:null;
   const r=await pool.query(`SELECT ip.id,ip.created_at,ip.amount,ip.method,ip.note,i.id invoice_id,i.invoice_no,i.customer_name
    FROM invoice_payments ip JOIN invoices i ON i.id=ip.invoice_id AND i.company_id=ip.company_id
    WHERE ip.company_id=$1 AND i.deleted_at IS NULL AND i.cancelled_at IS NULL
     AND ($2::date IS NULL OR ip.created_at::date >= $2::date) AND ($3::date IS NULL OR ip.created_at::date <= $3::date)
    ORDER BY ip.created_at DESC,ip.id DESC LIMIT 1000`,[companyId(req),from,to]);res.json(r.rows);
  }catch(e){console.error('Historique encaissements clients :',e);res.status(500).json({error:'Impossible de charger les encaissements clients.'})}
 });
 app.get('/api/customers/:id/account',requirePermission('customers.view'),async(req,res)=>{
  try{const cid=companyId(req),id=Number(req.params.id);if(!Number.isInteger(id)||id<=0)return res.status(400).json({error:'Client invalide.'});
   const customer=await pool.query('SELECT id,name,phone,email,address,created_at FROM customers WHERE id=$1 AND company_id=$2 AND deleted_at IS NULL',[id,cid]);if(!customer.rowCount)return res.status(404).json({error:'Client introuvable.'});
   const name=customer.rows[0].name;
   const [invoices,payments]=await Promise.all([
    pool.query(`SELECT id,invoice_no,total,paid,due_date,created_at,cancelled_at FROM invoices WHERE company_id=$1 AND deleted_at IS NULL AND cancelled_at IS NULL AND (customer_id=$3 OR (customer_id IS NULL AND LOWER(BTRIM(COALESCE(customer_name,'')))=LOWER(BTRIM($2)) AND (SELECT COUNT(*) FROM customers c2 WHERE c2.company_id=$1 AND c2.deleted_at IS NULL AND LOWER(BTRIM(c2.name))=LOWER(BTRIM($2)))=1)) ORDER BY created_at DESC`,[cid,name,id]),
    pool.query(`SELECT ip.id,ip.invoice_id,ip.amount,ip.method,ip.note,ip.created_at,i.invoice_no FROM invoice_payments ip JOIN invoices i ON i.id=ip.invoice_id AND i.company_id=ip.company_id WHERE ip.company_id=$1 AND i.deleted_at IS NULL AND i.cancelled_at IS NULL AND (i.customer_id=$3 OR (i.customer_id IS NULL AND LOWER(BTRIM(COALESCE(i.customer_name,'')))=LOWER(BTRIM($2)) AND (SELECT COUNT(*) FROM customers c2 WHERE c2.company_id=$1 AND c2.deleted_at IS NULL AND LOWER(BTRIM(c2.name))=LOWER(BTRIM($2)))=1)) ORDER BY ip.created_at DESC,ip.id DESC`,[cid,name,id])
   ]);
   const total=invoices.rows.reduce((n,x)=>n+Number(x.total||0),0),paid=invoices.rows.reduce((n,x)=>n+Number(x.paid||0),0);
   res.json({customer:customer.rows[0],invoices:invoices.rows,payments:payments.rows,total,paid,balance:Math.max(0,total-paid)});
  }catch(e){console.error('Compte client :',e);res.status(500).json({error:'Impossible de charger la fiche client.'})}
 });

app.get('/api/customers/:id/history', requirePermission('customers.view'), async (req,res) => {
  const r=await pool.query(`SELECT i.id,i.invoice_no,i.total,i.paid,i.created_at FROM invoices i
    WHERE i.company_id=$1 AND i.deleted_at IS NULL AND i.cancelled_at IS NULL AND (i.customer_id=$2 OR (i.customer_id IS NULL AND LOWER(BTRIM(COALESCE(i.customer_name,'')))=LOWER(BTRIM((SELECT name FROM customers WHERE id=$2 AND company_id=$1))) AND (SELECT COUNT(*) FROM customers c2 WHERE c2.company_id=$1 AND c2.deleted_at IS NULL AND LOWER(BTRIM(c2.name))=LOWER(BTRIM((SELECT name FROM customers WHERE id=$2 AND company_id=$1))))=1)) ORDER BY i.created_at DESC`,[companyId(req),Number(req.params.id)]);
  res.json(r.rows);
});
app.get('/api/suppliers/balances', requirePermission('suppliers.view'), async (req,res) => {
  const r=await pool.query(`SELECT s.*, COALESCE(p.total,0)::numeric AS purchases_total, COALESCE(pay.total,0)::numeric AS payments_total,
    GREATEST(COALESCE(p.total,0)-COALESCE(pay.total,0),0)::numeric AS balance,
    GREATEST(COALESCE(pay.total,0)-COALESCE(p.total,0),0)::numeric AS advance FROM suppliers s
    LEFT JOIN (SELECT supplier_id,SUM(total) total FROM purchases WHERE company_id=$1 AND deleted_at IS NULL GROUP BY supplier_id) p ON p.supplier_id=s.id
    LEFT JOIN (SELECT supplier_id,SUM(amount) total FROM supplier_payments WHERE company_id=$1 GROUP BY supplier_id) pay ON pay.supplier_id=s.id
    WHERE s.company_id=$1 AND s.deleted_at IS NULL ORDER BY s.name`,[companyId(req)]); res.json(r.rows);
});
app.post('/api/purchases', requirePermission('purchases.manage'), async (req,res) => {
  const {supplierId,reference,note,paid=0,items}=req.body||{};
  const paymentMethod=String(req.body?.paymentMethod||'Espèces');
  const requestKey=String(req.body?.requestKey||'').trim();
  const allowedPaymentMethods=['Espèces','Orange Money','MTN Mobile Money','Visa','Mastercard','Virement','Autre'];
  if(!allowedPaymentMethods.includes(paymentMethod))return res.status(400).json({error:'Mode de paiement invalide.'});
  if(!Array.isArray(items)||!items.length)return res.status(400).json({error:'Ajoutez au moins un article à l’achat.'});
  if(items.some(it=>!it||typeof it!=='object'||Array.isArray(it)))return res.status(400).json({error:'Un article de l’achat est invalide.'});
  if(requestKey.length<8||requestKey.length>120)return res.status(400).json({error:'Clé de requête invalide. Actualisez le formulaire et réessayez.'});
  const purchasePrefs=await pool.query('SELECT require_supplier_on_purchase FROM company_settings WHERE company_id=$1',[companyId(req)]);
  if(purchasePrefs.rows[0]?.require_supplier_on_purchase&&!supplierId)return res.status(400).json({error:'Le paramétrage exige de sélectionner un fournisseur pour chaque achat.'});
  const payload={supplierId:supplierId?Number(supplierId):null,reference:String(reference||''),note:String(note||''),paid:Number(paid),paymentMethod,items:items.map(it=>({productId:Number(it.productId),variantId:it.variantId?Number(it.variantId):null,quantity:Number(it.quantity),unitCost:Number(it.unitCost),unitCode:it.unitCode||null}))};
  const client=await pool.connect();
  try{
    await client.query('BEGIN');
    const cid=companyId(req);
    const claim=await claimFinancialOperation(client,cid,requestKey,'purchase.create',payload);
    if(claim.duplicate){await client.query('COMMIT');return res.status(200).json({...claim.result,duplicate:true});}
    let total=0;const prepared=[];
    // Même ordre de verrouillage que les ventes pour limiter les deadlocks croisés.
    const purchaseProductIds=[...new Set(items.map(it=>Number(it?.productId)).filter(id=>Number.isInteger(id)&&id>0))].sort((a,b)=>a-b);
    const lockedPurchaseProducts=await client.query(
      'SELECT * FROM products WHERE id=ANY($1::int[]) AND company_id=$2 AND deleted_at IS NULL ORDER BY id FOR UPDATE',
      [purchaseProductIds,cid]
    );
    const purchaseProductsById=new Map(lockedPurchaseProducts.rows.map(product=>[Number(product.id),product]));
    for(const it of items){
      const pid=Number(it.productId),q=Number(it.quantity),cost=Number(it.unitCost);
      if(!Number.isInteger(pid)||pid<=0||!Number.isInteger(q)||q<=0||!Number.isInteger(cost)||cost<0)throw new Error('Vérifiez les articles, quantités et coûts.');
      const product=purchaseProductsById.get(pid);
      if(!product)throw new Error('Produit introuvable dans cette entreprise.');
      const unit=resolveProductUnit(product,it.unitCode),baseCost=Math.round(cost/unit.factor);
      const lineTotal=safeGnfProduct(cost,q,'Total de ligne d’achat');
      total=safeGnfSum(total,lineTotal,'Total de l’achat');
      safeGnfAmount(baseCost,'Coût unitaire de référence');
      let variant=null;const variantId=it.variantId?Number(it.variantId):null;if(variantId){if(!Number.isSafeInteger(variantId)||variantId<=0)throw new Error('Variante invalide pour '+product.name+'.');const vr=await client.query('SELECT id,label FROM product_variants WHERE id=$1 AND company_id=$2 AND product_id=$3 AND active=true FOR UPDATE',[variantId,cid,pid]);if(!vr.rowCount)throw new Error('La variante sélectionnée n’appartient pas à '+product.name+'.');variant=vr.rows[0];}prepared.push({p:product,variant,q,cost,unit,baseCost,lineTotal});
    }
    const paidAmount=Number(paid);
    if(!Number.isInteger(paidAmount)||paidAmount<0||paidAmount>total)throw new Error("Le montant payé doit être un entier compris entre 0 et le total de l’achat.");
    if(supplierId){const sv=await client.query('SELECT id FROM suppliers WHERE id=$1 AND company_id=$2',[Number(supplierId),cid]);if(!sv.rowCount)throw new Error('Fournisseur introuvable dans cette entreprise.');}
    let cashSessionId=null;
    if(paidAmount>0&&paymentMethod==='Espèces'){
      const till=await client.query('SELECT id FROM cash_sessions WHERE company_id=$1 AND closed_at IS NULL ORDER BY id DESC LIMIT 1 FOR UPDATE',[cid]);
      if(!till.rowCount)throw new Error("Ouvrez la caisse avant d'enregistrer un paiement fournisseur en espèces.");
      cashSessionId=till.rows[0].id;
    }
    const pur=await client.query('INSERT INTO purchases(company_id,supplier_id,reference,total,paid,note,created_by) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING *',[cid,supplierId?Number(supplierId):null,reference||'',total,paidAmount,note||'',req.session.user.id]);
    for(const x of prepared)await client.query('INSERT INTO purchase_items(purchase_id,company_id,product_id,variant_id,product_name,quantity,unit_cost,line_total,unit_code,unit_factor) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)',[pur.rows[0].id,cid,x.p.id,x.variant?.id||null,x.variant?x.p.name+' — '+x.variant.label:x.p.name,x.q,x.cost,x.lineTotal,x.unit.label,x.unit.factor]);
    if(supplierId&&paidAmount>0)await client.query('INSERT INTO supplier_payments(company_id,supplier_id,purchase_id,amount,note,created_by,payment_method,cash_session_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',[cid,Number(supplierId),pur.rows[0].id,paidAmount,'Règlement lors de l’enregistrement de l’achat',req.session.user.id,paymentMethod,cashSessionId]);
    if(paidAmount>0&&paymentMethod==='Espèces')await client.query("INSERT INTO cash_movements(company_id,cash_session_id,movement_type,label,amount,created_by) VALUES($1,$2,'out',$3,$4,$5)",[cid,cashSessionId,'Paiement achat '+(reference||('#'+pur.rows[0].id)),paidAmount,req.session.user.id]);
    await completeFinancialOperation(client,claim.id,pur.rows[0]);
    await client.query('COMMIT');
    await audit(req,'purchase.create',{id:pur.rows[0].id,total});
    res.status(201).json(pur.rows[0]);
  }catch(e){await client.query('ROLLBACK').catch(()=>{});res.status(e.status||400).json({error:e.message||'Impossible d’enregistrer cet achat.'});}
  finally{client.release();}
});
app.get('/api/purchases', requirePermission('purchases.view'), async(req,res)=>{const r=await pool.query(`SELECT p.*,s.name supplier_name,COALESCE((SELECT SUM(pi.quantity-pi.quantity_received) FROM purchase_items pi WHERE pi.purchase_id=p.id AND pi.company_id=p.company_id),0)::int AS pending_quantity FROM purchases p LEFT JOIN suppliers s ON s.id=p.supplier_id WHERE p.company_id=$1 AND p.deleted_at IS NULL ORDER BY p.created_at DESC LIMIT 300`,[companyId(req)]);res.json(r.rows)});
app.get('/api/purchases/:id', requirePermission('purchases.view'), async(req,res)=>{
 const id=Number(req.params.id);if(!Number.isInteger(id)||id<=0)return res.status(400).json({error:'Référence d’achat invalide.'});
 const cid=companyId(req);
 const purchase=await pool.query(`SELECT p.*,s.name supplier_name,s.phone supplier_phone,s.email supplier_email,s.address supplier_address FROM purchases p LEFT JOIN suppliers s ON s.id=p.supplier_id WHERE p.id=$1 AND p.company_id=$2 AND p.deleted_at IS NULL`,[id,cid]);
 if(!purchase.rowCount)return res.status(404).json({error:'Achat introuvable.'});
 const items=await pool.query('SELECT pi.id,pi.product_id,pi.variant_id,v.label AS variant_label,pi.product_name,pi.quantity,pi.quantity_received,(pi.quantity-pi.quantity_received)::int AS remaining_quantity,pi.unit_cost,pi.line_total,pi.unit_code,pi.unit_factor FROM purchase_items pi LEFT JOIN product_variants v ON v.id=pi.variant_id AND v.company_id=pi.company_id WHERE pi.purchase_id=$1 AND pi.company_id=$2 ORDER BY pi.id',[id,cid]);
 res.json({...purchase.rows[0],items:items.rows});
});
app.post('/api/purchases/:id/receipts',requirePermission('stock.manage'),async(req,res)=>{
 const purchaseId=Number(req.params.id),cid=companyId(req),items=req.body?.items,requestKey=String(req.body?.requestKey||'').trim(),reference=String(req.body?.reference||'').trim().slice(0,160);
 if(!Number.isInteger(purchaseId)||purchaseId<=0||!Array.isArray(items)||!items.length||items.length>100||requestKey.length<8||requestKey.length>120)
   return res.status(400).json({error:'Achat, articles et clé de réception invalides.'});
 const requestFingerprint=createHash('sha256').update(JSON.stringify({purchaseId,reference,items:items.map(entry=>({purchaseItemId:Number(entry?.purchaseItemId),quantity:Number(entry?.quantity),expiryDate:entry?.expiryDate||null}))})).digest('hex');
 const c=await pool.connect();
 try{
   await c.query('BEGIN');
   // Verrouiller l'achat AVANT de créer la demande : l'insertion porte une FK
   // qui prend un verrou KEY SHARE. Deux réceptions simultanées ne doivent pas
   // conserver chacune ce verrou puis attendre mutuellement FOR UPDATE.
   const purchase=await c.query('SELECT id,reference FROM purchases WHERE id=$1 AND company_id=$2 AND deleted_at IS NULL FOR UPDATE',[purchaseId,cid]);
   if(!purchase.rowCount){await c.query('ROLLBACK');return res.status(404).json({error:'Achat introuvable dans votre entreprise.'});}
   const claim=await c.query(`INSERT INTO purchase_receipt_requests(company_id,purchase_id,request_key) VALUES($1,$2,$3) ON CONFLICT(company_id,request_key) DO NOTHING RETURNING id`,[cid,purchaseId,requestKey]);
   if(!claim.rowCount){
     const prior=await c.query('SELECT purchase_id,result FROM purchase_receipt_requests WHERE company_id=$1 AND request_key=$2',[cid,requestKey]);
     if(!prior.rowCount||!prior.rows[0].result)throw new Error('Cette réception est déjà en cours. Actualisez la page avant de recommencer.');
     if(Number(prior.rows[0].purchase_id)!==purchaseId)throw new Error('Cette clé de réception a déjà été utilisée pour un autre achat.');
     const saved=prior.rows[0].result;
     if(saved._requestFingerprint&&saved._requestFingerprint!==requestFingerprint)throw Object.assign(new Error('Cette clé de réception a déjà servi à enregistrer un contenu différent. Actualisez la page avant de recommencer.'),{status:409});
     const { _requestFingerprint, ...publicResult }=saved;
     await c.query('COMMIT');
     return res.json(publicResult);
   }
   let receivedLines=0,totalReceived=0;
   for(const entry of items){
     const itemId=Number(entry.purchaseItemId),quantity=Number(entry.quantity),expiry=normalizeExpiryDate(entry.expiryDate);
     if(!Number.isInteger(itemId)||itemId<=0||!Number.isInteger(quantity)||quantity<=0)throw new Error('Chaque article doit avoir une quantité entière positive.');
     const item=await c.query(`SELECT pi.id,pi.product_id,pi.variant_id,pi.product_name,pi.quantity,pi.quantity_received,pi.unit_cost,pi.unit_code,pi.unit_factor,p.name AS current_product_name
       FROM purchase_items pi JOIN products p ON p.id=pi.product_id AND p.company_id=pi.company_id
       WHERE pi.id=$1 AND pi.purchase_id=$2 AND pi.company_id=$3 AND p.deleted_at IS NULL FOR UPDATE OF pi,p`,[itemId,purchaseId,cid]);
     if(!item.rowCount)throw new Error('Un article de cet achat est introuvable ou n’est plus actif.');
     const line=item.rows[0],remaining=Number(line.quantity)-Number(line.quantity_received),factor=Number(line.unit_factor||1),stockQuantity=quantity*factor,baseCost=Math.round(Number(line.unit_cost||0)/factor);if(line.variant_id){const variant=await c.query('SELECT id FROM product_variants WHERE id=$1 AND company_id=$2 AND product_id=$3 FOR UPDATE',[line.variant_id,cid,line.product_id]);if(!variant.rowCount)throw new Error('La variante de cet achat est introuvable. Corrigez la fiche produit avant la réception.');}
     if(quantity>remaining)throw new Error(`Quantité trop élevée pour ${line.product_name}. Il reste ${remaining} unité(s) à réceptionner.`);
     if(!Number.isSafeInteger(stockQuantity)||stockQuantity<=0||stockQuantity>2147483647)throw new Error('Quantité convertie invalide.');
     const lotReference=reference||purchase.rows[0].reference||('Achat #'+purchaseId);
     await c.query(`INSERT INTO stock_lots(company_id,product_id,variant_id,purchase_id,quantity_received,quantity_remaining,unit_cost,expires_at,reference,created_by,entered_quantity,unit_code,unit_factor)
       VALUES($1,$2,$3,$4,$5,$5,$6,$7,$8,$9,$10,$11,$12)`,[cid,line.product_id,line.variant_id,purchaseId,stockQuantity,baseCost,expiry,lotReference,req.session.user.id,quantity,line.unit_code,factor]);
     await c.query('UPDATE purchase_items SET quantity_received=quantity_received+$1 WHERE id=$2 AND company_id=$3',[quantity,itemId,cid]);
     if(line.variant_id)await c.query('UPDATE product_variants SET stock=stock+$1,purchase_price=$2,updated_at=NOW() WHERE id=$3 AND company_id=$4',[stockQuantity,baseCost,line.variant_id,cid]);
      await c.query('UPDATE products SET stock=stock+$1,purchase_price=$2 WHERE id=$3 AND company_id=$4',[stockQuantity,baseCost,line.product_id,cid]);
     await c.query(`INSERT INTO stock_movements(company_id,product_id,movement_type,quantity,note,created_by,entered_quantity,unit_code,unit_factor)
       VALUES($1,$2,'receipt',$3,$4,$5,$6,$7,$8)`,[cid,line.product_id,stockQuantity,'Réception achat #'+purchaseId+(line.variant_id?' · variante '+line.product_name:'')+' · '+lotReference+(expiry?' · expiration '+expiry:''),req.session.user.id,quantity,line.unit_code,factor]);
     receivedLines++;totalReceived+=stockQuantity;
   }
   const pending=await c.query('SELECT COALESCE(SUM(quantity-quantity_received),0)::int AS pending_quantity FROM purchase_items WHERE purchase_id=$1 AND company_id=$2',[purchaseId,cid]);
   const result={ok:true,purchaseId,receivedLines,totalReceived,pendingQuantity:pending.rows[0].pending_quantity,message:pending.rows[0].pending_quantity===0?'Achat entièrement réceptionné.':'Réception enregistrée. Il reste '+pending.rows[0].pending_quantity+' unité(s) à recevoir.'};
   await c.query('UPDATE purchase_receipt_requests SET result=$1::jsonb WHERE id=$2',[JSON.stringify({...result,_requestFingerprint:requestFingerprint}),claim.rows[0].id]);
   await c.query('COMMIT');
   await audit(req,'purchase.receive',{purchaseId,receivedLines,totalReceived,pendingQuantity:result.pendingQuantity});
   res.status(201).json(result);
 }catch(e){await c.query('ROLLBACK').catch(()=>{});res.status(400).json({error:e.message||'Impossible d’enregistrer cette réception.'});}
 finally{c.release();}
});
app.post('/api/supplier-payments',requirePermission('purchases.manage'),async(req,res)=>{
 const {supplierId,amount,note}=req.body||{},n=Number(amount),paymentMethod=String(req.body?.paymentMethod||'Espèces'),requestKey=String(req.body?.requestKey||'').trim();
 const allowed=['Espèces','Orange Money','MTN Mobile Money','Visa','Mastercard','Virement','Autre'];
 if(!supplierId||!Number.isSafeInteger(n)||n<=0||n>999999999999||!allowed.includes(paymentMethod))return res.status(400).json({error:'Fournisseur, montant entier positif et mode de paiement valides obligatoires.'});
 if(requestKey.length<8||requestKey.length>120)return res.status(400).json({error:'Clé de requête invalide. Actualisez le formulaire et réessayez.'});
 const payload={supplierId:Number(supplierId),amount:n,note:String(note||''),paymentMethod};
 const c=await pool.connect();
 try{
   await c.query('BEGIN');const cid=companyId(req);
   const claim=await claimFinancialOperation(c,cid,requestKey,'supplier.payment',payload);
   if(claim.duplicate){await c.query('COMMIT');return res.status(200).json({...claim.result,duplicate:true});}
   const supplier=await c.query('SELECT id,name FROM suppliers WHERE id=$1 AND company_id=$2 AND deleted_at IS NULL FOR UPDATE',[Number(supplierId),cid]);
   if(!supplier.rowCount)throw Object.assign(new Error('Fournisseur introuvable.'),{status:404});
   let cashSessionId=null;
   if(paymentMethod==='Espèces'){
     const till=await c.query('SELECT id FROM cash_sessions WHERE company_id=$1 AND closed_at IS NULL ORDER BY id DESC LIMIT 1 FOR UPDATE',[cid]);
     if(!till.rowCount)throw new Error("Ouvrez la caisse avant d'enregistrer un paiement fournisseur en espèces.");
     cashSessionId=till.rows[0].id;
   }
   const result=await c.query('INSERT INTO supplier_payments(company_id,supplier_id,amount,note,created_by,payment_method,cash_session_id) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING *',[cid,Number(supplierId),n,note||'',req.session.user.id,paymentMethod,cashSessionId]);
   if(paymentMethod==='Espèces')await c.query("INSERT INTO cash_movements(company_id,cash_session_id,movement_type,label,amount,created_by) VALUES($1,$2,'out',$3,$4,$5)",[cid,cashSessionId,'Paiement fournisseur : '+supplier.rows[0].name,n,req.session.user.id]);
   await completeFinancialOperation(c,claim.id,result.rows[0]);
   await c.query('COMMIT');await audit(req,'supplier.payment',{id:result.rows[0].id,amount:n,paymentMethod});res.status(201).json(result.rows[0]);
 }catch(e){await c.query('ROLLBACK').catch(()=>{});res.status(e.status||400).json({error:e.message||'Impossible d’enregistrer le paiement fournisseur.'});}
 finally{c.release();}
});
app.get('/api/supplier-payments',requirePermission('suppliers.view'),async(req,res)=>{const r=await pool.query(`SELECT sp.*,s.name supplier_name FROM supplier_payments sp JOIN suppliers s ON s.id=sp.supplier_id WHERE sp.company_id=$1 ORDER BY sp.created_at DESC LIMIT 300`,[companyId(req)]);res.json(r.rows)});
app.post('/api/invoices/:id/payments',requirePermission('invoices.pay'),async(req,res)=>{
  const amount=Number(req.body.amount),method=String(req.body.method||'Espèces'),requestKey=String(req.body?.requestKey||'').trim(),note=String(req.body.note||'').slice(0,500);
  const allowed=['Espèces','Orange Money','MTN Mobile Money','Visa','Mastercard','Virement','Autre'];
  if(!Number.isSafeInteger(amount)||amount<=0||amount>999999999999)return res.status(400).json({error:'Le montant doit être un entier positif dans la limite autorisée.'});
  if(!allowed.includes(method))return res.status(400).json({error:'Mode de paiement invalide.'});
  if(requestKey.length<8||requestKey.length>120)return res.status(400).json({error:'Clé de requête invalide. Actualisez le formulaire et réessayez.'});
  const payload={invoiceId:Number(req.params.id),amount,method,note};
  const client=await pool.connect();
  try{
    await client.query('BEGIN');
    const cid=companyId(req);
    const claim=await claimFinancialOperation(client,cid,requestKey,'invoice.payment',payload);
    if(claim.duplicate){await client.query('COMMIT');return res.json({...claim.result,duplicate:true});}
    const inv=await client.query('SELECT * FROM invoices WHERE id=$1 AND company_id=$2 AND deleted_at IS NULL FOR UPDATE',[Number(req.params.id),cid]);
    if(!inv.rowCount)throw new Error('Facture introuvable.');
    if(inv.rows[0].cancelled_at)throw new Error('Cette facture est annulée. Aucun paiement supplémentaire ne peut être enregistré.');
    const remaining=Number(inv.rows[0].total)-Number(inv.rows[0].paid);
    if(amount>remaining)throw new Error('Le règlement dépasse le reste à payer.');
    let cashSessionId=null;
    if(method==='Espèces'){
      const till=await client.query('SELECT id FROM cash_sessions WHERE company_id=$1 AND closed_at IS NULL ORDER BY id DESC LIMIT 1 FOR UPDATE',[cid]);
      if(!till.rowCount)throw new Error("Ouvrez la caisse avant d'enregistrer un encaissement en espèces.");
      cashSessionId=till.rows[0].id;
    }
    await client.query('INSERT INTO invoice_payments(company_id,invoice_id,amount,method,note,created_by,cash_session_id) VALUES($1,$2,$3,$4,$5,$6,$7)',
      [cid,Number(req.params.id),amount,method,note,req.session.user.id,cashSessionId]);
    await client.query('UPDATE invoices SET paid=paid+$1 WHERE id=$2 AND company_id=$3',[amount,Number(req.params.id),cid]);
    const response={ok:true,remaining:remaining-amount};
    await completeFinancialOperation(client,claim.id,response);
    await client.query('COMMIT');
    await pool.query(`INSERT INTO app_notifications(company_id,category,title,message) SELECT $1,'payments',$2,$3 WHERE COALESCE((SELECT payments FROM notification_preferences WHERE company_id=$1),TRUE)`,
      [cid,'Paiement reçu : '+inv.rows[0].invoice_no,`Montant encaissé : ${amount} GNF.`]).catch(()=>{});
    res.json(response);
  }catch(e){await client.query('ROLLBACK').catch(()=>{});res.status(e.status||400).json({error:e.message});}
  finally{client.release();}
});
app.get('/api/cash/current',requirePermission('cash.view'),async(req,res)=>{const r=await pool.query(`SELECT * FROM cash_sessions WHERE company_id=$1 AND closed_at IS NULL ORDER BY id DESC LIMIT 1`,[companyId(req)]);res.json(r.rows[0]||null)});
app.post('/api/cash/open',requirePermission('cash.manage'),async(req,res)=>{const amount=Number(req.body.openingAmount??0);if(!Number.isSafeInteger(amount)||amount<0||amount>999999999999)return res.status(400).json({error:'Le solde initial doit être un montant entier positif ou nul dans la limite autorisée.'});const c=await pool.connect();try{await c.query('BEGIN');const cid=companyId(req);await c.query('SELECT id FROM companies WHERE id=$1 FOR UPDATE',[cid]);const exists=await c.query('SELECT id FROM cash_sessions WHERE company_id=$1 AND closed_at IS NULL FOR UPDATE',[cid]);if(exists.rowCount)throw new Error('Une caisse est déjà ouverte.');const r=await c.query('INSERT INTO cash_sessions(company_id,opened_by,opening_amount) VALUES($1,$2,$3) RETURNING *',[companyId(req),req.session.user.id,amount]);await c.query('COMMIT');res.status(201).json(r.rows[0]);}catch(e){await c.query('ROLLBACK');res.status(409).json({error:e.message});}finally{c.release()}});
app.post('/api/cash/movements',requirePermission('cash.manage'),async(req,res)=>{
 const {type,label,amount}=req.body||{},n=Number(amount),requestKey=String(req.body?.requestKey||'').trim();
 if(!['in','out'].includes(type)||!String(label||'').trim()||String(label).length>160||!Number.isSafeInteger(n)||n<=0||n>999999999999)
   return res.status(400).json({error:'Type, libellé (160 caractères maximum) et montant entier positif obligatoires.'});
 if(requestKey.length<8||requestKey.length>120)return res.status(400).json({error:'Clé de requête invalide. Actualisez le formulaire et réessayez.'});
 const payload={type,label:String(label).trim(),amount:n};
 const client=await pool.connect();
 try{
   await client.query('BEGIN');
   const cid=companyId(req);
   const claim=await claimFinancialOperation(client,cid,requestKey,'cash.movement',payload);
   if(claim.duplicate){await client.query('COMMIT');return res.status(200).json({...claim.result,duplicate:true});}
   const till=await client.query('SELECT id FROM cash_sessions WHERE company_id=$1 AND closed_at IS NULL ORDER BY id DESC LIMIT 1 FOR UPDATE',[cid]);
   if(!till.rowCount)throw new Error('Ouvrez la caisse avant de saisir un mouvement.');
   const result=await client.query('INSERT INTO cash_movements(company_id,cash_session_id,movement_type,label,amount,created_by) VALUES($1,$2,$3,$4,$5,$6) RETURNING *',
     [cid,till.rows[0].id,type,String(label).trim(),n,req.session.user.id]);
   await completeFinancialOperation(client,claim.id,result.rows[0]);
   await client.query('COMMIT');res.status(201).json(result.rows[0]);
 }catch(error){await client.query('ROLLBACK').catch(()=>{});res.status(error.status||409).json({error:error.message||'Impossible de saisir le mouvement.'});}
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
 if(!r.rowCount)return res.json(null);
 const expected=Number(r.rows[0].expected_amount);
 if(!Number.isSafeInteger(expected)||Math.abs(expected)>999999999999)return res.status(409).json({error:'Le solde théorique de cette caisse dépasse la limite financière autorisée. Vérifiez les mouvements et paiements avant de clôturer.'});
 res.json(r.rows[0]);
});
app.post('/api/cash/close',requirePermission('cash.manage'),async(req,res)=>{
 const counted=Number(req.body.closingAmount);
 if(!Number.isSafeInteger(counted)||counted<0||counted>999999999999)return res.status(400).json({error:'Le montant compté doit être un entier positif ou nul dans la limite autorisée.'});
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
   const expected=Number(totals.rows[0].expected);
   if(!Number.isSafeInteger(expected)||Math.abs(expected)>999999999999)throw new Error('Le solde théorique dépasse la limite financière autorisée. Vérifiez les mouvements et paiements avant de clôturer.');
   const result=await client.query('UPDATE cash_sessions SET closing_amount=$1,expected_amount=$2,note=$3,closed_at=NOW() WHERE id=$4 AND company_id=$5 AND closed_at IS NULL RETURNING *',
     [counted,expected,String(req.body.note||'').slice(0,500),id,cid]);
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
 const client=await pool.connect();
 try{
   await client.query('BEGIN');
   const existingAccount=await client.query('SELECT id,password_hash,active FROM personal_accounts WHERE LOWER(email)=$1 FOR UPDATE',[normalized]);
   let accountId,passwordHash;
   if(existingAccount.rowCount){
     const matches=await bcrypt.compare(password,existingAccount.rows[0].password_hash);
     if(!existingAccount.rows[0].active||!matches){await client.query('ROLLBACK');return res.status(409).json({error:'Cette adresse possède déjà un compte ISMAGLOBAL. La personne doit utiliser son mot de passe personnel.'});}
     accountId=existingAccount.rows[0].id;passwordHash=existingAccount.rows[0].password_hash;
   }else{
     passwordHash=await bcrypt.hash(password,12);
     const account=await client.query('INSERT INTO personal_accounts(email,full_name,password_hash) VALUES($1,$2,$3) RETURNING id',[normalized,name.trim(),passwordHash]);
     accountId=account.rows[0].id;
   }
   let assignedLocation=null;
   if(locationId){
     const l=await client.query('SELECT id FROM company_locations WHERE id=$1 AND company_id=$2 AND active=TRUE',[Number(locationId),companyId(req)]);
     if(!l.rowCount){await client.query('ROLLBACK');return res.status(400).json({error:'Établissement invalide pour cette entreprise.'});}
     assignedLocation=l.rows[0].id;
   }
   const r=await client.query('INSERT INTO users(company_id,full_name,email,password_hash,role,location_id,email_verified_at,personal_account_id) VALUES($1,$2,$3,$4,$5,$6,NOW(),$7) RETURNING id,full_name,email,role,active,location_id',
     [companyId(req),name.trim(),normalized,passwordHash,role,assignedLocation,accountId]);
   await client.query("INSERT INTO personal_account_memberships(personal_account_id,user_id,company_id,membership_type) VALUES($1,$2,$3,'member')",[accountId,r.rows[0].id,companyId(req)]);
   await client.query('COMMIT');
   await audit(req,'team.create',{userId:r.rows[0].id,role});
   res.status(201).json(r.rows[0]);
 }catch(e){await client.query('ROLLBACK').catch(()=>{});res.status(e.code==='23505'?409:500).json({error:e.code==='23505'?'Cet e-mail est déjà utilisé dans cette entreprise.':'Impossible de créer ce compte.'});}
 finally{client.release();}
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

 // Réinitialisation des seules données opérationnelles de l'entreprise propriétaire.
 // Comptes, paramètres, établissements, abonnements, sauvegardes et journaux de sécurité conservés.
 app.delete('/api/company/data', requireAuth, async (req,res) => {
   const cid=companyId(req), uid=Number(req.session.user.id);
   if(req.session.user.isPlatformAdmin) return res.status(403).json({error:"Cette opération n'est pas disponible depuis l'administration centrale."});
   if(!req.session.user.isCompanyOwner) return res.status(403).json({error:"Seul le propriétaire de l'entreprise peut réinitialiser ses données."});
   const confirmName=String(req.body?.confirmCompanyName||'').trim();
   const currentPassword=String(req.body?.currentPassword||'');
   const confirmation=String(req.body?.confirmation||'').trim();
   if(!confirmName||!currentPassword||confirmation!=='REINITIALISER')
     return res.status(400).json({error:"Saisissez le nom exact de l'entreprise, votre mot de passe et le mot REINITIALISER."});
   const client=await pool.connect();
   try {
     await client.query('BEGIN');
     const owner=await client.query(`
       SELECT c.name,c.owner_user_id,u.password_hash
       FROM companies c JOIN users u ON u.id=$2 AND u.company_id=c.id
       WHERE c.id=$1 FOR UPDATE OF c,u
     `,[cid,uid]);
     if(!owner.rowCount||Number(owner.rows[0].owner_user_id)!==uid) {
       await client.query('ROLLBACK');
       return res.status(403).json({error:"Vous n'êtes pas le propriétaire de cet espace entreprise."});
     }
     if(owner.rows[0].name.trim()!==confirmName) {
       await client.query('ROLLBACK');
       return res.status(400).json({error:"Le nom de l'entreprise ne correspond pas exactement."});
     }
     if(!(await bcrypt.compare(currentPassword,owner.rows[0].password_hash))) {
       await client.query('ROLLBACK');
       return res.status(403).json({error:"Mot de passe actuel incorrect."});
     }
     const tables=[
       'financial_operation_requests','stock_operation_requests','sale_cancellations','sale_lot_consumptions','invoice_payments','supplier_payments','cash_movements',
       'invoice_items','purchase_items','quick_sale_items',
       'stock_movements','stock_lots',
       'invoices','quick_sales','purchases','expenses',
       'products','customers','suppliers','cash_sessions','app_notifications'
     ];
     const deleted={};
     for(const table of tables) {
       const result=await client.query(`DELETE FROM ${table} WHERE company_id=$1`,[cid]);
       deleted[table]=result.rowCount;
     }
     await client.query('INSERT INTO audit_logs(company_id,user_id,action,details) VALUES($1,$2,$3,$4::jsonb)',[cid,uid,'company.data.reset',JSON.stringify({deleted})]);
     await client.query('COMMIT');
     return res.json({ok:true,deleted,message:"Les données opérationnelles de votre entreprise ont été réinitialisées. Votre compte, votre équipe, vos paramètres et votre abonnement sont conservés."});
   } catch(error) {
     await client.query('ROLLBACK').catch(()=>{});
     console.error('Réinitialisation des données entreprise :',error);
     return res.status(500).json({error:"La réinitialisation a échoué. Aucune suppression partielle n'a été conservée."});
   } finally { client.release(); }
 });

const SETTINGS_TABLES = ['company_settings','products','invoices','invoice_payments','customers','suppliers','purchases','supplier_payments','expenses','stock_lots','stock_movements','cash_sessions','cash_movements','role_permissions','company_locations','company_payment_methods','notification_preferences','app_notifications','quick_sales','sale_lot_consumptions','sale_cancellations','product_variants','product_serials','sale_serials'];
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
app.post('/api/security/password',requireAuth,async(req,res)=>{
 const {currentPassword,newPassword}=req.body||{},accountId=Number(req.session.user.accountId);
 if(typeof newPassword!=='string'||newPassword.length<10||newPassword.length>128)return res.status(400).json({error:'Le nouveau mot de passe doit contenir entre 10 et 128 caractères.'});
 if(!Number.isSafeInteger(accountId)||accountId<1)return res.status(401).json({error:'Compte personnel introuvable. Reconnectez-vous.'});
 const client=await pool.connect();
 try{
  await client.query('BEGIN');
  const account=await client.query('SELECT password_hash FROM personal_accounts WHERE id=$1 AND active=TRUE FOR UPDATE',[accountId]);
  if(!account.rowCount||!(await bcrypt.compare(String(currentPassword||''),account.rows[0].password_hash))){await client.query('ROLLBACK');return res.status(400).json({error:'Mot de passe actuel incorrect.'});}
  const hash=await bcrypt.hash(newPassword,12);
  await client.query('UPDATE personal_accounts SET password_hash=$1,updated_at=NOW() WHERE id=$2',[hash,accountId]);
  await client.query('UPDATE users SET password_hash=$1 WHERE personal_account_id=$2',[hash,accountId]);
  await client.query('COMMIT');
  await audit(req,'security.password.change',{accountId});
  res.json({ok:true,message:'Mot de passe du compte personnel modifié pour tous vos espaces. Déconnectez vos autres appareils depuis la liste des sessions.'});
 }catch(error){await client.query('ROLLBACK').catch(()=>{});console.error('Modification du mot de passe personnel :',error);res.status(500).json({error:'Impossible de modifier le mot de passe.'});}
 finally{client.release();}
});
app.get('/api/security/sessions',requireAuth,async(req,res)=>{const accountId=Number(req.session.user.accountId);if(!Number.isSafeInteger(accountId)||accountId<1)return res.status(401).json({error:'Compte personnel introuvable. Reconnectez-vous.'});const r=await pool.query(`SELECT sid,expire,(sid=$1) AS current FROM user_sessions WHERE (sess->'user'->>'accountId'=$2::text OR sess->'user'->>'id' IN (SELECT id::text FROM users WHERE personal_account_id=$2::bigint)) AND expire>NOW() ORDER BY expire DESC`,[req.sessionID,accountId]);res.json(r.rows.map(x=>({id:x.sid,expires_at:x.expire,current:x.current}))) });
app.delete('/api/security/sessions/:sid',requireAuth,async(req,res)=>{if(req.params.sid===req.sessionID)return res.status(400).json({error:'La session actuelle ne peut pas être supprimée ici.'});const accountId=Number(req.session.user.accountId);if(!Number.isSafeInteger(accountId)||accountId<1)return res.status(401).json({error:'Compte personnel introuvable. Reconnectez-vous.'});const r=await pool.query(`DELETE FROM user_sessions WHERE sid=$1 AND (sess->'user'->>'accountId'=$2::text OR sess->'user'->>'id' IN (SELECT id::text FROM users WHERE personal_account_id=$2::bigint)) RETURNING sid`,[req.params.sid,accountId]);if(!r.rowCount)return res.status(404).json({error:'Session introuvable.'});await audit(req,'security.session.revoke',{accountId});res.json({ok:true})});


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
  const order=['company_settings','company_locations','company_payment_methods','products','product_variants','product_serials','customers','suppliers','cash_sessions','invoices','purchases','quick_sales','invoice_items','purchase_items','stock_lots','quick_sale_items','sale_serials','sale_lot_consumptions','invoice_payments','supplier_payments','expenses','stock_movements','cash_movements','sale_cancellations','role_permissions','notification_preferences','app_notifications'];
  const child={
    invoice_items:{invoice_id:'invoices',product_id:'products',variant_id:'product_variants'},
    purchase_items:{purchase_id:'purchases',product_id:'products'},
    quick_sale_items:{sale_id:'quick_sales',product_id:'products',variant_id:'product_variants'},
    product_variants:{product_id:'products'},
    product_serials:{product_id:'products',variant_id:'product_variants'},
    sale_serials:{product_id:'products',serial_id:'product_serials'},
    invoice_payments:{invoice_id:'invoices',cash_session_id:'cash_sessions',created_by:'users'},
    supplier_payments:{supplier_id:'suppliers',purchase_id:'purchases',created_by:'users',cash_session_id:'cash_sessions'},
    stock_lots:{product_id:'products',purchase_id:'purchases',created_by:'users'},
    sale_lot_consumptions:{product_id:'products',stock_lot_id:'stock_lots'},
    sale_cancellations:{cancelled_by:'users',cash_session_id:'cash_sessions'},
    stock_movements:{product_id:'products',created_by:'users'},
    cash_movements:{cash_session_id:'cash_sessions',created_by:'users'},
    purchases:{supplier_id:'suppliers',created_by:'users'},
    quick_sales:{cash_session_id:'cash_sessions',created_by:'users'},
    invoices:{created_by:'users'},
    expenses:{created_by:'users',cash_session_id:'cash_sessions'},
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
        if(['sale_lot_consumptions','sale_cancellations','sale_serials'].includes(table)){
          const saleTable=row.sale_type==='invoice'?'invoices':row.sale_type==='quick_sale'?'quick_sales':null;
          if(!saleTable)throw new Error('Type de vente invalide dans l’archive.');
          const linkedSale=await client.query(`SELECT 1 FROM ${saleTable} WHERE id=$1 AND company_id=$2`,[row.sale_id,cid]);
          if(!linkedSale.rowCount)throw new Error('L’archive contient une annulation ou un lot lié à une vente inexistante ou étrangère.');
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
    for(const [table,seqcol] of [['products','id'],['invoices','id'],['invoice_items','id'],['purchase_items','id'],['quick_sales','id'],['quick_sale_items','id'],['customers','id'],['suppliers','id'],['purchases','id'],['expenses','id'],['company_locations','id'],['company_payment_methods','id'],['app_notifications','id'],['cash_sessions','id'],['cash_movements','id'],['invoice_payments','id'],['supplier_payments','id'],['stock_lots','id'],['stock_movements','id'],['sale_lot_consumptions','id'],['sale_cancellations','id'],['product_variants','id'],['product_serials','id'],['sale_serials','id'],['role_permissions','id']]){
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
app.get('/api/settings/full',requireCompanyAdmin,async(req,res)=>{const cid=companyId(req);const [company,methods,locations,prefs,sub]=await Promise.all([pool.query(`SELECT c.name,c.email,c.phone,c.address,COALESCE(cs.legal_name,c.name) legal_name,COALESCE(cs.currency,'GNF') currency,COALESCE(cs.invoice_prefix,'GES') invoice_prefix,COALESCE(cs.logo_url,'') logo_url,COALESCE(cs.company_photo_url,'') company_photo_url,COALESCE(cs.document_footer,'Merci pour votre confiance.') document_footer,COALESCE(cs.show_platform_branding,TRUE) show_platform_branding,COALESCE(cs.language,'fr') language,COALESCE(cs.timezone,'Africa/Conakry') timezone,COALESCE(cs.tax_rate,0) tax_rate,COALESCE(cs.tax_enabled,FALSE) tax_enabled,COALESCE(cs.require_customer_on_invoice,FALSE) require_customer_on_invoice,COALESCE(cs.require_supplier_on_purchase,FALSE) require_supplier_on_purchase,COALESCE(cs.default_invoice_payment_method,'Espèces') default_invoice_payment_method,COALESCE(cs.default_min_stock,5) default_min_stock,COALESCE(cs.feature_preferences,'{}'::jsonb) feature_preferences FROM companies c LEFT JOIN company_settings cs ON cs.company_id=c.id WHERE c.id=$1`,[cid]),pool.query('SELECT * FROM company_payment_methods WHERE company_id=$1 ORDER BY id',[cid]),pool.query('SELECT * FROM company_locations WHERE company_id=$1 ORDER BY name',[cid]),pool.query('SELECT * FROM notification_preferences WHERE company_id=$1',[cid]),pool.query('SELECT plan,subscription_status,billing_cycle,trial_ends_at,current_period_end,subscription_price_gnf FROM companies WHERE id=$1',[cid])]);res.json({company:company.rows[0],methods:methods.rows,locations:locations.rows,notifications:prefs.rows[0]||null,subscription:sub.rows[0]})});

app.get('/api/reports',requirePermission('reports.view'),async(req,res)=>{const range=req.query.range==='year'?"date_trunc('year',NOW())":req.query.range==='month'?"date_trunc('month',NOW())":"date_trunc('day',NOW())";const cid=companyId(req);const [sales,expenses,purchases,receivables,stock,margin]=await Promise.all([pool.query(`SELECT COUNT(*)::int count,COALESCE(SUM(total),0) revenue,COALESCE(SUM(paid),0) collected,COALESCE(SUM(total-paid),0) receivables FROM (SELECT total,paid,created_at FROM invoices WHERE company_id=$1 AND deleted_at IS NULL AND cancelled_at IS NULL UNION ALL SELECT total,paid,created_at FROM quick_sales WHERE company_id=$1 AND cancelled_at IS NULL) s WHERE created_at>=${range}`,[cid]),pool.query(`SELECT COALESCE(SUM(amount),0) total FROM expenses WHERE company_id=$1 AND created_at>=${range}`,[cid]),pool.query(`SELECT COALESCE(SUM(total),0) total FROM purchases WHERE company_id=$1 AND deleted_at IS NULL AND created_at>=${range}`,[cid]),pool.query(`SELECT COALESCE(SUM(total-paid),0) total FROM invoices WHERE company_id=$1 AND deleted_at IS NULL AND cancelled_at IS NULL`,[cid]),pool.query(`SELECT
      (SELECT COUNT(*)::int FROM products WHERE company_id=$1 AND deleted_at IS NULL) AS count,
      COALESCE((SELECT SUM(CASE WHEN EXISTS(SELECT 1 FROM stock_lots sl WHERE sl.company_id=p.company_id AND sl.product_id=p.id) THEN COALESCE((SELECT SUM(sl2.quantity_remaining*sl2.unit_cost) FROM stock_lots sl2 WHERE sl2.company_id=p.company_id AND sl2.product_id=p.id),0)+GREATEST(p.stock-COALESCE((SELECT SUM(sl3.quantity_remaining) FROM stock_lots sl3 WHERE sl3.company_id=p.company_id AND sl3.product_id=p.id),0),0)*p.purchase_price ELSE p.stock*p.purchase_price END) FROM products p WHERE p.company_id=$1 AND p.deleted_at IS NULL),0) AS valuation`,[cid]),pool.query(`SELECT COALESCE(SUM(margin),0) gross_margin FROM (SELECT ii.line_total-(COALESCE(ii.stock_quantity,ii.quantity)*ii.purchase_price) margin,i.created_at FROM invoice_items ii JOIN invoices i ON i.id=ii.invoice_id WHERE i.company_id=$1 AND i.deleted_at IS NULL AND i.cancelled_at IS NULL UNION ALL SELECT qi.line_total-(COALESCE(qi.stock_quantity,qi.quantity)*qi.purchase_price),qs.created_at FROM quick_sale_items qi JOIN quick_sales qs ON qs.id=qi.sale_id WHERE qs.company_id=$1 AND qs.cancelled_at IS NULL) m WHERE created_at>=${range}`,[cid])]);res.json({sales:sales.rows[0],expenses:expenses.rows[0].total,purchases:purchases.rows[0].total,allReceivables:receivables.rows[0].total,stock:stock.rows[0],grossMargin:margin.rows[0].gross_margin})});
app.get('/api/settings',requireAuth,async(req,res)=>{const r=await pool.query(`SELECT c.name,c.email,c.phone,c.address,COALESCE(cs.legal_name,c.name) legal_name,COALESCE(cs.currency,'GNF') currency,COALESCE(cs.invoice_prefix,'GES') invoice_prefix,COALESCE(cs.logo_url,'') logo_url,COALESCE(cs.company_photo_url,'') company_photo_url,COALESCE(cs.document_footer,'Merci pour votre confiance.') document_footer,COALESCE(cs.show_platform_branding,TRUE) show_platform_branding,COALESCE(cs.language,'fr') language,COALESCE(cs.timezone,'Africa/Conakry') timezone,COALESCE(cs.default_invoice_payment_method,'Espèces') default_invoice_payment_method,COALESCE(cs.default_min_stock,5) default_min_stock FROM companies c LEFT JOIN company_settings cs ON cs.company_id=c.id WHERE c.id=$1`,[companyId(req)]);res.json(r.rows[0])});
app.put('/api/settings',requireCompanyAdmin,async(req,res)=>{const {legalName,phone,email,address,currency='GNF',invoicePrefix='GES',logoUrl='',companyPhotoUrl='',documentFooter='Merci pour votre confiance.',showPlatformBranding=true,language='fr',timezone='Africa/Conakry',taxRate=0,taxEnabled=false,requireCustomerOnInvoice=false,requireSupplierOnPurchase=false,defaultInvoicePaymentMethod='Espèces',defaultMinStock=5}=req.body||{};const paymentMethods=['Espèces','Orange Money','MTN Mobile Money','Visa','Mastercard','Virement','Autre'];if(!String(legalName||'').trim()||!String(currency||'').trim()||!/^[-A-Za-z0-9_]{1,12}$/.test(String(invoicePrefix||''))||!Number.isFinite(Number(taxRate))||Number(taxRate)<0||Number(taxRate)>100||!paymentMethods.includes(defaultInvoicePaymentMethod)||!Number.isFinite(Number(defaultMinStock))||Number(defaultMinStock)<0||Number(defaultMinStock)>1000000)return res.status(400).json({error:'Vérifiez le nom, la devise, le préfixe et le taux de taxe.'});let safeLogoUrl,safeCompanyPhotoUrl;try{safeLogoUrl=validateImageDataUrl(logoUrl,{allowHttps:true,maxBytes:1024*1024});safeCompanyPhotoUrl=validateImageDataUrl(companyPhotoUrl,{allowHttps:true,maxBytes:1200*1024});}catch(e){return res.status(400).json({error:e.message})}try{await pool.query(`UPDATE companies SET name=$1,phone=$2,email=COALESCE(NULLIF($3,''),email),address=$4 WHERE id=$5`,[legalName.trim(),phone||'',email||'',address||'',companyId(req)]);const r=await pool.query(`INSERT INTO company_settings(company_id,legal_name,phone,email,address,currency,invoice_prefix,logo_url,company_photo_url,document_footer,show_platform_branding,language,timezone,tax_rate,tax_enabled,require_customer_on_invoice,require_supplier_on_purchase,default_invoice_payment_method,default_min_stock) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19) ON CONFLICT(company_id) DO UPDATE SET legal_name=EXCLUDED.legal_name,phone=EXCLUDED.phone,email=EXCLUDED.email,address=EXCLUDED.address,currency=EXCLUDED.currency,invoice_prefix=EXCLUDED.invoice_prefix,logo_url=EXCLUDED.logo_url,company_photo_url=EXCLUDED.company_photo_url,document_footer=EXCLUDED.document_footer,show_platform_branding=EXCLUDED.show_platform_branding,language=EXCLUDED.language,timezone=EXCLUDED.timezone,tax_rate=EXCLUDED.tax_rate,tax_enabled=EXCLUDED.tax_enabled,require_customer_on_invoice=EXCLUDED.require_customer_on_invoice,require_supplier_on_purchase=EXCLUDED.require_supplier_on_purchase,default_invoice_payment_method=EXCLUDED.default_invoice_payment_method,default_min_stock=EXCLUDED.default_min_stock,updated_at=NOW() RETURNING *`,[companyId(req),legalName.trim(),phone||'',email||'',address||'',currency,invoicePrefix,safeLogoUrl,safeCompanyPhotoUrl,documentFooter,!!showPlatformBranding,language,timezone,Number(taxRate),!!taxEnabled,!!requireCustomerOnInvoice,!!requireSupplierOnPurchase,defaultInvoicePaymentMethod,Number(defaultMinStock)]);await audit(req,'settings.company.update');res.json(r.rows[0])}catch(e){res.status(e.code==='23505'?409:500).json({error:e.code==='23505'?'Cet e-mail est déjà utilisé par une autre entreprise.':'Enregistrement des paramètres impossible.'})}});
app.put('/api/settings/features',requireCompanyAdmin,async(req,res)=>{
 const preferences=req.body?.featurePreferences;
 if(!preferences||typeof preferences!=='object'||Array.isArray(preferences))return res.status(400).json({error:'Préférences de fonctionnalités invalides.'});
 const allowed=['productCode','sku','category','barcode','brand','manufacturer','warranty','description','minStock','purchasePrice','units','sectorAttributes','variants','photos'];
 const clean={};
 for(const key of allowed){if(typeof preferences[key]!=='boolean')return res.status(400).json({error:'Chaque option doit être activée ou désactivée.'});clean[key]=preferences[key];}
 try{
  const r=await pool.query("INSERT INTO company_settings(company_id,feature_preferences) VALUES($1,$2::jsonb) ON CONFLICT(company_id) DO UPDATE SET feature_preferences=EXCLUDED.feature_preferences,updated_at=NOW() RETURNING feature_preferences",[companyId(req),JSON.stringify(clean)]);
  await audit(req,'settings.features.update',{features:Object.keys(clean).length});
  res.json({featurePreferences:r.rows[0].feature_preferences});
 }catch(e){console.error('Préférences fonctionnalités:',e);res.status(500).json({error:'Enregistrement des fonctionnalités impossible.'});}
});
app.post('/api/platform/companies',requirePlatformAdmin,async(req,res)=>{
 const {company,name,email,phone,address}=req.body||{},normalized=normalizeEmail(email),password=String(req.body?.password||'');
 if(!company||!name||!validEmail(normalized)||password.length<8||password.length>128)return res.status(400).json({error:'Entreprise, responsable, e-mail valide et mot de passe (8 à 128 caractères) obligatoires.'});
 const c=await pool.connect();
 try{
  await c.query('BEGIN');
  let account=await c.query('SELECT id,password_hash,active FROM personal_accounts WHERE LOWER(email)=$1 FOR UPDATE',[normalized]);
  let accountId,passwordHash;
  if(account.rowCount){
   if(!account.rows[0].active||!(await bcrypt.compare(password,account.rows[0].password_hash))){await c.query('ROLLBACK');return res.status(409).json({error:'Cet e-mail possède déjà un compte. Utilisez son mot de passe personnel.'});}
   accountId=account.rows[0].id;passwordHash=account.rows[0].password_hash;
  }else{
   passwordHash=await bcrypt.hash(password,12);
   account=await c.query('INSERT INTO personal_accounts(email,full_name,password_hash) VALUES($1,$2,$3) RETURNING id',[normalized,name,passwordHash]);
   accountId=account.rows[0].id;
  }
  const co=await c.query(`INSERT INTO companies(name,owner_name,email,phone,address,plan,subscription_status,billing_cycle,trial_ends_at,subscription_started_at) VALUES($1,$2,$3,$4,$5,'pro','trialing','monthly',NOW()+INTERVAL '21 days',NOW()) RETURNING id`,[company,name,normalized,phone||'',address||'']);
  const owner=await c.query(`INSERT INTO users(company_id,full_name,email,password_hash,role,email_verified_at,personal_account_id) VALUES($1,$2,$3,$4,'Administrateur',NOW(),$5) RETURNING id`,[co.rows[0].id,name,normalized,passwordHash,accountId]);
  await c.query('UPDATE companies SET owner_user_id=$1 WHERE id=$2',[owner.rows[0].id,co.rows[0].id]);
  await c.query("INSERT INTO personal_account_memberships(personal_account_id,user_id,company_id,membership_type) VALUES($1,$2,$3,'owner')",[accountId,owner.rows[0].id,co.rows[0].id]);
  await c.query('COMMIT');res.status(201).json({ok:true,companyId:co.rows[0].id});
 }catch(e){await c.query('ROLLBACK').catch(()=>{});res.status(e.code==='23505'?409:500).json({error:e.code==='23505'?'Cet e-mail existe déjà dans cette entreprise.':'Création impossible.'})}
 finally{c.release()}
});

app.get('/health', async (req,res) => { try { await pool.query('SELECT 1'); res.json({status:'ok',database:'connected'}); } catch(e) { res.status(503).json({status:'error',database:'unavailable'}); } });

app.get("*", (req, res) => res.sendFile(path.join(__dirname, "public", "index.html")));

let httpServer = null;
let shuttingDown = false;

async function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`Arrêt demandé (${signal}) : fermeture des connexions en cours.`);

  try {
    if (httpServer) {
      await new Promise(resolve => httpServer.close(resolve));
      httpServer = null;
    }
  } catch (error) {
    console.error("Erreur pendant la fermeture du serveur HTTP :", error);
  }

  try {
    await pool.end();
  } catch (error) {
    console.error("Erreur pendant la fermeture du pool PostgreSQL :", error);
    process.exitCode = 1;
  }
}

async function start() {
  try {
    await initDb();
    httpServer = app.listen(PORT, () => console.log(`ISMAGLOBAL écoute sur le port ${PORT}`));
    httpServer.on("error", error => {
      console.error("Erreur du serveur HTTP :", error);
      process.exitCode = 1;
      void shutdown("http-error");
    });
  } catch (error) {
    console.error("Impossible d'initialiser PostgreSQL :", error);
    await pool.end().catch(() => {});
    process.exit(1);
  }
}

process.on("SIGTERM", () => { void shutdown("SIGTERM"); });
process.on("SIGINT", () => { void shutdown("SIGINT"); });

if (require.main === module) start();

module.exports = { app, pool, initDb };
