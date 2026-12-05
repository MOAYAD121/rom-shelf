"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const Search = require("../assets/save-search.js");

test("normalizes exact titles and ignores release tags", () => {
  assert.equal(Search.normalizeTitle("Super Mario World (USA)"), "super mario world");
  assert.equal(Search.normalizeTitle("Super Mario World (Rev 1)"), "super mario world");
  assert.equal(Search.normalizeTitle("Super Mario World (En,Fr,De)"), "super mario world");
  assert.equal(Search.normalizeTitle("Super Mario World (World) (Action Replay)"), "super mario world");
  assert.equal(Search.normalizeTitle("Mario Kart™ 8 Deluxe"), "mario kart 8 deluxe");
  assert.equal(Search.normalizeTitle('"300" (Gottlieb)'), "300 gottlieb");
});

test("does not collapse a different game into an exact match", () => {
  assert.equal(Search.sameTitle("Super Mario World (USA)", "Super Mario World"), true);
  assert.equal(Search.sameTitle("Super Mario World (Rumbles)", "Super Mario World"), false);
  assert.equal(Search.sameTitle("007 Legends", "007 Legends Reloaded"), false);
  assert.equal(Search.sameTitle('"300" (Gottlieb)', '"300"'), false);
});

test("matches save-page URLs by slug, not sequels", () => {
  const candidates = Search.titleCandidates({ title: "50 Cent: Bulletproof G Unit Edition", platform: "psp" });
  const url = "https://www.savegameworld.com/psp-50-cent-bulletproof-g-unit-edition-savegame/";
  assert.equal(Search.slugTitle(url), "50 cent bulletproof g unit edition");
  assert.equal(Search.saveLabelMatches("[PSP] 50 Cent: Bulletproof G Unit Edition Savegame", url, candidates), true);
  assert.equal(
    Search.saveLabelMatches(
      "[PSP] 50 Cent: Bulletproof G Unit Edition 2 Savegame",
      "https://www.savegameworld.com/psp-50-cent-bulletproof-g-unit-edition-2-savegame/",
      candidates
    ),
    false
  );
});

test("collects exact alternate titles without fuzzy additions", () => {
  const candidates = Search.titleCandidates({
    title: "Super Mario World (USA)",
    alternates: ["Super Mario World", "Super Mario World (USA)"],
    gameAlternateNames: [{ name: "Super Mario World: Return to Dinosaur Land" }]
  });
  assert.deepEqual(candidates, ["Super Mario World", "Super Mario World: Return to Dinosaur Land"]);
});

test("derives title ids from game records", () => {
  assert.equal(Search.titleIdOf({ titleId: "0100152000022000" }), "0100152000022000");
  assert.equal(Search.titleIdOf({ titleId: "BLUS-30264" }), "BLUS30264");
  assert.equal(Search.titleIdOf({ title: "No id" }), "");
});

test("maps platforms to Apollo and Libretro systems", () => {
  assert.equal(Search.apolloPlatform({ platform: "Sony Playstation 3" }), "PS3");
  assert.equal(Search.apolloPlatform({ platform: "PlayStation 2" }), "PS2");
  assert.equal(Search.apolloPlatform({ platform: "Dreamcast" }), "DC");
  assert.equal(Search.apolloPlatform({ platform: "Nintendo Switch" }), "");
  assert.equal(Search.libretroSystem({ platform: "Super Nintendo Entertainment System" }), "Nintendo - Super Nintendo Entertainment System");
  assert.equal(Search.libretroSystem({ platform: "Nintendo Switch" }), "");
});

test("parses the Apollo README index", () => {
  const rows = Search.parseApolloIndex([
    "| Game | Title ID |",
    "|------|----------|",
    "| [Afro Samurai](BLUS30264/) | BLUS30264 |",
    "| [Alice - Madness Returns](BLUS30607/) | BLUS30607 |"
  ].join("\n"));
  assert.deepEqual(rows, [
    { name: "Afro Samurai", folder: "BLUS30264", titleId: "BLUS30264" },
    { name: "Alice - Madness Returns", folder: "BLUS30607", titleId: "BLUS30607" }
  ]);
});

test("parses the Apollo PS1 games index", () => {
  const rows = Search.parseApolloGames("SCUS94163=Final Fantasy VII\nSLUS01363=Final Fantasy Chronicles\n");
  assert.deepEqual(rows, [
    { name: "Final Fantasy VII", folder: "SCUS94163", titleId: "SCUS94163" },
    { name: "Final Fantasy Chronicles", folder: "SLUS01363", titleId: "SLUS01363" }
  ]);
});

test("parses Libretro CHT files into copyable codes", () => {
  const codes = Search.parseCht([
    "cheats = 2",
    'cheat0_desc = "Infinite Health"',
    'cheat0_code = "AAAA-BBBB"',
    'cheat1_desc = "Max Coins"',
    'cheat1_code = "CCCC-DDDD"'
  ].join("\n"));
  assert.deepEqual(codes, [
    { desc: "Infinite Health", code: "AAAA-BBBB" },
    { desc: "Max Coins", code: "CCCC-DDDD" }
  ]);
});

test("parses Switch cheat text into copyable codes", () => {
  const codes = Search.parseSwitchCheatText([
    "[№ 1. All Parts]",
    "040E0000 008BE3F0 E3000001",
    "040E0000 008BE438 E3000001",
    "",
    "[№ 2. Coins]",
    "040E0000 008C81D8 E3A05FFA"
  ].join("\n"));
  assert.equal(codes.length, 2);
  assert.equal(codes[0].desc, "№ 1. All Parts");
  assert.equal(codes[0].code.split("\n").length, 2);
  assert.equal(codes[1].code, "040E0000 008C81D8 E3A05FFA");
});

test("parses the Switch saves index and fixes the repo name", () => {
  const rows = Search.parseSwitchSaves([
    "| Mario Kart™ 8 Deluxe | 0100152000022000 | 100% Save File | [Download](https://github.com/OldManKain/Ryujinx-Cheats-Mods-Saves/raw/main/Saves/0100152000022000/Saves/0.7z) |"
  ].join("\n"));
  assert.equal(rows.length, 1);
  assert.equal(rows[0].name, "Mario Kart™ 8 Deluxe");
  assert.equal(rows[0].titleId, "0100152000022000");
  assert.match(rows[0].url, /OldManKain\/Switch-Cheats-Mods-Saves/);
});

test("matches only the exact Libretro game and skips hacks", () => {
  const prefix = "cht/Nintendo - Super Nintendo Entertainment System/";
  const paths = [
    prefix + "Super Mario World (USA).cht",
    prefix + "Super Mario World (USA) (Game Genie).cht",
    prefix + "Super Mario World (Rumbles).cht",
    prefix + "Super Mario World 2 - Yoshi's Island (USA).cht"
  ];
  const matches = Search.matchLibretroPaths(paths, "Nintendo - Super Nintendo Entertainment System", "Super Mario World");
  assert.equal(matches.length, 2);
  assert.ok(matches.every((path) => !/Rumbles/.test(path)));
  assert.ok(matches.every((path) => !/Yoshi/.test(path)));
});

test("archive search keeps only the exact title and returns save files", async () => {
  const originalFetch = global.fetch;
  const calls = [];
  global.fetch = async (url) => {
    calls.push(String(url));
    if (String(url).startsWith("https://archive.org/advancedsearch.php")) {
      return {
        ok: true,
        text: async () => JSON.stringify({
          response: {
            docs: [
              { identifier: "smw-saves", title: "Super Mario World (USA) (Saves)" },
              { identifier: "smw-hacks", title: "Super Mario World Hacks" }
            ]
          }
        })
      };
    }
    return {
      ok: true,
      text: async () => JSON.stringify({
        files: [
          { name: "Super Mario World.srm", size: "8192" },
          { name: "cover.png", size: "1000" }
        ]
      })
    };
  };
  try {
    const items = await Search.searchArchiveSaves({ title: "Super Mario World", platform: "Super Nintendo Entertainment System" });
    assert.equal(items.length, 1);
    assert.equal(items[0].source, "Archive.org");
    assert.equal(items[0].filename, "Super Mario World.srm");
    assert.equal(items[0].size, 8192);
    assert.ok(calls.some((url) => url.includes("smw-saves")));
    assert.ok(!calls.some((url) => url.includes("smw-hacks")));
  } finally {
    global.fetch = originalFetch;
  }
});
