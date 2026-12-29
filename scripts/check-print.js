const fs = require('node:fs');
const assert = require('node:assert/strict');

const source = fs.readFileSync('public/app.js', 'utf8');
const invoiceMarker = 'const lines=inv.items.map';
const invoiceStart = source.indexOf(invoiceMarker);
assert.notEqual(invoiceStart, -1, 'Le modèle d’impression de facture doit exister.');
const invoiceEnd = source.indexOf('</style>', invoiceStart);
const invoiceStyleStart = source.lastIndexOf('<style>', invoiceStart);
const invoiceStyle = source.slice(invoiceStyleStart, invoiceEnd);
assert.ok(invoiceStyle.includes('@page{size:A4 portrait'), 'La facture doit utiliser le format A4 portrait.');
assert.ok(invoiceStyle.includes('thead{display:table-header-group}'), 'L’en-tête du tableau de facture doit se répéter.');
assert.ok(invoiceStyle.includes('tr{break-inside:avoid;page-break-inside:avoid}'), 'Les lignes de facture doivent rester intactes entre les pages.');
assert.ok(!invoiceStyle.includes('header,table,.total'), 'Le tableau complet ne doit pas être bloqué sur une seule page.');

const purchaseMarker = '<title>Bon de réception';
const purchaseStart = source.indexOf(purchaseMarker);
assert.notEqual(purchaseStart, -1, 'Le modèle d’impression du bon d’achat doit exister.');
const purchaseStyleStart = source.indexOf('<style>', purchaseStart);
const purchaseStyleEnd = source.indexOf('</style>', purchaseStyleStart);
const purchaseStyle = source.slice(purchaseStyleStart, purchaseStyleEnd);
assert.ok(purchaseStyle.includes('@page{size:A4 portrait;margin:14mm}'), 'Le bon d’achat doit utiliser le format A4 portrait.');
assert.ok(purchaseStyle.includes('thead{display:table-header-group}'), 'L’en-tête du tableau du bon d’achat doit se répéter.');
assert.ok(purchaseStyle.includes('tr{break-inside:avoid;page-break-inside:avoid}'), 'Les lignes du bon d’achat doivent rester intactes entre les pages.');

console.log('Contrôles d’impression A4 réussis.');
