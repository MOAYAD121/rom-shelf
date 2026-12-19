"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");

test("each design owns five distinct new animations", () => {
  const css = read("assets/designs.css");
  const names = [...css.matchAll(/@keyframes (rs-(?:m3|win|glass)-[a-z-]+)/g)].map((m) => m[1]);
  assert.equal(names.length, 15, "exactly 15 new keyframes");
  assert.equal(new Set(names).size, 15, "every new keyframe has its own name");
  for (const prefix of ["rs-m3-", "rs-win-", "rs-glass-"]) {
    assert.equal(names.filter((name) => name.startsWith(prefix)).length, 5, prefix);
  }
  for (const name of names) {
    assert.ok(css.includes(`animation: ${name}`), `${name} must be bound to a component`);
  }
});

test("loading indicator has a different shape in every design", () => {
  const css = read("assets/designs.css");
  assert.match(css, /html\[data-design="m3"\] \.md-circular-progress[\s\S]*?rs-m3-load-orbit/);
  assert.match(css, /html\[data-design="win11"\] \.md-circular-progress[\s\S]*?conic-gradient[\s\S]*?rs-win-load-rings/);
  assert.match(css, /html\[data-design="glass"\] \.md-circular-progress[\s\S]*?radial-gradient[\s\S]*?rs-glass-load-refract/);
});

test("settings can switch every animation off and it persists", () => {
  const app = read("assets/app.js");
  assert.match(app, /animations: true/);
  assert.match(app, /dataset\.motion = settings\.animations === false \? "off" : "on"/);
  assert.match(app, /data-setting="animations"/);
  const motion = read("assets/motion.js");
  assert.match(motion, /dataset\.motion === "off"/);
  const css = read("assets/designs.css");
  assert.match(css, /html\[data-motion="off"\] \*[\s\S]*?animation: none !important/);

  const i18n = read("assets/i18n.js");
  assert.equal((i18n.match(/"settings\.animations":/g) || []).length, 4);
  assert.equal((i18n.match(/"settings\.animationsHint":/g) || []).length, 4);
});

test("phones draw edge to edge and tablets get their own layout", () => {
  const css = read("assets/designs.css");
  assert.match(css, /--rs-safe-top: env\(safe-area-inset-top, 0px\)/);
  assert.match(css, /--rs-safe-bottom: env\(safe-area-inset-bottom, 0px\)/);
  assert.match(css, /min-height: 100dvh/);
  assert.match(css, /@media \(max-width: 900px\)[\s\S]*?padding-bottom: max\(10px, var\(--rs-safe-bottom\)\)/);
  assert.match(css, /@media \(min-width: 600px\) and \(max-width: 1023px\)[\s\S]*?grid-template-columns: repeat\(auto-fill, minmax\(150px, 1fr\)\)/);
  assert.match(css, /@media \(max-height: 520px\) and \(orientation: landscape\)/);

  const java = read("build/android-app/android/app/src/main/java/net/romshelf/app/MainActivity.java");
  assert.match(java, /WindowCompat\.setDecorFitsSystemWindows\(getWindow\(\), false\)/);
  assert.match(java, /setStatusBarColor\(Color\.TRANSPARENT\)/);
  assert.match(java, /setNavigationBarColor\(Color\.TRANSPARENT\)/);
  assert.match(java, /LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES/);

  const styles = read("build/android-app/android/app/src/main/res/values/styles.xml");
  assert.match(styles, /android:statusBarColor">@android:color\/transparent/);
});
