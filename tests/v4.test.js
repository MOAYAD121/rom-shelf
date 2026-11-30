"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const root = path.resolve(__dirname, "..");

function loadModule(file, extra) {
  const store = new Map();
  const sandbox = Object.assign({
    window: {},
    console,
    setTimeout,
    clearTimeout,
    localStorage: {
      getItem: (key) => store.get(key) || null,
      setItem: (key, value) => store.set(key, value),
      removeItem: (key) => store.delete(key)
    }
  }, extra || {});
  vm.runInNewContext(fs.readFileSync(path.join(root, file), "utf8"), sandbox);
  return { api: sandbox.window, sandbox, store };
}

test("artwork module renders the new hero scene and empty states", () => {
  const { api } = loadModule("assets/art.js");
  assert.equal(typeof api.RomShelfArt.heroScene, "function");
  const hero = api.RomShelfArt.heroScene();
  assert.match(hero, /<svg class="art art-hero"/);
  assert.match(hero, /art-cabinet/);
  assert.match(hero, /ROM SHELF/);
  assert.match(api.RomShelfArt.emptyLibrary(), /<svg class="art art-empty"/);
  assert.match(api.RomShelfArt.emptySearch(), /art-empty/);
  assert.match(api.RomShelfArt.emptyDownloads(), /art-empty/);
  assert.match(api.RomShelfArt.spark("a"), /stat-spark/);
});

test("automatic metadata normalises titles and never requires credentials", () => {
  const { api } = loadModule("assets/metadata.js", { fetch: async () => { throw new Error("offline"); } });
  const meta = api.RomShelfMeta;
  assert.equal(meta.normalize("  Super Mario World ™ (USA) "), "super mario world usa");
  assert.equal(meta.normalize("Pokémon"), "pokémon");
  assert.equal(typeof meta.enrich, "function");
  assert.equal(typeof meta.clearCache, "function");
});

test("automatic metadata caches enriched records locally", async () => {
  const responses = {
    "wikipedia.org": JSON.stringify({ extract: "A platform game.", content_urls: { desktop: { page: "https://en.wikipedia.org/wiki/Game" } } }),
    "wikidata.org": JSON.stringify({ search: [{ id: "Q1", label: "Game", description: "video game" }], entities: { Q1: { claims: {} } } })
  };
  const { api, store } = loadModule("assets/metadata.js", {
    fetch: async (url) => ({
      ok: true,
      json: async () => JSON.parse(responses[Object.keys(responses).find((host) => url.includes(host))] || "{}")
    })
  });
  const record = await api.RomShelfMeta.enrich("Game", "snes", { lang: "en", timeout: 1000 });
  assert.ok(record);
  assert.equal(record.source, "auto");
  assert.equal(record.overview, "A platform game.");
  assert.equal(store.size, 1);
  api.RomShelfMeta.clearCache();
  assert.equal(store.size, 0);
});
