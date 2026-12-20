/* ROM Shelf — shared persistent metadata cache (Supabase Postgres).
 *
 * Every game a user opens is fetched once from the providers
 * (SteamGridDB / TheGamesDB). The merged result — descriptions, genres,
 * screenshots, video links, artwork URLs, player counts… — is stored in the
 * `game_cache` table so every later user gets the same data in milliseconds
 * without spending provider quota.
 *
 * Configuration (Vercel environment variables, server-side only):
 *   SUPABASE_URL                 https://<project>.supabase.co
 *   SUPABASE_SERVICE_ROLE_KEY    service_role key — NEVER exposed to browsers
 *
 * The cache is strictly best-effort: when the variables are missing or
 * Supabase is slow/unreachable every helper returns null/false and the API
 * keeps working exactly as before.
 */
"use strict";

const TABLE = "game_cache";
const TTL_DAYS = 45;
const TTL_MS = TTL_DAYS * 24 * 60 * 60 * 1000;
const TIMEOUT_MS = 2200;

function config() {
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

function cacheEnabled() {
  return Boolean(config());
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

async function supabaseRequest(path, options) {
  const cfg = config();
  if (!cfg) return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const response = await fetch(cfg.url + "/rest/v1/" + path, Object.assign({}, options || {}, {
      signal: controller.signal,
      headers: Object.assign({
        apikey: cfg.key,
        Authorization: "Bearer " + cfg.key,
        Accept: "application/json"
      }, (options && options.headers) || {})
    }));
    return response;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Returns { payload, providers, stale, fetchedAt } or null.
 * `stale` rows are still returned: callers refresh them but fall back to them
 * when the providers are unavailable.
 */
async function getCachedGame(key) {
  if (!config()) return null;
  try {
    const response = await supabaseRequest(
      TABLE + "?cache_key=eq." + encodeURIComponent(key) +
      "&select=payload,providers,fetched_at,expires_at",
      { method: "GET" }
    );
    if (!response || !response.ok) return null;
    const rows = await response.json();
    const row = Array.isArray(rows) ? rows[0] : null;
    if (!row || !row.payload || typeof row.payload !== "object") return null;
    const expiresAt = row.expires_at ? Date.parse(row.expires_at) : 0;
    return {
      payload: row.payload,
      providers: Array.isArray(row.providers) ? row.providers : [],
      fetchedAt: row.fetched_at || "",
      stale: !expiresAt || expiresAt <= Date.now()
    };
  } catch (_) {
    return null;
  }
}

/** Upserts the merged provider payload. Returns true when stored. */
async function putCachedGame(key, entry) {
  if (!config()) return false;
  const data = entry || {};
  const now = new Date();
  const row = {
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
  try {
    const response = await supabaseRequest(TABLE + "?on_conflict=cache_key", {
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

module.exports = {
  cacheEnabled,
  cacheKey,
  normalizeKeyPart,
  getCachedGame,
  putCachedGame,
  TTL_DAYS
};
