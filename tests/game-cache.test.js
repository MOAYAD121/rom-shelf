"use strict";

/* Shared server-side game cache (Supabase game_cache) + cache-aside flow of
 * /api/game-data and /api/game-art. */
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");

const SB = "https://cache-test.supabase.co";
const TGDB_PLATFORMS = require("../api/data/tgdb-platforms.json");
const SNES_ID = Number(Object.entries(TGDB_PLATFORMS)
  .find(([, entry]) => /super nintendo/i.test(entry.name))[0]);

function mockRes() {
  return {
    statusCode: 200,
    headers: {},
    body: "",
    setHeader(name, value) { this.headers[name.toLowerCase()] = value; },
    end(chunk) { if (chunk !== undefined) this.body += String(chunk); }
  };
}

function jsonResponse(value, status) {
  return { ok: (status || 200) < 400, status: status || 200, json: async () => value };
}

function createMockWorld(options) {
  const opts = options || {};
  const rows = opts.rows || new Map();
  const state = { providerCalls: 0, supabaseCalls: 0, rows };

  async function providerFetch(url) {
    const u = String(url);
    state.providerCalls += 1;
    if (opts.providersDown) return jsonResponse({}, 500);
    if (u.includes("steamgriddb.com")) {
      if (u.includes("search/autocomplete")) {
        return jsonResponse({ data: [{ id: 42, name: "Super Mario World", release_date: 644774400, verified: true }] });
      }
      if (u.includes("grids/game/42")) return jsonResponse({ data: [{ url: "https://cdn.sgdb.example/grid1.png", style: "no_logo" }] });
      if (u.includes("heroes/game/42")) return jsonResponse({ data: [{ url: "https://cdn.sgdb.example/hero.png" }] });
      if (u.includes("logos/game/42")) return jsonResponse({ data: [{ url: "https://cdn.sgdb.example/logo.png", style: "official" }] });
      if (u.includes("icons/game/42")) return jsonResponse({ data: [] });
    }
    if (u.includes("thegamesdb.net")) {
      if (u.includes("Games/ByGameName")) {
        return jsonResponse({
          data: {
            games: [{
              id: 7,
              game_title: "Super Mario World",
              platform: SNES_ID,
              release_date: "1990-11-21",
              overview: "A classic platformer.",
              players: 2,
              coop: "no",
              genres: [1],
              developers: [1],
              publishers: [1],
              youtube: "abc123XYZ",
              region_id: 1
            }]
          }
        });
      }
      if (u.includes("Games/Images")) {
        return jsonResponse({
          data: {
            base_url: { original: "https://cdn.tgdb.example/" },
            images: {
              "7": [
                { type: "boxart", side: "front", filename: "box.jpg" },
                { type: "screenshot", filename: "shot1.jpg" },
                { type: "screenshot", filename: "shot2.jpg" },
                { type: "clearlogo", filename: "logo.png" }
              ]
            }
          }
        });
      }
      if (u.includes("Games/Videos")) {
        return jsonResponse({ data: { base_url: "https://cdn.tgdb.example/", videos: { "7": [] } } });
      }
    }
    throw new Error("unexpected provider URL " + u);
  }

  async function supabaseFetch(url, init) {
    const request = init || {};
    state.supabaseCalls += 1;
    const parsed = new URL(String(url));
    if ((request.method || "GET") === "GET") {
      const raw = parsed.searchParams.get("cache_key") || "";
      const key = decodeURIComponent(raw.replace(/^eq\./, ""));
      const row = rows.get(key);
      return jsonResponse(row ? [row] : []);
    }
    if (request.method === "POST") {
      const row = JSON.parse(request.body);
      rows.set(row.cache_key, row);
      return jsonResponse([], 201);
    }
    throw new Error("unexpected supabase method " + request.method);
  }

  state.fetchImpl = async (url, init) => {
    const u = String(url);
    if (u.startsWith(SB)) return supabaseFetch(u, init);
    return providerFetch(u);
  };
  return state;
}

function enableCache() {
  process.env.SUPABASE_URL = SB;
  process.env.SUPABASE_SERVICE_ROLE_KEY = "service-role-key";
  process.env.STEAMGRIDDB_API_KEY = "sgdb-key";
  process.env.THEGAMESDB_API_KEY = "tgdb-key";
}

function freshHandlers() {
  for (const id of ["../api/_cache.js", "../api/game-data.js", "../api/game-art.js", "../api/_security.js"]) {
    delete require.cache[require.resolve(id)];
  }
  return {
    cache: require("../api/_cache.js"),
    gameData: require("../api/game-data.js"),
    gameArt: require("../api/game-art.js")
  };
}

async function call(handler, query) {
  const res = mockRes();
  const req = {
    method: "GET",
    url: "/api/" + (handler === undefined ? "" : "") + "?" + new URLSearchParams(query).toString(),
    headers: { origin: "http://127.0.0.1:8080" }
  };
  await handler(req, res);
  return { res, json: res.body ? JSON.parse(res.body) : null };
}

test("cache keys ignore region/revision noise and case", () => {
  enableCache();
  const { cache } = freshHandlers();
  const a = cache.cacheKey({ title: "Super Mario World (USA) [Rev 1]", platform: "snes" });
  const b = cache.cacheKey({ title: "super mario world", platform: "SNES" });
  assert.equal(a, "super mario world|snes");
  assert.equal(a, b);
  assert.equal(cache.cacheKey({ title: "Pokémon Red (Europe)", platform: "gb" }), "pokemon red|gb");
  assert.equal(cache.cacheKey({ title: "Some Game", platformName: "Super Nintendo" }), "some game|super nintendo");
  assert.equal(cache.TTL_DAYS, 45);
});

test("first user fills the shared cache; the next user is served without provider calls", async () => {
  enableCache();
  const world = createMockWorld();
  const originalFetch = globalThis.fetch;
  globalThis.fetch = world.fetchImpl;
  try {
    const { gameData, gameArt } = freshHandlers();
    const first = await call(gameData, {
      title: "Super Mario World (USA) [Rev 1]",
      platform: "snes",
      platformName: "Super Nintendo Entertainment System",
      year: "1990"
    });
    assert.equal(first.res.statusCode, 200);
    assert.equal(first.json.ok, true);
    assert.equal(first.json.cached, false);
    assert.equal(first.res.headers["x-romshelf-cache"], "stored");
    assert.ok(world.providerCalls > 0, "providers were called on the first request");
    assert.equal(world.rows.size, 1);
    const row = world.rows.get("super mario world|snes");
    assert.ok(row, "row stored under the normalized key");
    assert.equal(row.payload.overview, "A classic platformer.");
    assert.equal(row.payload.maxPlayers, 2);
    assert.match(row.payload.cover, /^https:\/\//);
    assert.ok(row.payload.screenshotGameplay.length >= 2);
    assert.ok(row.payload.videoUrl.includes("youtube.com/watch?v=abc123XYZ"));
    assert.deepEqual(row.providers.sort(), ["steamgriddb", "thegamesdb"]);

    // Second user searches a differently formatted title on the same platform.
    const before = world.providerCalls;
    const second = await call(gameData, {
      title: "super mario world",
      platform: "SNES",
      platformName: "Super Nintendo Entertainment System",
      year: "1990"
    });
    assert.equal(second.res.statusCode, 200);
    assert.equal(world.providerCalls, before, "no provider call on a cache hit");
    assert.equal(second.res.headers["x-romshelf-cache"], "hit");
    assert.equal(second.json.cached, true);
    assert.equal(second.json.data.overview, "A classic platformer.");
    assert.match(second.json.data.cover, /grid1\.png/);

    // Catalog artwork reuses the same cached payload.
    const art = await call(gameArt, { title: "Super Mario World", platform: "snes" });
    assert.equal(art.res.statusCode, 200);
    assert.equal(world.providerCalls, before, "art request also avoids providers");
    assert.equal(art.res.headers["x-romshelf-cache"], "hit");
    assert.match(art.json.cover, /^https:\/\//);
    assert.ok(art.json.covers.length >= 1);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("stale cached games keep working while providers are down", async () => {
  enableCache();
  const rows = new Map();
  rows.set("super mario world|snes", {
    cache_key: "super mario world|snes",
    payload: { overview: "Old but gold.", cover: "https://cdn.example/old.png" },
    providers: ["thegamesdb"],
    fetched_at: new Date(Date.now() - 90 * 86400000).toISOString(),
    expires_at: new Date(Date.now() - 86400000).toISOString()
  });
  const world = createMockWorld({ rows, providersDown: true });
  const originalFetch = globalThis.fetch;
  globalThis.fetch = world.fetchImpl;
  try {
    const { gameData } = freshHandlers();
    const result = await call(gameData, { title: "Super Mario World", platform: "snes" });
    assert.equal(result.res.statusCode, 200);
    assert.equal(result.res.headers["x-romshelf-cache"], "stale");
    assert.equal(result.json.cached, true);
    assert.equal(result.json.data.overview, "Old but gold.");
    assert.ok(world.providerCalls > 0, "a refresh was attempted");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Vercel Blob backend stores and serves games with no Supabase configured", async () => {
  delete process.env.SUPABASE_URL;
  delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  delete process.env.BLOB_STORE_ID;
  process.env.BLOB_READ_WRITE_TOKEN = "vercel_blob_rw_teststore123_s3cr3t";
  process.env.STEAMGRIDDB_API_KEY = "sgdb-key";
  process.env.THEGAMESDB_API_KEY = "tgdb-key";
  const world = createMockWorld();
  const blobFiles = new Map();
  const blobState = { puts: 0, gets: 0 };
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    const u = String(url);
    const request = init || {};
    if (u.startsWith("https://vercel.com/api/blob/")) {
      blobState.puts += 1;
      assert.equal(request.method, "PUT");
      assert.equal(request.headers.authorization, "Bearer vercel_blob_rw_teststore123_s3cr3t");
      assert.equal(request.headers["x-vercel-blob-store-id"], "teststore123");
      const pathname = new URL(u).searchParams.get("pathname");
      blobFiles.set(pathname, JSON.parse(request.body));
      return jsonResponse({ url: "https://teststore123.public.blob.vercel-storage.com/" + pathname });
    }
    if (u.startsWith("https://teststore123.public.blob.vercel-storage.com/")) {
      blobState.gets += 1;
      const pathname = new URL(u).pathname.replace(/^\//, "");
      const row = blobFiles.get(pathname);
      return row ? jsonResponse(row) : jsonResponse({}, 404);
    }
    return world.fetchImpl(u, request);
  };
  try {
    const { cache, gameData } = freshHandlers();
    assert.equal(cache.cacheBackend(), "blob");
    const query = { title: "Super Mario World", platform: "snes", platformName: "Super Nintendo Entertainment System", year: "1990" };
    const first = await call(gameData, query);
    assert.equal(first.res.statusCode, 200);
    assert.equal(first.res.headers["x-romshelf-cache"], "stored");
    assert.equal(blobState.puts, 1);
    assert.equal(blobFiles.size, 1);
    const [pathname, stored] = [...blobFiles.entries()][0];
    assert.match(pathname, /^game-cache\/v1\/[0-9a-f]{64}\.json$/);
    assert.equal(stored.cache_key, "super mario world|snes");
    assert.equal(stored.payload.overview, "A classic platformer.");

    const before = world.providerCalls;
    const second = await call(gameData, { title: "Super Mario World (USA)", platform: "SNES" });
    assert.equal(second.res.statusCode, 200);
    assert.equal(second.res.headers["x-romshelf-cache"], "hit");
    assert.equal(second.json.cached, true);
    assert.equal(second.json.data.overview, "A classic platformer.");
    assert.equal(world.providerCalls, before, "blob hit avoids provider calls");
    assert.ok(blobState.gets >= 2);
  } finally {
    globalThis.fetch = originalFetch;
    delete process.env.BLOB_READ_WRITE_TOKEN;
  }
});

test("cache is optional: without Supabase or Blob env vars the API works as before", async () => {
  delete process.env.SUPABASE_URL;
  delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  delete process.env.BLOB_READ_WRITE_TOKEN;
  delete process.env.BLOB_STORE_ID;
  process.env.STEAMGRIDDB_API_KEY = "sgdb-key";
  process.env.THEGAMESDB_API_KEY = "tgdb-key";
  const world = createMockWorld();
  const originalFetch = globalThis.fetch;
  globalThis.fetch = world.fetchImpl;
  try {
    const { cache, gameData } = freshHandlers();
    assert.equal(cache.cacheEnabled(), false);
    assert.equal(await cache.getCachedGame("super mario world|snes"), null);
    assert.equal(await cache.putCachedGame("super mario world|snes", { payload: {} }), false);
    const result = await call(gameData, {
      title: "Super Mario World",
      platform: "snes",
      platformName: "Super Nintendo Entertainment System"
    });
    assert.equal(result.res.statusCode, 200);
    assert.equal(result.json.ok, true);
    assert.equal(result.res.headers["x-romshelf-cache"], "miss");
    assert.equal(world.supabaseCalls, 0, "no Supabase request without configuration");
    assert.ok(world.providerCalls > 0);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("schema and docs ship the shared game_cache table and env vars", () => {
  const fs = require("node:fs");
  const root = path.join(__dirname, "..");
  const sql = fs.readFileSync(path.join(root, "supabase/schema.sql"), "utf8");
  assert.match(sql, /create table if not exists public\.game_cache/);
  assert.match(sql, /enable row level security/);
  assert.match(sql, /revoke all on public\.game_cache from anon, authenticated/);
  assert.match(sql, /grant select, insert, update, delete on public\.game_cache to service_role/);
  const cacheSource = fs.readFileSync(path.join(root, "api/_cache.js"), "utf8");
  assert.match(cacheSource, /SUPABASE_SERVICE_ROLE_KEY/);
  assert.match(cacheSource, /on_conflict=cache_key/);
  assert.match(cacheSource, /BLOB_READ_WRITE_TOKEN/);
  assert.match(cacheSource, /public\.blob\.vercel-storage\.com/);
  const readme = fs.readFileSync(path.join(root, "README.md"), "utf8");
  const supabaseDoc = fs.readFileSync(path.join(root, "docs/supabase-vercel.md"), "utf8");
  assert.match(readme, /game_cache/);
  assert.match(supabaseDoc, /SUPABASE_SERVICE_ROLE_KEY/);
  assert.ok(readme.includes("Vercel Blob") || supabaseDoc.includes("BLOB_READ_WRITE_TOKEN"));
});
