"use strict";
const fs = require("node:fs");
const server = fs.readFileSync("server.js", "utf8");
const app = fs.readFileSync("public/app.js", "utf8");
const catalog = fs.readFileSync("public/products-catalog.js", "utf8");
const html = fs.readFileSync("public/index.html", "utf8");
const css = fs.readFileSync("public/style.css", "utf8");
const sw = fs.readFileSync("public/sw.js", "utf8");
const migration = fs.readFileSync("migrations/999_zzzzzzzzzzzzzzzzzzzz_product_images.sql", "utf8");
const checks = [
  ["table de photos durable liée aux entreprises et produits", migration.includes("CREATE TABLE IF NOT EXISTS product_images") && migration.includes("image_data BYTEA") && migration.includes("REFERENCES products(id) ON DELETE CASCADE")],
  ["une seule photo principale par produit", migration.includes("idx_product_images_one_primary")],
  ["photos limitées au bon espace entreprise", server.includes("WHERE id=$1 AND company_id=$2 AND product_id=$3") && server.includes("WHERE company_id=$1 AND product_id=$2")],
  ["formats d’image validés et taille maximale contrôlée", server.includes("image\\/(?:webp|jpeg|png)") && server.includes("500*1024")],
  ["maximum de cinq photos par produit", server.includes("count+prepared.length>5") && app.includes("5 photos")],
  ["API d’ajout, lecture, suppression et photo principale", server.includes('app.post("/api/products/:id/images"') && server.includes('app.get("/api/products/:id/images"') && server.includes('app.delete("/api/products/:id/images/:imageId"') && server.includes('app.put("/api/products/:id/images/:imageId/primary"')],
  ["photos visibles dans le catalogue", server.includes("AS primary_image_id") && catalog.includes("catalog-product-image")],
  ["sélection multiple et aperçu optimisé", html.includes('id="productImageFiles"') && html.includes('id="productImagePreviews"') && app.includes("compressImageFile(file,1200,450*1024)")],
  ["photos ajoutées après enregistrement du produit", app.includes("selectedProductImages})") && app.includes('"/images",{method:"POST"')],
  ["un échec photo conserve le formulaire et les images pour une nouvelle tentative", app.includes("form.elements.id.value=saved.id") && app.includes("Vos photos restent dans le formulaire") && app.includes("selectedProductImages=[];")],
  ["le catalogue affiche les photos des variantes enregistrées", catalog.includes("catalog-variant-chip") && catalog.includes("/variants/") && catalog.includes("v.image_id")],
  ["styles adaptés aux téléphones et cache PWA renouvelé", css.includes(".product-image-previews") && sw.includes('const CACHE_PREFIX = "ismaglobal-shell-"') && /const CACHE_NAME = CACHE_PREFIX \+ "v\d+"/.test(sw)]
];
const failed = checks.filter(([,ok]) => !ok);
for (const [label,ok] of checks) console.log((ok ? "OK " : "ÉCHEC ") + label);
if (failed.length) process.exit(1);
