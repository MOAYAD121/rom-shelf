"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");

test("classic grid uses equal card sizes and the vertical list is upgraded", () => {
  const app = read("assets/app.js");
  assert.match(app, /return value === "list" \|\| value === "cards" \|\| value === "shelf" \? value : "grid";/);
  assert.match(app, /layout === "shelf"/);
  assert.match(app, /<div class="classic-grid">\$\{page\.items\.map\(classicCard\)\.join\(""\)\}<\/div>/);
  assert.match(app, /button\("shelf", "i-layers", "classics\.viewShelf"\)/);
  assert.match(app, /classic-list-platform/);
  assert.match(app, /classicThumbMarkup\(game, "classic-list-thumb", undefined, true\)/);

  const css = read("assets/game-detail.css");
  assert.match(css, /\.classic-grid \{[\s\S]*?grid-template-columns: repeat\(auto-fill, minmax\(158px, 1fr\)\);/);
  assert.match(css, /\.classic-grid \.classic-card \{[\s\S]*?height: 100%;[\s\S]*?animation: none;/);
  assert.match(css, /\.classic-list-row \{[\s\S]*?grid-template-columns: 64px minmax\(0, 1fr\) auto;/);
  assert.match(css, /\.classic-list-thumb \{[\s\S]*?width: 64px;[\s\S]*?height: 84px;/);

  const i18n = read("assets/i18n.js");
  assert.equal((i18n.match(/"classics\.viewShelf"/g) || []).length, 4);
});

test("the title card is a thin full-width bar and HLTB boxes sit beside the story", () => {
  const app = read("assets/app.js");
  assert.match(app, /<header class="acd-title-card">[\s\S]*?acd-title-logo[\s\S]*?<p class="acd-summary"[\s\S]*?<\/header>\s*<div class="acd-title-toolbar">/);
  assert.match(app, /const storyRowMarkup = hasStory \|\| hltbHtml/);
  assert.match(app, /class="acd-story-row/);
  assert.match(app, /class="acd-page-backdrop"/);
  assert.match(app, /backdrop: fanartBackgrounds\[0\] \|\| banners\[0\] \|\| ""/);
  assert.doesNotMatch(app, /fanartGallery/);
  assert.match(app, /const cells = \[[\s\S]*?\.filter\(Boolean\)\.join\(""\);[\s\S]*?if \(!cells\) return "";/);

  const css = read("assets/game-detail.css");
  assert.match(css, /\.modal\.game \.acd-title-card \{[\s\S]*?width: 100%;[\s\S]*?padding: 7px 16px;/);
  assert.match(css, /\.acd-title-toolbar \{/);
  assert.match(css, /\.acd-story-row \{[\s\S]*?grid-template-columns: minmax\(0, 1\.5fr\) minmax\(240px, \.72fr\);/);
  assert.match(css, /\.acd-story-row \.hltb-grid \{[\s\S]*?grid-template-columns: 1fr;/);
  assert.match(css, /\.acd-page-backdrop \{[\s\S]*?background-image: var\(--acd-backdrop\);/);
});

test("the information box is two columns and the story follows the app language", () => {
  const css = read("assets/game-detail.css");
  assert.match(css, /\.acd-specs \{[\s\S]*?column-count: 2;/);
  assert.match(css, /\.acd-spec-row \{[\s\S]*?break-inside: avoid;/);
  assert.match(css, /\.acd-specs \{[\s\S]*?column-rule:/);

  const app = read("assets/app.js");
  assert.match(app, /function guessOverviewLanguage\(/);
  assert.match(app, /const sourceLang = guessOverviewLanguage\(overview\);/);
  assert.match(app, /const needsAutoTranslation = Boolean\(overview && sourceLang !== currentLang\);/);
  assert.match(app, /function retranslateOpenClassicStory\(/);
  assert.match(app, /translatedEl\.lang = targetLang;/);
  assert.match(app, /if \(localeChanged\) retranslateOpenClassicStory\(\);/);
  assert.match(app, /\["i-clock", t\("classics\.released"\)[\s\S]*?\["i-users", t\("classics\.cooperative"\), cooperativeText\]/);
  assert.match(app, /const baseLogo = expandArt\(baseLogoList, 480\)\[0\] \|\| "";/);
  assert.match(app, /const extraLogo = game && game\.gamesDbId != null/);
  assert.match(app, /getClearLogo \? LB\.getClearLogo\(detailGame\)/);
  assert.match(css, /\.acd-title-logo \{[\s\S]*?max-height: 48px;/);
  assert.match(css, /#modalRoot \.acd-story-box \.classic-overview[\s\S]*?max-height: none !important;[\s\S]*?font-size: 11\.25px !important;/);
});

test("the game page opens immediately and fills data and media in the background", () => {
  const app = read("assets/app.js");
  assert.doesNotMatch(app, /await withTimeout\(loadClassicsMedia\(\), 25000, null\);/);
  assert.doesNotMatch(app, /game = await applyDataSource\(game\);/);
  assert.match(app, /const baseGame = /);
  assert.match(app, /classicEnrichmentPromises/);
  assert.match(app, /refreshOpenClassicDetail\(/);
  assert.match(app, /refreshOpenClassicArt\(/);
  assert.match(app, /if \(!window\.CLASSICS_MEDIA\) loadClassicsMedia\(\);/);
  assert.match(app, /classicEnrichmentCache\.clear\(\);/);
  assert.match(app, /const cacheKey = String\(baseGame\.id\)/);
});
