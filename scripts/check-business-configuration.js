"use strict";
const fs = require("node:fs");
const server = fs.readFileSync("server.js", "utf8");
const app = fs.readFileSync("public/app.js", "utf8");
const fields = fs.readFileSync("public/product-sector.js", "utf8");
const html = fs.readFileSync("public/index.html", "utf8");
const migration = fs.readFileSync("migrations/1006_product_variants.sql", "utf8");
const checks = [
  ["activités reconnues côté serveur", /const BUSINESS_ACTIVITIES = new Set\(/.test(server)],
  ["modules métier ajoutés selon les activités", /const ACTIVITY_MODULES = \{[\s\S]*?online_sales:[\s\S]*?equipment_rental:[\s\S]*?construction_projects:/.test(server)],
  ["modules sectoriels et activités fusionnés sans doublons", /new Set\(\[\.\.\.\(BUSINESS_SECTORS\[type\][\s\S]*?activities\.flatMap/.test(server)],
  ["champs produits spécialisés selon les activités", /const activityFields=\{/.test(fields)],
  ["champs activité transmis à l’éditeur produit", /currentUser\?\.businessConfig\?\.activities\|\|\[\]/.test(app)],
  ["profil métier recharge les activités enregistrées", /profile\.businessConfig\?\.activities/.test(app)],
  ["sélecteur d’activités présent à l’inscription et dans Mes espaces", (html.match(/name="businessActivities"/g)||[]).length === 2],
  ["table des variantes et clés d’entreprise", /CREATE TABLE IF NOT EXISTS product_variants[\\s\\S]*?UNIQUE\\(company_id, product_id, sku\\)/.test(migration)],
  ["variantes associées aux lots et aux ventes", /stock_lots ADD COLUMN IF NOT EXISTS variant_id/.test(migration) && /invoice_items ADD COLUMN IF NOT EXISTS variant_id/.test(migration) && /quick_sale_items ADD COLUMN IF NOT EXISTS variant_id/.test(migration)],
  ["variantes chargées avec les produits", /AS variants/.test(server)],
  ["API variantes limitée à l’entreprise et au produit", /WHERE id=\\$1 AND company_id=\\$2 AND product_id=\\$3/.test(server)],
  ["réception incrémente le stock de la variante", /UPDATE product_variants SET stock=stock\\+\\$1/.test(server)],
  ["factures et ventes rapides utilisent les variantes", /line\\.variant\\?\\.id/.test(server) && /x\\.variant\\?\\.id/.test(server)],
  ["annulation restaure le stock des variantes", /filter\\(x=>x\\.variant_id\\)/.test(server)],
  ["catalogue gère les variantes", /productVariantsEditor/.test(html) && /collectProductVariants/.test(app)],
  ["facturation sélectionne les variantes", /line-variant/.test(app) && /variantId:r\\.querySelector/.test(app)],
  ["vente rapide sélectionne les variantes", /quickVariant/.test(html) && /variantId:variant/.test(app)],
 ];
let failed = false;
for (const [label, ok] of checks) {
  console.log((ok ? "OK — " : "ÉCHEC — ") + label);
  if (!ok) failed = true;
}
if (failed) process.exit(1);
console.log("Configuration multi-activités : contrôles statiques validés.");
