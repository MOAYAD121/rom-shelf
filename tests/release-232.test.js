"use strict";

/* Regression tests for the 2.3.2 site refresh: per-platform hero collage,
 * section + nav icons, updates/changelog section, explicit download links
 * and patient cover loading on slow connections. */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");

test("hero shows the app on every platform via the devices collage", () => {
  const site = read("site/index.html");
  assert.match(site, /class="hero-collage"/);
  assert.match(site, /src="\/site\/shots\/hero-devices\.png"/);
  assert.doesNotMatch(site, /class="app-frame"/);
  for (const shot of ["hero-devices.png", "mobile.png", "tablet.png", "downloads.png", "home.png", "classics.png", "cards.png", "game.png"]) {
    const file = path.join(root, "site/shots", shot);
    assert.ok(fs.existsSync(file) && fs.statSync(file).size > 20000, shot + " exists and is real");
  }
});

test("every section and nav item has an icon, and the updates section exists", () => {
  const site = read("site/index.html");
  const badges = [...site.matchAll(/<span class="section-badge">([\s\S]*?)<\/span>/g)];
  assert.ok(badges.length >= 7, "at least 7 section badges");
  for (const badge of badges) {
    assert.match(badge[1], /<svg class="icon"[^>]*><use href="#i-[a-z-]+"><\/use><\/svg>/, "badge has an icon");
  }
  const nav = site.slice(site.indexOf('<nav class="nav-links"'), site.indexOf("</nav>", site.indexOf('<nav class="nav-links"')));
  const links = [...nav.matchAll(/<a href="#[^"]+">([\s\S]*?)<\/a>/g)];
  assert.ok(links.length >= 7);
  for (const link of links) {
    assert.match(link[1], /<svg class="icon"[^>]*><use href="#i-[a-z-]+"><\/use><\/svg>/, "nav item has an icon");
  }
  assert.match(nav, /href="#updates"/);
  assert.match(site, /<section id="updates"/);
  assert.match(site, /<span class="update-ver">2\.3\.2<\/span>/);
  assert.match(site, /<span class="update-ver">2\.3\.1<\/span>/);
  assert.match(site, /<span class="update-ver">2\.3\.0<\/span>/);
  assert.match(site, /<span class="update-ver">2\.2\.0<\/span>/);
  assert.match(site, /id="updates"[\s\S]*?github\.com\/MOAYAD121\/rom-shelf\/releases/);
});

test("download buttons use explicit release-tag URLs and the Windows pane is clear", () => {
  const site = read("site/index.html");
  assert.match(site, /releases\/download\/v2\.3\.2\/ROM-Shelf-2\.3\.2-merged-win64\.zip/);
  assert.match(site, /releases\/download\/v2\.3\.2\/ROM-Shelf-2\.3\.2\.apk/);
  assert.doesNotMatch(site, /releases\/latest\/download/);
  assert.match(site, /<bdi dir="ltr">Windows 10\/11 \(x64\)<\/bdi>/);
  assert.match(site, /تحميل لويندوز \(ZIP\)/);
  assert.match(site, /<span dir="ltr">Android 7\+<\/span>/);
});

test("slow cover loads are given time instead of being abandoned after 6 seconds", () => {
  const app = read("assets/app.js");
  const watch = app.slice(app.indexOf("const watchSlow = () =>"), app.indexOf("const watchSlow = () =>") + 600);
  assert.match(watch, /\}, 30000\);/);
  assert.doesNotMatch(watch, /\}, 6000\);/);
  assert.match(app, /withTimeout\(applyDataSource\(baseGame\), 25000, baseGame\)/);
  assert.match(app, /\}\), 22000, null\);/);
  const providers = read("assets/game-providers.js");
  assert.match(providers, /request\("game-art", paramsFor\(info\), 20000\)/);
  assert.match(providers, /request\("game-data", paramsFor\(info\), 20000\)/);
});

test("documented version 2.3.2 is aligned across app, Rust and Android", () => {
  assert.match(read("assets/app.js"), /const VERSION = "2\.3\.2";/);
  assert.match(read("rust/Cargo.toml"), /version = "2\.3\.2"/);
  assert.match(read("rust/src/model.rs"), /APP_VERSION: &str = "2\.3\.2"/);
  assert.match(read("build/android-app/android/app/build.gradle"), /versionCode 66/);
  assert.match(read("build/android-app/android/app/build.gradle"), /versionName "2\.3\.2"/);
  assert.match(read("sw.js"), /rom-shelf-shell-v2\.3\.2/);
  assert.match(read("index.html"), /\?v=2\.3\.2/);
});
