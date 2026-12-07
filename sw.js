/* ROM Shelf — offline shell cache. */
"use strict";

const CACHE = "rom-shelf-shell-v6.3.2";
const ASSETS = [
  "./",
  "./index.html",
  "./assets/app.css",
  "./assets/design-v4.css",
  "./assets/m3.css",
  "./assets/design-6.css",
  "./assets/motion.css",
  "./assets/designs.css",
  "./assets/app.js",
  "./assets/m3.js",
  "./assets/motion.js",
  "./assets/sound.js",
  "./assets/art.js",
  "./assets/metadata.js",
  "./assets/igdb.js",
  "./assets/launchbox.js",
  "./assets/steamgriddb.js",
  "./assets/systems.js",
  "./assets/i18n.js",
  "./assets/zip.js",
  "./assets/db.js",
  "./assets/download-types.js",
  "./assets/title-normalizer.js",
  "./assets/covers.js",
  "./assets/bidi.js",
  "./assets/game-matcher.js",
  "./assets/source-providers.js",
  "./assets/mothdex.js",
  "./assets/source-manager.js",
  "./assets/save-sources.js",
  "./assets/save-search.js",
  "./assets/live-sources.js",
  "./manifest.webmanifest",
  "./icon.svg",
  "./icon-192.png",
  "./icon-512.png",
  "./icon-maskable-512.png",
  "./apple-touch-icon.png"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE)
      .then((cache) => cache.addAll(ASSETS))
      .catch(() => undefined)
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    Promise.all([
      caches.keys().then((keys) =>
        Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key)))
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
    // Game artwork is never stored on the device. Let the browser fetch it
    // directly and show it in memory only.
    return;
  }

  // The catalog is tens of megabytes. Caching it a second time doubles the
  // disk footprint and, on slow storage, blocks every other Cache Storage
  // lookup behind a 50 MB write. These files are local assets, so serve them
  // straight from the network/disk.
  if (url.pathname.endsWith("/assets/classics-data.js") || url.pathname.endsWith("/assets/classics-media.js")
      || url.pathname.endsWith("/assets/hltb-data.js")) {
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

  // CSS and JS change with the app, so always try the network first. A cached
  // copy is only a fallback when offline. This prevents an old 5-column
  // achievement grid (or any stale shell file) surviving an update.
  if (/\.(?:css|js)$/i.test(url.pathname)) {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response && response.ok) {
            const copy = response.clone();
            caches.open(CACHE).then((cache) => cache.put(request, copy)).catch(() => undefined);
          }
          return response;
        })
        .catch(() => caches.match(request, { ignoreSearch: true }))
    );
    return;
  }

  // Everything else (images, icons): stale-while-revalidate keeps startup fast.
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
