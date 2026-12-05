/* Unit tests for the LaunchBox GamesDB Classics catalog helpers. Run: node --test tests */
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const LB = require("../assets/launchbox.js");

test("ROM filename cleaning removes region, revision and disc tags", () => {
  assert.equal(LB.cleanRomTitle("Final Fantasy VII (USA) (Rev 1).bin"), "Final Fantasy VII");
  assert.equal(LB.cleanRomTitle("Resident Evil 2 (Europe) (Disc 1).cue"), "Resident Evil 2");
  assert.equal(LB.decode("Mario%20Kart%2064%20(USA).z64"), "Mario Kart 64 (USA).z64");
});

test("titles and platforms use stable indexed keys", () => {
  assert.equal(LB.normalizeTitle("007: The World Is Not Enough (USA)"), "007 the world is not enough");
  assert.equal(LB.normalizeTitle("Pokémon Emerald"), "pokemon emerald");
  assert.equal(LB.normalizePlatform("Sony PlayStation 2"), "ps2");
  assert.equal(LB.normalizePlatform("Nintendo Game Boy Advance"), "gba");
  assert.equal(LB.normalizePlatform("Microsoft MSX2"), "msx2");
  assert.equal(LB.normalizePlatform("Microsoft MSX2+"), "msx2plus");
});

test("images and game links point only at LaunchBox GamesDB", () => {
  assert.equal(LB.imageUrl("8c7f3d9a-95ff-4214-8604-2b1ff550aa31.jpg"),
    "https://images.launchbox-app.com/8c7f3d9a-95ff-4214-8604-2b1ff550aa31.jpg");
  assert.equal(LB.imageUrl("https://example.test/a.jpg"), "https://example.test/a.jpg");
  assert.equal(LB.gameUrl("251"), "https://gamesdb.launchbox-app.com/games/details/251");
  assert.equal(LB.gameUrl({ id: "200970", gamesDbId: "150970" }),
    "https://gamesdb.launchbox-app.com/games/details/150970");
  assert.equal(LB.gameSearchUrl("Super Mario World"),
    "https://gamesdb.launchbox-app.com/games/results/Super%20Mario%20World");
});

test("cover art only comes from Box - Front or Box - Front - Reconstructed", () => {
  const game = {
    cover: "fanart.jpg",
    boxFront: ["front.jpg"],
    boxFrontReconstructed: ["rebuilt.jpg"],
    clearLogo: ["logo.png"],
    screenshotTitle: ["shot.jpg"],
    fanartBackground: ["back.jpg"]
  };
  assert.deepEqual(LB.getBoxFront(game), [
    "https://images.launchbox-app.com/front.jpg",
    "https://images.launchbox-app.com/rebuilt.jpg"
  ]);
  assert.equal(LB.coverUrl(game), "https://images.launchbox-app.com/front.jpg");
  assert.equal(LB.coverUrl({ boxFrontReconstructed: ["rebuilt.jpg"], cover: "fanart.jpg" }),
    "https://images.launchbox-app.com/rebuilt.jpg");
  assert.equal(LB.coverUrl({ cover: "fanart.jpg", fanartBackground: ["back.jpg"] }), "");
});

test("the in-memory index resolves titles, platforms and alternate names", () => {
  const games = [
    { id: "1", title: "Final Fantasy VII", platform: "Sony Playstation", year: 1997 },
    { id: "2", title: "Final Fantasy VII", platform: "Sony Playstation 2", year: 1997 },
    { id: "3", title: "Chrono Trigger", platform: "Super Nintendo Entertainment System", alternates: ["Chrono Trigger (USA)"] }
  ];
  const index = LB.buildIndex(games);
  assert.equal(LB.lookup(index, "Final Fantasy VII", "ps1").id, "1");
  assert.equal(LB.lookup(index, "Final Fantasy VII", "PS2").id, "2");
  assert.equal(LB.lookup(index, "chrono trigger (usa)", "snes").id, "3");
  assert.equal(index.byId.get("1").title, "Final Fantasy VII");
});

test("queries filter by indexed title, platform and genre then sort", () => {
  const games = [
    { id: "1", title: "Mario Kart 64", platform: "Nintendo 64", genres: ["Racing"], year: 1996, rating: 4.5 },
    { id: "2", title: "Mario Kart: Double Dash", platform: "Nintendo GameCube", genres: ["Racing"], year: 2003, rating: 4.3 },
    { id: "3", title: "The Legend of Zelda", platform: "Nintendo 64", genres: ["Adventure"], year: 1998, rating: 4.7 }
  ];
  assert.deepEqual(LB.queryGames(games, { q: "mario kart", platform: "n64" }).map((game) => game.id), ["1"]);
  assert.deepEqual(LB.queryGames(games, { genre: "racing", sort: "rating" }).map((game) => game.id), ["1", "2"]);
  assert.deepEqual(LB.queryGames(games, { platform: "Nintendo 64", sort: "year" }).map((game) => game.id), ["3", "1"]);
  assert.equal(LB.queryGames(games, { platform: "all", genre: "all" }).length, 3);
  assert.equal(LB.platformOptions(games).find((entry) => entry.id === "n64").count, 2);
  assert.equal(LB.optionSet(games, "genres").find((entry) => entry.name === "Racing").count, 2);
});

test("pagination stays inside the result set and exposes more pages", () => {
  const items = Array.from({ length: 95 }, (_, index) => index);
  const first = LB.paginate(items, 1, 40);
  const last = LB.paginate(items, 99, 40);
  assert.equal(first.items.length, 40);
  assert.equal(first.pages, 3);
  assert.equal(first.hasMore, true);
  assert.equal(last.page, 3);
  assert.equal(last.items.length, 15);
  assert.equal(last.hasMore, false);
});

test("downloads aggregate by cleaned title, region and disc", () => {
  const game = { id: "1", title: "Resident Evil 2", platform: "Sony Playstation" };
  const items = [
    { title: "Resident Evil 2 (USA) (Disc 1).bin", platform: "ps1", uris: ["https://a.test/1"] },
    { title: "Resident Evil 2 (USA) (Disc 2).bin", platform: "ps1", uris: ["https://a.test/2"] },
    { title: "Resident Evil 2 (Europe) (Disc 1).bin", platform: "ps1", uris: ["https://a.test/3"] },
    { title: "Unrelated Game (USA).bin", platform: "ps1", uris: ["https://a.test/4"] },
    { title: "Resident Evil 2 (USA).bin", platform: "gba", uris: ["https://a.test/5"] }
  ];
  const matches = LB.downloadsForGame(game, items);
  assert.equal(matches.length, 3);
  assert.equal(LB.regionFromTitle(matches[0].title), "USA");
  const usa = LB.downloadsForGame(game, items, { region: "USA" });
  assert.equal(usa.length, 2);
  const groups = LB.groupDiscs(usa);
  assert.equal(groups.length, 2);
  assert.deepEqual(groups.map((group) => group.disc), [1, 2]);
  assert.equal(LB.discFromTitle("Resident Evil 2 (Disc 2 of 2).cue"), 2);
});

test("Super Mario World never pulls in sequels or unrelated spin-offs", () => {
  const game = { title: "Super Mario World", platform: "Super Nintendo Entertainment System" };
  const items = [
    { title: "Super Mario World (USA)", platform: "SNES", uris: ["https://a.test/smw"] },
    { title: "Super Mario World (Europe) (Rev 1)", platform: "SNES", uris: ["https://a.test/smw-eu"] },
    { title: "Super Mario World 2 - Yoshi's Island", platform: "SNES", uris: ["https://a.test/smw2"] },
    { title: "Super Mario World 2 - Yoshi's Island (USA)", platform: "SNES", uris: ["https://a.test/smw2-usa"] },
    { title: "Super Mario World - Super Mario Bros. 4", platform: "SNES", uris: ["https://a.test/smb4"] },
    { title: "Super Mario World - Mario", platform: "SNES", uris: ["https://a.test/mario"] },
    { title: "Super Mario World (USA)", platform: "NES", uris: ["https://a.test/nes"] }
  ];
  const matches = LB.downloadsForGame(game, items);
  assert.deepEqual(matches.map((item) => item.uris[0]).sort(), ["https://a.test/smw", "https://a.test/smw-eu"]);
});

test("duplicate indexed and bundled rows are collapsed", () => {
  const game = { id: "1", title: "Final Fantasy VII", platform: "ps1" };
  const items = [
    { title: "Final Fantasy VII (USA).bin", platform: "ps1", uris: ["https://a.test/ff7"] },
    { title: "Final Fantasy VII (USA).bin", platform: "ps1", uris: ["https://a.test/ff7"] },
    { title: "Final Fantasy VII (Europe).bin", platform: "ps1", uris: ["https://a.test/ff7-eu"] }
  ];
  assert.equal(LB.downloadsForGame(game, items).length, 2);
});
