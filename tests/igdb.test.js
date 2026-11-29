"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const IGDB = require("../assets/igdb.js");

test("IGDB records are converted to the app's game shape", () => {
  const record = IGDB.toRecord({
    id: 123,
    name: "Super Mario World",
    summary: "A platformer",
    rating: 92.5,
    first_release_date: 644774400,
    genres: [{ name: "Platformer" }],
    platforms: [{ name: "SNES" }],
    involved_companies: [{ company: { name: "Nintendo" }, developer: true, publisher: true }],
    cover: { url: "//images.igdb.com/igdb/image/upload/t_original/cover.jpg" },
    screenshots: [{ url: "//images.igdb.com/igdb/image/upload/t_original/shot.jpg" }],
    artworks: [{ url: "//images.igdb.com/igdb/image/upload/t_original/art.jpg" }]
  });
  assert.equal(record.title, "Super Mario World");
  assert.equal(record.overview, "A platformer");
  assert.equal(record.rating, 9.25);
  assert.equal(record.year, 1990);
  assert.deepEqual(record.genres, ["Platformer"]);
  assert.equal(record.developer, "Nintendo");
  assert.ok(record.boxFront[0].includes("t_1080p"));
  assert.equal(record.screenshotGameplay.length, 1);
  assert.equal(IGDB.isComplete(record), true);
});

test("incomplete IGDB records are detected", () => {
  assert.equal(IGDB.isComplete({ title: "X" }), false);
});
