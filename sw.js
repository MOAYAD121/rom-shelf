/* ROM Shelf — offline shell cache. */
// Shell assets refresh on each release; remote and local images are fetch-only
// (no-store) so game artwork never accumulates in Cache Storage.
"use strict";

const CACHE = "rom-shelf-shell-v1.0.0";
const ASSETS = [
  "./",
  "./index.html",
  "./assets/app.css",
  "./assets/design-v4.css",
  "./assets/m3.css",
  "./assets/design-6.css",
  "./assets/motion.css",
  "./assets/designs.css",
  "./assets/systems-home.css",
  "./assets/game-detail.css",
  "./assets/app.js",
  "./assets/data/systems-extra.js",
  "./assets/data/systems-info.js",
  "./assets/data/systems-specs.js",
  "./assets/data/systems-launchbox.js",
  "./assets/m3.js",
  "./assets/motion.js",
  "./assets/sound.js",
  "./assets/art.js",
  "./assets/launchbox.js",
  "./assets/native-config.js",
  "./assets/native-bridge.js",
  "./assets/admin-defaults.js",
  "./assets/admin-client.js",
  "./assets/game-providers.js",
  "./assets/theme-9.2.css",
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
  "./manifest.webmanifest"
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

  // Artwork is deliberately not stored on the device (neither in Cache Storage
  // nor in the browser HTTP cache). The same applies to remote covers and
  // screenshots. Re-fetching keeps the app from filling the cache with game
  // images; the image proxy may still answer quickly from its own CDN.
  const isImage = request.destination === "image" ||
    /\.(?:png|jpe?g|webp|gif|avif|svg)$/i.test(url.pathname);
  if (isImage) {
    event.respondWith(fetch(request, { cache: "no-store" }).catch(() => Response.error()));
    return;
  }

  if (url.origin !== self.location.origin) {
    // Other cross-origin requests are not intercepted.
    return;
  }
  // The merged Rust host exposes live endpoints on the same origin
  // (/api/native/...). They must never be intercepted or cached by the
  // service worker, otherwise polling for scan/download/torrent state would
  // receive stale responses.
  if (url.pathname.startsWith("/api/")) return;

  // The catalog is tens of megabytes. Caching it a second time doubles the
  // disk footprint and, on slow storage, blocks every other Cache Storage
  // lookup behind a 50 MB write. These files are local assets, so serve them
  // straight from the network/disk.
  if (url.pathname.endsWith("/assets/classics-data.js") || url.pathname.endsWith("/assets/classics-media.js")
      || url.pathname.endsWith("/assets/hltb-data.js")
      || url.pathname.endsWith("/assets/data/roms-portugues.json")) {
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

  // Remaining shell files: cache-first (they are versioned and small).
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
