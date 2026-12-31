const fs = require("node:fs");

const server = fs.readFileSync("server.js", "utf8");
const app = fs.readFileSync("public/app.js", "utf8");

function section(source, startMarker, endMarker, label) {
  const start = source.indexOf(startMarker);
  if (start < 0) throw new Error("Section introuvable : " + label);
  const end = source.indexOf(endMarker, start + startMarker.length);
  if (end < 0) throw new Error("Fin de section introuvable : " + label);
  return source.slice(start, end);
}

const helper = section(server, "async function consumeStockLots", 'app.post("/api/invoices"', "consommation des lots");
const invoice = section(server, 'app.post("/api/invoices"', "// Corbeille multi-modules", "création des factures");
const quickSale = section(server, "app.post('/api/quick-sales'", "// Annulation des ventes", "ventes rapides");
const cancellation = section(server, "app.post('/api/sales/:type/:id/cancel'", "// Annuaire clients et fournisseurs", "annulation des ventes");
const adjustment = section(server, "app.post('/api/stock/adjustments'", "app.get('/api/stock/movements'", "ajustements de stock");
const productUpdate = section(server, 'app.put("/api/products/:id"', 'app.delete("/api/products/:id"', "modification du catalogue");
const purchaseCreate = section(server, "app.post('/api/purchases'", "app.get('/api/purchases'", "création des achats");
const purchaseReceipt = section(server, "app.post('/api/purchases/:id/receipts'", "app.post('/api/supplier-payments'", "réception des achats");

const checks = [
  ["les réceptions d’achat refusent une clé réutilisée avec un contenu différent", server.includes("_requestFingerprint") && server.includes("saved._requestFingerprint!==requestFingerprint") && server.includes("clé de réception a déjà servi à enregistrer un contenu différent")],
  ["les réceptions répétées identiques renvoient le résultat sans réappliquer le stock", server.includes("return res.json(publicResult)") && server.includes("JSON.stringify({...result,_requestFingerprint:requestFingerprint})")],
  ["les lots sont isolés par entreprise, produit et variante", (helper.match(/variant_id IS NOT DISTINCT FROM \$3/g) || []).length >= 2 && helper.includes("[companyIdValue, productId, variantId]")],
  ["les factures consomment les lots du bon compartiment de stock", invoice.includes("const stockBuckets = new Map()") && invoice.includes("variantStockTotals") && invoice.includes("poolStock") && invoice.includes("bucket.variantId")],
  ["les ventes rapides consomment les lots du bon compartiment de stock", quickSale.includes("const stockBuckets=new Map()") && quickSale.includes("variantStockTotals") && quickSale.includes("poolStock") && quickSale.includes("bucket.variantId")],
  ["les ventes rapides valident les unités après conversion en stock de base", quickSale.includes("standardTotal=(quantitiesByProductStandard.get(id)||0)+stockQty")],
  ["les coûts d'achat suivent le produit et sa variante", invoice.includes("actualUnitCostByBucket") && quickSale.includes("actualUnitCostByBucket")],
  ["une annulation restaure les lots utilisés", cancellation.includes("UPDATE stock_lots sl SET quantity_remaining=sl.quantity_remaining+slc.quantity") && cancellation.includes("slc.sale_type=$2 AND slc.sale_id=$3")],
  ["les achats conservent la variante choisie jusqu’à la réception", server.includes("variantId:it.variantId?Number(it.variantId):null") && server.includes("purchase_items(purchase_id,company_id,product_id,variant_id") && server.includes("line.variant_id") && app.includes("purchase-variant")],
  ["enregistrer un achat ne modifie pas le stock avant réception", !purchaseCreate.includes("UPDATE products SET stock") && !purchaseCreate.includes("INSERT INTO stock_lots")],
  ["la réception augmente le stock une seule fois dans une transaction", purchaseReceipt.includes("BEGIN") && purchaseReceipt.includes("COMMIT") && purchaseReceipt.includes("UPDATE products SET stock=stock+$1") && purchaseReceipt.includes("UPDATE product_variants SET stock=stock+$1") && purchaseReceipt.includes("INSERT INTO stock_lots")],
  ["la réception d’achat augmente le stock de la variante et du produit", server.includes("UPDATE product_variants SET stock=stock+$1,purchase_price=$2,updated_at=NOW()") && server.includes("UPDATE products SET stock=stock+$1,purchase_price=$2 WHERE id=$3 AND company_id=$4")],
  ["les réceptions d’achat conservent la variante dans les lots", server.includes("stock_lots(company_id,product_id,variant_id,purchase_id") && server.includes("SELECT pi.id,pi.product_id,pi.variant_id")],
  ["le formulaire d’achat permet de choisir la variante", app.includes("purchase-variant") && app.includes("variantId:r.querySelector('.purchase-variant').value||null")],
  ["une annulation ajoute un mouvement entrant traçable", cancellation.includes("VALUES($1,$2,'return',$3,$4,$5)") && cancellation.includes("'Annulation '+saleLabel")],
  ["la restauration et son journal sont dans la transaction d'annulation", cancellation.includes("BEGIN") && cancellation.includes("COMMIT") && cancellation.indexOf("movement_type,quantity,note,created_by") < cancellation.indexOf("COMMIT")],
  ["les ajustements conservent un mouvement de stock", adjustment.includes("movement_type,quantity,note,created_by") && adjustment.includes("'adjustment'")],
  ["le catalogue ne modifie pas directement les quantités", !/\bSET\s+stock\s*=/.test(productUpdate)],
  ["l'interface reconnaît les retours et annulations", app.includes("return:'Retour / annulation'") && app.includes("opening_balance:'Stock initial'")]
];

const failed = checks.filter(([, ok]) => !ok);
for (const [label, ok] of checks) console.log((ok ? "OK  " : "NON ") + label);
if (failed.length) {
  console.error("Contrôles stock échoués : " + failed.map(([label]) => label).join("; "));
  process.exit(1);
}
console.log("Contrôle statique de cohérence du stock : OK");
