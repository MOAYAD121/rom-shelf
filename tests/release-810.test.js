"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const root = path.join(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");

function loadSpecs() {
  const context = { window: {} };
  vm.runInNewContext(read("assets/data/systems-specs.js"), context);
  return context.window.SYSTEMS_SPECS;
}

test("system specs cover all 183 systems with wiki and LaunchBox data", () => {
  const specs = loadSpecs();
  const ids = Object.keys(specs);
  assert.equal(ids.length, 183);
  for (const id of ids) {
    assert.ok(specs[id].manufacturer, id + " has a manufacturer");
    assert.ok(specs[id].type, id + " has a type");
    assert.ok(specs[id].releaseDate, id + " has a release date");
    assert.ok(specs[id].emulators && Array.isArray(specs[id].emulators.computer), id + " has emulator groups");
  }

  const nes = specs.nes;
  assert.equal(nes.developer, "Nintendo R&D2");
  assert.equal(nes.manufacturer, "Nintendo");
  assert.equal(nes.generation, "Third");
  assert.equal(nes.emulated, "Yes");
  assert.ok(nes.emulators.computer.includes("Mesen"));
  assert.ok(nes.emulators.mobile.length > 0);
  assert.ok(nes.price.includes("$179"));
  assert.match(nes.launchbox.url, /gamesdb\.launchbox-app\.com/);

  const three = specs["3ds"];
  assert.equal(three.priceShort, "$249");
  assert.equal(three.predecessor, "DS(i)");
  assert.equal(three.successor, "Switch");
  assert.equal(three.launchbox.id, 24);
  assert.ok(three.wikiUrl.includes("Nintendo_3DS_emulators"));
  assert.ok(three.emulators.mobile.includes("Citra and forks / citra libretro"));

  const gamecube = specs.gc;
  assert.equal(gamecube.priceShort, "$199");
  assert.equal(gamecube.emulated, "Yes");
  assert.ok(gamecube.emulators.computer.includes("Dolphin"));
});

test("platform badges, horizontal shelves and the redesigned game page are wired", () => {
  const app = read("assets/app.js");
  for (const marker of [
    /function classicPlatformBadgeMarkup\(/,
    /function classicPlatformBadgeLabel\(/,
    /classicThumbMarkup\(game, "classic-poster-cover", undefined, true\)/,
    /classicPlatformBadgeMarkup\(game\)/,
    /classic-shelf-row/,
    /acd-title-card/,
    /acd-media-split/,
    /acd-physical-media/,
    /acd-dots/,
    /acd-specs-card/,
    /acd-story-box/,
    /classics\.gameModes/,
    /classics\.perspectives/,
    /classics\.cooperative/,
    /classics\.publishers/,
    /home\.gamesCount/,
    /system\.specifications/,
    /system\.emulatorsComputer/,
    /system\.catalogGames/,
    /class="classic-gallery-thumb acd-dot/
  ]) {
    assert.match(app, marker);
  }
  assert.match(app, /const SYSTEM_SPECS = window\.SYSTEMS_SPECS \|\| \{\};/);
});

test("the new styles put the badge top-right, device image top-left and price by the logo", () => {
  const gameCss = read("assets/game-detail.css");
  assert.match(gameCss, /\.cover-top \.cover-badge[\s\S]*?top: 8px;[\s\S]*?right: 8px;/);
  assert.match(gameCss, /rgba\(196, 181, 253/);
  assert.match(gameCss, /\.classic-shelf-row[\s\S]*?grid-auto-flow: column;[\s\S]*?overflow-x: auto;/);
  assert.match(gameCss, /text-overflow: ellipsis/);
  assert.match(gameCss, /\.acd-title-card[\s\S]*?border: 1px solid/);
  assert.match(gameCss, /\.modal\.game \.acd-media-split[\s\S]*?grid-template-columns: minmax\(150px, \.78fr\) minmax\(0, 1\.9fr\);/);
  assert.match(gameCss, /\.acd-gameplay-panel[\s\S]*?aspect-ratio: 16 \/ 9;/);
  assert.match(gameCss, /\.acd-dots[\s\S]*?background: rgba\(4, 8, 14, \.86\);/);
  assert.match(gameCss, /\.acd-spec-row[\s\S]*?border-bottom: 1px solid/);
  assert.match(gameCss, /\.acd-story-box[\s\S]*?border: 1px solid/);

  const homeCss = read("assets/systems-home.css");
  assert.match(homeCss, /\.shc-image[\s\S]*?top: 16px;[\s\S]*?left: 16px;[\s\S]*?width: 74%;/);
  assert.match(homeCss, /\.shc-image img \{[\s\S]*?max-height: 300px;/);
  assert.match(homeCss, /\.shc-bg[\s\S]*?background-position: right center;/);
  assert.match(homeCss, /\.shc-price/);
  assert.match(homeCss, /\.shc-brand-row/);
  assert.match(homeCss, /\.shc-count[\s\S]*?right: 12px;/);
  assert.match(homeCss, /\.system-spec-table/);
  assert.match(homeCss, /\.system-emulators/);
});

test("new page assets are loaded and cached, and metadata providers supply extra game fields", () => {
  const html = read("index.html");
  assert.match(html, /assets\/data\/systems-specs\.js\?v=1\.0\.0/);
  assert.match(html, /assets\/game-detail\.css\?v=1\.0\.0/);
  const sw = read("sw.js");
  assert.match(sw, /\.\/assets\/data\/systems-specs\.js/);
  assert.match(sw, /\.\/assets\/game-detail\.css/);
  assert.match(sw, /rom-shelf-shell-v1\.0\.0/);

  const igdb = read("assets/igdb.js");
  assert.match(igdb, /"game_modes\.name"/);
  assert.match(igdb, /"player_perspectives\.name"/);
  assert.match(igdb, /"franchises\.name"/);
  assert.match(igdb, /gameModes:/);
  assert.match(igdb, /perspectives:/);
  assert.match(igdb, /franchise:/);

  const metadata = read("assets/metadata.js");
  assert.match(metadata, /claimIds\(entity, "P404"\)/);
  assert.match(metadata, /claimIds\(entity, "P179"\)/);
  assert.match(metadata, /gameModes:/);
  assert.match(metadata, /franchise:/);

  for (const file of ["assets/i18n.js"]) {
    const text = read(file);
    for (const key of ["home.gamesCount", "system.developer", "system.generation", "system.discontinued", "system.predecessor", "system.successor", "system.price", "system.emulators", "system.specifications", "classics.gameModes", "classics.perspectives", "classics.franchise", "classics.publishers"]) {
      assert.ok(text.includes('"' + key + '"'), key + " is translated");
    }
  }
});

test("release 1.0.0 has aligned identifiers", () => {
  assert.match(read("assets/app.js"), /const VERSION = "1\.0\.0";/);
  assert.match(read("rust/Cargo.toml"), /version = "1\.0\.0"/);
  assert.match(read("rust/src/model.rs"), /APP_VERSION: &str = "1\.0\.0"/);
  assert.match(read("build/android-app/android/app/build.gradle"), /versionCode 55/);
  assert.match(read("build/android-app/android/app/build.gradle"), /versionName "1\.0\.0"/);
  assert.match(read("build/webview2/Program.cs"), /AssemblyVersion\("1\.0\.0\.0"\)/);
  assert.ok((read("index.html").match(/\?v=1\.0\.0/g) || []).length >= 20);
  assert.match(read("index.html"), /game-detail\.css\?v=1\.0\.0/);
});
