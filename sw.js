/* ROM Shelf — offline shell cache. */
// Shell assets refresh on each release; remote and local images are fetch-only
// (no-store) so game artwork never accumulates in Cache Storage.
"use strict";

const VERSION = "2.1.0";
const CACHE = "rom-shelf-shell-v2.1.0";
const V = "?v=" + VERSION;
const ASSETS = [
  "./",
  "./index.html",
  "./assets/app.css" + V,
  "./assets/design-v4.css" + V,
  "./assets/m3.css" + V,
  "./assets/design-6.css" + V,
  "./assets/motion.css" + V,
  "./assets/designs.css" + V,
  "./assets/systems-home.css" + V,
  "./assets/game-detail.css" + V,
  "./assets/app.js" + V,
  "./assets/data/systems-extra.js" + V,
  "./assets/data/systems-info.js" + V,
  "./assets/data/systems-specs.js" + V,
  "./assets/data/systems-launchbox.js" + V,
  "./assets/m3.js" + V,
  "./assets/motion.js" + V,
  "./assets/sound.js" + V,
  "./assets/art.js" + V,
  "./assets/launchbox.js" + V,
  "./assets/native-config.js" + V,
  "./assets/native-bridge.js" + V,
  "./assets/admin-defaults.js" + V,
  "./assets/admin-client.js" + V,
  "./assets/game-providers.js" + V,
  "./assets/theme-9.2.css" + V,
  "./assets/systems.js" + V,
  "./assets/i18n.js" + V,
  "./assets/zip.js" + V,
  "./assets/db.js" + V,
  "./assets/download-types.js" + V,
  "./assets/title-normalizer.js" + V,
  "./assets/covers.js" + V,
  "./assets/bidi.js" + V,
  "./assets/game-matcher.js" + V,
  "./assets/source-providers.js" + V,
  "./assets/mothdex.js" + V,
  "./assets/source-manager.js" + V,
  "./assets/save-sources.js" + V,
  "./assets/save-search.js" + V,
  "./assets/live-sources.js" + V,
  "./assets/fonts.css" + V,
  "./assets/fonts/ReadexPro-SemiBold.ttf",
  "./manifest.webmanifest"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE)
      .then((cache) => Promise.allSettled(ASSETS.map((url) =>
        cache.add(url).catch(() => undefined)
      )))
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

  // Versioned CSS/JS URLs (?v=1.1.0) change on every release, so a cached copy
  // is always the right one for that URL. Cache-first makes repeat launches
  // instant; the network is only used on a miss (or offline fallback below).
  if (/\.(?:css|js)$/i.test(url.pathname)) {
    event.respondWith(
      caches.match(request, { ignoreSearch: false }).then((cached) => {
        if (cached) return cached;
        return fetch(request).then((response) => {
          if (response && response.ok) {
            const copy = response.clone();
            caches.open(CACHE).then((cache) => cache.put(request, copy)).catch(() => undefined);
          }
          return response;
        });
      }).catch(() => caches.match(request, { ignoreSearch: true }).then((cached) => cached || Response.error()))
    );
    return;
  }

  // Remaining shell files: cache-first with a background refresh.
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
