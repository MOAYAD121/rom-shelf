"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");

test("1.0.0 brings provider artwork into the classics catalog", () => {
  const app = read("assets/app.js");
  assert.match(app, /const CATALOG_ART_CACHE = new Map\(\)/);
  assert.match(app, /function scheduleCatalogArtEnhancement\(/);
  assert.match(app, /function applyCatalogArt\(/);
  assert.match(app, /has-provider-art/);
  assert.match(app, /data-art-title=/);
  assert.match(app, /provider\.fetchArt\(/);

  const client = read("assets/game-providers.js");
  assert.match(client, /function fetchArt\(/);
  assert.match(client, /game-art/);
  assert.match(client, /fetchArt,/);
  assert.doesNotMatch(client, /STEAMGRIDDB_API_KEY|THEGAMESDB_API_KEY/);

  const artApi = read("api/game-art.js");
  assert.match(artApi, /require\("\.\/game-data\.js"\)/);
  assert.match(artApi, /fetchSgdb\(title, year, sgdbId \? \{ coverOnly: true, sgdbId \} : \{ coverOnly: true \}\)/);
  assert.match(artApi, /fetchTgdb\(title, platformName, platform, year, \{ coverOnly: true \}\)/);
  assert.match(read("api/_security.js"), /Access-Control-Allow-Origin/);
  assert.match(artApi, /guard\(req, res\)/);
  assert.match(artApi, /s-maxage=604800/);
  assert.match(artApi, /private, no-store, max-age=0/);
  assert.match(artApi, /Vercel-CDN-Cache-Control/);
  const dataApi = read("api/game-data.js");
  assert.match(dataApi, /module\.exports\.fetchSgdb = fetchSgdb/);
  assert.match(dataApi, /module\.exports\.fetchTgdb = fetchTgdb/);
  assert.match(dataApi, /opts\.coverOnly \? \["grids"\]/);

  const html = read("index.html");
  assert.match(html, /assets\/theme-9\.2\.css\?v=2\.0\.0/);
  assert.match(html, /assets\/game-providers\.js\?v=2\.0\.0/);
  const sw = read("sw.js");
  assert.match(sw, /\.\/assets\/theme-9\.2\.css/);
  assert.match(sw, /\.\/assets\/game-providers\.js/);
});

test("video is a themed facade with an in-app player, not an inline YouTube frame", () => {
  const app = read("assets/app.js");
  assert.match(app, /function videoHeroMarkup\(/);
  assert.match(app, /function openVideoLightbox\(/);
  assert.match(app, /acd-watch-btn/);
  assert.match(app, /data-action="open-video"/);
  assert.match(app, /className = "video-lightbox"/);
  assert.match(app, /video-lightbox-backdrop/);
  assert.match(app, /data-action="video-close"/);
  assert.match(app, /class="acd-video-hero"/);
  assert.match(app, /class="acd-video-poster"/);
  assert.doesNotMatch(app, /<a class="btn" href="\$\{esc\(videoUrl\)\}" target="_blank" rel="noopener noreferrer">\$\{icon\("i-play"\)\}/);
  assert.match(app, /videoHeroMarkup\(firstItem, game\.title\)/);
  assert.match(app, /openVideoLightbox\(\{/);

  const css = read("assets/game-detail.css");
  assert.match(css, /\.acd-video-hero \{/);
  assert.match(css, /\.acd-video-poster \{/);
  assert.match(css, /\.video-lightbox-shell \{/);
  assert.match(css, /\.video-lightbox-stage \{/);
  assert.match(css, /\.video-lightbox-host \{/);
  assert.match(css, /\.video-controls \{/);

  const i18n = read("assets/i18n.js");
  assert.equal((i18n.match(/"classics\.videoHint"/g) || []).length, 4, "videoHint is translated");
});

test("1.0.0 owns four complete design languages with working light modes", () => {
  const css = read("assets/theme-9.2.css");
  for (const design of ["romshelf", "m3", "win11", "glass"]) {
    assert.match(css, new RegExp('html\\[data-design="' + design + '"\\]'));
  }
  assert.match(css, /html\[data-theme="dark"\]\s*\{[\s\S]{0,180}?--ui-accent:/);
  assert.match(css, /html\[data-design="glass"\]\[data-theme="light"\]\s*\{[\s\S]{0,700}?--glass-bg: #e8f0fb;/);
  assert.match(css, /html\[data-design="win11"\]\[data-theme="light"\]\s*\{[\s\S]{0,700}?--win-mica: #f3f3f3;/);
  assert.match(css, /html\[data-design="romshelf"\]\[data-theme="light"\]\s*\{[\s\S]{0,500}?--rs-bg: #f1f4fa;/);
  assert.match(css, /html\[data-design="romshelf"\] \.btn-primary,[\s\S]{0,500}?color: var\(--ui-accent-ink\);/);
  assert.match(css, /html\[data-design="m3"\] \.btn-primary,[\s\S]{0,160}?background: var\(--md-primary\);/);
  assert.match(css, /html\[data-design="win11"\] \.btn-primary,[\s\S]{0,220}?background: var\(--md-primary\);/);
  assert.match(css, /html\[data-design="glass"\]\[data-theme="light"\] \.btn-primary,[\s\S]{0,350}?color: var\(--ui-accent-ink\);/);

  // Catalog cards become portrait posters with contained provider covers.
  assert.match(css, /html\[data-design\] \.classic-cover \{[\s\S]{0,120}?aspect-ratio: 3 \/ 4;/);
  assert.match(css, /html\[data-design\] \.classic-cover \.classic-cover-img \{[\s\S]{0,230}?object-fit: contain !important;/);
  assert.match(css, /html\[data-design\] \.classic-list-thumb \.classic-cover-img \{[\s\S]{0,230}?object-fit: contain !important;/);
  assert.match(css, /@media \(max-width: 700px\)[\s\S]{0,400}\.classics-filterbar/);

  const i18n = read("assets/i18n.js");
  for (const key of ["settings.design.m3", "settings.design.win11", "settings.design.glass", "settings.design.romshelfDesc"]) {
    assert.equal((i18n.match(new RegExp('"' + key + '"', "g")) || []).length, 4, key + " is translated");
  }
  assert.match(i18n, /"settings\.design\.m3": "Google Material 3"/);
  assert.match(i18n, /"settings\.design\.win11": "Fluent 2 — Windows 11"/);
  assert.match(i18n, /"settings\.design\.glass": "Glass — Liquid Glass"/);
});