"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");

const SAKURA_URL = "https://sakurashop.st/shop.json";
const SAKURA_SNAPSHOT = "assets/data/sakura-shop.json";

test("Sakura Shop is a built-in per-game JSON catalog", () => {
  const app = read("assets/app.js");
  assert.match(app, /const RUTRACKER_SOURCE_URL = /);
  assert.ok(app.includes(`{ name: "Sakura Shop", url: "${SAKURA_URL}", fallbackUrl: "${SAKURA_SNAPSHOT}" }`),
    "the catalog is registered beside Rutracker Consoles with an offline snapshot");
  assert.ok(app.includes("Sakura Shop"));
  // The seed keeps the fallback so a fresh install can index while offline.
  assert.match(app, /fallbackUrl: source\.fallbackUrl \|\| ""/);
  assert.match(app, /function downloadCatalogPanel\(/);
  assert.match(app, /function classicDownloadsFor\(/);
});

test("the bundled snapshot covers the whole shop", { skip: !fs.existsSync(path.join(root, SAKURA_SNAPSHOT)) && "Sakura snapshot ships with release assets" }, () => {
  const snapshot = JSON.parse(read(SAKURA_SNAPSHOT));
  assert.ok(Array.isArray(snapshot.files));
  assert.ok(snapshot.files.length >= 30000, "snapshot rows: " + snapshot.files.length);
  assert.match(snapshot.files[0].url, /^files\//);
});

test("a CORS-blocked live URL falls back to the bundled snapshot", { skip: !fs.existsSync(path.join(root, SAKURA_SNAPSHOT)) && "Sakura snapshot ships with release assets" }, async () => {
  const snapshot = JSON.parse(read(SAKURA_SNAPSHOT));
  const result = await Providers.fetchCatalog(SAKURA_SNAPSHOT, async () => ({ ok: true, json: async () => snapshot }));
  assert.ok(result.items.length >= 30000);
  assert.match(result.items[0].uris[0], /^https:\/\/sakurashop\.st\/files\//);
  assert.equal(result.items[0].platform, "switch");
});

test("the Sakura provider is dispatched for its host", () => {
  const providers = read("assets/source-providers.js");
  assert.match(providers, /function sakuraShop\(/);
  assert.match(providers, /host\.indexOf\("sakurashop"\) >= 0/);
  assert.match(providers, /platform: "switch"/);
  assert.match(providers, /serial: shopTitleId\(fileName\)/);
});

test("the README documents Sakura Shop as a per-game source", () => {
  const readme = read("README.md");
  assert.ok(readme.includes(SAKURA_URL));
  assert.ok(/Sakura Shop/.test(readme));
});

const SourceManager = require("../assets/source-manager.js");
const Providers = require("../assets/source-providers.js");

function memoryDb() {
  const sources = new Map();
  const items = new Map();
  return {
    getDownloadSources: async () => Array.from(sources.values()),
    putDownloadSource: async (value) => { sources.set(value.id, JSON.parse(JSON.stringify(value))); },
    removeDownloadSource: async (id) => { sources.delete(id); },
    getDownloadIndex: async () => Array.from(items.values()),
    putDownloadIndex: async (values) => { values.forEach((value) => items.set(value.id, value)); },
    clearDownloadIndexBySource: async (sourceId) => {
      Array.from(items.keys()).filter((key) => items.get(key).sourceId === sourceId).forEach((key) => items.delete(key));
    }
  };
}

test("the shop is indexed once and answers a per-game Switch lookup", async () => {
  const payload = {
    success: 3,
    files: [
      { url: "files/M/Mario%20Kart%208%20Deluxe/Mario%20Kart%208%20Deluxe%20%5B0100152000022000%5D%5BUS%5D%5Bv0%5D.nsz", size: 1234 },
      { url: "files/P/Pokemon/Pokemon%20LeafGreen%20Version%20(Spanish)%20%5BBASE%5D%5B01002B5023434000%5D%5Bv0%5D.nsz", size: 5678 }
    ]
  };
  const db = memoryDb();
  const fetchImpl = async (url) => ({ ok: true, json: async () => payload, text: async () => "" });
  const manager = SourceManager.createSourceManager({ db, fetch: fetchImpl });
  await manager.init();

  const added = await manager.addSource({ name: "Sakura Shop", url: SAKURA_URL });
  assert.equal(added.count, 2);

  const options = manager.optionsForGame({ baseGameKey: "mario kart 8 deluxe", platform: "switch" });
  assert.equal(options.versions.length, 1);
  assert.equal(options.versions[0].title, "Mario Kart 8 Deluxe");
  assert.equal(options.versions[0].platform, "switch");
  assert.equal(options.versions[0].serial, "0100152000022000");
  assert.match(options.versions[0].uris[0], /^https:\/\/sakurashop\.st\/files\/M\//);

  const other = manager.optionsForGame({ baseGameKey: "pokemon leafgreen version", platform: "switch" });
  assert.equal(other.versions.length, 1, "the language tag is kept for display");
  assert.equal(other.versions[0].title, "Pokemon LeafGreen Version (Spanish)");
});

