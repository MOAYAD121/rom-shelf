"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const root = path.join(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");
const loadWindow = (file, key) => {
  const context = { window: {} };
  vm.runInNewContext(read(file), context, { filename: file });
  return context.window[key];
};

test("release 1.0.0 identifiers are aligned across every runtime", () => {
  assert.match(read("assets/app.js"), /const VERSION = "1\.2\.0";/);
  assert.match(read("rust/Cargo.toml"), /version = "1\.2\.0"/);
  assert.match(read("rust/src/model.rs"), /APP_VERSION: &str = "1\.2\.0"/);
  assert.match(read("sw.js"), /CACHE = "rom-shelf-shell-v1\.2\.0"/);
  assert.match(read("build/android-app/android/app/build.gradle"), /versionCode 57/);
  assert.match(read("build/android-app/android/app/build.gradle"), /versionName "1\.2\.0"/);
  assert.match(read("build/webview2/Program.cs"), /AssemblyVersion\("1\.0\.0\.0"\)/);
  assert.ok((read("index.html").match(/\?v=1\.2\.0/g) || []).length >= 20);
  assert.equal((read("index.html").match(/8\.3\.0/g) || []).length, 0);
});

test("LaunchBox logos, platform icons and download folders are mapped", { skip: !fs.existsSync(path.join(root, "assets/systems")) && "system media ships with release assets" }, () => {
  const data = loadWindow("assets/data/systems-launchbox.js", "SYSTEMS_LAUNCHBOX");
  assert.ok(Object.keys(data.logos).length >= 149, "most systems have a clear logo");
  assert.ok(Object.keys(data.icons).length >= 154, "most systems have a platform icon");
  assert.equal(Object.keys(data.folders).length, 183, "every system has a download folder");

  for (const [id, entry] of Object.entries(data.logos)) {
    assert.ok(entry.file && !/[\\/:]/.test(entry.file), "safe logo file name for " + id);
    assert.ok(fs.existsSync(path.join(root, entry.src)), "bundled logo exists for " + id);
  }
  for (const [id, entry] of Object.entries(data.icons)) {
    assert.ok(entry.file && !/[\\/:]/.test(entry.file), "safe icon file name for " + id);
    assert.ok(fs.existsSync(path.join(root, entry.src)), "bundled icon exists for " + id);
  }
  for (const [id, folder] of Object.entries(data.folders)) {
    assert.ok(folder && !/[\\/:*?"<>|]/.test(folder), "safe LaunchBox folder for " + id);
  }

  assert.equal(data.folders.nes, "Nintendo Entertainment System");
  assert.equal(data.folders["3ds"], "Nintendo 3DS");
  assert.equal(data.folders.cps, "Arcade");
  assert.equal(data.folders.snesna, "Super Nintendo Entertainment System");
  assert.equal(data.folders.gbh, "Nintendo Game Boy");
  assert.equal(data.folders.genh, "Sega Genesis");
  assert.equal(data.folders.windows9x, "Windows");
  assert.equal(data.folders.dragon32, "Dragon 32_64");
  assert.equal(data.folders.ti99, "Texas Instruments TI 99_4A");
});

test("the home grid and system page prefer LaunchBox logos and platform icons", () => {
  const app = read("assets/app.js");
  assert.match(app, /const LAUNCHBOX_SYSTEM_MAP = \{/);
  assert.match(app, /const SYSTEMS_LAUNCHBOX = window\.SYSTEMS_LAUNCHBOX/);
  assert.match(app, /function systemLogoMarkup\(/);
  assert.match(app, /function platformIconMarkup\(/);
  assert.match(app, /function launchboxMediaUrl\(/);
  assert.match(app, /kind === "logo" \? "logos" : kind === "icon" \? "icons"/);
  assert.match(app, /systemLogoMarkup\(system\.id, versionedAsset\(info\.logo\), "shc-logo"/);
  assert.match(app, /systemLogoMarkup\(id, versionedAsset\(info\.logo\)/);
  assert.match(app, /platformIconMarkup\(id, "platform-badge-icon"/);
  assert.match(app, /platformIconMarkup\(resolved, "platform-badge-icon"/);
  assert.match(app, /data-fallback=/);
  assert.doesNotMatch(read("index.html"), /assets\/hltb-data\.js/);

  const html = read("index.html");
  const sw = read("sw.js");
  assert.match(html, /assets\/data\/systems-launchbox\.js/);
  assert.match(sw, /assets\/data\/systems-launchbox\.js/);
  assert.match(read("assets/native-bridge.js"), /mediaUrl\(kind, file\)/);
  assert.match(read("assets/native-bridge.js"), /gamesDir: config\.gamesDir/);
  assert.match(read("rust/src/native_server.rs"), /\/api\/native\/launchbox-media/);
  assert.match(read("rust/src/native_server.rs"), /fn launchbox_media_response/);
  assert.match(read("rust/src/native_server.rs"), /"gamesDir": display_path\(&games_dir\)/);
});

test("device images are optimized 1080px WebPs with reduced weight", { skip: !fs.existsSync(path.join(root, "assets/systems/images")) && "system images ship with release assets" }, () => {
  const dir = path.join(root, "assets/systems/images");
  const files = fs.readdirSync(dir).filter((name) => name.endsWith(".webp"));
  assert.equal(files.length, 183);
  let total = 0;
  for (const name of files) {
    const buffer = fs.readFileSync(path.join(dir, name));
    total += buffer.length;
    assert.equal(buffer.toString("ascii", 0, 4), "RIFF", name + " is RIFF");
    assert.equal(buffer.toString("ascii", 8, 12), "WEBP", name + " is WebP");
    assert.equal(buffer.toString("ascii", 12, 16), "VP8X", name + " is extended WebP");
    const width = 1 + (buffer[24] | (buffer[25] << 8) | (buffer[26] << 16));
    const height = 1 + (buffer[27] | (buffer[28] << 8) | (buffer[29] << 16));
    assert.equal(width, 1080, name + " width");
    assert.equal(height, 1080, name + " height");
    assert.ok(buffer.length < 200 * 1024, name + " stays small");
  }
  assert.ok(total < 20 * 1024 * 1024, "all device images fit under 20 MB");

  const map = JSON.parse(read("tools/system-art-map.json"));
  assert.equal(Object.keys(map).length, 175);
  assert.equal(map.nes, "nes");
  assert.equal(map.pcecd, "pce-cd");
  assert.equal(map.windows9x, "win95");
});

test("downloads default to <program>/games with LaunchBox layout", () => {
  const app = read("assets/app.js");
  assert.match(app, /function downloadFolderForSystem\(/);
  assert.match(app, /function ensureDefaultGamesRoot\(/);
  assert.match(app, /function findRootSystemFolder\(/);
  assert.match(app, /function defaultGamesDirectory\(/);
  assert.match(app, /gamesDir/);
  assert.match(app, /rootId: ""/);
  assert.match(app, /mountedDefaultDestination|downloads\.defaultGames/);
  assert.match(app, /ensureDefaultGamesRoot\(\)/);
  const i18n = read("assets/i18n.js");
  for (const key of ["downloads.defaultGames", "downloads.defaultBrowser", "roots.defaultGames"]) {
    assert.equal((i18n.match(new RegExp('"' + key + '"', "g")) || []).length, 4, key + " is translated four times");
  }
});

test("heavy optional payloads are loaded on demand instead of at startup", () => {
  const html = read("index.html");
  const app = read("assets/app.js");
  assert.doesNotMatch(html, /hltb-data\.js/);
  assert.doesNotMatch(html, /import WebTorrent from/);
  assert.match(app, /function loadHltbData\(/);
  assert.match(app, /refreshOpenClassicHltb\(baseGame, openToken\)/);
  assert.match(app, /import\("\.\/assets\/webtorrent\.bundle\.js"\)/);
  assert.match(app, /<img class="shc-bg" src=/);
  assert.match(app, /loading="lazy" decoding="async" aria-hidden="true"/);
  assert.doesNotMatch(app, /function renderArtGallery\(/);
});