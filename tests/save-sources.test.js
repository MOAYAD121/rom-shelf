/* Unit tests for the external save/cheat source links. Run: node --test tests */
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const Sources = require("../assets/save-sources.js");

test("GameFAQs links search by the game title", () => {
  const url = Sources.gamefaqsUrl({ title: "Pokémon Emerald" });
  assert.equal(url, "https://gamefaqs.gamespot.com/search?game=Pok%C3%A9mon%20Emerald");
});

test("Apollo links use the device folder and TitleID when known", () => {
  assert.equal(
    Sources.apolloUrl({ title: "Final Fantasy XIII", system: "ps3", titleId: "BLUS30443" }),
    "https://github.com/bucanero/apollo-saves/tree/master/PS3/BLUS30443"
  );
  assert.equal(
    Sources.apolloUrl({ title: "Final Fantasy VII", system: "ps1" }),
    "https://github.com/bucanero/apollo-saves/tree/master/PS1"
  );
  assert.match(
    Sources.apolloUrl({ title: "Fire Emblem", system: "3ds", titleId: "0004000000197100" }),
    /github\.com\/search\?q=.*apollo%20save/
  );
});

test("Switch saves search uses the 16-digit TitleID", () => {
  const url = Sources.switchSavesUrl({ title: "The Legend of Zelda", system: "switch", titleId: "0100F2C01111A000" });
  assert.equal(url, 'https://github.com/search?q=%220100F2C01111A000%22&type=code');
  assert.match(Sources.switchSavesUrl({ title: "Hollow Knight", system: "switch" }), /JKSV/);
});

test("PS2 and eXoDOS sources include the game name", () => {
  assert.match(Sources.ps2ToolsUrl({ title: "Need for Speed: Most Wanted" }), /Need%20for%20Speed%3A%20Most%20Wanted/);
  assert.match(Sources.memoryCardUrl({ title: "Need for Speed: Most Wanted" }), /\.mcr/);
  assert.match(Sources.exodosUrl({ title: "Doom" }), /^https:\/\/archive\.org\/search\?query=Doom%20eXoDOS%20save$/);
});

test("every game gets the full translated source list", () => {
  const sources = Sources.buildSources({ title: "007 Legends", system: "ps3", titleId: "BLUS31113" });
  assert.deepEqual(sources.map((source) => source.id), [
    "gamefaqs-cheats", "gamefaqs-saves", "apollo-saves", "switch-saves",
    "ps2-save-tools", "ps2-memory-card", "exodos-saves",
    "retropie-saves", "memcard-pro", "zophar-saves", "savegameworld"
  ]);
  assert.ok(sources.every((source) => source.url.startsWith("https://")));
  assert.ok(sources.every((source) => source.nameKey && source.detailKey));
});

test("the old ROMsFun source is gone", () => {
  const root = path.resolve(__dirname, "..");
  for (const file of ["assets/app.js", "assets/i18n.js", "index.html"]) {
    const text = fs.readFileSync(path.join(root, file), "utf8");
    assert.ok(!/romsfun|savesOnRomsfun/i.test(text), file + " still mentions ROMsFun");
  }
  for (const locale of ["ar", "en", "fr", "es"]) {
    const text = fs.readFileSync(path.join(root, "assets/i18n.js"), "utf8");
    assert.match(text, new RegExp('(?:^|[\\s,])' + locale + ':\\s*\\{[\\s\\S]*?"saveSource\\.exodosSaves":'), locale + " missing exodos saves label");
  }
});
