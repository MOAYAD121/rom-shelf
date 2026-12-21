/* ROM Shelf — lightweight catalog cover resolver.
 *
 * Returns only a clean cover for classic-catalog cards so the catalog can use
 * the same source chain as the game page (SteamGridDB clean grid -> TheGamesDB
 * boxart -> client LaunchBox fallback) without downloading full metadata or
 * loading a video. API keys stay server-side.
 */
"use strict";

const { fetchSgdb, fetchTgdb } = require("./game-data.js");
const { guard } = require("./_security.js");
const { cacheKey, getCachedGame } = require("./_cache.js");

const SGDB_KEY = String(process.env.STEAMGRIDDB_API_KEY || "").trim();
const TGDB_KEY = String(process.env.THEGAMESDB_API_KEY || "").trim();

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
    res.setHeader("Cache-Control", "no-store");
    res.end(JSON.stringify({ ok: false, error: "missing_title" }));
    return;
  }
  // Shared persistent cache: when the full game page already stored this
  // title, reuse its artwork URLs instead of calling the providers again.
  const cached = await getCachedGame(sgdbId ? "sgdb:" + sgdbId : cacheKey({ title, platform, platformName }));
  if (cached && cached.payload) {
    const boxFront = Array.isArray(cached.payload.boxFront)
      ? cached.payload.boxFront.filter((url) => typeof url === "string" && url)
      : [];
    const cover = String(cached.payload.cover || boxFront[0] || "");
    if (cover) {
      res.statusCode = 200;
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.setHeader("Cache-Control", "private, no-store, max-age=0");
      res.setHeader("Vercel-CDN-Cache-Control", "public, s-maxage=604800, stale-while-revalidate=86400");
      res.setHeader("CDN-Cache-Control", "public, s-maxage=604800, stale-while-revalidate=86400");
      res.setHeader("X-RomShelf-Cache", "hit");
      res.end(JSON.stringify({
        ok: true,
        query: { title, platform, platformName, year },
        cover,
        covers: boxFront.length ? boxFront : [cover],
        source: cached.providers.includes("steamgriddb") ? "steamgriddb" : (cached.providers[0] || ""),
        provider: null,
        cached: true
      }));
      return;
    }
  }

  if (!SGDB_KEY && !TGDB_KEY) {
    res.statusCode = 503;
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.setHeader("Cache-Control", "no-store");
    res.end(JSON.stringify({ ok: false, error: "provider_keys_not_configured" }));
    return;
  }

  let cover = "";
  let covers = [];
  let source = "";
  let providerId = 0;
  let providerName = "";
  let errors = [];

  try {
    if (SGDB_KEY) {
      const sgdb = await fetchSgdb(title, year, sgdbId ? { coverOnly: true, sgdbId } : { coverOnly: true });
      if (sgdb && sgdb.ok && sgdb.cover) {
        cover = sgdb.cover;
        covers = Array.isArray(sgdb.boxFront) ? sgdb.boxFront : [sgdb.cover];
        source = "steamgriddb";
        providerId = sgdb.id || 0;
        providerName = sgdb.name || "";
      } else if (sgdb && sgdb.error) {
        errors.push("steamgriddb:" + sgdb.error);
      }
    }
    if (!cover && TGDB_KEY) {
      const tgdb = await fetchTgdb(title, platformName, platform, year, { coverOnly: true });
      if (tgdb && tgdb.ok && tgdb.data && tgdb.data.cover) {
        cover = tgdb.data.cover;
        covers = Array.isArray(tgdb.data.boxFront) ? tgdb.data.boxFront : [tgdb.data.cover];
        source = "thegamesdb";
        providerId = tgdb.id || 0;
        providerName = title;
      } else if (tgdb && tgdb.error) {
        errors.push("thegamesdb:" + tgdb.error);
      }
    }
  } catch (error) {
    errors.push("request_failed");
  }

  res.statusCode = 200;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  // The browser must not keep a persistent URL map; the image files themselves
  // are fetched with no-store by the Service Worker and fresh per-session URLs.
  res.setHeader("Cache-Control", "private, no-store, max-age=0");
  res.setHeader(
    "Vercel-CDN-Cache-Control",
    cover
      ? "public, s-maxage=604800, stale-while-revalidate=86400"
      : "public, s-maxage=3600, stale-while-revalidate=600"
  );
  res.setHeader(
    "CDN-Cache-Control",
    cover
      ? "public, s-maxage=604800, stale-while-revalidate=86400"
      : "public, s-maxage=3600, stale-while-revalidate=600"
  );
  res.setHeader("X-RomShelf-Cache", "miss");
  res.end(JSON.stringify({
    ok: true,
    query: { title, platform, platformName, year },
    cover,
    covers,
    source,
    provider: source ? { id: providerId, name: providerName } : null,
    errors: errors.length ? errors : undefined
  }));
};