"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");

test("torrents are ordinary rows in the Downloads view, not a separate section", () => {
  const app = read("assets/app.js");

  assert.ok(!fs.existsSync(path.join(root, "download-center.html")),
    "the standalone torrent page must be gone");
  assert.ok(!app.includes("download-center.html"), "no page may link to a torrent center");
  assert.ok(!app.includes('data-action="open-download-center"'), "the torrent-center button is gone");

  assert.match(app, /const TORRENT_ACTIVE_STATUSES = \[/);
  assert.match(app, /function torrentStatusToJob\(/);
  assert.match(app, /function allDownloadJobs\(/);
  assert.match(app, /function downloadKindBadge\(/);
  assert.match(app, /function isTorrentUrl\(/);
  assert.match(app, /async function startTorrentDownload\(/);
  assert.match(app, /await initTorrentDownloads\(\)/);
  assert.match(app, /function wireTorrentEngine\(/);

  // Same list, same controls: the torrent rows carry pause/resume/remove.
  assert.match(app, /data-action="torrent-pause"/);
  assert.match(app, /data-action="torrent-resume"/);
  assert.match(app, /data-action="torrent-cancel"/);
  assert.match(app, /case "torrent-pause":/);
  assert.match(app, /case "torrent-resume":/);
  assert.match(app, /case "torrent-cancel":/);
  assert.match(app, /typeLabel\(kind\)/);

  // Adding a torrent from the add-download dialog stays on the Downloads view.
  const start = app.slice(app.indexOf("async function startTorrentDownload("), app.indexOf("function startIndexedDownload("));
  assert.ok(start.length > 0, "startTorrentDownload must exist");
  assert.ok(!/location\.href|location\.assign|location\.replace/.test(start),
    "starting a torrent must not navigate away");
  assert.match(start, /navigate\("downloads"\)/);

  // Resolving artwork must never clone the adapted torrent row into the HTTP
  // downloads store, or a restart would duplicate it.
  assert.match(app, /!state\.demo && !job\.torrent\) window\.DB\.putDownload/);
});

test("the torrent engine loads on demand and speaks WebTorrent", () => {
  const html = read("index.html");
  const app = read("assets/app.js");
  assert.match(app, /import\("\.\/assets\/webtorrent\.bundle\.js"\)/);
  assert.doesNotMatch(html, /import WebTorrent from/);
  assert.match(html, /assets\/dl-engine\.js/);

  const engine = read("assets/dl-engine.js");
  assert.match(engine, /window\.DownloadEngine =/);
  assert.match(engine, /class TorrentTask/);
  assert.match(engine, /function torrentClient\(/);
  assert.match(engine, /wss:\/\/tracker\.openwebtorrent\.com/);
  assert.match(engine, /function magnetWithTrackers\(/);
  assert.match(engine, /resumeOnBoot/);
  assert.match(engine, /setSaveHandler/);
});

test("the type label reads as torrent in every locale", () => {
  const i18n = read("assets/i18n.js");
  assert.match(i18n, /"type\.torrent": "تورنت"/);
  assert.match(i18n, /"downloads\.magnetHint"/);
  assert.match(i18n, /"downloads\.status\.preparing"/);
  assert.match(i18n, /"downloads\.status\.saving"/);
});

test("download rows are unique, compact, hideable and countable", () => {
  const app = read("assets/app.js");
  assert.match(app, /const seen = new Set\(\);/);
  assert.match(app, /\[\?&\]xt=urn:btih:/);
  assert.match(app, /hiddenDownloads: new Set\(\)/);
  assert.match(app, /data-action="hide-download"/);
  assert.match(app, /case "hide-download":/);
  assert.match(app, /case "toggle-fullscreen":/);
  assert.match(app, /requestFullscreen\(\)/);
  assert.match(app, /downloads\.count/);

  const css = read("assets/designs.css");
  assert.match(css, /\.dl-hero-poster,\s*\.dl-net-panel,\s*\.downloads-backdrop \{\s*display: none !important;/);
  assert.match(css, /@media \(min-width: 1401px\)/);
  assert.match(css, /100dvh/);
});

test("build copies no torrent page into the shells", () => {
  const prepare = read("build/prepare-www.js");
  assert.ok(!prepare.includes('"download-center.html"'));
});
