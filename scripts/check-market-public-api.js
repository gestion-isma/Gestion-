const fs = require("fs");
const assert = require("assert");

const server = fs.readFileSync("server.js", "utf8");
const page = fs.readFileSync("public/market.html", "utf8");
const client = fs.readFileSync("public/market.js", "utf8");
const styles = fs.readFileSync("public/market.css", "utf8");
const managePage = fs.readFileSync("public/market-manage.html", "utf8");
const manageClient = fs.readFileSync("public/market-manage.js", "utf8");
const orderMigration = fs.readFileSync("migrations/1008_marketplace_orders.sql", "utf8");
const httpTests = fs.readFileSync("scripts/test-http-access.js", "utf8");
const required = [
  'app.get("/api/market/shops"',
  'app.get("/api/market/shops/:slug"',
  'app.get("/api/market/listings"',
  'app.get("/api/market/listings/:listingId/image"',
  'app.get("/api/market/manage", requirePermission("market.manage")',
  'app.put("/api/market/manage/storefront", requirePermission("market.manage")',
  'app.put("/api/market/manage/listings/:productId", requirePermission("market.manage")',
  'app.get("/market/manage"',
  'app.post("/api/market/orders"',
  'app.get("/api/market/orders/track/:token"',
  'app.get("/api/market/manage/orders",requirePermission("market.manage")',
  'app.put("/api/market/manage/orders/:orderId",requirePermission("market.manage")',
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
assert(page.includes('<form id="searchForm"'), "Marketplace search form missing");
assert(page.includes('id="shops"') && page.includes('id="listings"'), "Marketplace catalogue sections missing");
assert(client.includes("/api/market/shops") && client.includes("/api/market/listings"), "Marketplace client API integration missing");
assert(client.includes('credentials:"omit"'), "Public marketplace requests must not send private session cookies");
assert(styles.includes("@media(max-width:520px)"), "Mobile responsive layout missing");
assert(managePage.includes("storeForm") && managePage.includes("manageProducts"), "Company storefront manager UI missing");
assert(manageClient.includes("/api/market/manage/storefront") && manageClient.includes("/api/market/manage/listings/"), "Company storefront manager API integration missing");
assert(page.includes('id="checkoutForm"') && page.includes('id="trackingForm"'), "Customer checkout and tracking UI missing");
assert(client.includes("/api/market/orders") && client.includes("/api/market/orders/track/"), "Customer checkout and tracking integration missing");
assert(client.includes("ismaglobalMarketCart") && client.includes("ismaglobalMarketCheckoutAttempt"), "Cart persistence and checkout retry safety missing");
assert(managePage.includes('id="marketOrders"') && manageClient.includes("/api/market/manage/orders"), "Merchant order inbox missing");
assert(orderMigration.includes("UNIQUE(company_id,checkout_key)") && orderMigration.includes("FOREIGN KEY(company_id,product_id)") && orderMigration.includes("FOREIGN KEY(company_id,listing_id)"), "Tenant-scoped order, listing and idempotency constraints missing");
assert(server.includes("confirmationRequired:true") && server.includes('consumeAuthRateLimit("market-checkout-ip"'), "Checkout confirmation and rate limiting missing");
assert(orderMigration.includes("status IN ('pending','contacted','declined','cancelled','completed')"), "Order status constraint missing");
assert(server.includes("existing.rows.some(row=>row.request_fingerprint!==requestFingerprint)") && server.includes("duplicate:true"),
  "Concurrent duplicate checkout must return the already-created order idempotently.");
assert(server.includes("function isPublicMarketplacePath") && server.includes("isPublicMarketplacePath(requestPath)"),
  "Public marketplace routes must be explicitly exempted from global authentication.");
assert(!server.includes("requestPath.startsWith('/api/market/manage')"),
  "Merchant management routes must not be exempted from authentication.");
assert(httpTests.includes("la boîte de commandes privée reste protégée sans connexion"),
  "The merchant inbox must be tested as a protected endpoint.");
assert(httpTests.includes("Deux checkouts simultanés identiques") &&
  httpTests.includes("la boutique A consulte sa boîte de commandes") &&
  httpTests.includes("la boutique B consulte sa boîte de commandes") &&
  httpTests.includes("le client retrouve les deux demandes avec son code de suivi") &&
  httpTests.includes("une clé de checkout réutilisée avec un panier différent"),
  "Marketplace HTTP integration coverage is incomplete.");
assert(server.includes("WHERE o.company_id=$1") && server.includes("WHERE id=$3 AND company_id=$4 AND status='pending'"),
  "Merchant order reads and updates must be restricted to the active company.");

console.log("OK Marketplace: publication explicite, isolation tenant, photos contrôlées, catalogue public et interface mobile.");
