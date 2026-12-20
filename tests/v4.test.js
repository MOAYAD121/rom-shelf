"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const root = path.resolve(__dirname, "..");

function loadModule(file, extra) {
  const store = new Map();
  const sandbox = Object.assign({
    window: {},
    console,
    setTimeout,
    clearTimeout,
    localStorage: {
      getItem: (key) => store.get(key) || null,
      setItem: (key, value) => store.set(key, value),
      removeItem: (key) => store.delete(key)
    }
  }, extra || {});
  vm.runInNewContext(fs.readFileSync(path.join(root, file), "utf8"), sandbox);
  return { api: sandbox.window, sandbox, store };
}

test("artwork module renders the new hero scene and empty states", () => {
  const { api } = loadModule("assets/art.js");
  assert.equal(typeof api.RomShelfArt.heroScene, "function");
  const hero = api.RomShelfArt.heroScene();
  assert.match(hero, /<svg class="art art-hero"/);
  assert.match(hero, /art-cabinet/);
  assert.match(hero, /ROM SHELF/);
  assert.match(api.RomShelfArt.emptyLibrary(), /<svg class="art art-empty"/);
  assert.match(api.RomShelfArt.emptySearch(), /art-empty/);
  assert.match(api.RomShelfArt.emptyDownloads(), /art-empty/);
  assert.match(api.RomShelfArt.spark("a"), /stat-spark/);
});
