"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const root = path.join(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");

test("systems home data covers the catalogue with local art", { skip: !fs.existsSync(path.join(root, "assets/systems")) && "system media ships with release assets" }, () => {
  const context = { window: {} };
  vm.runInNewContext(read("assets/data/systems-info.js"), context, { filename: "systems-info.js" });
  const systems = context.window.SYSTEMS_INFO;
  const ids = Object.keys(systems);
  assert.ok(ids.length >= 180, "all ES-DE systems are present");
  for (const id of ["nes", "snes", "ps2", "switch", "arcade", "cdi", "ps4", "xboxone", "atari800", "windows", "sg-1000", "n64dd"]) {
    const entry = systems[id];
    assert.ok(entry, id + " exists");
    assert.ok(entry.logo && fs.existsSync(path.join(root, entry.logo)), id + " logo file");
    assert.ok(entry.background && fs.existsSync(path.join(root, entry.background)), id + " background file");
    assert.ok(entry.image && fs.existsSync(path.join(root, entry.image)), id + " image file");
    assert.ok((entry.description || "").length > 40, id + " description");
    assert.ok((entry.manufacturer || "").length > 0, id + " manufacturer");
    for (const locale of ["en", "ar", "fr", "es"]) {
      assert.ok(entry.descriptions && entry.descriptions[locale] && entry.descriptions[locale].length > 20, id + " " + locale + " description");
    }
  }
  assert.notEqual(systems.ps4.descriptions.ar, systems.ps4.descriptions.en, "Arabic description is translated");
  assert.notEqual(systems.ps4.descriptions.fr, systems.ps4.descriptions.en, "French description is translated");
  assert.notEqual(systems.ps4.descriptions.es, systems.ps4.descriptions.en, "Spanish description is translated");
  assert.ok(systems.snes.catalog > 1000, "catalogue counts");
  assert.ok(systems.megadrive.catalog > 1000, "LaunchBox 'sega' maps to Mega Drive");
  assert.ok(Array.isArray(systems.snes.classicPlatforms) && systems.snes.classicPlatforms.includes("snes"));
});

test("expanded systems load in the web catalogue and detect their folders", () => {
  const context = { window: {} };
  vm.runInNewContext(read("assets/data/systems-extra.js"), context, { filename: "systems-extra.js" });
  const merged = { window: { SYSTEMS_EXTRA: context.window.SYSTEMS_EXTRA } };
  vm.runInNewContext(read("assets/systems.js"), merged, { filename: "systems.js" });
  const Systems = merged.window.Systems;
  assert.ok(Systems.list.length >= 180, "base + extras merged");
  assert.equal(Systems.detectFolder("ps4"), "ps4");
  assert.equal(Systems.detectFolder("xboxone"), "xboxone");
  assert.equal(Systems.detectFolder("sg-1000"), "sg-1000");
  assert.equal(Systems.detectFolder("atari800"), "atari800");
  assert.equal(Systems.detectFolder("genesis"), "megadrive");
  assert.ok(Systems.isKnownExtension(".pdx"));
  assert.equal(Systems.label("ps4"), "PlayStation 4");
  const html = read("index.html");
  assert.ok(html.indexOf("assets/data/systems-extra.js") < html.indexOf("assets/systems.js"), "extras load before systems.js");
});

test("dashboard renders system cards and the three system options", () => {
  const app = read("assets/app.js");
  assert.match(app, /function renderSystemsHome\(/);
  assert.match(app, /class="system-home-card"/);
  assert.match(app, /data-action="open-system"/);
  assert.match(app, /function renderSystemPage\(/);
  assert.match(app, /data-action="system-tab"/);
  assert.match(app, /\["info", "system\.info"/);
  assert.match(app, /\["games", "system\.games"/);
  assert.match(app, /\["hacks", "system\.hacks"/);
  assert.match(app, /badge experimental/);
  assert.match(app, /case "system-catalog"/);
  assert.match(app, /function systemDescription\(/);
  assert.match(app, /descriptions\[locale\]/);
  assert.match(app, /class="system-description" dir="auto"/);
  assert.match(read("assets/systems-home.css"), /minmax\(320px, 1fr\)/);
  assert.ok(fs.existsSync(path.join(root, "assets/systems-home.css")));
  assert.match(read("index.html"), /systems-info\.js/);
  assert.match(read("index.html"), /systems-extra\.js/);
  assert.match(read("index.html"), /systems-home\.css/);
});
