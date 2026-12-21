/* ROM Shelf — shared cache status (public, non-sensitive).
 * Reports which backend serves the shared game metadata cache so the Settings
 * page can show it. Never exposes keys or cached content. */
"use strict";

const { guard } = require("./_security.js");
const { cacheEnabled, cacheBackend, TTL_DAYS } = require("./_cache.js");

module.exports = async function handler(req, res) {
  if (!guard(req, res)) return;
  if (req.method !== "GET") {
    res.statusCode = 405;
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.end(JSON.stringify({ ok: false, error: "method_not_allowed" }));
    return;
  }
  res.statusCode = 200;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "public, max-age=300");
  res.setHeader("Vercel-CDN-Cache-Control", "public, s-maxage=300, stale-while-revalidate=600");
  res.end(JSON.stringify({
    ok: true,
    enabled: cacheEnabled(),
    backend: cacheBackend(),
    ttlDays: TTL_DAYS
  }));
};
