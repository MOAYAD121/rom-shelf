"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const Search = require("../assets/save-search.js");
const fs = require("fs");

test("ROM filename noise is removed before searching", () => {
  assert.equal(Search.cleanRomName("Super Mario World (USA) [!].sfc"), "Super Mario World");
  assert.equal(Search.cleanRomName("Final Fantasy VII (USA) (Rev 1).bin"), "Final Fantasy VII");
  assert.equal(Search.cleanRomName("007 Legends [NTSC] (En,Fr).iso"), "007 Legends");
});

test("HLTB index has compact play-time data", { skip: !fs.existsSync("assets/hltb-data.js") && "assets/hltb-data.js ships with release assets" }, () => {
  const text = fs.readFileSync("assets/hltb-data.js", "utf8");
  const marker = "window.HLTB_DATA = JSON.parse(";
  const start = text.indexOf(marker) + marker.length;
  const end = text.lastIndexOf(");");
  const data = JSON.parse(JSON.parse(text.slice(start, end)));
  assert.ok(Object.keys(data).length > 50000);
  const sample = data["supermarioworld"] || Object.values(data)[0];
  assert.equal(typeof sample.m, "number");
  assert.equal(typeof sample.s, "number");
  assert.equal(typeof sample.c, "number");
});
