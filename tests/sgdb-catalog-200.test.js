"use strict";

/* ROM Shelf 2.0 — SteamGridDB search-driven catalog, Readex Pro font, landing
 * site and lean packages. */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const root = path.join(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");

function mockRes() {
  return {
    statusCode: 200, headers: {}, body: "",
    setHeader(name, value) { this.headers[name.toLowerCase()] = value; },
    end(chunk) { if (chunk !== undefined) this.body += String(chunk); }
  };
}

function freshRequire(id) {
  delete require.cache[require.resolve(id)];
  return require(id);
}

test("SteamGridDB search endpoint returns mapped games and protects the key", async () => {
  const savedKey = process.env.STEAMGRIDDB_API_KEY;
  const savedFetch = globalThis.fetch;
  process.env.STEAMGRIDDB_API_KEY = "sgdb-test-key";
  globalThis.fetch = async (url, init) => {
    assert.match(String(url), /steamgriddb\.com\/api\/v2\/search\/autocomplete\/super%20mario/);
    assert.equal(init.headers.Authorization, "Bearer sgdb-test-key");
    return {
      ok: true,
      json: async () => ({ data: [
        { id: 42, name: "Super Mario World", release_date: 644774400, verified: true },
        { id: 0, name: "Broken row" }
      ] })
    };
  };
  try {
    const handler = freshRequire("../api/sgdb-search.js");
    const res = mockRes();
    await handler({ method: "GET", url: "/api/sgdb-search?q=super%20mario", headers: { origin: "http://127.0.0.1:8080" } }, res);
    assert.equal(res.statusCode, 200);
    const body = JSON.parse(res.body);
    assert.equal(body.ok, true);
    assert.equal(body.games.length, 1);
    assert.equal(body.games[0].id, 42);
    assert.equal(body.games[0].name, "Super Mario World");
    assert.ok(body.games[0].year >= 1990);
    assert.match(res.headers["vercel-cdn-cache-control"], /s-maxage=604800/);
    assert.equal(res.body.includes("sgdb-test-key"), false);

    const missing = mockRes();
    await handler({ method: "GET", url: "/api/sgdb-search?q=", headers: { origin: "http://127.0.0.1:8080" } }, missing);
    assert.equal(missing.statusCode, 400);

    delete process.env.STEAMGRIDDB_API_KEY;
    const noKeyHandler = freshRequire("../api/sgdb-search.js");
    const noKeyRes = mockRes();
    await noKeyHandler({ method: "GET", url: "/api/sgdb-search?q=mario", headers: { origin: "http://127.0.0.1:8080" } }, noKeyRes);
    assert.equal(noKeyRes.statusCode, 503);
  } finally {
    globalThis.fetch = savedFetch;
    if (savedKey === undefined) delete process.env.STEAMGRIDDB_API_KEY; else process.env.STEAMGRIDDB_API_KEY = savedKey;
  }
});

test("provider proxy supports direct SGDB-id lookups (no LaunchBox name matching)", async () => {
  const savedKey = process.env.STEAMGRIDDB_API_KEY;
  const savedFetch = globalThis.fetch;
  process.env.STEAMGRIDDB_API_KEY = "sgdb-test-key";
  const called = [];
  globalThis.fetch = async (url) => {
    const u = String(url);
    called.push(u);
    if (u.includes("/games/42")) return { ok: true, json: async () => ({ data: { id: 42, name: "Chrono Trigger", release_date: 788918400 } }) };
    if (u.includes("/grids/game/42")) return { ok: true, json: async () => ({ data: [{ url: "https://cdn.sgdb.example/ct-grid.png", style: "no_logo", nsfw: false, humor: false }] }) };
    if (u.includes("/heroes/game/42")) return { ok: true, json: async () => ({ data: [{ url: "https://cdn.sgdb.example/ct-hero.png" }] }) };
    if (u.includes("/logos/game/42")) return { ok: true, json: async () => ({ data: [] }) };
    if (u.includes("/icons/game/42")) return { ok: true, json: async () => ({ data: [] }) };
    throw new Error("unexpected " + u);
  };
  try {
    const gd = freshRequire("../api/game-data.js");
    const result = await gd.fetchSgdb("Chrono Trigger", 0, { sgdbId: 42 });
    assert.equal(result.ok, true);
    assert.equal(result.id, 42);
    assert.equal(result.name, "Chrono Trigger");
    assert.match(result.cover, /ct-grid\.png$/);
    assert.ok(called.some((u) => u.includes("/games/42")));
    assert.equal(called.some((u) => u.includes("search/autocomplete")), false, "id lookup skips name search");
  } finally {
    globalThis.fetch = savedFetch;
    if (savedKey === undefined) delete process.env.STEAMGRIDDB_API_KEY; else process.env.STEAMGRIDDB_API_KEY = savedKey;
  }
});

test("game-providers sends sgdbId and keys its cache by SGDB id", async () => {
  const source = read("assets/game-providers.js");
  const urls = [];
  const sandbox = {
    window: null,
    location: { protocol: "https:", hostname: "rom-shelf.vercel.app" },
    URLSearchParams, setTimeout, clearTimeout, AbortController,
    fetch: async (url) => {
      urls.push(String(url));
      return {
        ok: true,
        headers: { get: () => "stored" },
        json: async () => ({ ok: true, data: { overview: "x" }, providers: ["steamgriddb"] })
      };
    }
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  vm.runInNewContext(source, sandbox);
  const api = sandbox.RomShelfGameProviders;
  await api.fetch({ title: "Chrono Trigger", platform: "snes", sgdbId: 42 });
  assert.match(urls[0], /sgdbId=42/);
  // Same SGDB id with a differently formatted title hits the in-memory cache.
  await api.fetch({ title: "Chrono Trigger (USA)", platform: "snes", sgdbId: 42 });
  assert.equal(urls.length, 1);
});

test("app catalogue is SteamGridDB search-driven; LaunchBox snapshot is no longer loaded", () => {
  const app = read("assets/app.js");
  assert.match(app, /provider\.endpointCandidates\("sgdb-search"\)/);
  assert.match(app, /\/api\/sgdb-search/);
  assert.match(app, /function sgdbSearchGameToClassic\(/);
  assert.match(app, /async function searchClassics\(/);
  assert.match(app, /data-art-sgdb-id=/);
  assert.match(app, /sgdbId: Number\(found\.sgdbId\) \|\| 0/);
  assert.match(app, /cs\.source = "sgdb";/);
  assert.match(app, /CLASSIC_SUGGESTIONS/);
  assert.doesNotMatch(app, /assets\/data\/classics\/index\.json/);
  assert.doesNotMatch(app, /loadClassicsIndex\(\)/);
  // Legacy snapshot helper stays as dead-code-free fallback? It must not be invoked by ensureClassics.
  const ensure = app.slice(app.indexOf("async function ensureClassics()"), app.indexOf("let classicFilterCacheKey"));
  assert.doesNotMatch(ensure, /loadClassicsSnapshot/);
  assert.match(app, /function loadClassicsMedia\(\) \{[\s\S]*?return Promise\.resolve\(null\);/);
});

test("Readex Pro font is bundled, preloaded and applied app-wide", () => {
  const font = path.join(root, "assets/fonts/ReadexPro-SemiBold.ttf");
  assert.ok(fs.existsSync(font) && fs.statSync(font).size > 50000, "attached TTF copied");
  const css = read("assets/fonts.css");
  assert.match(css, /font-family:\s*"Readex Pro"/);
  assert.match(css, /fonts\/ReadexPro-SemiBold\.ttf/);
  const html = read("index.html");
  assert.match(html, /assets\/fonts\.css\?v=2\.3\.2/);
  assert.match(html, /rel="preload" href="assets\/fonts\/ReadexPro-SemiBold\.ttf"/);
  const sw = read("sw.js");
  assert.match(sw, /\.\/assets\/fonts\.css/);
  assert.match(sw, /\.\/assets\/fonts\/ReadexPro-SemiBold\.ttf/);
});

test("builds drop the heavy LaunchBox catalog data (package size)", () => {
  for (const file of ["scripts/vercel-build.mjs", "build/prepare-www.js"]) {
    const source = read(file);
    assert.match(source, /classics-data\.js/);
    assert.match(source, /classics-media\.js/);
    assert.match(source, /\/assets\/data\/classics/);
    assert.doesNotMatch(source, /buildClassicsShards/);
  }
  assert.equal(fs.existsSync(path.join(root, "scripts/build-classics-shards.mjs")), false);
});

test("landing site exists with downloads, screenshots and GitHub links", () => {
  const site = read("site/index.html");
  assert.match(site, /Readex Pro/);
  assert.match(site, /ROM-Shelf-2\.3\.2-merged-win64\.zip/);
  assert.match(site, /ROM-Shelf-2\.3\.2\.apk/);
  assert.match(site, /github\.com\/MOAYAD121\/rom-shelf/);
  assert.match(site, /كم يوفّر عليك ROM Shelf/);
  for (const image of ["home.png", "classics.png", "game.png", "cards.png"]) {
    assert.ok(fs.existsSync(path.join(root, "site/shots", image)), image + " exists");
  }
});

test("2.0.0 identifiers are aligned", () => {
  assert.match(read("assets/app.js"), /const VERSION = "2\.3\.2";/);
  assert.match(read("package.json"), /"version": "2\.3\.2"/);
  assert.match(read("sw.js"), /rom-shelf-shell-v2\.3\.2/);
  assert.match(read("index.html"), /\?v=2\.3\.2/);
  assert.match(read("rust/Cargo.toml"), /version = "2\.3\.2"/);
  assert.match(read("rust/src/model.rs"), /APP_VERSION: &str = "2\.3\.2"/);
  assert.match(read("build/android-app/android/app/build.gradle"), /versionCode 66/);
  assert.match(read("build/android-app/android/app/build.gradle"), /versionName "2\.3\.2"/);
});
