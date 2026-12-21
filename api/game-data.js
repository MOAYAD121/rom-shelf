/* ROM Shelf — protected game metadata/artwork proxy (Vercel Serverless Function).
 *
 * API keys live ONLY in Vercel environment variables:
 *   STEAMGRIDDB_API_KEY
 *   THEGAMESDB_API_KEY
 *   SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY (shared game_cache, see _cache.js)
 * They are never sent to the browser, never written into assets, and never
 * included in responses or error messages.
 *
 * Priority: shared Supabase cache (filled by earlier users) ->
 * SteamGridDB artwork -> TheGamesDB metadata/images/video ->
 * LaunchBox (merged on the client from the local catalogue).
 */
"use strict";

const TGDB_PLATFORMS = require("./data/tgdb-platforms.json");
const TGDB_GENRES = require("./data/tgdb-genres.json");
const TGDB_DEVELOPERS = require("./data/tgdb-developers.json");
const TGDB_PUBLISHERS = require("./data/tgdb-publishers.json");
const { guard } = require("./_security.js");
const { cacheKey, getCachedGame, putCachedGame } = require("./_cache.js");
const APP_PLATFORM_TO_TGDB = require("./data/app-platform-to-tgdb.json");

const SGDB_BASE = "https://www.steamgriddb.com/api/v2/";
const TGDB_BASE = "https://api.thegamesdb.net/v1/";
const SGDB_KEY = String(process.env.STEAMGRIDDB_API_KEY || "").trim();
const TGDB_KEY = String(process.env.THEGAMESDB_API_KEY || "").trim();
const TIMEOUT_MS = 10000;

function compactTitle(value) {
  return String(value || "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/&/g, "and")
    .replace(/^the\s+/, "")
    .replace(/[^a-z0-9]+/g, "");
}

function yearOf(value) {
  if (value == null || value === "") return 0;
  if (typeof value === "number") {
    // SteamGridDB release_date is Unix seconds.
    if (value > 100000000) {
      const date = new Date(value * 1000);
      return Number.isNaN(date.getTime()) ? 0 : date.getFullYear();
    }
    return value > 1900 ? value : 0;
  }
  const match = String(value).match(/\b(19\d{2}|20\d{2})\b/);
  return match ? Number(match[1]) : 0;
}

function normalizePlatformName(value) {
  return String(value || "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\([^)]*\)/g, " ")
    .replace(/\b(video game|entertainment system|console|computer|home|the|system)\b/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function platformScore(targetName, candidateName, candidateAlias) {
  const target = normalizePlatformName(targetName);
  if (!target) return 0;
  const candidates = [candidateName, candidateAlias].map(normalizePlatformName).filter(Boolean);
  let best = 0;
  for (const candidate of candidates) {
    if (!candidate) continue;
    if (target === candidate) best = Math.max(best, 1);
    else if (target.includes(candidate) || candidate.includes(target)) best = Math.max(best, 0.9);
    const a = new Set(target.split(" ").filter(Boolean));
    const b = new Set(candidate.split(" ").filter(Boolean));
    let shared = 0;
    for (const token of a) if (b.has(token)) shared += 1;
    const union = new Set([...a, ...b]).size || 1;
    best = Math.max(best, shared / union);
  }
  return best;
}

function resolveTgdbPlatform(platformName, platform) {
  if (platformName && APP_PLATFORM_TO_TGDB[platformName]) {
    return Number(APP_PLATFORM_TO_TGDB[platformName]) || 0;
  }
  if (platform && APP_PLATFORM_TO_TGDB[platform]) {
    return Number(APP_PLATFORM_TO_TGDB[platform]) || 0;
  }
  const target = platformName || platform || "";
  if (!target) return 0;
  let winner = 0;
  let best = 0;
  for (const [id, entry] of Object.entries(TGDB_PLATFORMS)) {
    const score = platformScore(target, entry.name, entry.alias);
    if (score > best) {
      best = score;
      winner = Number(id);
    }
  }
  return best >= 0.75 ? winner : 0;
}

function queryString(params) {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params || {})) {
    if (value === undefined || value === null || value === "") continue;
    search.set(key, String(value));
  }
  return search.toString();
}

async function fetchJson(url, options) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const response = await fetch(url, Object.assign({ signal: controller.signal }, options || {}));
    if (!response.ok) {
      const error = new Error("HTTP " + response.status);
      error.status = response.status;
      throw error;
    }
    return await response.json();
  } finally {
    clearTimeout(timer);
  }
}

async function sgdbGet(path) {
  return fetchJson(SGDB_BASE + path, {
    headers: { Authorization: "Bearer " + SGDB_KEY, Accept: "application/json" }
  });
}

async function fetchSgdb(title, year, options) {
  const opts = options || {};
  if (!SGDB_KEY || (!title && !opts.sgdbId)) return { ok: false, skipped: "missing_key" };
  try {
    let id = Number(opts.sgdbId) || 0;
    let matchedName = title;
    let matchedYear = 0;
    if (id) {
      // Direct SteamGridDB lookup (games are chosen from SteamGridDB search).
      try {
        const info = await sgdbGet("games/" + encodeURIComponent(id));
        const row = info && info.data;
        if (row) {
          matchedName = row.name || title;
          matchedYear = yearOf(row.release_date);
        }
      } catch (_) { /* assets below still resolve by id */ }
    } else {
      const search = await sgdbGet("search/autocomplete/" + encodeURIComponent(title));
      const rows = Array.isArray(search && search.data) ? search.data : [];
      if (!rows.length) return { ok: false, error: "not_found" };
      const wanted = compactTitle(title);
      const ranked = rows.map((row) => {
        const compact = compactTitle(row.name);
        let score = 0;
        if (compact === wanted) score += 100;
        else if (compact.startsWith(wanted) || wanted.startsWith(compact)) score += 55;
        else if (compact.includes(wanted) || wanted.includes(compact)) score += 25;
        if (row.verified) score += 3;
        const rowYear = yearOf(row.release_date);
        if (rowYear && year) score -= Math.min(8, Math.abs(rowYear - year));
        return { row, score };
      }).sort((a, b) => b.score - a.score);
      const game = ranked[0];
      if (!game || game.score < 50) return { ok: false, error: "no_match" };
      id = Number(game.row.id);
      matchedName = game.row.name || title;
      matchedYear = yearOf(game.row.release_date);
    }
    const kinds = opts.coverOnly ? ["grids"] : ["grids", "heroes", "logos", "icons"];
    const results = await Promise.all(kinds.map(async (kind) => {
      try {
        const payload = await sgdbGet(kind + "/game/" + encodeURIComponent(id));
        return [kind, Array.isArray(payload && payload.data) ? payload.data : []];
      } catch (_) {
        return [kind, []];
      }
    }));
    const map = Object.fromEntries(results);
    const safe = (list) => (list || []).filter((item) => item && !item.nsfw && !item.humor && /^https?:\/\//i.test(item.url || ""));
    const grids = safe(map.grids);
    const styleRank = { no_logo: 0, alternate: 1, black_logo: 2, white_logo: 2, material: 3 };
    grids.sort((a, b) => (styleRank[a.style] ?? 9) - (styleRank[b.style] ?? 9));
    const covers = [];
    const clean = grids.filter((item) => item.style === "no_logo" || item.style === "alternate");
    for (const item of clean.length ? clean : grids) {
      if (item.url && covers.indexOf(item.url) === -1) covers.push(item.url);
    }
    const heroes = safe(map.heroes).map((item) => item.url).filter(Boolean);
    const logos = safe(map.logos).sort((a, b) => (a.style === "official" ? 0 : 1) - (b.style === "official" ? 0 : 1)).map((item) => item.url).filter(Boolean);
    const icons = safe(map.icons).map((item) => item.url).filter(Boolean);
    return {
      ok: true,
      id,
      name: matchedName || title,
      year: matchedYear || 0,
      cover: covers[0] || "",
      boxFront: covers.slice(0, 8),
      fanartBackground: heroes.slice(0, 8),
      clearLogo: logos.slice(0, 8),
      icons: icons.slice(0, 4)
    };
  } catch (error) {
    return { ok: false, error: "request_failed", status: error && error.status };
  }
}

async function tgdbGet(path, params) {
  const url = TGDB_BASE + path + "?" + queryString(Object.assign({ apikey: TGDB_KEY }, params || {}));
  return fetchJson(url, { headers: { Accept: "application/json" } });
}

function youtubeUrl(value) {
  const raw = String(value || "").trim();
  if (!raw) return "";
  if (/^https?:\/\//i.test(raw)) {
    const watch = raw.match(/[?&]v=([A-Za-z0-9_-]{6,})/);
    if (watch) return "https://www.youtube.com/watch?v=" + watch[1];
    const short = raw.match(/youtu\.be\/([A-Za-z0-9_-]{6,})/);
    if (short) return "https://www.youtube.com/watch?v=" + short[1];
    return raw;
  }
  if (/^[A-Za-z0-9_-]{6,}$/.test(raw)) return "https://www.youtube.com/watch?v=" + raw;
  return "";
}

function chooseTgdbGame(games, target) {
  const wanted = compactTitle(target.title);
  const platformId = target.platformId;
  const ranked = (games || []).map((game) => {
    const compact = compactTitle(game.game_title);
    let score = 0;
    if (compact === wanted) score += 100;
    else if (compact.startsWith(wanted) || wanted.startsWith(compact)) score += 55;
    else if (compact.includes(wanted) || wanted.includes(compact)) score += 20;
    if (platformId && Number(game.platform) === platformId) score += 80;
    else if (!platformId && target.platformName) {
      const entry = TGDB_PLATFORMS[String(game.platform || "")] || {};
      score += Math.round(platformScore(target.platformName, entry.name, entry.alias) * 60);
    }
    const gameYear = yearOf(game.release_date);
    if (gameYear && target.year) score -= Math.min(6, Math.abs(gameYear - target.year));
    if (Number(game.region_id) === 1) score += 2;
    return { game, score, compact, exact: compact === wanted, platformMatch: !platformId || Number(game.platform) === platformId };
  }).sort((a, b) => b.score - a.score);
  const best = ranked[0];
  if (!best) return null;
  if (best.exact && best.platformMatch) return best.game;
  if (best.platformMatch && (best.compact.startsWith(wanted) || wanted.startsWith(best.compact)) && best.score >= 55) return best.game;
  return null;
}

async function fetchTgdb(title, platformName, platform, year, options) {
  if (!TGDB_KEY || !title) return { ok: false, skipped: "missing_key" };
  const opts = options || {};
  try {
    const platformId = resolveTgdbPlatform(platformName, platform);
    const fields = "players,publishers,genres,overview,rating,platform,coop,youtube,developers,release_date,alternates";
    const params = { name: title, fields, include: "platform" };
    if (platformId) params["filter[platform]"] = String(platformId);
    let search = await tgdbGet("Games/ByGameName", params);
    let games = (search && search.data && search.data.games) || [];
    if (!games.length && platformId) {
      delete params["filter[platform]"];
      search = await tgdbGet("Games/ByGameName", params);
      games = (search && search.data && search.data.games) || [];
    }
    if (!games.length) return { ok: false, error: "not_found", platformId };
    const chosen = chooseTgdbGame(games, { title, platformId, platformName, year });
    if (!chosen) return { ok: false, error: "no_match", platformId };

    let imageMap = {};
    let imageBase = "https://cdn.thegamesdb.net/images/original/";
    try {
      const images = await tgdbGet("Games/Images", { games_id: String(chosen.id) });
      const data = images && images.data;
      imageBase = (data && data.base_url && data.base_url.original) || imageBase;
      const list = data && data.images && data.images[String(chosen.id)];
      imageMap = Array.isArray(list) ? list : [];
    } catch (_) { /* metadata still useful without images */ }

    const build = (filename) => filename ? imageBase + String(filename).replace(/^\/+/, "") : "";
    const groups = { boxart: [], fanart: [], banner: [], screenshot: [], titlescreen: [], clearlogo: [] };
    for (const image of imageMap) {
      const type = String(image && image.type || "");
      const url = build(image && image.filename);
      if (!url || !groups[type]) continue;
      groups[type].push({ side: image.side || "", url });
    }
    const front = groups.boxart.filter((item) => item.side === "front").map((item) => item.url);
    const allBoxart = groups.boxart.map((item) => item.url);
    const screenshots = groups.screenshot.map((item) => item.url);
    let videoUrl = youtubeUrl(chosen.youtube);
    if (!videoUrl && !opts.coverOnly) {
      try {
        const videos = await tgdbGet("Games/Videos", { games_id: String(chosen.id) });
        const data = videos && videos.data;
        const list = data && data.videos && data.videos[String(chosen.id)];
        if (Array.isArray(list) && list.length) {
          const base = data.base_url || "https://cdn.thegamesdb.net/";
          videoUrl = base + String(list[0].filename || "").replace(/^\/+/, "");
        }
      } catch (_) { /* video is optional */ }
    }
    const names = (ids, map) => (Array.isArray(ids) ? ids : [])
      .map((id) => map[String(id)] || "")
      .filter(Boolean);
    const genres = names(chosen.genres, TGDB_GENRES);
    const developers = names(chosen.developers, TGDB_DEVELOPERS);
    const publishers = names(chosen.publishers, TGDB_PUBLISHERS);
    const players = Number(chosen.players);
    const coopRaw = String(chosen.coop || "").trim().toLowerCase();
    const cooperative = coopRaw === "yes" || coopRaw === "true" || coopRaw === "1";
    return {
      ok: true,
      id: Number(chosen.id),
      data: {
        overview: String(chosen.overview || "").trim(),
        genres,
        developer: developers.join(", "),
        developers,
        publisher: publishers.join(", "),
        publishers,
        year: yearOf(chosen.release_date),
        maxPlayers: Number.isFinite(players) && players > 0 ? players : null,
        cooperative,
        videoUrl,
        cover: front[0] || allBoxart[0] || "",
        boxFront: [...new Set([...front, ...allBoxart])].slice(0, 8),
        fanartBackground: groups.fanart.map((item) => item.url).slice(0, 10),
        banner: groups.banner.map((item) => item.url).slice(0, 4),
        clearLogo: groups.clearlogo.map((item) => item.url).slice(0, 6),
        screenshotGameplay: screenshots.slice(0, 30),
        screenshotTitle: groups.titlescreen.map((item) => item.url).slice(0, 4),
        alternates: Array.isArray(chosen.alternates) ? chosen.alternates : []
      }
    };
  } catch (error) {
    return { ok: false, error: "request_failed", status: error && error.status };
  }
}

function dedupe(list) {
  return [...new Set((list || []).filter(Boolean))];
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
  const title = String(requestUrl.searchParams.get("title") || "").trim().slice(0, 180);
  const platformName = String(requestUrl.searchParams.get("platformName") || "").trim().slice(0, 120);
  const platform = String(requestUrl.searchParams.get("platform") || "").trim().slice(0, 60);
  const year = Number(requestUrl.searchParams.get("year")) || 0;
  const sgdbId = Number(requestUrl.searchParams.get("sgdbId")) || 0;
  if (!title) {
    res.statusCode = 400;
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.end(JSON.stringify({ ok: false, error: "missing_title" }));
    return;
  }
  const query = { title, platform, platformName, year };
  if (sgdbId) query.sgdbId = sgdbId;
  // Selections made from SteamGridDB search are cached by their SGDB id so a
  // different title string can never resolve to the wrong game.
  const key = sgdbId ? "sgdb:" + sgdbId : cacheKey(query);
  const cached = await getCachedGame(key);

  function respond(providers, data, cacheState) {
    res.statusCode = 200;
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    // Never cache metadata/artwork URL maps on the user's device. Provider
    // responses may still be cached on Vercel's edge to protect API quotas.
    res.setHeader("Cache-Control", "private, no-store, max-age=0");
    res.setHeader("Vercel-CDN-Cache-Control", "public, s-maxage=86400, stale-while-revalidate=604800");
    res.setHeader("CDN-Cache-Control", "public, s-maxage=86400, stale-while-revalidate=604800");
    res.setHeader("X-RomShelf-Cache", cacheState);
    res.end(JSON.stringify({
      ok: true,
      query,
      providers,
      data,
      cached: cacheState === "hit" || cacheState === "stale"
    }));
  }

  // 1) Shared persistent cache (Supabase game_cache): every game opened by
  //    any user is stored once and answered instantly for everyone else.
  if (cached && !cached.stale) {
    respond(cached.providers, cached.payload, "hit");
    return;
  }

  // Providers are only needed on a miss or when refreshing a stale row.
  if (!SGDB_KEY && !TGDB_KEY) {
    if (cached) {
      respond(cached.providers, cached.payload, "stale");
      return;
    }
    res.statusCode = 503;
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.setHeader("Cache-Control", "no-store");
    res.end(JSON.stringify({ ok: false, error: "provider_keys_not_configured" }));
    return;
  }
  const [sgdb, tgdb] = await Promise.all([
    fetchSgdb(title, year, sgdbId ? { sgdbId } : undefined),
    fetchTgdb(title, platformName, platform, year)
  ]);
  const used = [];
  if (sgdb && sgdb.ok) used.push("steamgriddb");
  if (tgdb && tgdb.ok) used.push("thegamesdb");
  if (!used.length) {
    // Providers failed transiently: serve the stale cached copy when present
    // so the game page keeps working even during an outage.
    if (cached) {
      respond(cached.providers, cached.payload, "stale");
      return;
    }
    res.statusCode = 502;
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.setHeader("Cache-Control", "no-store");
    res.end(JSON.stringify({ ok: false, error: "providers_unavailable", providers: { steamgriddb: sgdb && sgdb.error || "skipped", thegamesdb: tgdb && tgdb.error || "skipped" } }));
    return;
  }
  const data = {};
  if (tgdb && tgdb.ok) {
    Object.assign(data, tgdb.data);
    if (!data.year && tgdb.year) data.year = tgdb.year;
  }
  if (sgdb && sgdb.ok) {
    data.cover = sgdb.cover || data.cover || "";
    data.boxFront = dedupe([...(sgdb.boxFront || []), ...(data.boxFront || [])]).slice(0, 10);
    if (!data.cover && data.boxFront.length) data.cover = data.boxFront[0];
    data.clearLogo = dedupe([...(sgdb.clearLogo || []), ...(data.clearLogo || [])]).slice(0, 10);
    data.fanartBackground = dedupe([...(sgdb.fanartBackground || []), ...(data.fanartBackground || [])]).slice(0, 12);
    data.icons = sgdb.icons || [];
    if (!data.year && sgdb.year) data.year = sgdb.year;
  }
  // Store the merged result (metadata + artwork URLs) for every later user.
  const stored = await putCachedGame(key, {
    title,
    platform,
    platformName,
    year,
    payload: data,
    providers: used
  });
  respond(used, data, stored ? "stored" : "miss");
};

// Shared with /api/game-art (catalog covers). Vercel treats module.exports as
// the function handler; additional properties are still available to require().
module.exports.fetchSgdb = fetchSgdb;
module.exports.fetchTgdb = fetchTgdb;