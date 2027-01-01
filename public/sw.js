"use strict";
const CACHE_PREFIX = "ismaglobal-shell-";
const CACHE_NAME = CACHE_PREFIX + "v77";
const CORE_ASSETS = [
  "/",
  "/index.html",
  "/offline.html",
  "/style.css",
  "/app.js?v=76",
  "/product-sector.js",
  "/products-catalog.js?v=76",
  "/pwa.js",
  "/manifest.webmanifest",
  "/images/ismaglobal-mark.svg",
  "/images/ismaglobal-icon-192.png",
  "/images/ismaglobal-icon-512.png",
  "/images/sector-logos.svg"
];

self.addEventListener("install", event => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(cache => cache.addAll(CORE_ASSETS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(
        keys.filter(key => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME)
          .map(key => caches.delete(key))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", event => {
  const request = event.request;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Les API, sessions, paiements et toutes les pages d'administration restent réseau uniquement.
  if (url.pathname.startsWith("/api/") || url.pathname === "/admin" || url.pathname.startsWith("/admin/") || url.pathname === "/health") return;

  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request).then(response => {
        const cacheControl = response.headers.get("Cache-Control") || "";
        if (response.ok && !/no-store/i.test(cacheControl)) {
          const copy = response.clone();
          caches.open(CACHE_NAME).then(cache => cache.put(request, copy));
        }
        return response;
      }).catch(async () => {
        return (await caches.match(request))
          || (await caches.match("/"))
          || (await caches.match("/offline.html"));
      })
    );
    return;
  }

  const cacheable = new Set(CORE_ASSETS.map(asset => new URL(asset, self.location.origin).pathname));
  if (!cacheable.has(url.pathname)) return;

  event.respondWith(
    caches.match(request).then(cached => {
      if (cached) return cached;
      return fetch(request).then(response => {
        const cacheControl = response.headers.get("Cache-Control") || "";
        if (response.ok && response.type === "basic" && !/no-store/i.test(cacheControl)) {
          const copy = response.clone();
          caches.open(CACHE_NAME).then(cache => cache.put(request, copy));
        }
        return response;
      });
    })
  );
});
