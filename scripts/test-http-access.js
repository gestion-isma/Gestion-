"use strict";

const assert = require("node:assert/strict");
const { randomBytes } = require("node:crypto");
const bcrypt = require("bcryptjs");

if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL requis.");
process.env.NODE_ENV = "test";
process.env.SESSION_SECRET = process.env.SESSION_SECRET || "http-access-test-session-secret";

const { app, pool } = require("../server");
const suffix = randomBytes(6).toString("hex");
const base = "http-test-" + suffix;
const password = "Test-password-2026!";
let httpServer;
const fixture = { companyIds: [] };

async function request(path, { cookie, method = "GET", body } = {}) {
  const response = await fetch("http://127.0.0.1:" + httpServer.address().port + path, {
    method,
    headers: { ...(cookie ? { cookie } : {}), ...(body !== undefined ? { "content-type": "application/json" } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
    redirect: "manual"
  });
  const text = await response.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch (_) {}
  return { status: response.status, data, response };
}

async function login(email) {
  const result = await request("/api/login", { method: "POST", body: { email, password } });
  assert.equal(result.status, 200, "Connexion de test attendue pour " + email + "; réponse: " + JSON.stringify(result.data));
  const setCookies = result.response.headers.getSetCookie?.() || [];
  const sessionCookie = setCookies.map(value => value.split(";")[0]).find(value => value.startsWith("ismaglobal.sid="));
  assert.ok(sessionCookie, "Cookie de session absent pour " + email);
  return sessionCookie;
}

async function createCompany(label, plan = "pro") {
  const email = base + "-" + label + "@example.test";
  const result = await pool.query(
    "INSERT INTO companies(name,owner_name,email,status,plan,subscription_status,trial_ends_at,subscription_started_at) VALUES($1,$2,$3,'active',$4,'trialing',NOW()+INTERVAL '2 days',NOW()) RETURNING id",
    [base + " " + label, label, email, plan]
  );
  fixture.companyIds.push(result.rows[0].id);
  return { id: result.rows[0].id, email };
}

async function createUser(companyId, label, role, { platform = false, type = null, active = true } = {}) {
  const email = base + "-" + label + "@example.test";
  const hash = await bcrypt.hash(password, 4);
  const result = await pool.query(
    "INSERT INTO users(company_id,full_name,email,password_hash,role,is_platform_admin,platform_admin_type,active,email_verified_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,NOW()) RETURNING id",
    [companyId, label, email, hash, role, platform, type || 'owner', active]
  );
  return { id: result.rows[0].id, email };
}

function check(label, actual, expected) {
  assert.equal(actual, expected, label + " — statut reçu " + actual + ", attendu " + expected);
  console.log("OK — " + label + " (" + actual + ")");
}

async function main() {
  const companyA = await createCompany("societe-a");
  const companyB = await createCompany("societe-b");
  const platformCompany = await createCompany("plateforme", "platform");
  const ownerA = await createUser(companyA.id, "owner-a", "Administrateur");
  const cashier = await createUser(companyA.id, "cashier", "Caissier");
  const cashierPayments = await createUser(companyA.id, "cashier-payments", "Caissier");
  const warehouse = await createUser(companyA.id, "warehouse", "Magasinier");
  const vendor = await createUser(companyA.id, "vendor", "Vendeur");
  const disabledUser = await createUser(companyA.id, "disabled", "Vendeur");
  const ownerB = await createUser(companyB.id, "owner-b", "Administrateur");
  const secondary = await createUser(platformCompany.id, "secondary-admin", "Administrateur central", { platform: true, type: "secondary" });

  await pool.query("UPDATE companies SET owner_user_id=$1 WHERE id=$2", [ownerA.id, companyA.id]);
  await pool.query("UPDATE companies SET owner_user_id=$1 WHERE id=$2", [ownerB.id, companyB.id]);
  const invoice = await pool.query(
    "INSERT INTO invoices(company_id,invoice_no,subtotal,total,paid) VALUES($1,$2,1500,1500,0) RETURNING id",
    [companyB.id, base + "-INV-1"]
  );
  const ownInvoice = await pool.query(
    "INSERT INTO invoices(company_id,invoice_no,subtotal,total,paid) VALUES($1,$2,100,100,0) RETURNING id",
    [companyA.id, base + "-INV-A"]
  );
  const productA = await pool.query("INSERT INTO products(company_id,name,stock,purchase_price,suggested_price) VALUES($1,$2,10,5,10) RETURNING id", [companyA.id, base + "-product-a"]);
  const productB = await pool.query("INSERT INTO products(company_id,name,stock,purchase_price,suggested_price) VALUES($1,$2,20,5,10) RETURNING id", [companyB.id, base + "-product-b"]);
  const supplierA = await pool.query("INSERT INTO suppliers(company_id,name) VALUES($1,$2) RETURNING id", [companyA.id, base + "-supplier-a"]);
  const supplierB = await pool.query("INSERT INTO suppliers(company_id,name) VALUES($1,$2) RETURNING id", [companyB.id, base + "-supplier-b"]);
  const purchaseB = await pool.query("INSERT INTO purchases(company_id,supplier_id,reference,total,paid) VALUES($1,$2,$3,50,0) RETURNING id", [companyB.id, supplierB.rows[0].id, base + "-PUR-B"]);

  httpServer = app.listen(0, "127.0.0.1");
  await new Promise(resolve => httpServer.once("listening", resolve));
  const ownerCookie = await login(ownerA.email);
  const cashierCookie = await login(cashier.email);
  const cashierPaymentsCookie = await login(cashierPayments.email);
  const warehouseCookie = await login(warehouse.email);
  const vendorCookie = await login(vendor.email);
  const disabledCookie = await login(disabledUser.email);
  const secondaryCookie = await login(secondary.email);

  check("un vendeur ne peut pas consulter l'équipe", (await request("/api/team", { cookie: vendorCookie })).status, 403);
  check("un caissier ne peut pas ouvrir les paramètres administrateur", (await request("/api/settings/full", { cookie: cashierCookie })).status, 403);
  check("une facture d'une autre entreprise reste invisible", (await request("/api/invoices/" + invoice.rows[0].id, { cookie: cashierCookie })).status, 404);
  check("un caissier actif accède à la caisse", (await request("/api/cash/current", { cookie: cashierCookie })).status, 200);
  await pool.query("UPDATE users SET role='Vendeur' WHERE id=$1", [cashier.id]);
  check("un changement de rôle prend effet sans reconnexion", (await request("/api/cash/current", { cookie: cashierCookie })).status, 403);
  await pool.query("UPDATE users SET active=FALSE WHERE id=$1", [disabledUser.id]);
  check("un compte désactivé perd immédiatement sa session", (await request("/api/products", { cookie: disabledCookie })).status, 403);
  check("un administrateur central secondaire ne peut pas consulter les entreprises", (await request("/api/platform/administrators", { cookie: secondaryCookie })).status, 403);

  check("un magasinier ne peut pas consulter l'achat d'une autre entreprise", (await request("/api/purchases/" + purchaseB.rows[0].id, { cookie: warehouseCookie })).status, 404);
  check("un magasinier ne peut pas enregistrer un achat avec un fournisseur étranger", (await request("/api/purchases", { cookie: warehouseCookie, method: "POST", body: { supplierId: supplierB.rows[0].id, items: [{ productId: productA.rows[0].id, quantity: 1, unitCost: 5 }] } })).status, 400);
  check("un magasinier ne peut pas enregistrer un achat avec un produit étranger", (await request("/api/purchases", { cookie: warehouseCookie, method: "POST", body: { supplierId: supplierA.rows[0].id, items: [{ productId: productB.rows[0].id, quantity: 1, unitCost: 5 }] } })).status, 400);
  check("un magasinier ne peut pas régler un fournisseur étranger", (await request("/api/supplier-payments", { cookie: warehouseCookie, method: "POST", body: { supplierId: supplierB.rows[0].id, amount: 5 } })).status, 404);
  check("un magasinier ne peut pas modifier le stock d'un produit étranger", (await request("/api/stock/adjustments", { cookie: warehouseCookie, method: "POST", body: { productId: productB.rows[0].id, quantity: 1, reason: "Test d'isolation" } })).status, 400);
  check("un caissier ne peut pas encaisser une facture étrangère", (await request("/api/invoices/" + invoice.rows[0].id + "/payments", { cookie: cashierPaymentsCookie, method: "POST", body: { amount: 1, method: "Orange Money" } })).status, 400);
  check("un caissier ne peut pas exporter les données de l'entreprise", (await request("/api/data/export", { cookie: cashierCookie, method: "POST", body: {} })).status, 403);
  check("un caissier ne peut pas lancer une restauration", (await request("/api/data/restore", { cookie: cashierCookie, method: "POST", body: {} })).status, 403);
  check("une restauration propriétaire rejette une archive d'une autre entreprise", (await request("/api/data/restore", { cookie: ownerCookie, method: "POST", body: { format: "ISMAGLOBAL-JSON-1", company_id: companyA.id, tables: { products: [{ company_id: companyB.id }] } } })).status, 400);

  const legacyRestore = await request("/api/data/restore", { cookie: ownerCookie, method: "POST", body: {
    format: "ISMAGLOBAL-JSON-1", company_id: companyA.id,
    tables: { invoice_items: [{ invoice_id: ownInvoice.rows[0].id, product_id: productA.rows[0].id, product_name: "Produit archive ancienne", quantity: 1, unit_price: 10, purchase_price: 5, line_total: 10 }] }
  }});
  check("une ancienne archive sans company_id est restaurée avec isolation", legacyRestore.status, 200);
  const restoredLegacy = await pool.query("SELECT company_id FROM invoice_items WHERE invoice_id=$1 AND product_name=$2", [ownInvoice.rows[0].id, "Produit archive ancienne"]);
  assert.equal(restoredLegacy.rowCount, 1, "La ligne ancienne doit être restaurée.");
  assert.equal(Number(restoredLegacy.rows[0].company_id), Number(companyA.id), "La société doit être ajoutée automatiquement.");

  const rollbackProductName = base + "-rollback-product";
  const rollbackRestore = await request("/api/data/restore", { cookie: ownerCookie, method: "POST", body: {
    format: "ISMAGLOBAL-JSON-1", company_id: companyA.id,
    tables: {
      products: [{ name: rollbackProductName, company_id: companyA.id, purchase_price: 5, suggested_price: 10, stock: 1 }],
      invoice_items: [{ invoice_id: ownInvoice.rows[0].id, product_id: productB.rows[0].id, product_name: "Produit étranger", quantity: 1, unit_price: 10, purchase_price: 5, line_total: 10 }]
    }
  }});
  check("une restauration invalide annule toutes ses insertions", rollbackRestore.status, 400);
  const rollbackCheck = await pool.query("SELECT 1 FROM products WHERE company_id=$1 AND name=$2", [companyA.id, rollbackProductName]);
  assert.equal(rollbackCheck.rowCount, 0, "Aucune donnée partielle ne doit rester après échec.");

  const beforeStock = await pool.query("SELECT stock FROM products WHERE id=$1 AND company_id=$2", [productA.rows[0].id, companyA.id]);
  check("l'export propriétaire fonctionne", (await request("/api/data/export", { cookie: ownerCookie, method: "POST", body: {} })).status, 200);
  const afterStock = await pool.query("SELECT stock FROM products WHERE id=$1 AND company_id=$2", [productA.rows[0].id, companyA.id]);
  assert.equal(Number(afterStock.rows[0].stock), Number(beforeStock.rows[0].stock), "Les tests d'accès ne doivent pas modifier le stock.");
  console.log("Tests HTTP d'accès : 19 scénarios réussis.");
}

main()
  .catch(error => { console.error(error); process.exitCode = 1; })
  .finally(async () => {
    if (httpServer) await new Promise(resolve => httpServer.close(resolve));
    try {
      if (fixture.companyIds.length) {
        // Les anciennes clés étrangères des lignes d'articles vers products ne sont pas toutes en cascade.
        // Nettoyer les lignes enfants avant les sociétés évite de laisser échouer le nettoyage des fixtures.
        await pool.query("DELETE FROM invoice_items WHERE company_id=ANY($1::int[])", [fixture.companyIds]);
        await pool.query("DELETE FROM purchase_items WHERE company_id=ANY($1::int[])", [fixture.companyIds]);
        await pool.query("DELETE FROM quick_sale_items WHERE company_id=ANY($1::int[])", [fixture.companyIds]);
        await pool.query("DELETE FROM companies WHERE id=ANY($1::int[])", [fixture.companyIds]);
      }
    } catch (error) { console.error("Nettoyage des sociétés de test :", error.message); process.exitCode = 1; }
    await pool.end();
  });
