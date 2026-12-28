const fs = require("node:fs");
const server = fs.readFileSync("server.js", "utf8");
const migrate = fs.readFileSync("scripts/migrate.js", "utf8");

const checks = [
  ["les montants invalides ne sont plus convertis silencieusement en zéro", server.includes("!Number.isSafeInteger(n) || n < 0")],
  ["les calculs de ligne contrôlent les dépassements d'entiers sûrs", server.includes("const safeGnfProduct") && server.includes("Number.isSafeInteger(result)")],
  ["les additions de totaux contrôlent les dépassements", server.includes("const safeGnfSum") && server.includes("Number.isSafeInteger(current)")],
  ["les factures utilisent des multiplications et additions sécurisées", server.includes("safeGnfProduct(price, qty") && server.includes("safeGnfSum(subtotal, lineTotal")],
  ["les ventes rapides utilisent des totaux sécurisés", server.includes("safeGnfProduct(requestedPrice,qty") && server.includes("safeGnfSum(total,")],
  ["les demandes MARKET contrôlent le total par ligne", server.includes("safeGnfProduct(price,item.quantity,'Montant de la demande MARKET')")],
  ["les migrations sont triées par numéro numérique dans le serveur", server.includes("Number(a.match(/^") && server.includes("||a.localeCompare(b)")],
  ["le script autonome utilise le même tri numérique", migrate.includes("Number(a.match(/^") && migrate.includes("||a.localeCompare(b)")],
  ["les migrations conservent le verrou advisory", server.includes("pg_advisory_lock($1)") && migrate.includes("pg_advisory_lock($1)")],
  ["les migrations conservent une transaction par fichier", server.includes('await client.query("BEGIN")') && server.includes('await client.query("ROLLBACK")') && migrate.includes('await c.query("BEGIN")') && migrate.includes('await c.query("ROLLBACK")')],
  ["les checksums empêchent de modifier une migration déjà appliquée", server.includes("a changé après application") && migrate.includes("Checksum différent")]
];

const failed = checks.filter(([, ok]) => !ok);
for (const [label, ok] of checks) console.log((ok ? "OK  " : "NON ") + label);
if (failed.length) {
  console.error("Contrôles financiers/migrations échoués : " + failed.map(([label]) => label).join("; "));
  process.exit(1);
}
for (const [label, value] of [["addition GNF", 9007199254740991 + 1], ["multiplication GNF", 9007199254740991 * 2]]) {
  if (Number.isSafeInteger(value)) {
    console.error("Le contrôle JavaScript des entiers sûrs ne détecte pas " + label + ".");
    process.exit(1);
  }
}
console.log("Contrôles statiques financiers et migrations : OK");
