"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.resolve(__dirname, "..");
const app = fs.readFileSync(path.join(ROOT, "assets", "app.js"), "utf8");
const i18n = fs.readFileSync(path.join(ROOT, "assets", "i18n.js"), "utf8");
const css = fs.readFileSync(path.join(ROOT, "assets", "design-v4.css"), "utf8");

test("achievements show 15 first with expand/collapse controls", () => {
  assert.match(app, /INITIAL_ACHIEVEMENTS = 15/);
  assert.match(app, /list\.slice\(0, INITIAL_ACHIEVEMENTS\)/);
  assert.match(app, /classics\.raShowMore/);
  assert.match(app, /classics\.raShowLess/);
  assert.match(app, /data-action="ra-toggle"/);
  assert.match(css, /\.ra-toggle \.btn\[aria-expanded="true"\]/);
  for (const label of ["عرض المزيد", "عرض أقل", "Show more", "Show less",
    "Afficher plus", "Afficher moins", "Mostrar más", "Mostrar menos"]) {
    assert.ok(i18n.includes(label), "missing translation: " + label);
  }
});

test("achievement grid keeps ten columns on desktop", () => {
  assert.match(css, /grid-template-columns: repeat\(10, minmax\(0, 1fr\)\)/);
  assert.match(app, /width >= 900 \? 10/);
});

test("show more expands 15 cards to the full list and collapses again", () => {
  const start = app.indexOf("            const INITIAL_ACHIEVEMENTS = 15;");
  const marker = "            renderAchievementGrid();\r\n          }).catch";
  const call = app.indexOf(marker, start);
  assert.ok(start >= 0 && call >= 0, "achievement renderer not found");
  const code = app.slice(start, call + "            renderAchievementGrid();".length);

  let handler = null;
  const grid = { style: {} };
  const button = { addEventListener: (type, fn) => { if (type === "click") handler = fn; } };
  const box = {
    isConnected: true,
    className: "",
    innerHTML: "",
    querySelector(sel) {
      if (sel === ".ra-grid") return grid;
      if (sel === '[data-action="ra-toggle"]') {
        return this.innerHTML.includes('data-action="ra-toggle"') ? button : null;
      }
      return null;
    }
  };
  const list = Array.from({ length: 89 }, (_, i) => ({
    name: "Achievement " + (i + 1), description: "", points: 5, image: "", earned: i < 3
  }));
  const t = (key) => ({
    "classics.achievements": "Achievements",
    "classics.raShowMore": "Show more",
    "classics.raShowLess": "Show less"
  }[key] || key);
  const factory = new Function("raBox", "list", "t", "esc", "icon", "window",
    code + "\nreturn { get expanded() { return raExpanded; } };");
  factory(box, list, t, String, () => "", { innerWidth: 1200 });

  const cards = () => (box.innerHTML.match(/class="ra-card /g) || []).length;
  assert.equal(cards(), 15);
  assert.equal(grid.style.gridTemplateColumns, "repeat(10, minmax(0, 1fr))");
  assert.ok(box.innerHTML.includes("Show more"));
  handler();
  assert.equal(cards(), 89);
  assert.ok(box.innerHTML.includes("Show less"));
  handler();
  assert.equal(cards(), 15);
  assert.ok(box.innerHTML.includes("Show more"));
});
