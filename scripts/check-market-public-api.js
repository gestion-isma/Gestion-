const fs = require("fs");
const assert = require("assert");

const server = fs.readFileSync("server.js", "utf8");
const page = fs.readFileSync("public/market.html", "utf8");
const client = fs.readFileSync("public/market.js", "utf8");
const styles = fs.readFileSync("public/market.css", "utf8");
const managePage = fs.readFileSync("public/market-manage.html", "utf8");
const manageClient = fs.readFileSync("public/market-manage.js", "utf8");
const orderMigration = fs.readFileSync("migrations/1008_marketplace_orders.sql", "utf8");
const variantMigration = fs.readFileSync("migrations/1011_product_variant_images.sql", "utf8");
const productClient = fs.readFileSync("public/app.js", "utf8");
const serviceMigration = fs.readFileSync("migrations/1008_market_services.sql", "utf8");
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
  "p.deleted_at IS NULL",
  "p.id=l.product_id AND p.company_id=l.company_id",
  "pi.company_id=p.company_id AND pi.product_id=p.id",
  "c.status='active'"
];
for (const fragment of required) {
  assert(server.includes(fragment), `Marketplace public API protection missing: ${fragment}`);
}
assert(server.includes("v.stock>0") && server.includes("mv.variant_id IS NOT NULL OR (mv.variant_id IS NULL AND p.stock>0 AND NOT EXISTS (SELECT 1 FROM product_variants active_variant") && server.includes("active_variant.active=TRUE")), "Marketplace availability must use each published variant stock, exclude the legacy product row when active variants exist, and retain legacy stock fallback for simple products.");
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

const serviceRoutes = [
  'app.get("/api/market/services"',
  'app.post("/api/market/service-requests"',
  'app.get("/api/market/manage/services",requirePermission("market.manage")',
  'app.post("/api/market/manage/services",requirePermission("market.manage")',
  'app.put("/api/market/manage/services/:serviceId",requirePermission("market.manage")',
  'app.get("/api/market/manage/service-requests",requirePermission("market.manage")',
  'app.put("/api/market/manage/service-requests/:requestId",requirePermission("market.manage")'
];
for (const fragment of serviceRoutes) assert(server.includes(fragment), `Service marketplace route missing: ${fragment}`);
assert(server.includes("'/api/market/services'") && server.includes("'/api/market/service-requests'"), "Public service endpoints must be explicitly exempted from login.");
assert(serviceMigration.includes("CREATE TABLE IF NOT EXISTS market_services") && serviceMigration.includes("CREATE TABLE IF NOT EXISTS market_service_requests"), "Service and request tables missing.");
assert(serviceMigration.includes("company_id INTEGER NOT NULL REFERENCES companies(id)") && serviceMigration.includes("ON market_services(company_id") && serviceMigration.includes("ON market_service_requests(company_id"), "Services must be tenant scoped.");
assert(managePage.includes('id="serviceForm"') && managePage.includes('id="serviceRequestsPanel"'), "Seller service management UI missing.");
assert(manageClient.includes("/api/market/manage/services") && manageClient.includes("/api/market/manage/service-requests"), "Seller service API integration missing.");
assert(page.includes('id="servicesSection"') && page.includes('id="serviceRequestForm"'), "Public services and quote request UI missing.");
assert(client.includes("/api/market/services") && client.includes("/api/market/service-requests"), "Public service catalogue and request integration missing.");
assert(page.includes("Aucun paiement ni réservation automatique") && manageClient.includes("Aucun stock n'a été modifié"), "Service requests must not imply payment, booking or stock movement.");

assert(variantMigration.includes("CREATE TABLE IF NOT EXISTS product_variant_images") && variantMigration.includes("UNIQUE(company_id, variant_id)"), "Each product variant must have one tenant-scoped primary image.");
assert(variantMigration.includes("CREATE TABLE IF NOT EXISTS market_listing_variants") && variantMigration.includes("ADD COLUMN IF NOT EXISTS variant_id BIGINT"), "Variant publication and exact variant order-line schema missing.");
assert(server.includes('app.get("/api/products/:id/variants/:variantId/image"') && server.includes('app.put("/api/products/:id/variants/:variantId/image"'), "Private variant image API missing.");
assert(server.includes("mlv.public_enabled=TRUE") && server.includes("vi.id IS NOT NULL"), "Public variant rows and images must be explicitly enabled.");
assert(server.includes("variant_id,product_title,quantity") && server.includes("line.variantId"), "Order lines must persist the exact variant identifier.");
assert(client.includes("function cartKey(listingId,variantId)") && client.includes("variantId:x.variantId||null"), "Marketplace cart must keep distinct variant selections.");
assert(client.includes("?variantId='+variantId") && manageClient.includes("data-select-variant") && manageClient.includes("priceGnf:String(price).trim()"), "Marketplace variant images and independent public prices are not wired.");
assert(productClient.includes("variant-photo-file") && productClient.includes("/variants/") && productClient.includes("/image"), "Product editor must upload and preview each variant photo.");

console.log("OK Marketplace: publication explicite, isolation tenant, photos contrôlées, catalogue public et interface mobile.");
