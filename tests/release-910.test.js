"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");

test("game data follows SteamGridDB → TheGamesDB → LaunchBox with server-side keys", () => {
  const app = read("assets/app.js");
  assert.match(app, /window\.RomShelfGameProviders/);
  assert.match(app, /const merged = mergeGameData\(nonceProviderMedia\(result\.data\), found\);/);
  assert.match(app, /merged\.__source = "providers"/);
  assert.match(app, /classics\.sourceProviders/);
  assert.doesNotMatch(app, /data-setting="sgdbKey"/);
  assert.doesNotMatch(app, /const IGDB = /);
  assert.doesNotMatch(app, /const META = /);

  const client = read("assets/game-providers.js");
  assert.match(client, /\/api\/game-data/);
  assert.match(client, /https:\/\/rom-shelf\.vercel\.app\/api\//);
  assert.doesNotMatch(client, /STEAMGRIDDB_API_KEY|THEGAMESDB_API_KEY/);

  const api = read("api/game-data.js");
  assert.match(api, /process\.env\.STEAMGRIDDB_API_KEY/);
  assert.match(api, /process\.env\.THEGAMESDB_API_KEY/);
  assert.match(api, /search\/autocomplete\//);
  assert.match(api, /Games\/ByGameName/);
  assert.match(api, /Games\/Images/);
  assert.match(api, /Games\/Videos/);
  assert.match(read("api/_security.js"), /Access-Control-Allow-Origin/);
  assert.match(api, /guard\(req, res\)/);
  assert.match(api, /s-maxage=86400/);

  const html = read("index.html");
  assert.match(html, /assets\/game-providers\.js\?v=2\.0\.0/);
  assert.doesNotMatch(html, /assets\/igdb\.js/);
  assert.doesNotMatch(html, /assets\/metadata\.js/);
  assert.doesNotMatch(html, /assets\/steamgriddb\.js/);
  const sw = read("sw.js");
  assert.match(sw, /\.\/assets\/game-providers\.js/);
  assert.doesNotMatch(sw, /\.\/assets\/igdb\.js/);
  assert.doesNotMatch(sw, /\.\/assets\/metadata\.js/);
  assert.doesNotMatch(sw, /\.\/assets\/steamgriddb\.js/);
  for (const key of ["settings.dataSource.1", "settings.dataSource.2", "settings.dataSource.3", "settings.dataSource.4"]) {
    assert.equal((read("assets/i18n.js").match(new RegExp('"' + key + '"', "g")) || []).length, 4, key + " is translated");
  }
});

test("the first screenshot is a playable video and artwork keeps its aspect ratio", () => {
  const app = read("assets/app.js");
  assert.match(app, /function videoInfoForUrl\(/);
  assert.match(app, /function videoFrameMarkup\(/);
  assert.match(app, /data-kind="video"/);
  assert.match(app, /class="acd-video-frame"/);
  assert.match(app, /class="acd-video-iframe"/);
  assert.match(app, /classic-gallery-hero acd-gameplay-hero/);
  assert.match(app, /data-action="gallery-pick"/);
  assert.match(app, /case "gallery-pick"/);
  assert.match(app, /videoHeroMarkup\(/);

  const css = read("assets/game-detail.css");
  assert.match(css, /\.modal\.game \.acd-gameplay-hero \{[\s\S]{0,220}?object-fit: contain;/);
  assert.match(css, /\.modal\.game \.acd-cover-img \{[\s\S]{0,220}?object-fit: contain !important;/);
  assert.match(css, /acd-shot-thumb img \{[\s\S]{0,220}?object-fit: contain;/);
  assert.match(css, /\.acd-video-frame \{/);
  assert.match(css, /\.acd-video-thumb \{/);
  assert.match(css, /\.acd-video-frame iframe/);

  const i18n = read("assets/i18n.js");
  for (const key of ["classics.video", "classics.sourceProviders"]) {
    assert.equal((i18n.match(new RegExp('"' + key + '"', "g")) || []).length, 4, key + " is translated");
  }
});