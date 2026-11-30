"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const Providers = require("../assets/source-providers.js");

function ok(payload) {
  return { ok: true, json: async () => payload, text: async () => payload };
}

test("parseTsv maps NoPayStation columns", () => {
  const head = ["Title ID", "Region", "Name", "PKG direct link", "Content ID", "Last Modification Date", "Original Name", "File Size", "SHA256"].join("\t");
  const row = ["NPUF30001", "JP", "GaiaSeed", "http://x/y.pkg", "C", "2017", "", "66720144", "h"].join("\t");
  const items = Providers.parseTsv(head + "\n" + row, "https://nopaystation.com/tsv/PSX_GAMES.tsv");
  assert.equal(items.length, 1);
  assert.equal(items[0].title, "GaiaSeed");
  assert.equal(items[0].uris[0], "https://x/y.pkg");
  assert.equal(items[0].fileSize, 66720144);
  assert.equal(items[0].platform, "psx");
});

test("internet archive metadata produces download URLs", async () => {
  const fetchImpl = async () => ok({
    metadata: { title: "Foo" },
    files: [{ name: "foo.zip", size: 50000 }, { name: "foo.txt", size: 10 }]
  });
  const result = await Providers.fetchCatalog("https://archive.org/metadata/foo", fetchImpl);
  assert.equal(result.items.length, 1);
  assert.match(result.items[0].uris[0], /^https:\/\/archive\.org\/download\/foo\/foo\.zip$/);
});

test("minerva torrents become items with torrent + magnet URIs", async () => {
  const fetchImpl = async () => ok({ torrents: [{ info_hash: "a1b2", name: "SET", size_bytes: 99 }] });
  const result = await Providers.fetchCatalog("https://minerva-archive.org/api/dashboard/latest", fetchImpl);
  assert.equal(result.items.length, 1);
  assert.equal(result.items[0].uris.length, 2);
  assert.match(result.items[0].uris[0], /\.torrent$/);
  assert.match(result.items[0].uris[1], /^magnet:\?xt=urn:btih:a1b2/);
});

test("mariocube directory listing yields file links", async () => {
  const html = '<a href="file.zip">x</a><a href="sub/">dir</a><a href="#">anchor</a>';
  const fetchImpl = async () => ok(html);
  const result = await Providers.fetchCatalog("https://repo.mariocube.com/Wii/", fetchImpl);
  assert.ok(result.items.length >= 1);
  assert.match(result.items[0].uris[0], /file\.zip$/);
});

test("unknown hosts fall back to generic JSON", async () => {
  const fetchImpl = async () => ok({ items: [{ title: "A", uris: ["https://x/a.zip"] }] });
  const result = await Providers.fetchCatalog("https://example.com/catalog.json", fetchImpl);
  assert.equal(result, null);
});

test("tinfoil shop JSON yields Switch files", async () => {
  const fetchImpl = async () => ok({ files: [{ name: "Game [0100000000000000].nsp", size: 100, url: "https://x/g.nsp" }] });
  const result = await Providers.fetchCatalog("https://opennx.github.io/tinfoil.json", fetchImpl);
  assert.equal(result.items.length, 1);
  assert.equal(result.items[0].platform, "switch");
  assert.equal(result.items[0].uris[0], "https://x/g.nsp");
});

test("tinfoil-shops repo routes to the recommended free shop", async () => {
  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(url);
    return ok({ files: [{ name: "G.nsp", url: "https://x/g.nsp", size: 1 }] });
  };
  const result = await Providers.fetchCatalog("https://github.com/melogabriel/tinfoil-shops", fetchImpl);
  assert.ok(calls.includes("https://opennx.github.io/tinfoil.json"));
  assert.equal(result.items[0].platform, "switch");
});
