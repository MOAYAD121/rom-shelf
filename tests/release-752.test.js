"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");

test("release 1.0.0 identifiers are consistent across app and shells", () => {
  const app = read("assets/app.js");
  assert.match(app, /const VERSION = "2\.0\.0";/);

  const html = read("index.html");
  assert.ok((html.match(/\?v=2\.0\.0/g) || []).length >= 20);
  assert.equal((html.match(/\?v=6\.3\.8/g) || []).length, 0);

  const sw = read("sw.js");
  assert.match(sw, /CACHE = "rom-shelf-shell-v2\.0\.0"/);

  const desktop = read("build/desktop/package.json");
  assert.match(desktop, /"version": "2\.0\.0"/);
  assert.match(desktop, /app-version=2\.0\.0/);

  const android = read("build/android-app/package.json");
  assert.match(android, /"version": "2\.0\.0"/);

  const gradle = read("build/android-app/android/app/build.gradle");
  assert.match(gradle, /versionCode 60/);
  assert.match(gradle, /versionName "2\.0\.0"/);
});

test("Lite WebView2 shell keeps real persistence instead of demo mode", () => {
  const program = read("build/webview2/Program.cs");
  assert.match(program, /AssemblyVersion\("1\.0\.0\.0"\)/);
  assert.match(program, /AssemblyFileVersion\("1\.0\.0\.0"\)/);
  assert.ok(!program.includes("index.html?demo=1"));
  assert.match(program, /new Uri\("https:\/\/romshelf\.local\/index\.html"\)/);
});

test("game page keeps the direct-download card page", () => {
  const app = read("assets/app.js");
  assert.match(app, /function gameDownloadCardList\(/);
  assert.match(app, /function renderGameDownloadCards\(/);
  assert.match(app, /<details class="game-more-sources">/);
  assert.match(app, /function resolveMediaFire\(/);
  assert.match(app, /catalogEntryMatchesGame/);
});

test("game screenshots use the asymmetric gallery with dot and thumbnail navigation", () => {
  const app = read("assets/app.js");
  assert.match(app, /function classicArtBundleForGame\(/);
  assert.match(app, /class="acd-media-split"/);
  assert.match(app, /class="acd-cover-panel"/);
  assert.match(app, /class="acd-gameplay-panel"/);
  assert.match(app, /classic-gallery-hero acd-gameplay-hero/);
  assert.match(app, /classic-gallery-rail acd-shot-rail/);
  assert.match(app, /classic-gallery-thumb acd-dot/);
  assert.match(app, /data-action="gallery-pick"/);
  assert.match(app, /data-gallery="classicPlay"/);
  assert.match(app, /case "gallery-pick"/);
  assert.equal((app.match(/renderShots\(/g) || []).length, 0);

  const css = read("assets/game-detail.css");
  assert.match(css, /\.modal\.game \.acd-media-split[\s\S]*?grid-template-columns: minmax\(150px, \.78fr\) minmax\(0, 1\.9fr\);/);
  assert.match(css, /\.modal\.game \.acd-shot-rail[\s\S]*?overflow-x: auto/);
  assert.match(css, /\.modal\.game \.acd-shot-rail \.classic-gallery-thumb\.acd-shot-thumb\.is-active/);
});

test("Rutracker Consoles is a named per-game JSON source", { skip: !fs.existsSync(path.join(root, "assets/data/roms-portugues.json")) && "bundled catalog ships with release assets" }, () => {
  const app = read("assets/app.js");
  assert.match(app, /const RUTRACKER_SOURCE_URL = "https:\/\/hydralinks\.cloud\/sources\/roms-portugues\.json";/);
  assert.match(app, /name: "Rutracker Consoles", url: RUTRACKER_SOURCE_URL, fallbackUrl: "assets\/data\/roms-portugues\.json"/);
  assert.match(app, /existing\.name !== source\.name/);
  assert.match(app, /items\.filter\(\(entry\) => entry\.sourceId === "builtin:" \+ catalog\.url\)\.length/);

  // The external "game sources" list is no longer injected into downloads.
  const start = app.indexOf("function classicBaseDownloadsMarkup(");
  const end = app.indexOf("function classicExtrasDownloadsMarkup(");
  const fn = app.slice(start, end);
  assert.ok(start >= 0 && end > start);
  assert.ok(!fn.includes("gameWebSourcesMarkup("));

  const file = path.join(root, "assets/data/roms-portugues.json");
  assert.ok(fs.existsSync(file), "bundled catalog is present");
  const data = JSON.parse(fs.readFileSync(file, "utf8"));
  assert.equal(data.name, "Rutracker Consoles");
  assert.ok(data.downloads.length >= 24000);
});

test("changelog documents 6.3.16 source work", () => {
  const changelog = read("CHANGELOG.md");
  assert.match(changelog, /## 6\.3\.16/);
  const section = changelog.slice(changelog.indexOf("## 6.3.16"), changelog.indexOf("## 6.3.8"));
  assert.ok(section.includes("Rutracker Consoles"));
  assert.ok(section.includes("مصادر اللعبة"));
});
