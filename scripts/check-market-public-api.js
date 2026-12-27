const fs = require("fs");
const assert = require("assert");

const server = fs.readFileSync("server.js", "utf8");
const required = [
  'app.get("/api/market/shops"',
  'app.get("/api/market/shops/:slug"',
  'app.get("/api/market/listings"',
  'app.get("/api/market/listings/:listingId/image"',
  "s.public_enabled=TRUE",
  "l.public_enabled=TRUE AND l.status='published'",
  "p.deleted_at IS NULL AND p.stock>0",
  "p.id=l.product_id AND p.company_id=l.company_id",
  "pi.company_id=p.company_id AND pi.product_id=p.id",
  "c.status='active'"
];
for (const fragment of required) {
  assert(server.includes(fragment), `Marketplace public API protection missing: ${fragment}`);
}
console.log("OK Marketplace public API: publication explicite, entreprise active, produit disponible, liaison tenant et photo contrôlée.");
