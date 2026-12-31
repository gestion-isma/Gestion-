const fs = require("node:fs");
const server = fs.readFileSync("server.js", "utf8");
const migrate = fs.readFileSync("scripts/migrate.js", "utf8");

const checks = [
  ["le catalogue public des boutiques regroupe aussi leurs logos et couvertures", server.includes("s.public_address,s.logo_url,s.cover_url,s.delivery_available")],
  ["le catalogue public accepte les vitrines de plusieurs entreprises", server.includes("FROM company_storefronts s") && server.includes("WHERE s.public_enabled=TRUE") && server.includes("GROUP BY s.company_id")],
  ["l’ouverture de caisse verrouille l’entreprise pour empêcher deux ouvertures concurrentes", server.includes("SELECT id FROM companies WHERE id=$1 FOR UPDATE") && server.includes("const cid=companyId(req);await c.query")],
  ["le solde initial de caisse refuse les entiers non sûrs", server.includes("if(!Number.isSafeInteger(amount)||amount<0||amount>999999999999)")],
  ["les montants fournisseur refusent les entiers non sûrs et dépassant NUMERIC(14,2)", server.includes("!Number.isSafeInteger(n)||n<=0||n>999999999999||!allowed.includes(paymentMethod)")],
  ["les paiements de facture refusent les entiers non sûrs et dépassant NUMERIC(14,2)", server.includes("!Number.isSafeInteger(amount)||amount<=0||amount>999999999999")],
  ["les mouvements de caisse refusent les montants hors capacité", server.includes("!Number.isSafeInteger(n)||n<=0||n>999999999999)")],
  ["les mouvements manuels de caisse utilisent une clé idempotente", server.includes("claimFinancialOperation(client,cid,requestKey,'cash.movement',payload)") && server.includes("completeFinancialOperation(client,claim.id,result.rows[0])")],
  ["les totaux des remboursements sont bornés avant l'annulation", server.includes("!Number.isSafeInteger(cashRefund)||cashRefund<0||cashRefund>999999999999") && server.includes("!Number.isSafeInteger(externalRefund)||externalRefund<0||externalRefund>999999999999")],
  ["le formulaire des mouvements de caisse conserve sa clé lors des reprises", fs.readFileSync("public/app.js", "utf8").includes("form('cashMovementForm',d=>api('/api/cash/movements',{method:'POST',body:JSON.stringify(d)}),true)")],
  ["les dépenses refusent les entiers non sûrs et dépassant NUMERIC(14,2)", server.includes("!String(label||'').trim()||!Number.isSafeInteger(n)||n<=0||n>999999999999||!allowed.includes(paymentMethod)")],
  ["la clôture de caisse refuse les montants hors capacité", server.includes("!Number.isSafeInteger(counted)||counted<0||counted>999999999999")],
  ["le solde théorique de caisse est contrôlé avant affichage", server.includes("Math.abs(expected)>999999999999") && server.includes("Le solde théorique de cette caisse dépasse la limite financière autorisée.")],
  ["la clôture refuse un solde théorique hors capacité avant écriture", server.includes("const expected=Number(totals.rows[0].expected)") && server.includes("[counted,expected,String(req.body.note||'').slice(0,500),id,cid]")],
  ["les montants invalides ne sont plus convertis silencieusement en zéro", server.includes("!Number.isSafeInteger(n) || n < 0")],
  ["les calculs de ligne contrôlent les dépassements d'entiers sûrs", server.includes("const safeGnfProduct") && server.includes("Number.isSafeInteger(result)")],
  ["les nouveaux achats refusent les produits archivés", server.includes("SELECT * FROM products WHERE id=ANY($1::int[]) AND company_id=$2 AND deleted_at IS NULL ORDER BY id FOR UPDATE")],
  ["les additions de totaux contrôlent les dépassements", server.includes("const safeGnfSum") && server.includes("Number.isSafeInteger(result)")],
  ["les factures utilisent des multiplications et additions sécurisées", server.includes("safeGnfProduct(price, qty") && server.includes("safeGnfSum(subtotal, lineTotal")],
  ["les ventes rapides utilisent des totaux sécurisés", server.includes("safeGnfProduct(requestedPrice,qty") && server.includes("safeGnfSum(total,")],
  ["les demandes MARKET contrôlent le total par ligne", server.includes("safeGnfProduct(price,item.quantity,'Montant de la demande MARKET')")],
  ["le total par boutique MARKET est additionné sans dépassement", server.includes("safeGnfSum(sum,line.lineTotal")],
  ["les augmentations et diminutions de stock valident les entiers et les variantes", server.includes("Math.abs(delta)>2147483647") && server.includes("hasVariant&&(!Number.isSafeInteger(vid)")],
  ["les stocks ne dépassent pas la capacité entière PostgreSQL", server.includes("next>2147483647") && server.includes("nextVariantStock>2147483647")],
  ["les migrations serveur sont triées numériquement", server.includes('name==="999_zz_product_codes_start_at_002.sql"?1000.5:name==="999_zzzzzzzzzzzz_product_variant_stock_lots.sql"?1006.5:name==="999_zzzzzzzzzzzzzzzz_product_serial_tracking.sql"?1006.75') && server.includes("return order(a)-order(b)")],
  ["le script autonome utilise le même tri numérique", migrate.includes('name==="999_zz_product_codes_start_at_002.sql"?1000.5') && migrate.includes("return order(a)-order(b)")],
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
if (Number.isSafeInteger(Number.MAX_SAFE_INTEGER + 1) || Number.isSafeInteger(Number.MAX_SAFE_INTEGER * 2)) {
  console.error("Le contrôle des entiers sûrs ne détecte pas un dépassement.");
  process.exit(1);
}
console.log("Contrôles statiques financiers et migrations : OK");
