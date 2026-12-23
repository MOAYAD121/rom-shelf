"use strict";

/* Regression tests for the 2.3.1 landing-site asset path / empty-section fix. */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");

test("site images, font and icon resolve under /site even without a trailing slash", () => {
  const site = read("site/index.html");
  assert.match(site, /<base href="\/site\/">/);
  // No root-relative/relative shots paths may escape the /site prefix.
  assert.doesNotMatch(site, /src="shots\//);
  assert.doesNotMatch(site, /url\("shots\//);
  assert.match(site, /\/site\/shots\/downloads\.png/);
  assert.match(site, /\/site\/shots\/ReadexPro-SemiBold\.ttf/);
  assert.match(site, /\/icon\.svg/);
  // Simulate the deployed URL https://rom-shelf.vercel.app/site (no slash).
  const base = new URL("https://rom-shelf.vercel.app/site");
  const urls = [...site.matchAll(/src="([^"]+)"/g)].map((m) => m[1]).filter((u) => !u.startsWith("data:"));
  for (const raw of urls) {
    const resolved = new URL(raw, base);
    assert.equal(resolved.origin, "https://rom-shelf.vercel.app", raw);
    assert.ok(resolved.pathname.startsWith("/site/") || resolved.pathname === "/icon.svg", raw + " -> " + resolved.pathname);
    assert.ok(!resolved.pathname.startsWith("/shots/"), raw + " must not resolve to /shots/");
  }
  // Fonts & preload use the absolute /site path too.
  assert.match(site, /href="\/site\/shots\/ReadexPro-SemiBold\.ttf"/);
});

test("sections are visible by default and reveal animation has a fallback", () => {
  const site = read("site/index.html");
  assert.match(site, /\.reveal \{ opacity: 1; transform: none; \}/);
  assert.match(site, /html\.js-anim \.reveal \{ opacity: 0;/);
  assert.match(site, /html\.js-anim \.reveal\.in \{ opacity: 1;/);
  assert.match(site, /document\.documentElement\.classList\.add\("js-anim"\)/);
  assert.match(site, /never leave a section invisible/);
  assert.match(site, /setTimeout\(function \(\) \{\s*items\.forEach\(function \(item\) \{ item\.classList\.add\("in"\); \}\);/);
  assert.match(site, /\.app-frame img \{[^}]*height: auto;[^}]*aspect-ratio: 16 \/ 10;/);
  assert.match(site, /\.show-media img \{[^}]*height: auto;[^}]*aspect-ratio: 16 \/ 10;/);
  assert.match(site, /\.shot-card img \{[^}]*height: auto;[^}]*aspect-ratio: 16 \/ 10;/);
});

test("documented version 2.3.1 is aligned across app, Rust and Android", () => {
  assert.match(read("assets/app.js"), /const VERSION = "2\.3\.1";/);
  assert.match(read("rust/Cargo.toml"), /version = "2\.3\.1"/);
  assert.match(read("rust/src/model.rs"), /APP_VERSION: &str = "2\.3\.1"/);
  assert.match(read("build/android-app/android/app/build.gradle"), /versionCode 65/);
  assert.match(read("build/android-app/android/app/build.gradle"), /versionName "2\.3\.1"/);
  assert.match(read("sw.js"), /rom-shelf-shell-v2\.3\.1/);
  assert.match(read("index.html"), /\?v=2\.3\.1/);
});
