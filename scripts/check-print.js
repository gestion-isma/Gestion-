const fs = require('node:fs');
const assert = require('node:assert/strict');

const source = fs.readFileSync('public/app.js', 'utf8');
const invoiceMarker = 'const lines=inv.items.map';
const invoiceStart = source.indexOf(invoiceMarker);
assert.notEqual(invoiceStart, -1, 'Le modèle d’impression de facture doit exister.');
const invoiceEnd = source.indexOf('</style>', invoiceStart);
const invoiceStyleStart = source.lastIndexOf('<style>', invoiceStart);
const invoiceStyle = source.slice(invoiceStyleStart, invoiceEnd);
assert.match(invoiceStyle, /@page\\{size:A4 portrait/);
assert.match(invoiceStyle, /thead\\{display:table-header-group\\}/);
assert.match(invoiceStyle, /tr\\{break-inside:avoid;page-break-inside:avoid\\}/);
assert.doesNotMatch(invoiceStyle, /header,table,\\.total/);

const purchaseMarker = '<title>Bon de réception';
const purchaseStart = source.indexOf(purchaseMarker);
assert.notEqual(purchaseStart, -1, 'Le modèle d’impression du bon d’achat doit exister.');
const purchaseStyleStart = source.indexOf('<style>', purchaseStart);
const purchaseStyleEnd = source.indexOf('</style>', purchaseStyleStart);
const purchaseStyle = source.slice(purchaseStyleStart, purchaseStyleEnd);
assert.match(purchaseStyle, /@page\\{size:A4 portrait;margin:14mm\\}/);
assert.match(purchaseStyle, /thead\\{display:table-header-group\\}/);
assert.match(purchaseStyle, /tr\\{break-inside:avoid;page-break-inside:avoid\\}/);

console.log('Contrôles d’impression A4 réussis.');
