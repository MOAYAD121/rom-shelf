/* The bundled ROMs Português snapshot must keep game downloads working when
   the live hydralinks.cloud URL is blocked. Run: node --test tests */
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const SourceManager = require("../assets/source-manager.js");
const GameMatcher = require("../assets/game-matcher.js");
const Types = require("../assets/download-types.js");
const Normalizer = require("../assets/title-normalizer.js");

const LIVE_URL = "https://hydralinks.cloud/sources/roms-portugues.json";
const localFile = path.join(__dirname, "..", "assets/data/roms-portugues.json");

function memoryDb() {
  const store = { sources: [], index: [] };
  return {
    store,
    getDownloadSources: async () => store.sources,
    getDownloadIndex: async () => store.index,
    putDownloadSource: async (source) => {
      store.sources = store.sources.filter((entry) => entry.id !== source.id).concat(source);
    },
    putDownloadIndex: async (items) => {
      const id = items[0] && items[0].sourceId;
      store.index = store.index.filter((entry) => entry.sourceId !== id).concat(items);
    },
    clearDownloadIndexBySource: async (id) => {
      store.index = store.index.filter((entry) => entry.sourceId !== id);
    }
  };
}

test("blocked live URL falls back to the bundled game catalog", { skip: !fs.existsSync(localFile) && "bundled catalog ships with release assets" }, async () => {
  assert.ok(fs.existsSync(localFile), "bundled catalog is present");
  const payload = fs.readFileSync(localFile, "utf8");
  const db = memoryDb();
  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(String(url));
    if (String(url).startsWith("https://hydralinks.cloud/")) {
      throw new TypeError("Failed to fetch");
    }
    return { ok: true, json: async () => JSON.parse(payload) };
  };

  const manager = SourceManager.createSourceManager({ db, fetch: fetchImpl });
  const result = await manager.addSource({
    id: "builtin:" + LIVE_URL,
    name: "ROMs Português",
    url: LIVE_URL,
    fallbackUrl: "assets/data/roms-portugues.json",
    isEnabled: true,
    type: "json"
  });

  assert.deepEqual(calls, [LIVE_URL, "assets/data/roms-portugues.json"]);
  assert.ok(result.count >= 24000);
  assert.match(result.items[0].title, /Mario Odyssey/);
  assert.match(result.items[0].uris[0], /^magnet:/);
  assert.equal(db.store.sources[0].fallbackUrl, "assets/data/roms-portugues.json");
  assert.equal(manager.optionsForGame({ baseGameKey: "cyberpunk 2077", platform: "" }).versions.length >= 1, true);
});

test("Rutracker bracketed titles match a classic game page", () => {
  const app = fs.readFileSync(path.join(__dirname, "..", "assets/app.js"), "utf8");
  assert.match(app, /item\.sourceId === "builtin:" \+ RUTRACKER_SOURCE_URL/);
  assert.match(app, /const matcher = Engine\.Matcher;/);

  const source = { id: "builtin:" + LIVE_URL, name: "Rutracker Consoles", url: LIVE_URL };
  const raw = {
    title: "Kao Challengers [FULL] [CSO] [RUS]",
    uris: ["magnet:?xt=urn:btih:ABC"],
    platform: "psp",
    fileSize: "257.2 MB"
  };
  const item = Types.createIndexedItem(
    Types.toRawDownloadItem(raw, source), source, Normalizer.normalizeTitle(raw.title)
  );
  const matches = GameMatcher.findMatches({
    officialTitle: "Kao Challengers",
    alternativeNames: [],
    platform: "psp",
    items: [item]
  });
  assert.equal(matches.length, 1);
  assert.equal(matches[0].title, raw.title);
});
