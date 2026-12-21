/* ROM Shelf — game search for the catalog.
 * Combines SteamGridDB autocomplete (top 10, names/artwork source) with
 * TheGamesDB name search (paginated) so results are not capped at 10 and carry
 * platform/year/genres/overview/developer/publisher when available.
 * GET /api/search-games?q=&page=1 (kept alias: /api/sgdb-search)
 */
"use strict";

const { guard } = require("./_security.js");

const SGDB_BASE = "https://www.steamgriddb.com/api/v2/";
const TGDB_BASE = "https://api.thegamesdb.net/v1/";
const SGDB_KEY = String(process.env.STEAMGRIDDB_API_KEY || "").trim();
const TGDB_KEY = String(process.env.THEGAMESDB_API_KEY || "").trim();
const TIMEOUT_MS = 9000;
const TGDB_PLATFORMS = require("./data/tgdb-platforms.json");
const TGDB_GENRES = require("./data/tgdb-genres.json");
const TGDB_DEVELOPERS = require("./data/tgdb-developers.json");
const TGDB_PUBLISHERS = require("./data/tgdb-publishers.json");

function yearOf(value) {
  if (value == null || value === "") return 0;
  if (typeof value === "number" && value > 100000000) {
    const date = new Date(value * 1000);
    return Number.isNaN(date.getTime()) ? 0 : date.getFullYear();
  }
  const match = String(value).match(/\b(19\d{2}|20\d{2})\b/);
  return match ? Number(match[1]) : 0;
}

async function getJson(url, headers) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const response = await fetch(url, { headers: headers || { Accept: "application/json" }, signal: controller.signal });
    if (!response.ok) throw new Error("HTTP " + response.status);
    return await response.json();
  } finally {
    clearTimeout(timer);
  }
}

async function searchSgdb(query, page) {
  if (!SGDB_KEY || page > 1) return [];
  try {
    const payload = await getJson(SGDB_BASE + "search/autocomplete/" + encodeURIComponent(query), {
      Authorization: "Bearer " + SGDB_KEY, Accept: "application/json"
    });
    const rows = Array.isArray(payload && payload.data) ? payload.data : [];
    return rows.map((row) => ({
      id: Number(row.id) || 0,
      name: String(row.name || "").trim(),
      year: yearOf(row.release_date),
      verified: Boolean(row.verified),
      source: "steamgriddb"
    })).filter((game) => game.id && game.name);
  } catch (_) {
    return [];
  }
}

function names(ids, map) {
  return (Array.isArray(ids) ? ids : []).map((id) => map[String(id)] || "").filter(Boolean);
}

async function searchTgdb(query, page) {
  if (!TGDB_KEY) return { games: [], hasMore: false };
  try {
    const params = new URLSearchParams({
      apikey: TGDB_KEY,
      name: query,
      fields: "overview,genres,platform,release_date,players,coop,developers,publishers,rating",
      page: String(page)
    });
    const payload = await getJson(TGDB_BASE + "Games/ByGameName?" + params.toString());
    const data = payload && payload.data;
    const rows = Array.isArray(data && data.games) ? data.games : [];
    const games = rows.map((row) => {
      const platformId = String(row.platform || "");
      const platformEntry = TGDB_PLATFORMS[platformId] || {};
      const platformName = String(platformEntry.name || "").trim();
      return {
        id: "tgdb:" + String(row.id || ""),
        name: String(row.game_title || "").trim(),
        year: yearOf(row.release_date),
        verified: false,
        source: "thegamesdb",
        platformId,
        platformName,
        overview: String(row.overview || "").trim().slice(0, 1200),
        genres: names(row.genres, TGDB_GENRES),
        developers: names(row.developers, TGDB_DEVELOPERS),
        publishers: names(row.publishers, TGDB_PUBLISHERS),
        rating: Number(row.rating) || 0,
        players: Number(row.players) || 0,
        cooperative: /^(yes|true|1)$/i.test(String(row.coop || ""))
      };
    }).filter((game) => game.name && String(game.id).length > 5);
    const pages = data && data.pages ? data.pages : {};
    const hasMore = Boolean(pages && pages.next);
    return { games, hasMore };
  } catch (_) {
    return { games: [], hasMore: false };
  }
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
  const page = Math.max(1, Math.min(50, Number(requestUrl.searchParams.get("page")) || 1));
  if (!query) {
    res.statusCode = 400;
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.end(JSON.stringify({ ok: false, error: "missing_query" }));
    return;
  }
  if (!SGDB_KEY && !TGDB_KEY) {
    res.statusCode = 503;
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.setHeader("Cache-Control", "no-store");
    res.end(JSON.stringify({ ok: false, error: "provider_keys_not_configured" }));
    return;
  }
  const [sgdb, tgdb] = await Promise.all([searchSgdb(query, page), searchTgdb(query, page)]);
  // Deduplicate: SteamGridDB is the primary source for names; TheGamesDB rows
  // with the same title+year are skipped, everything else extends the list.
  const seen = new Set();
  const games = [];
  const add = (game) => {
    const key = (game.source === "steamgriddb" ? "s:" : "t:") + String(game.name).toLocaleLowerCase() + "|" + (game.year || "");
    if (seen.has(key)) return;
    seen.add(key);
    games.push(game);
  };
  sgdb.forEach(add);
  tgdb.games.forEach(add);
  res.statusCode = 200;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "private, no-store, max-age=0");
  res.setHeader("Vercel-CDN-Cache-Control", "public, s-maxage=604800, stale-while-revalidate=86400");
  res.setHeader("CDN-Cache-Control", "public, s-maxage=604800, stale-while-revalidate=86400");
  res.end(JSON.stringify({ ok: true, query, page, hasMore: tgdb.hasMore || (tgdb.games.length > 0 && page < 10), games }));
};
