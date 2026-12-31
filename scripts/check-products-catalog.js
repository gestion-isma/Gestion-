"use strict";
const fs = require("node:fs");
const html = fs.readFileSync("public/index.html", "utf8");
const catalog = fs.readFileSync("public/products-catalog.js", "utf8");
const app = fs.readFileSync("public/app.js", "utf8");
const server = fs.readFileSync("server.js", "utf8");
const checks = [
  ["la nouvelle interface catalogue est intégrée", html.includes('id="catalogProductCount"') && html.includes('id="catalogStockUnits"') && html.includes('id="catalogLowStock"')],
  ["le nouveau module est chargé après le moteur de gestion", html.indexOf('/app.js') < html.indexOf('/products-catalog.js')],
  ["les actions de modification et de corbeille gardent leurs identifiants", html.includes('id="productsBody"') && catalog.includes('data-edit=') && catalog.includes('data-delete=')],
  ["le catalogue utilise la même API produits", catalog.includes('api("/api/products")') && server.includes('app.get("/api/products"') && server.includes('app.post("/api/products/save"')],
  ["les autres rubriques partagent le tableau produits central", catalog.includes('products = rows') && catalog.includes('sharedData: "products"') && app.includes('loadProducts().then(loadStockLots)') && app.includes('loadProducts().then(loadInvoices)') && app.includes('loadProducts().then(loadQuickSales)')],
  ["la séparation des entreprises est conservée", catalog.includes('currentProductCompanyKey()') && server.includes('WHERE p.company_id = $1 AND p.deleted_at IS NULL')],
  ["les variantes et leurs images restent liées au produit", catalog.includes('p.variants') && catalog.includes('/variants/') && server.includes('product_variant_images')],
  ["les photos principales restent reliées aux fiches", catalog.includes('/images/') && server.includes('product_images')],
  ["aucune suppression ou recréation des tables métier", !/DROP TABLE|TRUNCATE TABLE|DELETE FROM products/i.test(catalog)]
];
const failed = checks.filter(([, ok]) => !ok);
for (const [label, ok] of checks) console.log((ok ? "OK " : "ÉCHEC ") + label);
if (failed.length) process.exit(1);
console.log("Contrôles du nouveau catalogue centralisé : OK");
