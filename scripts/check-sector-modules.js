const fs = require("node:fs");
const server = fs.readFileSync("server.js", "utf8");
const app = fs.readFileSync("public/app.js", "utf8");
const pharmacySchema = fs.readFileSync("migrations/028_school_pharmacy_core.sql", "utf8");
const salesSchema = fs.readFileSync("migrations/029_pharmacy_sales_fefo.sql", "utf8");
function assert(ok, message) {
  if (!ok) { console.error("Contrôle des secteurs échoué :", message); process.exitCode = 1; }
}
assert(server.includes('app.get("/api/school/overview"') && server.includes('app.get("/api/school/report-cards"'), "les API scolaires existantes doivent rester présentes");
assert(server.includes("const pharmacySector = requireSector('pharmacie')"), "les API pharmacie doivent être protégées par le secteur");
assert(server.includes("ORDER BY expiry_date ASC,id ASC FOR UPDATE"), "les délivrances doivent verrouiller et consommer les lots selon FEFO");
assert(server.includes("pharmacy_batch_movements") && server.includes("pharmacy_sale_items"), "les délivrances doivent tracer les mouvements et les lots");
assert(server.includes("Cloisonnement des API par secteur"), "les API doivent être cloisonnées selon le secteur");
assert(server.includes("school_fee_payments_company_request_uidx") || server.includes("idempotency_key"), "les paiements scolaires doivent avoir une clé anti-doublon");
assert(server.includes("FOR UPDATE") && server.includes("Ce paiement dépasse le reste à payer"), "les paiements scolaires doivent verrouiller l'inscription et contrôler le solde");
assert(server.includes("Aucun frais scolaire n’est prévu") && server.includes("idempotency_key"), "les paiements sans frais prévus et les clés réutilisées doivent être refusés");
assert(server.includes("Cette classe a atteint sa capacité maximale") && server.includes("school_year!==year"), "les inscriptions doivent respecter la capacité et l’année de la classe");
assert(app.includes('name="requestKey"') && app.includes('data.requestKey=keyField?.value'), "le formulaire scolaire doit envoyer une clé anti-doublon");

assert(pharmacySchema.includes("FOREIGN KEY(product_id, company_id) REFERENCES products(id, company_id)"), "les fiches médicaments doivent être liées aux produits de la même entreprise");
assert(salesSchema.includes("FOREIGN KEY(batch_id,company_id) REFERENCES pharmacy_batches(id,company_id)"), "les ventes doivent référencer les lots de la même entreprise");
assert(app.includes("schoolClassForm") && app.includes("schoolGradeForm") && app.includes("schoolReportCardRows"), "l'interface scolaire complète doit rester raccordée");
assert(app.includes("pharmacySaleForm") && app.includes("pharmacyBatchForm") && app.includes("pharmacyProductForm"), "les écrans pharmacie doivent être raccordés");
assert(["/api/pharmacy/suppliers","/api/pharmacy/orders","/api/pharmacy/reports","/api/pharmacy/sales","/api/pharmacy/cash"].every(route=>server.includes(route)), "les API pharmacie doivent couvrir fournisseurs, réceptions, ventes et rapports");
assert(["pharmacySuppliersMarkup","pharmacyOrdersMarkup","pharmacyReportsMarkup","pharmacyCashMarkup"].every(markup=>app.includes(markup)), "les interfaces fournisseurs, approvisionnements et rapports doivent être présentes");
if (!process.exitCode) console.log("Contrôles des secteurs scolaire et pharmacie : OK");
