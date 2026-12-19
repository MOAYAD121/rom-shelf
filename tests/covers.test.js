/* Unit tests for Libretro Thumbnails cover URL building. Run: node --test tests */
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const Covers = require("../assets/covers.js");
const Systems = require("../assets/systems.js");
globalThis.TitleNormalizer = require("../assets/title-normalizer.js");

test("Libretro forbidden characters become underscores before encoding", () => {
  assert.equal(Covers.cleanTitle("Super Mario Bros.: The Lost Levels?"), "Super Mario Bros._ The Lost Levels_");
  assert.equal(Covers.cleanTitle("A&B * C / D : E ` F < G > H ? I \\ J | K \"L\""),
    "A_B _ C _ D _ E _ F _ G _ H _ I _ J _ K _L_");
  assert.equal(Covers.cleanTitle("  Mario & Luigi  "), "Mario _ Luigi");
});

test("file extensions are removed from ROM titles", () => {
  assert.equal(Covers.cleanTitle("Metroid Fusion (USA).gba"), "Metroid Fusion (USA)");
  assert.equal(Covers.cleanTitle("Pokemon Emerald.zip"), "Pokemon Emerald");
});

test("boxart URL uses the system repo and encoded clean title", () => {
  const url = Covers.buildUrl("Nintendo_-_Game_Boy_Advance", "Named_Boxarts", "A&B: Legend?");
  assert.equal(url,
    "https://raw.githubusercontent.com/libretro-thumbnails/Nintendo_-_Game_Boy_Advance/master/Named_Boxarts/A_B_%20Legend_.png");
  assert.equal(Covers.buildUrl("", "Named_Boxarts", "Mario"), "");
  assert.equal(Covers.buildUrl("Sony_-_PlayStation", "Unknown", "Mario"), "");
});

test("candidates fall back from boxarts to titles and snaps and try the region variant", () => {
  const urls = Covers.candidateUrls({
    system: "psx",
    repo: Systems.libretroRepo("psx"),
    title: "Final Fantasy VII",
    region: "USA"
  });
  assert.equal(urls.length, 6);
  assert.ok(urls[0].url.includes("/Named_Boxarts/Final%20Fantasy%20VII.png"));
  assert.ok(urls[1].url.includes("/Named_Boxarts/Final%20Fantasy%20VII%20(USA).png"));
  assert.ok(urls[2].url.includes("/Named_Titles/Final%20Fantasy%20VII.png"));
  assert.ok(urls[3].url.includes("/Named_Titles/Final%20Fantasy%20VII%20(USA).png"));
  assert.ok(urls[4].url.includes("/Named_Snaps/Final%20Fantasy%20VII.png"));
  assert.ok(urls[5].url.includes("/Named_Snaps/Final%20Fantasy%20VII%20(USA).png"));
});

test("unsupported platforms produce no remote candidates", () => {
  assert.equal(Systems.libretroRepo("switch"), "");
  assert.equal(Systems.libretroRepo("pico8"), "");
  assert.equal(Systems.libretroRepo("ports"), "");
  assert.deepEqual(Covers.candidateUrls({ system: "switch", title: "Mario" }), []);
});

test("cover keys are stable across region and extension differences", () => {
  const a = Covers.coverKey("gba", "Metroid Fusion (USA).gba");
  const b = Covers.coverKey("gba", "Metroid Fusion");
  assert.equal(a, b);
  assert.notEqual(Covers.coverKey("gba", "Metroid Fusion"), Covers.coverKey("gb", "Metroid Fusion"));
});

test("region aliases map to Libretro region labels", () => {
  assert.equal(Covers.normalizeRegion("usa"), "USA");
  assert.equal(Covers.normalizeRegion("EUR"), "Europe");
  assert.equal(Covers.normalizeRegion("jpn"), "Japan");
  assert.equal(Covers.normalizeRegion(""), "");
});
