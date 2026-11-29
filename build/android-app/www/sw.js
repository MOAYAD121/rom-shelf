/* ROM Shelf — offline shell cache. */
"use strict";

const CACHE = "rom-shelf-shell-v31";
const MEDIA_CACHE = "rom-shelf-media-v1";
const ASSETS = [
  "./",
  "./index.html",
  "./assets/app.css",
  "./assets/app.js",
  "./assets/launchbox.js",
  "./assets/systems.js",
  "./assets/i18n.js",
  "./assets/zip.js",
  "./assets/db.js",
  "./assets/download-types.js",
  "./assets/title-normalizer.js",
  "./assets/covers.js",
  "./assets/bidi.js",
  "./assets/game-matcher.js",
  "./assets/source-manager.js",
  "./assets/save-sources.js",
  "./assets/save-search.js",
  "./assets/vendor/threeui.css",
  "./assets/vendor/shadcn.css",
  "./manifest.webmanifest",
  "./icon.svg",
  "./icon-192.png",
  "./icon-512.png",
  "./icon-maskable-512.png",
  "./apple-touch-icon.png"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) => cache.addAll(ASSETS)).catch(() => undefined)
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    Promise.all([
      caches.keys().then((keys) =>
        Promise.all(keys.filter((key) => key !== CACHE && key !== MEDIA_CACHE).map((key) => caches.delete(key)))
      ),
      self.clients.claim()
    ])
  );
});

self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "SKIP_WAITING") {
    self.skipWaiting();
  }
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) {
    // Keep cover art and fanart available after the app is closed. Cross-origin
    // image responses are opaque, but Cache Storage can still serve them later.
    if (request.destination === "image") {
      event.respondWith(
        caches.open(MEDIA_CACHE).then(async (cache) => {
          const cached = await cache.match(request);
          if (cached) return cached;
          try {
            const response = await fetch(request);
            if (response && (response.ok || response.type === "opaque")) {
              cache.put(request, response.clone()).catch(() => undefined);
            }
            return response;
          } catch (_) {
            return cached || new Response("", { status: 504 });
          }
        })
      );
    }
    return;
  }

  // The catalog is tens of megabytes. Cache it after the first visit, but do
  // not revalidate or rewrite it on every request like the shell files.
  if (url.pathname.endsWith("/assets/classics-data.js") || url.pathname.endsWith("/assets/classics-media.js")
      || url.pathname.endsWith("/assets/hltb-data.js")) {
    event.respondWith(
      caches.open(CACHE).then(async (cache) => {
        const cached = await cache.match(request);
        if (cached) return cached;
        try {
          const response = await fetch(request);
          if (response && response.ok) {
            cache.put(request, response.clone()).catch(() => undefined);
          }
          return response;
        } catch (_) {
          return new Response("", { status: 504 });
        }
      })
    );
    return;
  }

  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request)
        .then((response) => {
          const copy = response.clone();
          caches.open(CACHE).then((cache) => cache.put(request, copy)).catch(() => undefined);
          return response;
        })
        .catch(() => caches.match(request).then((cached) => cached || caches.match("./index.html")))
    );
    return;
  }

  // Stale-while-revalidate: instant offline start, and the next launch picks up
  // any updated shell files without a version bump.
  event.respondWith(
    caches.match(request).then((cached) => {
      const network = fetch(request)
        .then((response) => {
          if (response && response.ok) {
            const copy = response.clone();
            caches.open(CACHE).then((cache) => cache.put(request, copy)).catch(() => undefined);
          }
          return response;
        })
        .catch(() => cached);
      return cached || network;
    })
  );
});
