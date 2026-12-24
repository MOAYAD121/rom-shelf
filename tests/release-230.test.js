"use strict";

/* Regression tests for the 2.3.2 download freeze fix + website redesign. */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");

test("pressing download never loads the removed 23 MB classics media supplement", () => {
  const app = read("assets/app.js");
  // No call site may schedule the deleted legacy file anymore.
  assert.doesNotMatch(app, /script\.src = "\.\/assets\/classics-media\.js"/);
  assert.doesNotMatch(app, /classicsMediaPromise/);
  const renderDownloads = app.slice(app.indexOf("function renderDownloads()"), app.indexOf("function renderDownloads()") + 900);
  assert.doesNotMatch(renderDownloads, /loadClassicsMedia/);
  const openClassicGame = app.slice(app.indexOf("async function openClassicGame("), app.indexOf("async function openClassicGame(") + 2600);
  assert.doesNotMatch(openClassicGame, /loadClassicsMedia\(\)/);
  // The helper stays as a safe no-op.
  assert.match(app, /function loadClassicsMedia\(\) \{\s*return Promise\.resolve\(null\);/);
});

test("the landing website follows the dark glass showcase style with working sections", () => {
  const site = read("site/index.html");
  assert.match(site, /Readex Pro/);
  assert.match(site, /class="hero-card"/);
  assert.match(site, /class="hero-collage"/);
  assert.match(site, /class="feature-grid"/);
  assert.match(site, /class="showcase"/);
  assert.match(site, /class="download-panel/);
  assert.match(site, /data-platform="windows"/);
  assert.match(site, /data-platform="android"/);
  assert.match(site, /data-platform="web"/);
  assert.match(site, /class="faq-list/);
  assert.match(site, /class="cta-banner/);
  assert.match(site, /class="footer-card"/);
  assert.match(site, /ROM-Shelf-2\.3\.2-merged-win64\.zip/);
  assert.match(site, /ROM-Shelf-2\.3\.2\.apk/);
  assert.match(site, /github\.com\/MOAYAD121\/rom-shelf/);
  assert.match(site, /id="navToggle"/);
  assert.match(site, /prefers-reduced-motion/);
  for (const image of ["home.png", "classics.png", "game.png", "cards.png", "downloads.png"]) {
    assert.ok(fs.existsSync(path.join(root, "site/shots", image)), image + " exists");
  }
});

test("documented version 2.3.0 is aligned across app, Rust and Android", () => {
  assert.match(read("assets/app.js"), /const VERSION = "2\.3\.2";/);
  assert.match(read("rust/Cargo.toml"), /version = "2\.3\.2"/);
  assert.match(read("rust/src/model.rs"), /APP_VERSION: &str = "2\.3\.2"/);
  assert.match(read("build/android-app/android/app/build.gradle"), /versionCode 66/);
  assert.match(read("build/android-app/android/app/build.gradle"), /versionName "2\.3\.2"/);
  assert.match(read("sw.js"), /rom-shelf-shell-v2\.3\.2/);
  assert.match(read("index.html"), /\?v=2\.3\.2/);
});
