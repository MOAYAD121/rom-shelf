/* ROM Shelf — shared persistent metadata cache.
 *
 * Every game a user opens is fetched once from the providers
 * (SteamGridDB / TheGamesDB). The merged result — descriptions, genres,
 * screenshots, video links, artwork URLs, player counts… — is stored so every
 * later user gets the same data in milliseconds without spending provider
 * quota. Only metadata + URLs are stored; image bytes never are.
 *
 * Two free backends are supported (auto-detected, no configuration needed
 * when the environment variables are present):
 *
 *   1. Supabase Postgres (table `game_cache`):
 *        SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY
 *   2. Vercel Blob (public store, one JSON file per game, CDN-served):
 *        BLOB_READ_WRITE_TOKEN (+ BLOB_STORE_ID, or parsed from the token)
 *
 * The cache is strictly best-effort: when neither backend is configured, or
 * the backend is slow/unreachable, every helper returns null/false and the
 * API keeps working exactly as before.
 */
"use strict";

const crypto = require("node:crypto");

const TABLE = "game_cache";
const TTL_DAYS = 45;
const TTL_MS = TTL_DAYS * 24 * 60 * 60 * 1000;
const TIMEOUT_MS = 2200;
const BLOB_API_URL = "https://vercel.com/api/blob/";
const BLOB_API_VERSION = "13";
const BLOB_PREFIX = "game-cache/v1/";
const BLOB_CACHE_MAX_AGE = 300;

function supabaseConfig() {
  const url = String(process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || "")
    .trim()
    .replace(/\/+$/, "");
  const key = String(
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.SUPABASE_SERVICE_KEY ||
    ""
  ).trim();
  if (!/^https?:\/\//i.test(url) || !key) return null;
  return { url, key };
}

function blobConfig() {
  const token = String(process.env.BLOB_READ_WRITE_TOKEN || "").trim();
  if (!token) return null;
  let storeId = String(process.env.BLOB_STORE_ID || "").trim();
  if (!storeId) {
    const parts = token.split("_");
    storeId = parts[3] || "";
  }
  storeId = storeId.replace(/^store_/, "");
  if (!storeId) return null;
  return { token, storeId };
}

/** "supabase" | "blob" | null */
function cacheBackend() {
  if (supabaseConfig()) return "supabase";
  if (blobConfig()) return "blob";
  return null;
}

function cacheEnabled() {
  return cacheBackend() !== null;
}

/** Lowercases, strips accents/brackets/region/revision noise and punctuation. */
function normalizeKeyPart(value) {
  return String(value || "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\[[^\]]*\]|\([^)]*\)|\{[^}]*\}/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}

/**
 * Canonical lookup key shared by every user: normalized title + platform.
 * "Super Mario World (USA) [Rev 1]" on snes and "Super Mario World" on snes
 * resolve to the same row; the year is only a ranking hint for providers.
 */
function cacheKey(input) {
  const data = input || {};
  const title = normalizeKeyPart(data.title);
  const platform = normalizeKeyPart(data.platform) || normalizeKeyPart(data.platformName);
  return (title || "untitled") + "|" + (platform || "any");
}

function buildRow(key, entry) {
  const data = entry || {};
  const now = new Date();
  return {
    cache_key: key,
    title: String(data.title || "").slice(0, 180),
    platform: String(data.platform || "").slice(0, 60),
    platform_name: String(data.platformName || "").slice(0, 120),
    year: Number(data.year) || 0,
    payload: data.payload && typeof data.payload === "object" ? data.payload : {},
    providers: Array.isArray(data.providers) ? data.providers : [],
    fetched_at: now.toISOString(),
    expires_at: new Date(now.getTime() + TTL_MS).toISOString()
  };
}

function rowToEntry(row, key) {
  if (!row || typeof row !== "object" || !row.payload || typeof row.payload !== "object") return null;
  if (row.cache_key && row.cache_key !== key) return null;
  const expiresAt = row.expires_at ? Date.parse(row.expires_at) : 0;
  return {
    payload: row.payload,
    providers: Array.isArray(row.providers) ? row.providers : [],
    fetchedAt: row.fetched_at || "",
    stale: !expiresAt || expiresAt <= Date.now()
  };
}

async function timedFetch(url, options) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    return await fetch(url, Object.assign({}, options || {}, { signal: controller.signal }));
  } finally {
    clearTimeout(timer);
  }
}

/* ------------------------------- Supabase ------------------------------- */

async function supabaseRequest(cfg, path, options) {
  return timedFetch(cfg.url + "/rest/v1/" + path, Object.assign({}, options || {}, {
    headers: Object.assign({
      apikey: cfg.key,
      Authorization: "Bearer " + cfg.key,
      Accept: "application/json"
    }, (options && options.headers) || {})
  }));
}

async function getFromSupabase(cfg, key) {
  try {
    const response = await supabaseRequest(
      cfg,
      TABLE + "?cache_key=eq." + encodeURIComponent(key) +
      "&select=payload,providers,fetched_at,expires_at",
      { method: "GET" }
    );
    if (!response || !response.ok) return null;
    const rows = await response.json();
    const row = Array.isArray(rows) ? rows[0] : null;
    return rowToEntry(row, key);
  } catch (_) {
    return null;
  }
}

async function putToSupabase(cfg, row) {
  try {
    const response = await supabaseRequest(cfg, TABLE + "?on_conflict=cache_key", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Prefer: "resolution=merge-duplicates,return=minimal"
      },
      body: JSON.stringify(row)
    });
    return Boolean(response && response.ok);
  } catch (_) {
    return false;
  }
}

/* ------------------------------ Vercel Blob ------------------------------ */

function blobPath(key) {
  return BLOB_PREFIX + crypto.createHash("sha256").update(key).digest("hex") + ".json";
}

function blobPublicUrl(cfg, pathname) {
  return "https://" + cfg.storeId.toLowerCase() + ".public.blob.vercel-storage.com/" + pathname;
}

async function getFromBlob(cfg, key) {
  try {
    const response = await timedFetch(blobPublicUrl(cfg, blobPath(key)), {
      method: "GET",
      cache: "no-store",
      headers: { Accept: "application/json" }
    });
    if (!response || !response.ok) return null;
    const row = await response.json();
    return rowToEntry(row, key);
  } catch (_) {
    return null;
  }
}

async function putToBlob(cfg, row) {
  try {
    const pathname = blobPath(row.cache_key);
    const response = await timedFetch(BLOB_API_URL + "?pathname=" + encodeURIComponent(pathname), {
      method: "PUT",
      headers: {
        authorization: "Bearer " + cfg.token,
        "x-api-version": BLOB_API_VERSION,
        "x-vercel-blob-store-id": cfg.storeId,
        "x-vercel-blob-access": "public",
        "x-add-random-suffix": "0",
        "x-allow-overwrite": "1",
        "x-content-type": "application/json",
        "x-cache-control-max-age": String(BLOB_CACHE_MAX_AGE)
      },
      body: JSON.stringify(row)
    });
    return Boolean(response && response.ok);
  } catch (_) {
    return false;
  }
}

/* --------------------------------- API ---------------------------------- */

/**
 * Returns { payload, providers, stale, fetchedAt } or null.
 * `stale` rows are still returned: callers refresh them but fall back to them
 * when the providers are unavailable.
 */
async function getCachedGame(key) {
  const supabase = supabaseConfig();
  if (supabase) return getFromSupabase(supabase, key);
  const blob = blobConfig();
  if (blob) return getFromBlob(blob, key);
  return null;
}

/** Upserts the merged provider payload. Returns true when stored. */
async function putCachedGame(key, entry) {
  const row = buildRow(key, entry);
  const supabase = supabaseConfig();
  if (supabase) return putToSupabase(supabase, row);
  const blob = blobConfig();
  if (blob) return putToBlob(blob, row);
  return false;
}

module.exports = {
  cacheEnabled,
  cacheBackend,
  cacheKey,
  normalizeKeyPart,
  getCachedGame,
  putCachedGame,
  blobPath,
  TTL_DAYS
};
