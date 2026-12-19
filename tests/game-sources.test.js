"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const app = fs.readFileSync(path.join(__dirname, "..", "assets", "app.js"), "utf8");
const i18n = fs.readFileSync(path.join(__dirname, "..", "assets", "i18n.js"), "utf8");

const sourceStart = app.indexOf("  const GAME_WEB_SOURCES = [");
const sourceEnd = app.indexOf("\n  ];", sourceStart);
assert.ok(sourceStart >= 0 && sourceEnd > sourceStart, "missing GAME_WEB_SOURCES block");
const sourceCode = app.slice(sourceStart, sourceEnd + 5);
const providers = new Function(sourceCode + "\nreturn GAME_WEB_SOURCES;")();
const byId = (id) => providers.find((entry) => entry.id === id);

const functionStart = app.search(/  function gameWebSourcesMarkup\(/);
assert.ok(functionStart >= 0, "missing gameWebSourcesMarkup");
const functionEnd = /\r?\n  \}\r?\n/.exec(app.slice(functionStart));
assert.ok(functionEnd, "unterminated gameWebSourcesMarkup");
const functionCode = app.slice(functionStart, functionStart + functionEnd.index + functionEnd[0].length);
const titleStart = app.search(/  function gameSearchTitle\(/);
const titleEnd = /\r?\n  \}\r?\n/.exec(app.slice(titleStart));
assert.ok(titleStart >= 0 && titleEnd, "missing gameSearchTitle");
const titleCode = app.slice(titleStart, titleStart + titleEnd.index + titleEnd[0].length);
const gameSearchTitle = new Function(titleCode + "\nreturn gameSearchTitle;")();
const renderSources = new Function(
  "GAME_WEB_SOURCES", "t", "esc", "icon", "gameSearchTitle",
  functionCode + "\nreturn gameWebSourcesMarkup;"
)(providers, (key) => key, (value) => String(value), () => "", gameSearchTitle);

test("provider URLs match the live sites and the user's list", () => {
  assert.ok(byId("archive").url("Mario", "SNES").includes("No-Intro%20Mario%20SNES"));
  assert.ok(byId("archive").url("Mario", "SNES").endsWith("&sort=-week"));
  assert.equal(byId("nopaystation").url("Mario"), "https://nopaystation.com/browse?query=Mario");
  assert.equal(byId("hshop").url("Mario"), "https://hshop.erista.me/search/results?q=Mario");
  assert.ok(byId("rutracker").url("Mario").includes("tracker.php?nm=Mario&f=548"));
  assert.equal(byId("nswgf").url("Mario"), "https://nswgf.com/?s=Mario");
  assert.equal(byId("romslab").url("Mario"), "https://romslab.com/?s=Mario");
  assert.ok(byId("fmhy").url("").includes("rentry.co/FMHYB64#picowesome"));
  assert.ok(byId("jnustool").url("").includes("github.com") && byId("jnustool").url("").includes("JNUSTool"));
});

test("sites without working search use site-scoped Google queries", () => {
  assert.ok(byId("hhgb").url("Mario").includes("google.com/search") && byId("hhgb").url("Mario").includes("site%3Ahh.gbdev.io"));
  assert.ok(byId("mariocube").url("Mario").includes("google.com/search") && byId("mariocube").url("Mario").includes("site%3Amariocube.com"));
});

test("Switch-only providers stay hidden for other platforms", () => {
  assert.equal(byId("sakura").url("Mario", "SNES"), "");
  assert.equal(byId("switchmore").url("Mario", "SNES"), "");
  assert.ok(byId("sakura").url("Mario", "Switch"));
  assert.ok(byId("switchmore").url("Mario", "Switch").includes("google.com/search"));
  const snesMarkup = renderSources({ title: "X" }, { platform: "SNES" });
  assert.ok(!snesMarkup.includes('href=""'), "gated rows must not emit empty links");
  assert.ok(!snesMarkup.includes("Sakura Shop") && !snesMarkup.includes("Switch · more sites"));
});

test("provider ids cover every requested source without a duplicate catch-all", () => {
  const ids = providers.map((entry) => entry.id);
  for (const id of ["lolroms", "dlpsgame", "romshq", "minerva", "sakura", "rroms", "archive", "nopaystation", "hshop", "hhgb", "mariocube", "blueroms", "rutracker", "wiiu", "jnustool", "fmhy", "nswgf", "romslab", "switchmore"]) {
    assert.ok(ids.includes(id), "missing provider " + id);
  }
  assert.equal(ids.length, new Set(ids).size);
  assert.ok(!ids.includes("switchsources"));
});

test("game-page renderer accepts its own title and hint keys", () => {
  const markup = renderSources(
    { title: "Super Mario Bros. (USA).zip" },
    { titleKey: "game.webSearch", hintKey: "game.webSearchHint", platform: "Switch" }
  );
  assert.ok(markup.includes("game.webSearch"));
  assert.ok(markup.includes("game.webSearchHint"));
  assert.ok(markup.includes("game-source-row"));
  const rows = markup.match(/<a class="game-source-row"[^>]*>/g) || [];
  assert.ok(rows.length >= 3);
  for (const row of rows) {
    assert.match(row, /target="_blank" rel="noopener noreferrer"/);
  }
  const classics = renderSources({ title: "Mario", platform: "SNES" });
  assert.ok(classics.includes("classics.gameSources"));
});

test("search URLs normalize and encode messy game titles", () => {
  const withExtension = renderSources({ title: "Super Mario Bros. (USA).zip" }, { platform: "SNES" });
  assert.ok(withExtension.includes("Super%20Mario%20Bros."));
  assert.ok(!withExtension.includes("USA%29.zip"));
  const withAmpersand = renderSources({ title: "Tom & Jerry" }, { platform: "SNES" });
  assert.ok(withAmpersand.includes("Tom%20%26%20Jerry"));
});

test("dead game-page source block is replaced and i18n keys exist in every locale", () => {
  assert.ok(!app.includes("${GAME_SOURCES.length ?"));
  assert.equal((i18n.match(/"game\.webSearch"/g) || []).length, 4);
  assert.equal((i18n.match(/"game\.webSearchHint"/g) || []).length, 4);
});
