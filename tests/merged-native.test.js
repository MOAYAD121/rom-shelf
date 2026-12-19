"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const root = path.join(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");

test("merged edition loads the native bridge only when the Rust host injects a token", () => {
  const bridge = read("assets/native-bridge.js");
  const config = read("assets/native-config.js");
  assert.match(config, /window\.ROM_SHELF_NATIVE = window\.ROM_SHELF_NATIVE \|\| null;/);

  const page = { window: {}, document: { documentElement: { dataset: {} } }, fetch: async () => { throw new Error("offline"); } };
  vm.runInNewContext(config, page);
  vm.runInNewContext(bridge, page);
  assert.equal(page.window.RomShelfNative, null);

  const nativePage = {
    window: { ROM_SHELF_NATIVE: { available: true, token: "abc123", version: "1.0.0" } },
    document: { documentElement: { dataset: {} } },
    fetch: async () => { throw new Error("offline"); }
  };
  vm.runInNewContext(bridge, nativePage);
  const api = nativePage.window.RomShelfNative;
  assert.equal(api.available, true);
  assert.equal(api.engine, "rust");
  for (const method of ["pickFolder", "scan", "listFolders", "open", "readFile", "writeFile", "extract", "startDownload", "listDownloads", "cancelDownload", "startTorrent", "listTorrents", "pauseTorrent", "resumeTorrent", "cancelTorrent"]) {
    assert.equal(typeof api[method], "function", method + " is exposed");
  }
  assert.equal(nativePage.document.documentElement.dataset.engine, "rust");
  assert.equal(api.joinPath("C:\\roms", "snes/game.sfc"), "C:\\roms/snes/game.sfc");
});

test("web interface uses native scanning, downloads, torrents, extraction and file writes when available", () => {
  const app = read("assets/app.js");
  for (const marker of [
    /const NATIVE = /,
    /function nativeEngine\(/,
    /function isNativeRoot\(/,
    /async function scanNativeRoot\(/,
    /await startNativeDownload\(job, selectedRoot \|\| null\)/,
    /async function startNativeDownload\(/,
    /async function startNativeTorrent\(/,
    /async function finishNativeTorrent\(/,
    /function ensureNativeTorrentPolling\(/,
    /nativeEngine\(\)\.extract\(/,
    /nativeEngine\(\)\.writeFile\(/,
    /nativeEngine\(\)\.cancelDownload\(/,
    /nativeEngine\(\)\.pauseTorrent\(/,
    /settings\.nativeEngine/
  ]) {
    assert.match(app, marker);
  }
  const html = read("index.html");
  assert.ok(html.indexOf("assets/native-config.js") < html.indexOf("assets/native-bridge.js"), "config before bridge");
  assert.ok(html.indexOf("assets/native-bridge.js") < html.indexOf("assets/app.js"), "bridge before app");
  assert.match(html, /native-bridge\.js\?v=1\.0\.0/);
});

test("Rust host serves the UI and protects the native API", () => {
  const server = read("rust/src/native_server.rs");
  for (const route of [
    "/api/native/status",
    "/api/native/pick-folder",
    "/api/native/scan",
    "/api/native/list-folders",
    "/api/native/open",
    "/api/native/file",
    "/api/native/download/start",
    "/api/native/download/list",
    "/api/native/torrent/start",
    "/api/native/torrent/list",
    "/api/native/extract",
    "/api/native/write-file"
  ]) {
    assert.ok(server.includes(route), route + " route is implemented");
  }
  assert.match(server, /x-romshelf-token/);
  assert.match(server, /has_valid_token/);
  assert.match(server, /assets\/native-config\.js/);
  const binary = read("rust/src/bin/rom-shelf-unified.rs");
  assert.match(binary, /WebViewBuilder::new_with_web_context/);
  assert.match(binary, /WebContext::new\(Some\(data_dir\)\)/);
  assert.match(binary, /DEFAULT_PORT: u16 = 41731/);
  assert.match(binary, /NewWindowResponse::Deny/);
});

test("merged package layout and Android/desktop versions are aligned", () => {
  const version = read("rust/src/model.rs").match(/APP_VERSION: &str = "([^"]+)"/)[1];
  assert.equal(version, "1.0.0");
  assert.match(read("rust/Cargo.toml"), /version = "1\.0\.0"/);
  assert.match(read("assets/app.js"), /const VERSION = "1\.0\.0"/);
  assert.match(read("build/android-app/android/app/build.gradle"), /versionName "1\.0\.0"/);
  assert.match(read("build/android-app/android/app/build.gradle"), /versionCode 55/);
  assert.match(read("assets/native-config.js"), /ROM_SHELF_NATIVE/);
});
