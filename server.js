const express = require("express");
const session = require("express-session");
const connectPgSimple = require("connect-pg-simple");
const helmet = require("helmet");
const bcrypt = require("bcryptjs");
const { Pool } = require("pg");
const { randomBytes } = require("crypto");
const path = require("path");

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
app.use(express.json({ limit: "1mb" }));
app.use(session({
  store: new PgSession({ pool, tableName: "user_sessions", createTableIfMissing: false }),
  name: "gestora.sid",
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

app.use(express.static(path.join(__dirname, "public")));

async function initDb() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS companies (
      id SERIAL PRIMARY KEY,
      name TEXT NOT NULL,
      owner_name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      phone TEXT,
      address TEXT,
      status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','suspended','disabled')),
      plan TEXT NOT NULL DEFAULT 'free',
      created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS users (
      id SERIAL PRIMARY KEY,
      company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
      full_name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'Administrateur',
      is_platform_admin BOOLEAN NOT NULL DEFAULT FALSE,
      active BOOLEAN NOT NULL DEFAULT TRUE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS products (
      id SERIAL PRIMARY KEY,
      company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      sku TEXT,
      purchase_price DOUBLE PRECISION NOT NULL DEFAULT 0,
      suggested_price DOUBLE PRECISION NOT NULL DEFAULT 0,
      stock DOUBLE PRECISION NOT NULL DEFAULT 0,
      created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS invoices (
      id SERIAL PRIMARY KEY,
      company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
      invoice_no TEXT NOT NULL,
      customer_name TEXT,
      subtotal DOUBLE PRECISION NOT NULL,
      discount DOUBLE PRECISION NOT NULL DEFAULT 0,
      total DOUBLE PRECISION NOT NULL,
      paid DOUBLE PRECISION NOT NULL DEFAULT 0,
      payment_method TEXT NOT NULL DEFAULT 'Espèces',
      created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(company_id, invoice_no)
    );

    CREATE TABLE IF NOT EXISTS invoice_items (
      id SERIAL PRIMARY KEY,
      invoice_id INTEGER NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
      product_id INTEGER NOT NULL REFERENCES products(id),
      product_name TEXT NOT NULL,
      quantity DOUBLE PRECISION NOT NULL,
      unit_price DOUBLE PRECISION NOT NULL,
      purchase_price DOUBLE PRECISION NOT NULL,
      line_total DOUBLE PRECISION NOT NULL
    );

    CREATE TABLE IF NOT EXISTS user_sessions (
      sid VARCHAR NOT NULL PRIMARY KEY,
      sess JSON NOT NULL,
      expire TIMESTAMP(6) NOT NULL
    );
    CREATE INDEX IF NOT EXISTS user_sessions_expire_idx ON user_sessions(expire);
    CREATE INDEX IF NOT EXISTS products_company_idx ON products(company_id);
    CREATE INDEX IF NOT EXISTS invoices_company_created_idx ON invoices(company_id, created_at DESC);
    ALTER TABLE companies ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'active';
    ALTER TABLE companies ADD COLUMN IF NOT EXISTS plan TEXT NOT NULL DEFAULT 'free';
    ALTER TABLE users ADD COLUMN IF NOT EXISTS is_platform_admin BOOLEAN NOT NULL DEFAULT FALSE;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS active BOOLEAN NOT NULL DEFAULT TRUE;
    CREATE TABLE IF NOT EXISTS audit_logs (
      id BIGSERIAL PRIMARY KEY, company_id INTEGER REFERENCES companies(id) ON DELETE CASCADE,
      user_id INTEGER REFERENCES users(id) ON DELETE SET NULL, action TEXT NOT NULL,
      details JSONB NOT NULL DEFAULT '{}'::jsonb, created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS customers (
      id BIGSERIAL PRIMARY KEY, company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
      name TEXT NOT NULL, phone TEXT, email TEXT, address TEXT, created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS suppliers (
      id BIGSERIAL PRIMARY KEY, company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
      name TEXT NOT NULL, phone TEXT, email TEXT, address TEXT, created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS expenses (
      id BIGSERIAL PRIMARY KEY, company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
      label TEXT NOT NULL, amount NUMERIC(14,2) NOT NULL CHECK(amount >= 0), category TEXT,
      note TEXT, created_by INTEGER REFERENCES users(id) ON DELETE SET NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS stock_movements (
      id BIGSERIAL PRIMARY KEY, company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
      product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE, movement_type TEXT NOT NULL,
      quantity NUMERIC(14,3) NOT NULL, note TEXT, created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS customers_company_idx ON customers(company_id);
    CREATE INDEX IF NOT EXISTS suppliers_company_idx ON suppliers(company_id);
    CREATE INDEX IF NOT EXISTS expenses_company_created_idx ON expenses(company_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS audit_company_created_idx ON audit_logs(company_id, created_at DESC);
  `);
  await bootstrapPlatformAdmin();
}

async function bootstrapPlatformAdmin() {
  const email = String(process.env.GESTORA_ADMIN_EMAIL || '').trim().toLowerCase();
  const password = process.env.GESTORA_ADMIN_PASSWORD || '';
  const name = process.env.GESTORA_ADMIN_NAME || 'Administrateur GESTORA';
  if (!email && !password) return;
  if (!email || password.length < 12) throw new Error('GESTORA_ADMIN_EMAIL et GESTORA_ADMIN_PASSWORD (12 caractères minimum) doivent être définis ensemble.');
  const exists = await pool.query('SELECT id FROM users WHERE LOWER(email) = $1', [email]);
  if (exists.rowCount) {
    await pool.query('UPDATE users SET is_platform_admin = TRUE, active = TRUE WHERE id = $1', [exists.rows[0].id]);
    return;
  }
  const hash = await bcrypt.hash(password, 12);
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const c = await client.query(`INSERT INTO companies(name, owner_name, email, status, plan) VALUES($1,$2,$3,'active','platform') RETURNING id`, ['GESTORA Administration', name, 'platform-admin@gestora.internal']);
    await client.query(`INSERT INTO users(company_id, full_name, email, password_hash, role, is_platform_admin) VALUES($1,$2,$3,$4,'Administrateur central',TRUE)`, [c.rows[0].id, name, email, hash]);
    await client.query('COMMIT');
  } catch (e) { await client.query('ROLLBACK'); throw e; } finally { client.release(); }
}

const safeUser = (u) => ({
  id: u.id,
  companyId: u.company_id,
  companyName: u.company_name,
  name: u.full_name,
  email: u.email,
  role: u.role,
  isPlatformAdmin: Boolean(u.is_platform_admin)
});
const requireAuth = async (req, res, next) => {
  if (!req.session.user) return res.status(401).json({ error: "Veuillez vous connecter." });
  try {
    const r = await pool.query('SELECT status FROM companies WHERE id = $1', [req.session.user.companyId]);
    if (!r.rowCount || r.rows[0].status !== 'active') {
      req.session.destroy(() => {});
      return res.status(403).json({ error: "Cet espace entreprise est suspendu ou désactivé. Contactez l'administration GESTORA." });
    }
    next();
  } catch (error) {
    console.error('Vérification de l’espace :', error);
    res.status(503).json({ error: "Impossible de vérifier votre espace pour le moment." });
  }
};
const companyId = (req) => req.session.user.companyId;
const cleanNumber = (value) => {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
};
const publicUserQuery = `
  SELECT u.*, c.name AS company_name, c.status AS status
  FROM users u JOIN companies c ON c.id = u.company_id
`;

app.post("/api/register", async (req, res) => {
  const { company, name, email, phone, address, password } = req.body || {};
  if (![company, name, email, password].every(v => typeof v === "string" && v.trim())) {
    return res.status(400).json({ error: "Entreprise, nom, e-mail et mot de passe sont obligatoires." });
  }
  if (password.length < 8) return res.status(400).json({ error: "Le mot de passe doit contenir au moins 8 caractères." });

  const cleanEmail = email.trim().toLowerCase();
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const companyResult = await client.query(
      `INSERT INTO companies (name, owner_name, email, phone, address)
       VALUES ($1, $2, $3, $4, $5) RETURNING id`,
      [company.trim(), name.trim(), cleanEmail, phone || "", address || ""]
    );
    const hash = await bcrypt.hash(password, 12);
    const userResult = await client.query(
      `INSERT INTO users (company_id, full_name, email, password_hash, role)
       VALUES ($1, $2, $3, $4, 'Administrateur') RETURNING id`,
      [companyResult.rows[0].id, name.trim(), cleanEmail, hash]
    );
    const userResultFull = await client.query(publicUserQuery + " WHERE u.id = $1", [userResult.rows[0].id]);
    await client.query("COMMIT");

    req.session.regenerate((sessionError) => {
      if (sessionError) return res.status(500).json({ error: "Impossible d'ouvrir la session." });
      req.session.user = safeUser(userResultFull.rows[0]);
      req.session.save((saveError) => {
        if (saveError) return res.status(500).json({ error: "Impossible d'enregistrer la session." });
        res.json({ user: req.session.user });
      });
    });
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    if (error.code === "23505") return res.status(409).json({ error: "Cette adresse e-mail est déjà utilisée." });
    console.error("Erreur inscription :", error);
    res.status(500).json({ error: "Impossible de créer le compte." });
  } finally {
    client.release();
  }
});

app.post("/api/login", async (req, res) => {
  try {
    const { email, password } = req.body || {};
    const result = await pool.query(publicUserQuery + " WHERE LOWER(u.email) = $1", [String(email || "").trim().toLowerCase()]);
    const user = result.rows[0];
    if (!user || !user.active || (user.status && user.status !== 'active') || !(await bcrypt.compare(String(password || ""), user.password_hash))) {
      return res.status(401).json({ error: "E-mail ou mot de passe incorrect." });
    }
    req.session.regenerate((error) => {
      if (error) return res.status(500).json({ error: "Impossible d'ouvrir la session." });
      req.session.user = safeUser(user);
      req.session.save((saveError) => {
        if (saveError) return res.status(500).json({ error: "Impossible d'enregistrer la session." });
        res.json({ user: req.session.user });
      });
    });
  } catch (error) {
    console.error("Erreur connexion :", error);
    res.status(500).json({ error: "Erreur lors de la connexion." });
  }
});

app.post("/api/logout", (req, res) => {
  req.session.destroy((error) => {
    if (error) return res.status(500).json({ error: "Impossible de fermer la session." });
    res.clearCookie("gestora.sid");
    res.json({ ok: true });
  });
});

app.get("/api/me", (req, res) => res.json({ user: req.session.user || null }));

app.get("/api/dashboard", requireAuth, async (req, res) => {
  try {
    const cid = companyId(req);
    const [productsResult, salesResult, lowStockResult] = await Promise.all([
      pool.query(`SELECT COUNT(*)::int AS count, COALESCE(SUM(stock), 0)::float8 AS units FROM products WHERE company_id = $1`, [cid]),
      pool.query(`SELECT COUNT(*)::int AS count, COALESCE(SUM(total), 0)::float8 AS revenue,
                         COALESCE(SUM(paid), 0)::float8 AS paid
                  FROM invoices WHERE company_id = $1
                  AND (created_at AT TIME ZONE 'Africa/Conakry')::date = (NOW() AT TIME ZONE 'Africa/Conakry')::date`, [cid]),
      pool.query("SELECT COUNT(*)::int AS count FROM products WHERE company_id = $1 AND stock <= 5", [cid])
    ]);
    res.json({ products: productsResult.rows[0], sales: salesResult.rows[0], lowStock: lowStockResult.rows[0].count });
  } catch (error) {
    console.error("Erreur tableau de bord :", error);
    res.status(500).json({ error: "Impossible de charger le tableau de bord." });
  }
});

app.get("/api/products", requireAuth, async (req, res) => {
  try {
    const result = await pool.query("SELECT * FROM products WHERE company_id = $1 ORDER BY name", [companyId(req)]);
    res.json(result.rows);
  } catch (error) {
    console.error("Erreur liste produits :", error);
    res.status(500).json({ error: "Impossible de charger les produits." });
  }
});

app.post("/api/products", requireAuth, async (req, res) => {
  const { name, sku, purchasePrice, suggestedPrice, stock } = req.body || {};
  if (!String(name || "").trim()) return res.status(400).json({ error: "Le nom du produit est obligatoire." });
  try {
    const result = await pool.query(
      `INSERT INTO products (company_id, name, sku, purchase_price, suggested_price, stock)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
      [companyId(req), String(name).trim(), sku || "", Math.max(0, cleanNumber(purchasePrice)),
        Math.max(0, cleanNumber(suggestedPrice)), Math.max(0, cleanNumber(stock))]
    );
    res.json(result.rows[0]);
  } catch (error) {
    console.error("Erreur ajout produit :", error);
    res.status(500).json({ error: "Impossible d'enregistrer le produit." });
  }
});

app.put("/api/products/:id", requireAuth, async (req, res) => {
  const { name, sku, purchasePrice, suggestedPrice, stock } = req.body || {};
  if (!String(name || "").trim()) return res.status(400).json({ error: "Le nom du produit est obligatoire." });
  try {
    const result = await pool.query(
      `UPDATE products SET name = $1, sku = $2, purchase_price = $3, suggested_price = $4, stock = $5
       WHERE id = $6 AND company_id = $7 RETURNING id`,
      [String(name).trim(), sku || "", Math.max(0, cleanNumber(purchasePrice)),
        Math.max(0, cleanNumber(suggestedPrice)), Math.max(0, cleanNumber(stock)), Number(req.params.id), companyId(req)]
    );
    if (!result.rowCount) return res.status(404).json({ error: "Produit introuvable." });
    res.json({ ok: true });
  } catch (error) {
    console.error("Erreur modification produit :", error);
    res.status(500).json({ error: "Impossible de modifier le produit." });
  }
});

app.delete("/api/products/:id", requireAuth, async (req, res) => {
  try {
    const result = await pool.query("DELETE FROM products WHERE id = $1 AND company_id = $2 RETURNING id", [Number(req.params.id), companyId(req)]);
    if (!result.rowCount) return res.status(404).json({ error: "Produit introuvable." });
    res.json({ ok: true });
  } catch (error) {
    if (error.code === "23503") return res.status(409).json({ error: "Ce produit figure déjà dans une facture et ne peut pas être supprimé." });
    console.error("Erreur suppression produit :", error);
    res.status(500).json({ error: "Impossible de supprimer le produit." });
  }
});

app.get("/api/invoices", requireAuth, async (req, res) => {
  try {
    const result = await pool.query("SELECT * FROM invoices WHERE company_id = $1 ORDER BY id DESC LIMIT 100", [companyId(req)]);
    res.json(result.rows);
  } catch (error) {
    console.error("Erreur liste factures :", error);
    res.status(500).json({ error: "Impossible de charger les factures." });
  }
});

app.post("/api/invoices", requireAuth, async (req, res) => {
  const { customerName, discount = 0, paid = 0, paymentMethod = "Espèces", items } = req.body || {};
  if (!Array.isArray(items) || !items.length) return res.status(400).json({ error: "Ajoutez au moins un produit à la facture." });
  const cid = companyId(req);
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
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
      if (!product) throw new Error("Un produit sélectionné est introuvable.");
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
    const invoiceNo = `GES-${Date.now()}-${randomBytes(3).toString("hex").toUpperCase()}`;
    const invoiceResult = await client.query(
      `INSERT INTO invoices (company_id, invoice_no, customer_name, subtotal, discount, total, paid, payment_method, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id`,
      [cid, invoiceNo, customerName || "Client comptoir", subtotal, reduction, total, received, paymentMethod, req.session.user.id]
    );
    const invoiceId = invoiceResult.rows[0].id;

    for (const line of prepared) {
      await client.query(
        `INSERT INTO invoice_items (invoice_id, product_id, product_name, quantity, unit_price, purchase_price, line_total)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [invoiceId, line.product.id, line.product.name, line.qty, line.price, line.product.purchase_price, line.lineTotal]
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

app.get("/api/invoices/:id", requireAuth, async (req, res) => {
  try {
    const result = await pool.query("SELECT * FROM invoices WHERE id = $1 AND company_id = $2", [Number(req.params.id), companyId(req)]);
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


const requirePlatformAdmin = (req, res, next) => {
  if (!req.session.user) return res.status(401).json({ error: "Veuillez vous connecter." });
  if (!req.session.user.isPlatformAdmin) return res.status(403).json({ error: "Accès réservé à l'administration centrale GESTORA." });
  next();
};
const requireCompanyAdmin = (req, res, next) => {
  if (!req.session.user) return res.status(401).json({ error: "Veuillez vous connecter." });
  if (!req.session.user.isPlatformAdmin && !['Administrateur','Gérant'].includes(req.session.user.role)) return res.status(403).json({ error: "Permission insuffisante." });
  next();
};
async function audit(req, action, details = {}) {
  await pool.query('INSERT INTO audit_logs(company_id,user_id,action,details) VALUES($1,$2,$3,$4)',
    [req.session.user.companyId, req.session.user.id, action, JSON.stringify(details)]);
}

// Administration centrale : liste, activation, suspension et désactivation des espaces.
app.get('/api/platform/companies', requirePlatformAdmin, async (req,res) => {
  const r = await pool.query(`SELECT c.id,c.name,c.owner_name,c.email,c.phone,c.status,c.plan,c.created_at,
    COUNT(u.id)::int AS users_count FROM companies c LEFT JOIN users u ON u.company_id=c.id AND u.is_platform_admin=FALSE
    WHERE c.plan <> 'platform' GROUP BY c.id ORDER BY c.created_at DESC`);
  res.json(r.rows);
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
    COUNT(*) FILTER(WHERE status='suspended')::int AS suspended, COUNT(*) FILTER(WHERE status='disabled')::int AS disabled
    FROM companies WHERE plan <> 'platform'`);
  res.json(r.rows[0]);
});

// Annuaire clients et fournisseurs, isolé par entreprise.
for (const [kind, table] of [['customers','customers'],['suppliers','suppliers']]) {
  app.get(`/api/${kind}`, requireAuth, async (req,res) => {
    const r = await pool.query(`SELECT * FROM ${table} WHERE company_id=$1 ORDER BY name`,[companyId(req)]); res.json(r.rows);
  });
  app.post(`/api/${kind}`, requireCompanyAdmin, async (req,res) => {
    const {name,phone,email,address}=req.body||{};
    if (!String(name||'').trim()) return res.status(400).json({error:'Le nom est obligatoire.'});
    const r=await pool.query(`INSERT INTO ${table}(company_id,name,phone,email,address) VALUES($1,$2,$3,$4,$5) RETURNING *`,[companyId(req),String(name).trim(),phone||'',email||'',address||'']);
    await audit(req,`${kind}.create`,{id:r.rows[0].id}); res.status(201).json(r.rows[0]);
  });
}
app.get('/api/expenses', requireAuth, async (req,res) => {
  const r=await pool.query('SELECT * FROM expenses WHERE company_id=$1 ORDER BY created_at DESC LIMIT 500',[companyId(req)]); res.json(r.rows);
});
app.post('/api/expenses', requireCompanyAdmin, async (req,res) => {
  const {label,amount,category,note}=req.body||{}; const n=Number(amount);
  if (!String(label||'').trim() || !Number.isFinite(n) || n<=0) return res.status(400).json({error:'Libellé et montant positif obligatoires.'});
  const r=await pool.query('INSERT INTO expenses(company_id,label,amount,category,note,created_by) VALUES($1,$2,$3,$4,$5,$6) RETURNING *',[companyId(req),String(label).trim(),n,category||'Autre',note||'',req.session.user.id]);
  await audit(req,'expense.create',{id:r.rows[0].id,amount:n}); res.status(201).json(r.rows[0]);
});
app.get('/api/audit', requireCompanyAdmin, async (req,res) => {
  const r=await pool.query('SELECT id,action,details,created_at FROM audit_logs WHERE company_id=$1 ORDER BY created_at DESC LIMIT 200',[companyId(req)]); res.json(r.rows);
});

app.get("*", (req, res) => res.sendFile(path.join(__dirname, "public", "index.html")));

async function start() {
  try {
    await initDb();
    app.listen(PORT, () => console.log(`GESTORA écoute sur le port ${PORT}`));
  } catch (error) {
    console.error("Impossible d'initialiser PostgreSQL :", error);
    process.exit(1);
  }
}

process.on("SIGTERM", async () => {
  await pool.end();
  process.exit(0);
});

start();
