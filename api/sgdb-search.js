/* ROM Shelf — SteamGridDB game search (the catalog's game/name source).
 *
 * GET /api/sgdb-search?q=<title>
 * Returns up to 30 games with their SteamGridDB id, name, year and verified
 * flag. The API key stays in Vercel env and never reaches the browser.
 * Responses are cached on Vercel's edge per query to protect the quota.
 */
"use strict";

const { guard } = require("./_security.js");

const SGDB_BASE = "https://www.steamgriddb.com/api/v2/";
const SGDB_KEY = String(process.env.STEAMGRIDDB_API_KEY || "").trim();
const TIMEOUT_MS = 9000;

function yearOf(value) {
  if (value == null || value === "") return 0;
  if (typeof value === "number" && value > 100000000) {
    const date = new Date(value * 1000);
    return Number.isNaN(date.getTime()) ? 0 : date.getFullYear();
  }
  const match = String(value).match(/\b(19\d{2}|20\d{2})\b/);
  return match ? Number(match[1]) : 0;
}

module.exports = async function handler(req, res) {
  if (!guard(req, res)) return;
  if (req.method !== "GET") {
    res.statusCode = 405;
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.end(JSON.stringify({ ok: false, error: "method_not_allowed" }));
    return;
  }
  const requestUrl = new URL(req.url, "https://rom-shelf.vercel.app");
  const query = String(requestUrl.searchParams.get("q") || "").trim().slice(0, 120);
  if (!query) {
    res.statusCode = 400;
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.end(JSON.stringify({ ok: false, error: "missing_query" }));
    return;
  }
  if (!SGDB_KEY) {
    res.statusCode = 503;
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.setHeader("Cache-Control", "no-store");
    res.end(JSON.stringify({ ok: false, error: "provider_keys_not_configured" }));
    return;
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const response = await fetch(SGDB_BASE + "search/autocomplete/" + encodeURIComponent(query), {
      headers: { Authorization: "Bearer " + SGDB_KEY, Accept: "application/json" },
      signal: controller.signal
    });
    if (!response.ok) throw new Error("HTTP " + response.status);
    const payload = await response.json();
    const rows = Array.isArray(payload && payload.data) ? payload.data : [];
    const games = rows.slice(0, 30).map((row) => ({
      id: Number(row.id) || 0,
      name: String(row.name || "").trim(),
      year: yearOf(row.release_date),
      verified: Boolean(row.verified)
    })).filter((game) => game.id && game.name);
    res.statusCode = 200;
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.setHeader("Cache-Control", "private, no-store, max-age=0");
    res.setHeader("Vercel-CDN-Cache-Control", "public, s-maxage=604800, stale-while-revalidate=86400");
    res.setHeader("CDN-Cache-Control", "public, s-maxage=604800, stale-while-revalidate=86400");
    res.end(JSON.stringify({ ok: true, query, games }));
  } catch (_) {
    res.statusCode = 502;
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.setHeader("Cache-Control", "no-store");
    res.end(JSON.stringify({ ok: false, error: "request_failed" }));
  } finally {
    clearTimeout(timer);
  }
};
