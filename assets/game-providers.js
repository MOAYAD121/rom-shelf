/* Client for the protected /api/game-data and /api/game-art proxies.
 * SteamGridDB -> TheGamesDB -> LaunchBox fallback is merged in app.js.
 * No API keys live here; artwork URLs are kept in memory only. */
(function (root) {
  "use strict";

  const CACHE_TTL = 1000 * 60 * 30;
  const cache = new Map();
  const artCache = new Map();
  const artInflight = new Map();
  // Session counters for the Settings cache-status row (served from the
  // shared server cache vs newly stored on the server).
  const stats = { hits: 0, stored: 0, misses: 0, requests: 0 };

  function recordCache(cacheState) {
    stats.requests += 1;
    if (cacheState === "hit" || cacheState === "stale") stats.hits += 1;
    else if (cacheState === "stored") stats.stored += 1;
    else stats.misses += 1;
  }

  function endpointCandidates(resource) {
    const name = resource || "game-data";
    const list = [];
    const override = root && root.ROM_SHELF_PROVIDER_API;
    if (override) {
      const text = String(override);
      if (/\/api\/game-data/.test(text)) list.push(text.replace(/\/api\/game-data/, "/api/" + name));
      else list.push(text.replace(/\/+$/, "") + "/api/" + name);
    }
    if (root && root.location && root.location.protocol === "https:" && !/^localhost$/i.test(root.location.hostname)) {
      list.push("/api/" + name);
    }
    list.push("https://rom-shelf.vercel.app/api/" + name);
    return [...new Set(list)];
  }

  function cacheKey(data) {
    if (Number(data && data.sgdbId) > 0) return "sgdb:" + Number(data.sgdbId);
    return String(data.title || "").trim().toLowerCase() + "|" + String(data.platform || "").trim().toLowerCase();
  }

  function paramsFor(info) {
    const params = new URLSearchParams({
      title: String(info.title || "").trim(),
      platform: String(info.platform || ""),
      platformName: String(info.platformName || ""),
      year: String(Number(info.year) || 0)
    });
    if (Number(info.sgdbId) > 0) params.set("sgdbId", String(Number(info.sgdbId)));
    return params;
  }

  async function request(resource, params, timeout) {
    for (const base of endpointCandidates(resource)) {
      const controller = typeof AbortController === "function" ? new AbortController() : null;
      const timer = controller ? setTimeout(() => controller.abort(), timeout || 15000) : 0;
      try {
        const url = base + (base.includes("?") ? "&" : "?") + params.toString();
        const response = await fetch(url, {
          cache: "no-store",
          headers: { Accept: "application/json" },
          signal: controller ? controller.signal : undefined
        });
        if (!response.ok) continue;
        const payload = await response.json();
        if (!payload || !payload.ok) continue;
        const cacheState = response.headers && typeof response.headers.get === "function"
          ? (response.headers.get("x-romshelf-cache") || payload.cache || "")
          : (payload.cache || "");
        return { payload, cacheState: String(cacheState || "") };
      } catch (_) {
        /* try next endpoint */
      } finally {
        if (timer) clearTimeout(timer);
      }
    }
    return null;
  }

  async function fetchProvider(data) {
    const info = data || {};
    const title = String(info.title || "").trim();
    if (!title) return null;
    const key = cacheKey(info);
    const cached = cache.get(key);
    if (cached && Date.now() - cached.at < CACHE_TTL) return cached.value;

    const result = await request("game-data", paramsFor(info), 15000);
    const payload = result && result.payload;
    if (!payload || !payload.data) return null;
    recordCache(result.cacheState);
    const value = { data: payload.data, providers: payload.providers || [] };
    cache.set(key, { at: Date.now(), value });
    return value;
  }

  async function fetchArt(data) {
    const info = data || {};
    const title = String(info.title || "").trim();
    if (!title) return null;
    const key = cacheKey(info);
    const cached = artCache.get(key);
    if (cached && Date.now() - cached.at < CACHE_TTL) return cached.value;
    if (artInflight.has(key)) return artInflight.get(key);

    const pending = (async () => {
      const result = await request("game-art", paramsFor(info), 10000);
      const payload = result && result.payload;
      if (!payload || !payload.ok) return null;
      recordCache(result.cacheState);
      const value = {
        cover: String(payload.cover || ""),
        covers: Array.isArray(payload.covers) ? payload.covers : [],
        source: String(payload.source || "")
      };
      artCache.set(key, { at: Date.now(), value });
      return value;
    })();
    artInflight.set(key, pending);
    try {
      return await pending;
    } finally {
      artInflight.delete(key);
    }
  }

  function clearCache() {
    cache.clear();
    artCache.clear();
    artInflight.clear();
  }

  function getStats() {
    return Object.assign({}, stats);
  }

  root.RomShelfGameProviders = {
    fetch: fetchProvider,
    fetchArt,
    clearCache,
    stats: getStats,
    endpointCandidates
  };
})(typeof window !== "undefined" ? window : globalThis);
