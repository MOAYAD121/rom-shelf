"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");

test("classic games carry players/co-op and derive game modes and perspectives locally", { skip: !fs.existsSync(path.join(root, "assets/classics-data.js")) && "classics catalog ships with release assets" }, () => {
  const text = read("assets/classics-data.js");
  const marker = "window.CLASSICS_DATA = JSON.parse(";
  const start = text.indexOf(marker) + marker.length;
  const data = JSON.parse(JSON.parse(text.slice(start, text.lastIndexOf(");"))));
  assert.ok(data.fields.includes("maxPlayers"), "maxPlayers field exists");
  assert.ok(data.fields.includes("cooperative"), "cooperative field exists");
  const idx = Object.fromEntries(data.fields.map((name, index) => [name, index]));
  let withPlayers = 0;
  let coopYes = 0;
  for (const game of data.games) {
    if (Number(game[idx.maxPlayers]) > 0) withPlayers += 1;
    if (Number(game[idx.cooperative]) === 1) coopYes += 1;
  }
  assert.ok(withPlayers > 140000, "most games have LaunchBox player counts");
  assert.ok(coopYes > 12000, "co-op flags are populated");
  const mario = data.games.find((game) =>
    game[idx.title] === "Super Mario World" && game[idx.platform] === "snes");
  assert.ok(mario, "Super Mario World SNES exists");
  assert.equal(Number(mario[idx.maxPlayers]), 2);
  assert.equal(Number(mario[idx.cooperative]), 0);

  const app = read("assets/app.js");
  for (const marker of [
    "function classicExternalModeFlags(",
    "function classicCoopFlag(",
    "function classicMaxPlayersForGame(",
    "function classicGameModesTextForGame(",
    "function classicPerspectiveTextForGame("
  ]) assert.ok(app.includes(marker), marker + " is defined");
  assert.match(app, /const gameModesText = classicGameModesTextForGame\(game, maxPlayers, modeFlags\)/);
  assert.match(app, /const perspectivesText = classicPerspectiveTextForGame\(game\)/);
  assert.match(app, /const cooperativeText = cooperative \? t\("common\.yes"\) : t\("common\.no"\)/);
});

test("artwork is never cached by the service worker or legacy image stores", () => {
  const sw = read("sw.js");
  assert.match(sw, /CACHE = "rom-shelf-shell-v2\.0\.1"/);
  assert.match(sw, /const isImage = request\.destination === "image"/);
  assert.match(sw, /if \(isImage\) \{[\s\S]{0,220}?cache: "no-store"/);
  assert.match(sw, /if \(url\.origin !== self\.location\.origin\)/);
  assert.doesNotMatch(sw, /Everything else \(images, icons\): stale-while-revalidate/);

  const db = read("assets/db.js");
  assert.match(db, /function clearLegacyImageCaches\(/);
  assert.match(db, /clearLegacyImageCaches,/);
  assert.match(read("assets/app.js"), /window\.DB\.clearLegacyImageCaches/);
});