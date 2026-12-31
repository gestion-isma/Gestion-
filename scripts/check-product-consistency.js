const fs = require("node:fs");
const html = fs.readFileSync("public/index.html", "utf8");
const app = fs.readFileSync("public/app.js", "utf8");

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

const productLoadingChecks = [
  ["les réponses produits obsolètes sont ignorées", /requestVersion !== productLoadVersion/.test(fs.readFileSync("public/products-catalog.js", "utf8")) && /companyKey !== currentProductCompanyKey\(\)/.test(fs.readFileSync("public/products-catalog.js", "utf8"))],
  ["une erreur réseau conserve les produits déjà chargés", /catch \(error\)[\s\S]*?return products;/.test(fs.readFileSync("public/products-catalog.js", "utf8")) && /products = rows;/.test(fs.readFileSync("public/products-catalog.js", "utf8"))],
  ["le chargement du catalogue vérifie une réponse tableau", /if \(!Array\.isArray\(rows\)\) throw new Error/.test(fs.readFileSync("public/products-catalog.js", "utf8"))],
  ["le changement d’espace invalide les chargements précédents", app.includes("currentUser=d.user;invalidateProductLoads();products=[];renderProducts();")],
  ["le stock réutilise le catalogue déjà chargé sans écraser une réponse plus récente", !app.includes("const [productRows,lots,movements,serials]") && !app.includes("products=Array.isArray(productRows)?productRows:[]")],
  ["le catalogue expose un état de chargement accessible", html.includes('id="productsLoadStatus"') && html.includes('aria-live="polite"')],
  ["le cache PWA est renouvelé pour la protection du catalogue", fs.readFileSync("public/sw.js","utf8").includes('const CACHE_PREFIX = "ismaglobal-shell-"') && /const CACHE_NAME = CACHE_PREFIX \+ "v\d+"/.test(fs.readFileSync("public/sw.js","utf8"))]
]renderProducts();")],
  ["le stock réutilise le catalogue déjà chargé sans écraser une réponse plus récente", !app.includes("const [productRows,lots,movements,serials]") && !app.includes("products=Array.isArray(productRows)?productRows:[]")],
  ["le catalogue expose un état de chargement accessible", html.includes('id="productsLoadStatus"') && html.includes('aria-live="polite"')],
  ["le cache PWA est renouvelé pour la protection du catalogue", fs.readFileSync("public/sw.js","utf8").includes('const CACHE_PREFIX = "ismaglobal-shell-"') && /const CACHE_NAME = CACHE_PREFIX \+ "v\d+"/.test(fs.readFileSync("public/sw.js","utf8"))]
];
const failedProductLoadingChecks = productLoadingChecks.filter(([,ok])=>!ok);
if(failedProductLoadingChecks.length){
  console.error("Contrôles de stabilité du catalogue échoués :",failedProductLoadingChecks.map(([label])=>label).join(", "));
  process.exit(1);
}
const missing = required.filter(value => !html.includes(value));
const stale = forbidden.filter(value => value instanceof RegExp ? value.test(html) : html.includes(value));

if (missing.length || stale.length) {
  if (missing.length) console.error("Éléments tarifaires manquants :", missing.join(", "));
  if (stale.length) console.error("Anciennes informations encore présentes :", stale.map(String).join(", "));
  process.exit(1);
}

console.log("Cohérence de l’offre publique ISMAGLOBAL et stabilité du catalogue : OK");
