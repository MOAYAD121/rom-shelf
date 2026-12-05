/* Fast unit tests for the download catalog engine. Run: node --test tests */
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const Normalizer = require("../assets/title-normalizer.js");
const Matcher = require("../assets/game-matcher.js");
const Types = require("../assets/download-types.js");
const Bidi = require("../assets/bidi.js");
const SourceManager = require("../assets/source-manager.js");

function indexed(title, platform, source, extra) {
  const normalized = Normalizer.normalizeTitle(title);
  return Types.createIndexedItem(
    Types.toRawDownloadItem({
      title,
      platform: platform || "",
      uris: ["https://example.test/" + encodeURIComponent(title)],
      fileSize: "1.59 GB",
      uploadDate: 1730000000000 + (extra && extra.dateOffset ? extra.dateOffset : 0)
    }, source),
    source,
    normalized
  );
}

const redump = Types.createDownloadSource({ name: "Redump", url: "https://example.test/redump.json" });

test("exact sequel matching: God of War II", () => {
  const target = Matcher.prepareTarget("God of War II", ["God of War 2"], "PS2");
  const candidates = [
    "God of War II (USA)",
    "God of War II / 2 [DVD5]",
    "God of War (USA)",
    "God of War III"
  ].map((title) => indexed(title, "PS2", redump));

  const scores = candidates.map((item) => Matcher.scoreItem(item, target));
  assert.equal(scores[0].accepted, true, "God of War II (USA) must match");
  assert.equal(scores[1].accepted, true, "God of War II / 2 [DVD5] must match");
  assert.equal(scores[2].accepted, false, "God of War (USA) must not match");
  assert.equal(scores[2].reason, "sequel");
  assert.equal(scores[3].accepted, false, "God of War III must not match");
  assert.equal(scores[3].reason, "sequel");

  const matches = Matcher.findMatches({ officialTitle: "God of War II", alternativeNames: ["God of War 2"], platform: "PS2", items: candidates });
  assert.equal(matches.length, 2);
  assert.equal(new Set(matches.map((item) => item.title)).size, 2);
});

test("Super Mario World rejects sequels, suffixes and repeated-token impostors", () => {
  const target = Matcher.prepareTarget("Super Mario World", [], "SNES");
  const accepted = indexed("Super Mario World (USA)", "SNES", redump);
  const rejected = [
    indexed("Super Mario World 2 - Yoshi's Island", "SNES", redump),
    indexed("Super Mario World 2 - Yoshi's Island (USA)", "SNES", redump),
    indexed("Super Mario World - Super Mario Bros. 4", "SNES", redump),
    indexed("Super Mario World - Mario", "SNES", redump),
    indexed("Super Mario World (USA)", "NES", redump)
  ];
  assert.equal(Matcher.scoreItem(accepted, target).accepted, true);
  assert.deepEqual(Matcher.findMatches({ target, items: rejected }), []);
});

test("platform gate rejects explicitly different platforms", () => {
  const target = Matcher.prepareTarget("God of War II", [], "PS2");
  const pcCopy = indexed("God of War II (PC) (Repack)", "PC", redump);
  const pspCopy = indexed("God of War II (PSP)", "PSP", redump);
  assert.equal(Matcher.scoreItem(pcCopy, target).reason, "platform");
  assert.equal(Matcher.scoreItem(pspCopy, target).reason, "platform");
});

test("DLC is hidden from the grid and attached to its base game", () => {
  const base = indexed("God Wars: Future Past (USA)", "PS Vita", redump);
  const dlcOne = indexed("God Wars - Future Past - Fox Weapon Set (DLC)", "PS Vita", redump);
  const dlcTwo = indexed("GOD WARS: Additional Character: Orihime", "PS Vita", redump);
  const items = [base, dlcOne, dlcTwo];

  const cards = Matcher.buildCatalogCards(items);
  assert.equal(cards.length, 1, "only one base card in the grid");
  assert.equal(cards[0].versions, 1);
  assert.equal(cards[0].extrasCount, 2, "abbreviated DLC title folds into the full base key");
  assert.equal(cards[0].items.length, 1);
  assert.equal(cards[0].extras.length, 2);

  const details = Matcher.gameDetails(cards[0].key, items);
  assert.equal(details.versions.length, 1);
  assert.equal(details.extras.length, 2);
  assert.deepEqual(
    Normalizer.classifyItemKind(dlcOne.title) === "dlc" && Normalizer.classifyItemKind(dlcTwo.title) === "dlc",
    true
  );
});

test("normalizer strips regions, verify codes, roman numerals and stop words", () => {
  const second = Normalizer.normalizeTitle("God of War II / 2 [DVD5] (USA) (3.61+!)");
  assert.equal(second.sequelNumber, 2);
  assert.equal(second.baseGameKey, "god of war 2");
  assert.equal(second.itemKind, "base");

  const fourth = Normalizer.normalizeTitle("Resident Evil IV (Europe) [3.67]");
  assert.equal(fourth.sequelNumber, 4);
  assert.equal(fourth.baseGameKey, "resident evil 4");

  const goty = Normalizer.normalizeTitle("The Witcher 3 GOTY Edition (En,Fr,De)");
  assert.equal(goty.baseGameKey, "witcher 3");
  assert.ok(goty.stopWords.includes("the"));
  assert.ok(goty.cleanTitle.includes("goty") === false);
});

test("update markers are separated from the base title", () => {
  const update = Normalizer.normalizeTitle("God of War II - Update 1.02 (USA)");
  assert.equal(update.itemKind, "update");
  assert.equal(update.baseGameKey, "god of war 2");

  const patch = Normalizer.normalizeTitle("God Wars: Future Past - Patch 1.10");
  assert.equal(patch.itemKind, "update");
  assert.equal(patch.baseGameKey, "god wars future past");
});

test("mixed Arabic/English strings isolate Latin runs with dir=ltr", () => {
  const english = Bidi.ltr("God of War II (USA) [3.67]");
  assert.match(english, /^<span dir="ltr">/);
  assert.ok(english.includes("[3.67]"));

  const mixed = Bidi.isolateMixed("بحجم 1.59 GB للعبة God of War II (USA)");
  assert.match(mixed, /dir="ltr"/);
  assert.ok(mixed.includes("1.59 GB"));
  assert.ok(mixed.includes("God of War II (USA)"));

  assert.match(Bidi.size("1.59 ج.ب"), /dir="ltr"/);
  assert.match(Bidi.region("USA"), /dir="ltr"/);
});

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
      Array.from(items.values()).filter((item) => item.sourceId === sourceId)
        .forEach((item) => items.delete(item.id));
    }
  };
}

test("source manager indexes once, answers fast queries and never duplicates rows", async () => {
  const db = memoryDb();
  const payload = {
    items: [
      { title: "God Wars: Future Past (USA)", uris: ["https://example.test/base"], fileSize: "1.59 GB", uploadDate: "2026-01-01", platform: "PS Vita" },
      { title: "God Wars - Future Past - Fox Weapon Set (DLC)", uris: ["https://example.test/dlc"], fileSize: "80 MB", uploadDate: "2026-01-02", platform: "PS Vita" }
    ]
  };
  const fetchImpl = async () => ({ ok: true, json: async () => payload });
  const manager = SourceManager.createSourceManager({ db, fetch: fetchImpl });
  await manager.init();

  const added = await manager.addSource({ name: "Rutracker", url: "https://example.test/rutracker.json" });
  assert.equal(added.count, 2);
  assert.equal(manager.getIndex().length, 2);
  assert.ok(manager.listSources()[0].lastUpdated);

  const options = manager.optionsForGame({ baseGameKey: "god wars future past", platform: "PS Vita" });
  assert.equal(options.versions.length, 1);
  assert.equal(options.extras.length, 1);
  assert.equal(options.versions[0].sourceName, "Rutracker");

  await manager.refreshSource(manager.listSources()[0].id);
  assert.equal(manager.getIndex().length, 2, "refresh replaces instead of appending");

  await manager.removeSource(manager.listSources()[0].id);
  assert.equal(manager.getIndex().length, 0);
});

test("schemas validate and normalize source payloads", () => {
  const source = Types.createDownloadSource({ name: "OpenCatalog", url: "https://example.test/catalog.json" });
  assert.equal(Types.isDownloadSource(source), true);
  const raw = Types.toRawDownloadItem({
    name: "God of War II (USA)",
    links: ["magnet:?xt=urn:btih:abc"],
    size: "1.59 GB",
    date: "2026-01-02",
    system: "PS2"
  }, source);
  assert.equal(raw.title, "God of War II (USA)");
  assert.equal(raw.uris.length, 1);
  assert.equal(raw.sizeBytes, Math.round(1.59 * 1024 ** 3));
  assert.equal(Types.isRawDownloadItem(raw), true);

  const indexedItem = Types.createIndexedItem(raw, source, Normalizer.normalizeTitle(raw.title));
  assert.equal(Types.isIndexedDownloadItem(indexedItem), true);
  assert.equal(indexedItem.baseGameKey, "god of war 2");
  assert.equal(indexedItem.sourceName, "OpenCatalog");
});
