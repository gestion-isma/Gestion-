const express = require("express");
const session = require("express-session");
const helmet = require("helmet");
const bcrypt = require("bcryptjs");
const Database = require("better-sqlite3");
const path = require("path");
const fs = require("fs");

const app = express();
const PORT = process.env.PORT || 3000;
const dataDir = path.join(__dirname, "data");
fs.mkdirSync(dataDir, { recursive: true });
const db = new Database(path.join(dataDir, "gestora.sqlite"));
db.pragma("journal_mode = WAL");
db.pragma("foreign_keys = ON");

db.exec(`
CREATE TABLE IF NOT EXISTS companies (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  owner_name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  phone TEXT,
  address TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  full_name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'Administrateur',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS products (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  sku TEXT,
  purchase_price REAL NOT NULL DEFAULT 0,
  suggested_price REAL NOT NULL DEFAULT 0,
  stock REAL NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS invoices (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  invoice_no TEXT NOT NULL,
  customer_name TEXT,
  subtotal REAL NOT NULL,
  discount REAL NOT NULL DEFAULT 0,
  total REAL NOT NULL,
  paid REAL NOT NULL DEFAULT 0,
  payment_method TEXT NOT NULL DEFAULT 'Espèces',
  created_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(company_id, invoice_no)
);
CREATE TABLE IF NOT EXISTS invoice_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  invoice_id INTEGER NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
  product_id INTEGER NOT NULL REFERENCES products(id),
  product_name TEXT NOT NULL,
  quantity REAL NOT NULL,
  unit_price REAL NOT NULL,
  purchase_price REAL NOT NULL,
  line_total REAL NOT NULL
);
`);

app.use(helmet({ contentSecurityPolicy: false }));
app.use(express.json({ limit: "1mb" }));
app.use(session({
  name: "gestora.sid",
  secret: process.env.SESSION_SECRET || "CHANGE-ME-before-production-use-gestora-session-secret",
  resave: false,
  saveUninitialized: false,
  cookie: { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", maxAge: 1000 * 60 * 60 * 8 }
}));
app.use(express.static(path.join(__dirname, "public")));

const safeUser = u => ({ id: u.id, companyId: u.company_id, name: u.full_name, email: u.email, role: u.role });
const requireAuth = (req, res, next) => req.session.user ? next() : res.status(401).json({ error: "Veuillez vous connecter." });
const companyId = req => req.session.user.companyId;

app.post("/api/register", (req, res) => {
  const { company, name, email, phone, address, password } = req.body || {};
  if (![company, name, email, password].every(v => typeof v === "string" && v.trim())) {
    return res.status(400).json({ error: "Entreprise, nom, e-mail et mot de passe sont obligatoires." });
  }
  if (password.length < 8) return res.status(400).json({ error: "Le mot de passe doit contenir au moins 8 caractères." });
  const cleanEmail = email.trim().toLowerCase();
  const create = db.transaction(() => {
    const c = db.prepare("INSERT INTO companies (name, owner_name, email, phone, address) VALUES (?, ?, ?, ?, ?)")
      .run(company.trim(), name.trim(), cleanEmail, phone || "", address || "");
    const hash = bcrypt.hashSync(password, 12);
    const u = db.prepare("INSERT INTO users (company_id, full_name, email, password_hash, role) VALUES (?, ?, ?, ?, 'Administrateur')")
      .run(c.lastInsertRowid, name.trim(), cleanEmail, hash);
    return db.prepare("SELECT * FROM users WHERE id = ?").get(u.lastInsertRowid);
  });
  try {
    const user = create();
    req.session.user = safeUser(user);
    res.json({ user: req.session.user });
  } catch (e) {
    if (String(e).includes("UNIQUE")) return res.status(409).json({ error: "Cette adresse e-mail est déjà utilisée." });
    res.status(500).json({ error: "Impossible de créer le compte." });
  }
});

app.post("/api/login", (req, res) => {
  const { email, password } = req.body || {};
  const user = db.prepare("SELECT * FROM users WHERE email = ?").get(String(email || "").trim().toLowerCase());
  if (!user || !bcrypt.compareSync(String(password || ""), user.password_hash)) {
    return res.status(401).json({ error: "E-mail ou mot de passe incorrect." });
  }
  req.session.user = safeUser(user);
  res.json({ user: req.session.user });
});
app.post("/api/logout", (req, res) => req.session.destroy(() => res.json({ ok: true })));
app.get("/api/me", (req, res) => res.json({ user: req.session.user || null }));

app.get("/api/dashboard", requireAuth, (req, res) => {
  const cid = companyId(req);
  const products = db.prepare("SELECT COUNT(*) AS count, COALESCE(SUM(stock),0) AS units FROM products WHERE company_id=?").get(cid);
  const sales = db.prepare("SELECT COUNT(*) AS count, COALESCE(SUM(total),0) AS revenue, COALESCE(SUM(paid),0) AS paid FROM invoices WHERE company_id=? AND date(created_at)=date('now','localtime')").get(cid);
  const lowStock = db.prepare("SELECT COUNT(*) AS count FROM products WHERE company_id=? AND stock <= 5").get(cid).count;
  res.json({ products, sales, lowStock });
});

app.get("/api/products", requireAuth, (req, res) => {
  res.json(db.prepare("SELECT * FROM products WHERE company_id=? ORDER BY name").all(companyId(req)));
});
app.post("/api/products", requireAuth, (req, res) => {
  const { name, sku, purchasePrice, suggestedPrice, stock } = req.body || {};
  if (!String(name || "").trim()) return res.status(400).json({ error: "Le nom du produit est obligatoire." });
  const result = db.prepare(`INSERT INTO products (company_id,name,sku,purchase_price,suggested_price,stock)
    VALUES (?,?,?,?,?,?)`).run(companyId(req), String(name).trim(), sku || "",
      Math.max(0, Number(purchasePrice) || 0), Math.max(0, Number(suggestedPrice) || 0), Math.max(0, Number(stock) || 0));
  res.json(db.prepare("SELECT * FROM products WHERE id=? AND company_id=?").get(result.lastInsertRowid, companyId(req)));
});
app.put("/api/products/:id", requireAuth, (req, res) => {
  const { name, sku, purchasePrice, suggestedPrice, stock } = req.body || {};
  const result = db.prepare(`UPDATE products SET name=?,sku=?,purchase_price=?,suggested_price=?,stock=?
    WHERE id=? AND company_id=?`).run(String(name || "").trim(), sku || "",
      Math.max(0, Number(purchasePrice) || 0), Math.max(0, Number(suggestedPrice) || 0),
      Math.max(0, Number(stock) || 0), Number(req.params.id), companyId(req));
  if (!result.changes) return res.status(404).json({ error: "Produit introuvable." });
  res.json({ ok: true });
});
app.delete("/api/products/:id", requireAuth, (req, res) => {
  const result = db.prepare("DELETE FROM products WHERE id=? AND company_id=?").run(Number(req.params.id), companyId(req));
  if (!result.changes) return res.status(404).json({ error: "Produit introuvable." });
  res.json({ ok: true });
});

app.get("/api/invoices", requireAuth, (req, res) => {
  res.json(db.prepare("SELECT * FROM invoices WHERE company_id=? ORDER BY id DESC LIMIT 100").all(companyId(req)));
});
app.post("/api/invoices", requireAuth, (req, res) => {
  const { customerName, discount = 0, paid = 0, paymentMethod = "Espèces", items } = req.body || {};
  if (!Array.isArray(items) || !items.length) return res.status(400).json({ error: "Ajoutez au moins un produit à la facture." });
  const cid = companyId(req);
  try {
    const result = db.transaction(() => {
      let subtotal = 0;
      const prepared = items.map(it => {
        const p = db.prepare("SELECT * FROM products WHERE id=? AND company_id=?").get(Number(it.productId), cid);
        const qty = Number(it.quantity), price = Number(it.unitPrice);
        if (!p || !Number.isFinite(qty) || qty <= 0 || !Number.isFinite(price) || price < 0) throw new Error("Vérifiez les produits, quantités et prix.");
        if (p.stock < qty) throw new Error(`Stock insuffisant pour ${p.name}. Disponible : ${p.stock}.`);
        const lineTotal = qty * price;
        subtotal += lineTotal;
        return { p, qty, price, lineTotal };
      });
      const reduction = Math.min(Math.max(0, Number(discount) || 0), subtotal);
      const total = subtotal - reduction;
      const received = Math.min(Math.max(0, Number(paid) || 0), total);
      const invoiceNo = `GES-${Date.now()}`;
      const inv = db.prepare(`INSERT INTO invoices (company_id,invoice_no,customer_name,subtotal,discount,total,paid,payment_method,created_by)
        VALUES (?,?,?,?,?,?,?,?,?)`).run(cid, invoiceNo, customerName || "Client comptoir", subtotal, reduction, total, received, paymentMethod, req.session.user.id);
      const addItem = db.prepare(`INSERT INTO invoice_items (invoice_id,product_id,product_name,quantity,unit_price,purchase_price,line_total)
        VALUES (?,?,?,?,?,?,?)`);
      const reduceStock = db.prepare("UPDATE products SET stock=stock-? WHERE id=? AND company_id=?");
      for (const x of prepared) {
        addItem.run(inv.lastInsertRowid, x.p.id, x.p.name, x.qty, x.price, x.p.purchase_price, x.lineTotal);
        reduceStock.run(x.qty, x.p.id, cid);
      }
      return { id: inv.lastInsertRowid, invoiceNo, subtotal, discount: reduction, total, paid: received, remaining: total - received };
    })();
    res.json(result);
  } catch (e) { res.status(400).json({ error: e.message || "Échec de création de la facture." }); }
});

app.get("/api/invoices/:id", requireAuth, (req, res) => {
  const inv = db.prepare("SELECT * FROM invoices WHERE id=? AND company_id=?").get(Number(req.params.id), companyId(req));
  if (!inv) return res.status(404).json({ error: "Facture introuvable." });
  inv.items = db.prepare("SELECT * FROM invoice_items WHERE invoice_id=?").all(inv.id);
  res.json(inv);
});

app.get("*", (req, res) => res.sendFile(path.join(__dirname, "public", "index.html")));
app.listen(PORT, () => console.log(`GESTORA écoute sur le port ${PORT}`));
