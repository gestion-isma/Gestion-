"use strict";
const fs = require("node:fs");
const server = fs.readFileSync("server.js", "utf8");
const app = fs.readFileSync("public/app.js", "utf8");
const fields = fs.readFileSync("public/product-sector.js", "utf8");
const html = fs.readFileSync("public/index.html", "utf8");
const checks = [
  ["activités reconnues côté serveur", /const BUSINESS_ACTIVITIES = new Set\(/.test(server)],
  ["modules métier ajoutés selon les activités", /const ACTIVITY_MODULES = \{[\s\S]*?online_sales:[\s\S]*?equipment_rental:[\s\S]*?construction_projects:/.test(server)],
  ["modules sectoriels et activités fusionnés sans doublons", /new Set\(\[\.\.\.\(BUSINESS_SECTORS\[type\][\s\S]*?activities\.flatMap/.test(server)],
  ["champs produits spécialisés selon les activités", /const activityFields=\{/.test(fields)],
  ["champs activité transmis à l’éditeur produit", /currentUser\?\.businessConfig\?\.activities\|\|\[\]/.test(app)],
  ["profil métier recharge les activités enregistrées", /profile\.businessConfig\?\.activities/.test(app)],
  ["sélecteur d’activités présent à l’inscription et dans Mes espaces", (html.match(/name="businessActivities"/g)||[]).length === 2]
];
let failed = false;
for (const [label, ok] of checks) {
  console.log((ok ? "OK — " : "ÉCHEC — ") + label);
  if (!ok) failed = true;
}
if (failed) process.exit(1);
console.log("Configuration multi-activités : contrôles statiques validés.");
