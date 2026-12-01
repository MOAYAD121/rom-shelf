"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const Mothdex = require("../assets/mothdex.js");
const Types = require("../assets/download-types.js");
const SourceManager = require("../assets/source-manager.js");

function ok(payload, status) {
  return { ok: (status || 200) < 400, status: status || 200, json: async () => payload };
}

test("isMothdexUrl recognizes api.mothdex.net", () => {
  assert.equal(Mothdex.isMothdexUrl("https://api.mothdex.net/v1"), true);
  assert.equal(Mothdex.isMothdexUrl("https://example.com/v1"), false);
});

test("request checks HTTP status and info.error even on 200", async () => {
  const fetchImpl = async () => ok({ info: { error: "ENTRY_NOT_FOUND", message: "no entry" }, data: {} }, 200);
  await assert.rejects(() => Mothdex.request("https://api.mothdex.net/v1", "/entry", { body: { slug: "x" }, fetch: fetchImpl }), (e) => e.mothdexError === "ENTRY_NOT_FOUND" && /no entry/.test(e.message));
  const fetch429 = async () => ok({ info: { error: "RATE_LIMIT_ERROR", message: "slow down" }, data: {} }, 429);
  await assert.rejects(() => Mothdex.request("https://api.mothdex.net/v1", "/search", { body: {}, fetch: fetch429 }), (e) => e.status === 429 && e.mothdexError === "RATE_LIMIT_ERROR" && /slow down/.test(e.message));
  const httpErr = async () => ({ ok: false, status: 500, json: async () => ({ info: { message: "server" }, data: {} }) });
  await assert.rejects(() => Mothdex.request("https://api.mothdex.net/v1", "/info", { method: "GET", fetch: httpErr }), (e) => e.status === 500 && /server/.test(e.message));
});

test("search sends a CORS-simple text body, caps max_results, reads data fields", async () => {
  let seen = null;
  const fetchImpl = async (url, init) => {
    seen = { url, init };
    return ok({ info: {}, data: { results: [{ slug: "s", title: "T", platform: "snes", links: [] }], current_results: 1, total_results: 1, current_page: 1, total_pages: 1 } });
  };
  const result = await Mothdex.search({ url: "https://api.mothdex.net/v1", fetch: fetchImpl }, { search_key: "mario", platforms: ["snes", "gba"], regions: ["us", "eu"], serial: "X", max_results: 500, page: 2 });
  assert.equal(seen.url, "https://api.mothdex.net/v1/search");
  assert.equal(seen.init.method, "POST");
  assert.equal(seen.init.headers["Content-Type"], "text/plain;charset=UTF-8");
  const body = JSON.parse(seen.init.body);
  assert.equal(body.search_key, "mario");
  assert.deepEqual(body.platforms, ["snes", "gba"]);
  assert.deepEqual(body.regions, ["us", "eu"]);
  assert.equal(body.max_results, 100);
  assert.equal(body.page, 2);
  assert.equal(result.total_results, 1);
  assert.equal(result.current_page, 1);
  assert.equal(result.total_pages, 1);
});

test("entry/random/platforms/regions/info read the right data fields", async () => {
  const fetchImpl = async (url) => {
    if (url.endsWith("/entry")) return ok({ info: {}, data: { entry: { slug: "s", title: "T" } } });
    if (url.endsWith("/entry/random")) return ok({ info: {}, data: { entry: { slug: "r" } } });
    if (url.endsWith("/platforms")) return ok({ info: {}, data: { platforms: { snes: { class: "console", brand: "nintendo", name: "Super Nintendo" } } } });
    if (url.endsWith("/regions")) return ok({ info: {}, data: { regions: ["eu", "us", "jp", "other"] } });
    if (url.endsWith("/info")) return ok({ info: {}, data: { total_entries: 12345 } });
    return ok({ info: {}, data: {} });
  };
  const source = { url: "https://api.mothdex.net/v1", fetch: fetchImpl };
  assert.equal((await Mothdex.entry(source, "s")).title, "T");
  assert.equal((await Mothdex.random(source, {})).slug, "r");
  assert.equal((await Mothdex.platforms(source)).snes.name, "Super Nintendo");
  assert.deepEqual(await Mothdex.regions(source), ["eu", "us", "jp", "other"]);
  assert.equal(await Mothdex.info(source), 12345);
});

test("toRawDownloadItems maps Entry + Link fields", () => {
  const entry = {
    slug: "super-mario-world", title: "Super Mario World", platform: "snes",
    regions: ["us", "eu"], serial: "SNS-MW-USA", cover_url: "https://x/c.png",
    links: [{ type: "rom", extras: "", format: "sfc", filename: "smw.sfc", url: "https://x/smw.sfc", size: 524288, size_str: "512 KB", source_name: "Internet Archive", source_url: "https://archive.org" }]
  };
  const items = Mothdex.toRawDownloadItems(entry);
  assert.equal(items.length, 1);
  const it = items[0];
  assert.equal(it.title, "Super Mario World");
  assert.equal(it.platform, "snes");
  assert.deepEqual(it.uris, ["https://x/smw.sfc"]);
  assert.equal(it.filename, "smw.sfc");
  assert.equal(it.fileSize, 524288);
  assert.equal(it.size_str, "512 KB");
  assert.equal(it.slug, "super-mario-world");
  assert.equal(it.serial, "SNS-MW-USA");
  assert.deepEqual(it.regions, ["us", "eu"]);
  assert.equal(it.link.source_name, "Internet Archive");
  assert.equal(it.link.source_url, "https://archive.org");
  assert.equal(it.link.type, "rom");
  // download-types keeps it usable
  const raw = Types.toRawDownloadItem(it, { id: "mothdex", name: "Mothdex" });
  assert.deepEqual(raw.uris, ["https://x/smw.sfc"]);
  assert.equal(raw.sizeBytes, 524288);
  assert.equal(raw.link.source_name, "Internet Archive");
});

test("SourceManager uses Mothdex.refreshRows for mothdex sources", async () => {
  const fetchImpl = async () => ok({ info: {}, data: { results: [{ slug: "s", title: "Game", platform: "snes", links: [{ filename: "g.sfc", url: "https://x/g.sfc", size: 1000 }] }], total_results: 1, total_pages: 1 } });
  const manager = SourceManager.createSourceManager({ db: null, fetch: fetchImpl });
  await manager.addSource({ id: "builtin:https://api.mothdex.net/v1", name: "Mothdex", url: "https://api.mothdex.net/v1", type: "mothdex", isEnabled: true });
  const list = manager.listSources();
  assert.equal(list.find((s) => s.id === "builtin:https://api.mothdex.net/v1").type, "mothdex");
  const items = manager.getIndex().filter((i) => i.sourceId === "builtin:https://api.mothdex.net/v1");
  assert.ok(items.length >= 1);
  assert.equal(items[0].title, "Game");
  // enable/disable preserved
  await manager.toggleSource("builtin:https://api.mothdex.net/v1");
  assert.equal(manager.listSources().find((s) => s.id === "builtin:https://api.mothdex.net/v1").isEnabled, false);
});
