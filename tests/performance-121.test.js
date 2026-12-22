"use strict";

/* Regression tests for the 2.3.0 speed / resource-usage fixes. */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");

test("CSP allows the YouTube IFrame API script so in-app video works", () => {
  const config = JSON.parse(read("vercel.json"));
  const csp = config.headers
    .flatMap((entry) => entry.headers)
    .find((header) => header.key === "Content-Security-Policy").value;
  assert.match(csp, /script-src 'self' https:\/\/www\.youtube\.com/);
  assert.match(csp, /frame-src https:\/\/www\.youtube\.com/);
  assert.match(read("rust/src/native_server.rs"), /script-src 'self' https:\/\/www\.youtube\.com/);
  assert.match(read("serve.py"), /script-src 'self' https:\/\/www\.youtube\.com/);
});

test("idle resource use: ambient blur animation removed, animations pause when hidden", () => {
  const css = read("assets/motion.css");
  const ambient = css.slice(css.indexOf("body::after"), css.indexOf("@keyframes m3-rise"));
  assert.doesNotMatch(ambient, /filter:\s*blur\(42px\)/);
  assert.doesNotMatch(ambient, /animation:/);
  assert.doesNotMatch(ambient, /will-change/);
  assert.match(css, /html\.rs-page-hidden \*/);
  assert.match(css, /animation-play-state:\s*paused/);
  const js = read("assets/motion.js");
  assert.match(js, /document\.documentElement\.classList\.toggle\("rs-page-hidden", hidden\)/);
  assert.match(js, /if \(document\.hidden\) return;/);
});

test("the removed 23 MB classics media supplement is never loaded", () => {
  const app = read("assets/app.js");
  // The classics list must not schedule the 23 MB media file during idle.
  const renderClassics = app.slice(app.indexOf("function renderClassics()"), app.indexOf("function renderClassics()") + 1200);
  assert.doesNotMatch(renderClassics, /loadClassicsMedia/);
  assert.doesNotMatch(renderClassics, /requestIdleCallback/);
  // Opening Downloads after pressing download must not load the old supplement.
  const renderDownloads = app.slice(app.indexOf("function renderDownloads()"), app.indexOf("function renderDownloads()") + 900);
  assert.doesNotMatch(renderDownloads, /loadClassicsMedia/);
  assert.doesNotMatch(renderDownloads, /classicsMediaPromise/);
  assert.doesNotMatch(app, /script\.src = "\.\/assets\/classics-media\.js"/);
});

test("hltb supplement is still loaded lazily and its script tag is released", () => {
  const app = read("assets/app.js");
  assert.match(app, /script\.remove\(\)/);
  assert.match(app, /script\.src = versionedAsset\("\.\/assets\/hltb-data\.js"\)/);
  // 2.0: the 56 MB LaunchBox snapshot loader is gone entirely.
  assert.doesNotMatch(app, /assets\/classics-data\.js/);
});

test("catalog warm-up waits for the Downloads view and respects data saver", () => {
  const app = read("assets/app.js");
  assert.match(app, /connection\.saveData/);
  assert.match(app, /if \(document\.hidden\) \{\s*\n\s*window\.setTimeout\(runNext, 3000\);/);
  assert.match(app, /target === "downloads" && !state\._catalogWarmupStarted && state\.downloadCatalog/);
  // boot() must not start catalog downloads on launch anymore.
  const boot = app.slice(app.indexOf("async function boot()"));
  const bootEnd = boot.indexOf("scheduleCatalogWarmup", 100);
  const callInBoot = boot.slice(0, 14000).match(/^\s*scheduleCatalogWarmup\(manager\);\s*$/m);
  assert.equal(callInBoot, null, "boot() does not call scheduleCatalogWarmup directly");
});

test("documented version 1.2.1 is aligned across app, Rust and Android", () => {
  assert.match(read("assets/app.js"), /const VERSION = "2\.3\.0";/);
  assert.match(read("rust/Cargo.toml"), /version = "2\.3\.0"/);
  assert.match(read("rust/src/model.rs"), /APP_VERSION: &str = "2\.3\.0"/);
  assert.match(read("build/android-app/android/app/build.gradle"), /versionCode 64/);
  assert.match(read("build/android-app/android/app/build.gradle"), /versionName "2\.3\.0"/);
  assert.match(read("sw.js"), /rom-shelf-shell-v2\.3\.0/);
  assert.match(read("index.html"), /\?v=2\.3\.0/);
});
