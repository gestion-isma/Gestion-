const fs = require("node:fs");
const html = fs.readFileSync("public/index.html", "utf8");

const required = [
  "50 000 GNF",
  "280 000 GNF",
  "500 000 GNF",
  "21 jours d’essai gratuit"
];
const forbidden = [
  "Starter",
  /(^|[^0-9])80 000 GNF([^0-9]|$)/,
  "110 000 GNF",
  "460 000 GNF",
  "600 000 GNF",
  "7 jours d’essai gratuit"
];

const missing = required.filter(value => !html.includes(value));
const stale = forbidden.filter(value => value instanceof RegExp ? value.test(html) : html.includes(value));

if (missing.length || stale.length) {
  if (missing.length) console.error("Éléments tarifaires manquants :", missing.join(", "));
  if (stale.length) console.error("Anciennes informations encore présentes :", stale.map(String).join(", "));
  process.exit(1);
}

console.log("Cohérence de l’offre publique ISMAGLOBAL : OK");
