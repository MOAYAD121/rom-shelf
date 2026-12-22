"use strict";

/* Regression tests for the 2.3.0 sidebar rail + downloads card redesign. */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");

test("sidebar is a compact icon rail with labels and a pill around the active icon", () => {
  const css = read("assets/fonts.css");
  assert.match(css, /--sidebar:\s*94px !important/);
  assert.match(css, /grid-template-columns:\s*94px minmax\(0, 1fr\) !important/);
  assert.match(css, /\.sidebar \.side-link \{[\s\S]*?flex-direction:\s*column !important/);
  assert.match(css, /\.sidebar \.side-link > span \{[\s\S]*?display:\s*block !important/);
  assert.match(css, /\.sidebar \.side-link\.active \.icon,/);
  assert.match(css, /\.sidebar \.side-link \.icon \{[\s\S]*?border-radius:\s*999px !important/);
  assert.match(css, /\.sidebar \.brand-copy \{ display:\s*none !important; \}/);
  assert.match(css, /\.sidebar \.sidebar-foot \.install-card > span:not\(\.install-icon\) \{ display:\s*none !important; \}/);

  const html = read("index.html");
  assert.match(html, /data-action="install" data-i18n-title="common\.install"/);
  assert.match(html, /data-action="cycle-language" data-i18n-title="topbar\.language"/);
});

test("downloads cards show platform, source, type, progress, bytes, speed, percent, peers and seeds", () => {
  const app = read("assets/app.js");
  for (const marker of [
    /function downloadPlatformLabel\(/,
    /function downloadSourceLabel\(/,
    /function downloadTypeLabel\(/,
    /function downloadStatusLabel\(/,
    /function activeDownloadToggleMarkup\(/,
    /class="dl-card-head"/,
    /class="dl-hero-meta"/,
    /class="dl-hero-peers"/,
    /class="dl-peers-count"/,
    /class="dl-seeds-count"/,
    /data-action="torrent-pause"/,
    /data-action="torrent-resume"/,
    /downloads\.peers/,
    /downloads\.seeds/,
    /startTorrentDownload\(url, title, rootId, meta\)/,
    /async function startNativeTorrent\(url, title, rootId, meta\)/,
    /startInAppTorrent\(url, item\.title \|\| "", \{ sourceName, system: systemId, kind \}\)/,
    /job\.peers = Math\.max\(0, Number\(native\.peers\) \|\| 0\)/,
    /job\.seeds = Math\.max\(0, Number\(native\.seeds\) \|\| 0\)/
  ]) {
    assert.match(app, marker);
  }
  const i18n = read("assets/i18n.js");
  assert.equal((i18n.match(/"downloads\.peers":/g) || []).length, 4);
  assert.equal((i18n.match(/"downloads\.seeds":/g) || []).length, 4);
  assert.equal((i18n.match(/"downloads\.downloading":/g) || []).length, 4);

  const css = read("assets/fonts.css");
  assert.match(css, /\.downloads-page \.dl-hero \{[\s\S]*?flex-direction:\s*column !important/);
  assert.match(css, /\.downloads-page \.dl-hero \.download-progress \{[\s\S]*?height:\s*6px !important/);
  assert.match(css, /\.downloads-page \.dl-hero-peers \{/);
});

test("torrent engine exposes live peer and seed counts and carries source metadata", () => {
  const engine = read("assets/dl-engine.js");
  assert.match(engine, /_peerStats\(\)/);
  assert.match(engine, /torrent\.numPeers/);
  assert.match(engine, /peerPieces/);
  assert.match(engine, /status\.peers = stats\.peers/);
  assert.match(engine, /sourceName: this\.sourceName/);
  assert.match(engine, /system: this\.system/);
});

test("native torrent views report connected peers and seeders", () => {
  const rust = read("rust/src/torrents.rs");
  assert.match(rust, /pub peers: u32,/);
  assert.match(rust, /pub seeds: u32,/);
  assert.match(rust, /peer_stats\.live/);
  assert.match(rust, /peer_stats\.live_seeders/);
  const server = read("rust/src/native_server.rs");
  assert.match(server, /"peers": view\.peers,/);
  assert.match(server, /"seeds": view\.seeds,/);
});

test("documented version 2.2.0 is aligned across app, Rust and Android", () => {
  assert.match(read("assets/app.js"), /const VERSION = "2\.3\.0";/);
  assert.match(read("rust/Cargo.toml"), /version = "2\.3\.0"/);
  assert.match(read("rust/src/model.rs"), /APP_VERSION: &str = "2\.3\.0"/);
  assert.match(read("build/android-app/android/app/build.gradle"), /versionCode 64/);
  assert.match(read("build/android-app/android/app/build.gradle"), /versionName "2\.3\.0"/);
  assert.match(read("sw.js"), /rom-shelf-shell-v2\.3\.0/);
  assert.match(read("index.html"), /\?v=2\.3\.0/);
});
