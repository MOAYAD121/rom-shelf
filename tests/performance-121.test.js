"use strict";

/* Regression tests for the 1.3.0 speed / resource-usage fixes. */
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

test("heavy classics media supplement loads only on demand", () => {
  const app = read("assets/app.js");
  // The classics list must not schedule the 23 MB media file during idle.
  const renderClassics = app.slice(app.indexOf("function renderClassics()"), app.indexOf("function renderClassics()") + 1200);
  assert.doesNotMatch(renderClassics, /loadClassicsMedia/);
  assert.doesNotMatch(renderClassics, /requestIdleCallback/);
  // The downloads view only pulls it when it has jobs that use its artwork.
  assert.match(app, /const jobs = allDownloadJobs\(\);\s*\n\s*\/\/ Only fetch the 23 MB media supplement/);
  assert.match(app, /if \(jobs\.length && !window\.CLASSICS_MEDIA && !classicsMediaPromise\)/);
});

test("classics snapshot memory is released after mapping and script tags are removed", () => {
  const app = read("assets/app.js");
  assert.match(app, /window\.CLASSICS_DATA = null;/);
  assert.match(app, /script\.remove\(\)/);
  assert.match(app, /script\.src = versionedAsset\("\.\/assets\/classics-data\.js"\)/);
  assert.match(app, /script\.src = versionedAsset\("\.\/assets\/hltb-data\.js"\)/);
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
  assert.match(read("assets/app.js"), /const VERSION = "1\.3\.0";/);
  assert.match(read("rust/Cargo.toml"), /version = "1\.3\.0"/);
  assert.match(read("rust/src/model.rs"), /APP_VERSION: &str = "1\.3\.0"/);
  assert.match(read("build/android-app/android/app/build.gradle"), /versionCode 59/);
  assert.match(read("build/android-app/android/app/build.gradle"), /versionName "1\.3\.0"/);
  assert.match(read("sw.js"), /rom-shelf-shell-v1\.3\.0/);
  assert.match(read("index.html"), /\?v=1\.3\.0/);
});
