"use strict";
const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");
const root = path.join(__dirname, "..");
const read = file => fs.readFileSync(path.join(root, file), "utf8");

const manifest = JSON.parse(read("public/manifest.webmanifest"));
assert.equal(manifest.start_url, "/", "PWA start_url must be the application root");
assert.equal(manifest.scope, "/", "PWA scope must cover the application");
assert.equal(manifest.display, "standalone", "PWA must open as an installed app");
assert(manifest.icons.some(icon => icon.sizes === "192x192"), "192x192 install icon missing");
assert(manifest.icons.some(icon => icon.sizes === "512x512"), "512x512 install icon missing");
for (const icon of manifest.icons) {
  assert(fs.existsSync(path.join(root, "public", icon.src.replace(/^\\//, ""))), `Missing PWA icon: ${icon.src}`);
}

const html = read("public/index.html");
assert(html.includes('rel="manifest" href="/manifest.webmanifest"'), "Manifest link missing");
assert(html.includes('id="pwaInstallButton"'), "Install button missing");
assert(html.includes('src="/pwa.js"'), "PWA install controller missing");
assert(html.includes('rel="apple-touch-icon"'), "iOS home-screen icon missing");

const worker = read("public/sw.js");
assert(worker.includes('url.pathname.startsWith("/api/")'), "API requests must bypass the service worker cache");
assert(worker.includes('url.pathname === "/admin"'), "Central admin root must bypass the service worker cache");
assert(worker.includes('url.pathname.startsWith("/admin/")'), "All central admin subpaths must bypass the main service worker cache");
assert(worker.includes('"/offline.html"'), "Offline fallback missing");
assert(fs.existsSync(path.join(root, "public", "offline.html")), "Offline page missing");

const app = read("public/app.js");
assert(app.includes('navigator.serviceWorker.register("/sw.js")'), "Service worker registration missing");

// Vérifie aussi la PWA ADMIN séparée et interdit toute mise en cache de ses données sensibles.
const adminManifest = JSON.parse(read("public/admin/manifest.webmanifest"));
assert.equal(adminManifest.start_url, "/admin/", "Admin PWA start_url must be /admin/");
assert.equal(adminManifest.scope, "/admin/", "Admin PWA scope must be isolated under /admin/");
assert.equal(adminManifest.display, "standalone", "Admin PWA must open as an installed app");
const adminHtml = read("public/admin.html");
assert(adminHtml.includes('rel="manifest" href="/admin/manifest.webmanifest"'), "Admin manifest link missing");
assert(adminHtml.includes("navigator.serviceWorker.register('/admin/sw.js'"), "Admin service worker registration missing");
const adminWorker = read("public/admin/sw.js");
assert(!adminWorker.includes('addEventListener("fetch"'), "Admin service worker must not intercept or cache requests");

console.log("Contrôles PWA : application principale et ADMIN, isolation des caches, icônes, installation et mode hors connexion validés.");
