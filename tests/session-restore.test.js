"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const app = fs.readFileSync(path.join(__dirname, "..", "assets", "app.js"), "utf8");

function sourceBlock(name) {
  const start = app.indexOf("  function " + name + "(");
  assert.ok(start >= 0, "missing function " + name);
  const tail = app.slice(start);
  const endMatch = /\r?\n  \}\r?\n/.exec(tail);
  assert.ok(endMatch, "unterminated function " + name);
  return app.slice(start, start + endMatch.index + endMatch[0].length);
}

function loadSessionWith(raw) {
  const code = sourceBlock("loadSession");
  const store = { getItem: () => raw };
  const factory = new Function(
    "localStorage", "VIEWS", "SESSION_KEY", "gameSessionSnapshot",
    code + "\nreturn loadSession();"
  );
  return factory(store, ["dashboard", "classics", "downloads", "settings", "game"], "rom-shelf-session-v1", gameSessionSnapshot);
}

const snapshotFactory = new Function(sourceBlock("gameSessionSnapshot") + "\nreturn gameSessionSnapshot;");
const gameSessionSnapshot = snapshotFactory();

test("gameSessionSnapshot keeps only the compact game identity", () => {
  assert.equal(gameSessionSnapshot({}), null);
  assert.equal(gameSessionSnapshot(null), null);
  const names = ["Alias"];
  const source = {
    title: "Super Mario World (USA).sfc",
    baseTitle: "Super Mario World",
    system: "snes",
    titleId: "SMW",
    region: "USA",
    alternativeNames: names,
    baseGameKey: "key:1",
    downloadGroup: "group:1",
    catalogs: [{ name: "huge" }],
    loading: true
  };
  const snap = gameSessionSnapshot(source);
  assert.deepEqual(Object.keys(snap).sort(), [
    "alternativeNames", "baseGameKey", "baseTitle", "downloadGroup", "region", "system", "title", "titleId"
  ].sort());
  assert.equal(snap.title, source.title);
  assert.notEqual(snap.alternativeNames, names);
  assert.deepEqual(snap.alternativeNames, names);
});

test("loadSession always starts fresh on the dashboard like a first web visit", () => {
  assert.deepEqual(loadSessionWith('{"view":"classics","scroll":{"classics":120},"game":{"title":"Mario","system":"snes"}}'), {
    view: "dashboard",
    scroll: {}
  });
});

test("loadSession ignores malformed sessions too", () => {
  assert.deepEqual(loadSessionWith("{"), { view: "dashboard", scroll: {} });
  assert.deepEqual(loadSessionWith("{}"), { view: "dashboard", scroll: {} });
  assert.deepEqual(loadSessionWith('{"game":{}}'), { view: "dashboard", scroll: {} });
});

test("app does not auto-open a saved game or last catalogue at boot", () => {
  const bootBlock = app.slice(app.indexOf("  async function boot() {"), app.indexOf("  window.RomShelf = {"));
  assert.doesNotMatch(bootBlock, /openGamePage\(state\.session\.game\)/);
  assert.doesNotMatch(bootBlock, /location\.hash = "#\/" \+ state\.session\.view/);
  assert.match(bootBlock, /state\.session = loadSession\(\)/);
  const closeBlock = app.slice(app.indexOf("  function closeModal() {"), app.indexOf("  let lightboxState"));
  assert.match(closeBlock, /delete state\.session\.game/);
});
