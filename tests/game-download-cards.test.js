"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const app = fs.readFileSync(path.join(__dirname, "..", "assets", "app.js"), "utf8");
const i18n = fs.readFileSync(path.join(__dirname, "..", "assets", "i18n.js"), "utf8");
const css = fs.readFileSync(path.join(__dirname, "..", "assets", "design-6.css"), "utf8");

function block(startPattern, name) {
  const start = app.search(startPattern);
  assert.ok(start >= 0, "missing " + name);
  const end = /\r?\n  \}\r?\n/.exec(app.slice(start));
  assert.ok(end, "unterminated " + name);
  return app.slice(start, start + end.index + end[0].length);
}

test("landing hosts are classified before any network request", () => {
  assert.match(app, /const DOWNLOAD_HOST_RULES = \[/);
  for (const host of ["gofile", "mediafire", "pixeldrain", "mega", "1fichier", "terabox"]) {
    assert.ok(app.includes("id: \"" + host + "\""), "missing host rule " + host);
  }
  assert.match(app, /function downloadHostInfo\(/);
  assert.ok(app.includes("/\\/[ul]\\//i.test(text)"), "pixeldrain file pages must be treated as direct");
});

test("game page renders one download card per file", () => {
  const versions = block(/  function renderGameVersions\(/, "renderGameVersions");
  assert.ok(versions.includes("gameDownloadCardList(\"versions\")"), "versions must use the card list");
  assert.ok(versions.includes("renderGameDownloadCards(cards, \"versions\")"));
  assert.ok(!versions.includes("renderIndexedRow"), "the old options-row list must be gone");
  assert.match(app, /data-action="game-dl-card"/);
  assert.match(app, /data-action="game-dl-copy"/);
  assert.match(app, /function renderGameDownloadCards\(cards, scope\)/);
});

test("existing search links move under a collapsed additional-sources block", () => {
  assert.match(app, /<details class="game-more-sources">/);
  assert.ok(app.includes("${renderGameDownloadSources()}"));
  assert.ok(app.includes("${gameWebSourcesMarkup(g, {"));
  assert.ok(app.includes("game.moreSources"));
  // Only one download-sources panel is rendered on the page, inside <details>.
  assert.equal((app.match(/\$\{renderGameDownloadSources\(\)\}/g) || []).length, 1);
  assert.match(css, /\.game-dl-grid \{/);
  assert.match(css, /\.game-more-sources > summary \{/);
});

test("mediafire direct links resolve through the CORS API, then fall back", () => {
  assert.match(app, /function resolveMediaFire\(/);
  assert.ok(app.includes("www.mediafire.com/api/1.5/file/get_links.php"));
  assert.ok(app.includes("direct_download"));
  const open = block(/  async function openGameDownloadCard\(/, "openGameDownloadCard");
  assert.ok(open.includes("resolveMediaFire(card.url)"));
  assert.ok(open.includes("openUrlInBrowser(card.url)"), "must fall back to the host page");
  assert.ok(open.includes("pixeldrain.com/api/file/"));
});

test("HTML landing pages hand off to the browser instead of failing", () => {
  const fallback = block(/  async function fallbackToBrowser\(/, "fallbackToBrowser");
  assert.ok(fallback.includes("openUrlInBrowser(job.url)"), "visible browser must come first");
  const start = block(/  async function startDownload\(job\)/, "startDownload");
  assert.match(start, /contentType\.includes\("text\/html"\)[\s\S]*?fallbackToBrowser\(job\)/);
});

test("the Android shell opens outside pages through a system intent", () => {
  const open = block(/  function openUrlInBrowser\(url\)/, "openUrlInBrowser");
  assert.ok(open.includes("isNativeShell()"), "must detect the Capacitor shell");
  assert.ok(open.includes("location.href = target"), "main-frame navigation becomes an Android intent");
  assert.ok(open.includes('anchor.target = "_blank"'), "browsers and desktop shells keep a new tab");
});

test("JSON catalogs match branded titles and report their fetch status", () => {
  assert.match(app, /function stripCatalogTitle\(/);
  assert.match(app, /function catalogEntryMatchesGame\(/);
  const hydrate = block(/  async function hydrateGame\(/, "hydrateGame");
  assert.ok(hydrate.includes("catalogEntryMatchesGame(entry, g)"));
  assert.ok(hydrate.includes("g.catalogStatus.push"));
  assert.match(app, /function renderGameCatalogStatus\(/);
  assert.match(app, /data-action="game-catalog-retry"/);
});

test("new UI strings exist in all four locales", () => {
  for (const key of [
    "game.moreSources",
    "game.moreSourcesHint",
    "game.catalogStatus",
    "game.catalogCount",
    "game.catalogBlocked",
    "game.catalogBlockedHint",
    "game.catalogRetry",
    "download.availableFiles",
    "download.openPage",
    "download.pageOpened",
    "download.resolving"
  ]) {
    const pattern = new RegExp('"' + key.replace(/\./g, "\\.") + '"', "g");
    assert.equal((i18n.match(pattern) || []).length, 4, key + " must exist in ar/en/fr/es");
  }
});

test("starting a card download keeps the restored game session", () => {
  const start = block(/  function startIndexedDownload\(item, uri\)/, "startIndexedDownload");
  const guard = start.indexOf("if (state.downloadModal)");
  const close = start.indexOf("closeModal();");
  assert.ok(guard >= 0 && close > guard, "must guard closeModal behind the open options dialog");
});
