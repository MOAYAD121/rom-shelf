"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");

test("1.0.0 groups the home systems and sorts each group by date", () => {
  const app = read("assets/app.js");
  assert.match(app, /const SYSTEM_BRAND_ORDER = \["nintendo", "sony", "sega", "xbox", "atari", "arcade", "other"\]/);
  assert.match(app, /function systemBrandGroup\(/);
  assert.match(app, /function systemDateValue\(/);
  assert.match(app, /sort\(\(a, b\) => \{[\s\S]{0,500}?groupA - groupB/);
  assert.match(app, /systems-group-head/);
  assert.match(app, /home\.brandGroup\./);

  const css = read("assets/systems-home.css");
  assert.match(css, /minmax\(320px, 1fr\)/);
  assert.match(css, /\.system-home-card \{[\s\S]{0,180}?min-height: 390px;/);
  assert.match(css, /\.shc-image \{[\s\S]{0,180}?width: 74%;/);
  assert.match(css, /\.shc-image img \{[\s\S]{0,160}?max-height: 300px;/);
  assert.match(css, /\.shc-logo \{[\s\S]{0,160}?max-height: 64px;/);
  assert.match(css, /\.systems-group-head \{/);

  const i18n = read("assets/i18n.js");
  for (const key of ["nintendo", "sony", "sega", "xbox", "atari", "arcade", "other"]) {
    assert.equal((i18n.match(new RegExp('"home\\.brandGroup\\.' + key + '"', "g")) || []).length, 4, key + " is translated");
  }
});

test("1.0.0 uses provider-only media and never persists image/API caches on the device", () => {
  const app = read("assets/app.js");
  assert.match(app, /const IMAGE_NONCE = /);
  assert.match(app, /function freshImageUrl\(/);
  assert.match(app, /function nonceProviderMedia\(/);
  assert.match(app, /const merged = mergeGameData\(nonceProviderMedia\(result\.data\), found\);/);
  assert.match(app, /nonceProviderMedia\(result\.data\)/);
  assert.match(app, /has-pending-art/);
  assert.match(app, /freshImageUrl\(result\.cover\)/);
  assert.doesNotMatch(app, /const mode = Number\(\(state\.settings \|\| \{\}\)\.dataSource\)/);
  assert.doesNotMatch(app, /if \(mode === 1\) return Object\.assign/);

  const launchbox = read("assets/launchbox.js");
  assert.match(launchbox, /const providerMode = /);
  assert.match(launchbox, /if \(providerMode && current\.length\) continue;/);

  const apiData = read("api/game-data.js");
  assert.match(apiData, /Cache-Control", "private, no-store, max-age=0"/);
  assert.match(apiData, /Vercel-CDN-Cache-Control", "public, s-maxage=86400/);
  const apiArt = read("api/game-art.js");
  assert.match(apiArt, /Cache-Control", "private, no-store, max-age=0"/);
  assert.match(apiArt, /Vercel-CDN-Cache-Control/);
  assert.match(read("assets/game-providers.js"), /cache: "no-store"/);

  const css = read("assets/theme-9.2.css");
  assert.match(css, /\.classic-cover\.has-pending-art \.classic-cover-img/);
  assert.match(css, /catalogArtSweep/);

  const sw = read("sw.js");
  assert.match(sw, /request\.destination === "image"/);
  assert.match(sw, /fetch\(request, \{ cache: "no-store" \}\)/);
});

test("1.0.0 plays video in-window with custom speed and quality controls", () => {
  const app = read("assets/app.js");
  assert.match(app, /function ensureYouTubeApi\(/);
  assert.match(app, /function mountVideoLightboxPlayer\(/);
  assert.match(app, /new YT\.Player\(host,/);
  assert.match(app, /playerVars: \{[\s\S]{0,220}?controls: 0/);
  assert.match(app, /data-video-speed/);
  assert.match(app, /data-video-quality/);
  assert.match(app, /data-video-seek/);
  assert.match(app, /data-video-action="toggle"/);
  assert.match(app, /data-video-action="fullscreen"/);
  assert.match(app, /setPlaybackRate\(/);
  assert.match(app, /setPlaybackQuality\(/);
  assert.match(app, /video-ctrl-field/);
  assert.match(app, /video-lightbox-host/);
  assert.match(app, /ensureYouTubeApi\(\)\.catch\(\(\) => undefined\)/);

  const css = read("assets/game-detail.css");
  assert.match(css, /\.video-controls \{/);
  assert.match(css, /\.video-select \{/);
  assert.match(css, /\.video-lightbox-shell:fullscreen/);

  const i18n = read("assets/i18n.js");
  for (const key of ["classics.videoSpeed", "classics.videoQuality", "classics.videoPause", "classics.videoFullscreen"]) {
    assert.equal((i18n.match(new RegExp('"' + key + '"', "g")) || []).length, 4, key + " is translated");
  }
});

test("settings are simplified around the protected provider chain and 1.0.0 is the official version", () => {
  const app = read("assets/app.js");
  assert.doesNotMatch(app, /data-action="set-data-source"/);
  assert.doesNotMatch(app, /data-action="set-art-provider"/);
  assert.match(app, /provider-chain/);
  assert.match(app, /provider-pill/);

  const css = read("assets/theme-9.2.css");
  assert.match(css, /\.provider-chain \{/);
  assert.match(css, /html\[data-design\] \.settings-grid \{/);
  assert.match(css, /@media \(max-width: 700px\)[\s\S]{0,1600}?settings-grid/);

  assert.match(read("assets/app.js"), /const VERSION = "2\.3\.0"/);
  assert.match(read("index.html"), /v=2\.3\.0/);
  assert.match(read("sw.js"), /rom-shelf-shell-v2\.3\.0/);
  assert.match(read("build/android-app/android/app/build.gradle"), /versionCode 64/);
  assert.match(read("build/android-app/android/app/build.gradle"), /versionName "2\.3\.0"/);
});