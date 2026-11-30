"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const Sgdb = require("../assets/steamgriddb.js");

test("hasKey reflects a non-empty API key", () => {
  assert.equal(Sgdb.hasKey({ sgdbKey: "" }), false);
  assert.equal(Sgdb.hasKey({ sgdbKey: "  abc " }), true);
});

test("search returns remote grid images and sends a bearer token", async () => {
  const original = globalThis.fetch;
  const seen = [];
  globalThis.fetch = async (url, init) => {
    seen.push({ url, auth: init.headers.Authorization });
    if (url.includes("search/autocomplete")) return { ok: true, json: async () => ({ data: [{ id: 5, name: "Super Mario World" }] }) };
    if (url.includes("grids/game/5")) return { ok: true, json: async () => ({ data: [{ url: "https://x/g.png", id: 9, width: 600, height: 900 }] }) };
    return { ok: true, json: async () => ({ data: [] }) };
  };
  try {
    const images = await Sgdb.search("Super Mario World", { sgdbKey: "KEY" });
    assert.equal(images.length, 1);
    assert.equal(images[0].url, "https://x/g.png");
    assert.equal(images[0].type, "grids");
    assert.ok(seen.every((s) => s.auth === "Bearer KEY"));
  } finally {
    globalThis.fetch = original;
  }
});

test("search is a no-op without a key", async () => {
  const images = await Sgdb.search("X", {});
  assert.deepEqual(images, []);
});
