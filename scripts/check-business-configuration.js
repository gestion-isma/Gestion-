"use strict";
const fs = require("node:fs");
const server = fs.readFileSync("server.js", "utf8");
const app = fs.readFileSync("public/app.js", "utf8");
const fields = fs.readFileSync("public/product-sector.js", "utf8");
const html = fs.readFileSync("public/index.html", "utf8");
const migration = fs.readFileSync("migrations/1006_product_variants.sql", "utf8");
const variantStockMigration = fs.readFileSync("migrations/999_zzzzzzzzzzzz_product_variant_stock_lots.sql", "utf8");
const checks = [
  ["activités reconnues côté serveur", server.includes("const BUSINESS_ACTIVITIES = new Set(")],
  ["modules métier ajoutés selon les activités", server.includes("const ACTIVITY_MODULES = {") && server.includes("equipment_rental:") && server.includes("construction_projects:")],
  ["modules sectoriels et activités fusionnés sans doublons", server.includes("activities.flatMap(activity => ACTIVITY_MODULES[activity]")],
  ["champs produits spécialisés selon les activités", fields.includes("const activityFields={")],
  ["champs activité transmis à l’éditeur produit", app.includes("currentUser?.businessConfig?.activities||[]")],
  ["profil métier recharge les activités enregistrées", app.includes("profile.businessConfig?.activities")],
  ["sélecteur d’activités présent à l’inscription et dans Mes espaces", (html.match(/name="businessActivities"/g)||[]).length === 2],
  ["table des variantes", migration.includes("CREATE TABLE IF NOT EXISTS product_variants")],
  ["variantes liées aux factures et ventes rapides", migration.includes("invoice_items ADD COLUMN IF NOT EXISTS variant_id") && migration.includes("quick_sale_items ADD COLUMN IF NOT EXISTS variant_id")],
  ["migration complémentaire pour les lots de variantes", variantStockMigration.includes("stock_lots ADD COLUMN IF NOT EXISTS variant_id")],
  ["variantes chargées avec les produits", server.includes("AS variants")],
  ["API variantes limitée à l’entreprise et au produit", server.includes("WHERE id=$1 AND company_id=$2 AND product_id=$3")],
  ["réception incrémente le stock de la variante", server.includes("UPDATE product_variants SET stock=stock+$1")],
  ["factures et ventes rapides utilisent les variantes et leurs quantités converties", server.includes("line.variant?.id||null") && server.includes("x.variant?.id||null") && server.includes("line.stockQty,line.variant.id") && server.includes("stockQty=qty*unit.factor")],
  ["annulation restaure le stock des variantes", server.includes("g.items.filter(x=>x.variant_id)")],
  ["catalogue gère les variantes", html.includes("productVariantsEditor") && app.includes("collectProductVariants")],
  ["facturation sélectionne les variantes", app.includes('variantSelect.className="line-variant"') && app.includes('variantId:Number(r.querySelector(".line-variant")')],
  ["vente rapide sélectionne les variantes", html.includes('id="quickVariant"') && app.includes("variantId:variant?.id")],
  ["réception de stock sélectionne les variantes", html.includes('name="variantId"') && app.includes("elements.variantId")],
  ["inventaire permet les ajustements par variante", app.includes("adjustVariant") && server.includes("variantStock:variant?")],
  ["stock général existant reste vendable à côté des variantes", server.includes("quantitiesByProductStandard") && app.includes("productGeneralStock(p)")]
];
let failed = false;
for (const [label, ok] of checks) {
  console.log((ok ? "OK — " : "ÉCHEC — ") + label);
  if (!ok) failed = true;
}
if (failed) process.exit(1);
console.log("Configuration multi-activités et variantes : contrôles statiques validés.");
