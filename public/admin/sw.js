"use strict";
// Service worker distinct pour ISMAGLOBAL ADMIN.
// Aucune donnée d'administration, session ou réponse API n'est mise en cache.
self.addEventListener("install", event => {
  event.waitUntil(self.skipWaiting());
});
self.addEventListener("activate", event => {
  event.waitUntil(self.clients.claim());
});
