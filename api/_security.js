/* ROM Shelf — shared request guard for the public serverless API routes.
 *
 * The metadata proxy uses the owner's SteamGridDB/TheGamesDB quotas, so it
 * must only answer the app itself:
 *   - the deployed web app          https://rom-shelf.vercel.app (+ previews)
 *   - local development / PWA       http://127.0.0.1:<port>, http://localhost:<port>
 *   - the Android WebView shell     https://localhost
 * Requests from any other browser origin are rejected with 403 and never
 * receive CORS headers. A small in-memory rate limiter caps abuse from
 * scripted clients inside one warm serverless instance.
 */
"use strict";

const ALLOWED_HOSTS = [
  "rom-shelf.vercel.app",
  "localhost",
  "127.0.0.1",
  "[::1]"
];

function isAllowedOrigin(origin) {
  let url;
  try {
    url = new URL(origin);
  } catch (_) {
    return false;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return false;
  const host = url.hostname.toLowerCase();
  if (ALLOWED_HOSTS.includes(host)) return true;
  // Vercel preview deployments of the same project: rom-shelf-<hash>.vercel.app
  if (url.protocol === "https:" && /^rom-shelf-[a-z0-9-]+\.vercel\.app$/.test(host)) return true;
  return false;
}

const WINDOW_MS = 60_000;
const MAX_REQUESTS = 90;
const hits = new Map();

function clientKey(req) {
  const forwarded = req.headers && (req.headers["x-forwarded-for"] || req.headers["x-real-ip"]);
  const first = Array.isArray(forwarded) ? forwarded[0] : String(forwarded || "");
  return first.split(",")[0].trim() || "local";
}

function isRateLimited(req) {
  // Loopback origins are the owner's own desktop/dev builds: no limit.
  const origin = originOf(req);
  if (origin && /^https?:\/\/(?:127\.0\.0\.1|localhost|\[::1\])(?::\d+)?$/i.test(origin)) return false;
  const now = Date.now();
  const key = clientKey(req);
  let bucket = hits.get(key);
  if (!bucket || now - bucket.start > WINDOW_MS) {
    bucket = { start: now, count: 0 };
    hits.set(key, bucket);
  }
  bucket.count += 1;
  if (hits.size > 5000) {
    for (const [entry, value] of hits) {
      if (now - value.start > WINDOW_MS) hits.delete(entry);
    }
  }
  return bucket.count > MAX_REQUESTS;
}

function originOf(req) {
  const value = req.headers && req.headers.origin;
  return typeof value === "string" ? value.trim() : "";
}

/**
 * Applies CORS + origin allow-list + rate limit.
 * Returns true when the request may continue, false after an error response
 * has already been written.
 */
function guard(req, res) {
  const origin = originOf(req);
  res.setHeader("Vary", "Origin");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("X-Frame-Options", "DENY");

  if (req.method === "OPTIONS") {
    if (origin && !isAllowedOrigin(origin)) {
      res.statusCode = 403;
      res.end();
      return false;
    }
    if (origin) res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Access-Control-Allow-Methods", "GET, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type");
    res.statusCode = 204;
    res.end();
    return false;
  }

  // Browsers always send Origin on cross-origin API calls. When it is present
  // it must be one of our own app origins; otherwise refuse outright so the
  // owner's provider keys cannot be used as a free proxy by other sites.
  if (origin) {
    if (!isAllowedOrigin(origin)) {
      res.statusCode = 403;
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.setHeader("Cache-Control", "no-store");
      res.end(JSON.stringify({ ok: false, error: "origin_not_allowed" }));
      return false;
    }
    res.setHeader("Access-Control-Allow-Origin", origin);
  }

  if (isRateLimited(req)) {
    res.statusCode = 429;
    res.setHeader("Retry-After", "60");
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.setHeader("Cache-Control", "no-store");
    res.end(JSON.stringify({ ok: false, error: "rate_limited" }));
    return false;
  }
  return true;
}

module.exports = { guard, isAllowedOrigin, isRateLimited, _resetRateLimit: () => hits.clear() };
