# Session game restore + game-page web sources Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Reopen the last game where the user left off on every installed shell, and put working, title-aware download/search links for all named sites on the game detail page.

**Architecture:** Extend the existing localStorage session (`rom-shelf-session-v1`) with a compact snapshot of the last opened game, rehydrated at boot via `openGamePage()`. Reuse the existing `GAME_WEB_SOURCES` provider array and `gameWebSourcesMarkup()` renderer on the game page, fixing/correcting providers and adding missing ones. Remove the forced `?demo=1` from the WebView2 shell so settings persist there, then bump the cache key and rebuild all artifacts.

**Tech Stack:** Vanilla JS (IIFE app, UMD helpers), IndexedDB/localStorage, Electron, WebView2/C#, Capacitor Android, Node test runner, Python zip/sign helpers.

**Spec:** `docs/superpowers/specs/2026-12-08-session-and-game-sources-design.md`

## Global Constraints

- Baseline is the current dirty working tree at `VERSION 6.3.4`; never discard or overwrite unrelated user changes.
- Release version is exactly `6.3.5`: `const VERSION = "6.3.5"` in `assets/app.js`; every `?v=` in `index.html`; `CACHE = "rom-shelf-shell-v6.3.5"` in `sw.js`; `"version": "6.3.5"` and `--app-version=6.3.5` in `build/desktop/package.json`; `"version": "6.3.5"` in `build/android-app/package.json`; `versionCode 26`, `versionName "6.3.5"` in `build/android-app/android/app/build.gradle`; `AssemblyVersion("6.3.5.0")`/`AssemblyFileVersion("6.3.5.0")` in `build/webview2/Program.cs`.
- i18n additions must exist in all four locale blocks (`ar`, `en`, `fr`, `es`) in `assets/i18n.js`.
- Every external anchor uses `target="_blank" rel="noopener noreferrer"`; URLs/hosts are `dir="ltr"`.
- No cookies, credentials, or auth-bypass code for RuTracker or protected Switch sites.
- Do not change the 10-column achievement grid, the 15-first toggle, the download dock, or catalog/Mothdex flows.
- Tests: `node --test tests` → 0 failures; `node --check assets/app.js` → clean.
- Use `$env:TEMP='E:\opencode-tmp\etemp'; $env:TMP='E:\opencode-tmp\etemp'` for builds; Arabic paths need `-LiteralPath` or explicit Python paths.

## Review Focus

- **Non-Switch platform:** sources gated by `/switch/i` must return `""` and render no empty row — pinned by Task 2 test asserting `sakura.url("X","SNES") === ""` and the markup contains no empty `href`.
- **Messy game title:** parentheses/extensions and `&`/quotes must normalize and encode into a usable URL — pinned by Task 2 test with `Super Mario Bros. (USA).zip` and `Tom & Jerry`.
- **Corrupt/absent session:** malformed localStorage JSON must not break boot or reopen a bogus game — pinned by Task 1 test feeding `"{"` and `{}`.
- **Dismissed game must stay dismissed:** closing the modal or changing view clears the saved snapshot — pinned by Task 1 static/runtime assertions on `closeModal()` and `setView()`.
- **Lite EXE persistence:** normal navigation must not contain `?demo=1`, while the smoke branch may — pinned by Task 3 test reading `Program.cs`.

---

### Task 1: Persist and restore the last opened game

**Files:**
- Modify: `assets/app.js` — `loadSession()` 987-998, `persistSession()` 1000-1007, new `gameSessionSnapshot()` near 985, `openGamePage()` 2976-3008, `closeModal()` 6573-6582, `boot()` 8838-8852
- Test: `tests/session-restore.test.js` (new)

**Interfaces:**
- Consumes: `state.session`, `persistSession()`, `openGamePage(source)`, `closeModal()`.
- Produces: `gameSessionSnapshot(source) -> {title, baseTitle, system, titleId, region, alternativeNames, baseGameKey, downloadGroup}|null`; `state.session.game` (same shape); boot-time reopen of the game modal.

- [ ] **Step 1: Write failing tests for session validation and snapshot shape**

`tests/session-restore.test.js` extracts `gameSessionSnapshot` and `loadSession` blocks from `assets/app.js` by marker strings and runs them with `new Function`. Assertions:
  - `gameSessionSnapshot({}) === null`; a full source returns only the eight listed keys, with `title` preserved and arrays copied.
  - `loadSession()` with `localStorage["rom-shelf-session-v1"] = '{"view":"classics","scroll":{"classics":120},"game":{"title":"Mario","system":"snes"}}'` returns exactly that object.
  - `loadSession()` with malformed JSON `'{'` and with `'{}'` returns `{view:"dashboard",scroll:{}}` (no `game` key).
  - Static asserts: `assets/app.js` contains `state.session.game = gameSessionSnapshot(source)`, `delete state.session.game` inside `closeModal()`, and `openGamePage(state.session.game)` inside `boot()`.

- [ ] **Step 2: Run the test to verify it fails**

Run: `node --test tests/session-restore.test.js`
Expected: FAIL (markers/functions absent).

- [ ] **Step 3: Implement the session changes in `assets/app.js`**

Add `gameSessionSnapshot(source)` returning `null` unless `source && source.title`, with the eight explicit fields. Extend `loadSession()` to return `game: parsed && parsed.game && typeof parsed.game === "object" && parsed.game.title ? normalizedCopy(parsed.game) : null`. In `openGamePage()`, after building `state.game`, set `state.session.game = gameSessionSnapshot(source)` and call `persistSession()` (guard `if (state.session)`). In `closeModal()`, `delete state.session.game; persistSession()`. In `boot()`, immediately after `restoreScrollPosition(state.view)`, call `if (state.session.game) openGamePage(state.session.game)`.

- [ ] **Step 4: Run tests and syntax check**

Run: `node --test tests/session-restore.test.js && node --check assets/app.js`
Expected: both pass.

- [ ] **Step 5: Verify in the browser**

Start `python serve.py --port 8080 --no-browser`, open the app, open any game, set a scroll offset, reload, and confirm the game modal reopens at the same scroll offset; close the modal, reload, confirm it stays closed. Stop the server.

- [ ] **Step 6: Commit only the task files**

`git add assets/app.js tests/session-restore.test.js` then commit with message `feat: restore last opened game after restart`. Do not stage unrelated working-tree files.

---

### Task 2: Game-page web sources and corrected providers

**Files:**
- Modify: `assets/app.js` — `GAME_WEB_SOURCES` 115-225, `gameWebSourcesMarkup()` 4380-4400, `renderGame()` dead block 5511-5520
- Modify: `assets/i18n.js` — add `game.webSearch`, `game.webSearchHint` in ar/en/fr/es
- Modify: `assets/design-6.css` — small wrapper rule for the game-page section
- Test: `tests/game-sources.test.js` (new)

**Interfaces:**
- Consumes: `gameSearchTitle(game)`, `icon(name)`, `esc(value)`, `t(key)`, `systemName(id)`, `INDEX_PLATFORM_LABELS`, `GAME_WEB_SOURCES`.
- Produces: `gameWebSourcesMarkup(game, options)` with `options = {titleKey, hintKey, platform}` (defaults preserve Classics behavior); game-page section rendered by `renderGame()`; provider ids `archive,nopaystation,rroms,wiiu,jnustool,fmhy,rutracker,blueroms,nswgf,romslab,sakura,switchmore,…`.

- [ ] **Step 1: Write failing URL and markup tests**

`tests/game-sources.test.js` extracts `const GAME_WEB_SOURCES = [...]` and `gameWebSourcesMarkup()` from `assets/app.js` via markers, evaluates them with stubs (`t` returns its key, `esc` = identity, `icon` = `""`, `GAME_WEB_SOURCES` from the extracted block). Assertions:
  - exact URL shapes: `archive.url("Mario","SNES")` contains `No-Intro%20Mario%20SNES` and ends with `&sort=-week`; `nopaystation.url("Mario") === "https://nopaystation.com/browse?query=Mario"`; `hshop.url("Mario") === "https://hshop.erista.me/search/results?q=Mario"`; `rutracker.url("Mario")` contains `tracker.php?nm=Mario&f=548`; `nswgf.url("Mario") === "https://nswgf.com/?s=Mario"`; `romslab.url("Mario") === "https://romslab.com/?s=Mario"`; `fmhy.url("")` points to `rentry.co/FMHYB64#picowesome`; `jnustool.url("")` targets JNUSTool on GitHub.
  - `hhgb.url("Mario")` and `mariocube.url("Mario")` are Google `site:` searches.
  - `sakura.url("Mario","SNES") === ""` and `switchmore.url("Mario","SNES") === ""`, but both return a URL for `"Switch"`.
  - ids include the 15 existing ones plus `jnustool,fmhy,nswgf,romslab,switchmore`, and no duplicate generic `switchsources` id.
  - `gameWebSourcesMarkup({title:"Super Mario Bros. (USA).zip"}, {titleKey:"game.webSearch", hintKey:"game.webSearchHint", platform:"Switch"})` contains both keys, at least one `game-source-row`, and every row has `target="_blank" rel="noopener noreferrer"`.
  - `assets/app.js` no longer contains the literal `` ${GAME_SOURCES.length ? `` block, and `assets/i18n.js` has `"game.webSearch"` and `"game.webSearchHint"` exactly four times each (once per locale).

- [ ] **Step 2: Run the test to verify it fails**

Run: `node --test tests/game-sources.test.js`
Expected: FAIL on URL shapes and missing keys.

- [ ] **Step 3: Correct and extend `GAME_WEB_SOURCES` in `assets/app.js`**

Apply the exact URL shapes asserted above. For provider additions, follow the existing `{id,name,host,url,icon}` object shape and the design doc's decision about the grouped Switch row. Do not add cookie/auth handling.

- [ ] **Step 4: Extend `gameWebSourcesMarkup(game, options)`**

Signature above; default `titleKey="classics.gameSources"`, `hintKey="classics.gameSourcesHint"`, `platform = options.platform ?? (game.platformName || game.platform)`. Keep the returned markup structure unchanged so the Classics page is unaffected.

- [ ] **Step 5: Replace the dead game-page sources block**

In `renderGame()`, replace the `${GAME_SOURCES.length ? … : ""}` expression with a `<section class="panel game-panel game-web-sources">` whose head uses `t("game.webSearch")` and whose body is `gameWebSourcesMarkup(g, {titleKey:"game.webSearch", hintKey:"game.webSearchHint", platform: g.system ? systemName(g.system) : ""})`. Remove the now-unused `GAME_SOURCES` constant if it has no other references.

- [ ] **Step 6: Add the i18n keys in all four locales**

Add `game.webSearch` = "مصادر بحث اللعبة" / "Game search sources" / "Sources de recherche du jeu" / "Fuentes de búsqueda del juego" and `game.webSearchHint` = a short line saying links open the game name in the browser and some sites may require login, in ar/en/fr/es.

- [ ] **Step 7: Add the game-page wrapper CSS**

Add one small CSS rule in `assets/design-6.css` giving `.game-web-sources .game-source-list` comfortable spacing inside the panel; do not duplicate `.game-source-row` styling.

- [ ] **Step 8: Run tests and syntax check**

Run: `node --test tests/game-sources.test.js && node --check assets/app.js && node --test tests`
Expected: all pass, 78+ tests.

- [ ] **Step 9: Verify the game page in the browser**

In the local server, open a game detail page and confirm the new section lists the sources with the game title in their links, Switch rows appear only for Switch games, and clicking a row opens the expected site in a new tab. Confirm the Classics page still shows its original source rows.

- [ ] **Step 10: Commit only the task files**

`git add assets/app.js assets/i18n.js assets/design-6.css tests/game-sources.test.js` and commit `feat: add web search sources to game page`.

---

### Task 3: Lite EXE persistence, version bump, changelog

**Files:**
- Modify: `build/webview2/Program.cs`, `assets/app.js`, `index.html`, `sw.js`, `CHANGELOG.md`, `build/desktop/package.json`, `build/android-app/package.json`, `build/android-app/android/app/build.gradle`
- Test: `tests/release-635.test.js` (new)

**Interfaces:**
- Consumes: current versions from Global Constraints.
- Produces: consistent `6.3.5` identifiers everywhere; Lite EXE normal path without `?demo=1`.

- [ ] **Step 1: Write failing release assertions**

`tests/release-635.test.js` reads the listed files as text and asserts: `VERSION = "6.3.5"`, `index.html` has at least 20 `?v=6.3.5` and zero `?v=6.3.4`, `sw.js` has `rom-shelf-shell-v6.3.5`, all package manifests/assembly attributes have `6.3.5` and gradle has `versionCode 26`; `Program.cs` has no `index.html?demo=1` in the normal navigation line but still has `?demo=1` in the smoke-test branch; `CHANGELOG.md` has a `## 6.3.5` heading mentioning session/game sources.

- [ ] **Step 2: Run to verify it fails**

Run: `node --test tests/release-635.test.js`
Expected: FAIL.

- [ ] **Step 3: Apply the version bump and fix the Lite shell**

Replace version strings with the exact Global Constraint values. In `Program.cs`, change `new Uri("https://romshelf.local/index.html?demo=1")` to `new Uri("https://romshelf.local/index.html")`; leave the smoke branch untouched. Add the CHANGELOG section in Arabic following the existing style.

- [ ] **Step 4: Run tests and syntax checks**

Run: `node --test tests && node --check assets/app.js`
Expected: all pass.

- [ ] **Step 5: Commit only the task files**

Commit `build/webview2/Program.cs assets/app.js index.html sw.js CHANGELOG.md build/desktop/package.json build/android-app/package.json build/android-app/android/app/build.gradle tests/release-635.test.js` with message `chore: release 6.3.5 and fix Lite persistence`.

---

### Task 4: Rebuild and verify release artifacts

**Files:** generated only — `build/www`, `build/desktop/www`, `build/webview2/dist/www`, `build/android-app/www`, `build/desktop/dist/ROM Shelf-win32-x64`, `build/ROM-Shelf-6.3.5-*`

**Interfaces:**
- Consumes: Task 3's version strings and Task 1/2's source changes.
- Produces: verified `build/ROM-Shelf-6.3.5-win64.zip`, `build/ROM-Shelf-6.3.5-win64-lite.zip`, `build/ROM-Shelf-6.3.5.apk` (+ `.idsig`).

- [ ] **Step 1: Sync the static app to all shells**

Run: `$env:TEMP='E:\opencode-tmp\etemp'; $env:TMP='E:\opencode-tmp\etemp'; node build/prepare-www.js`
Expected: `build/www ready` and identical dock/source/session markers in all four `www` copies.

- [ ] **Step 2: Rebuild the WebView2 EXE and Electron package**

Compile `Program.cs` with the README `csc` command (x64, `app.manifest`, `icon.ico`, both WebView2 DLL references) into `build/webview2/dist/ROM Shelf.exe`; confirm `FileVersion = 6.3.5.0`. In `build/desktop`, run `npm run package`; confirm `dist\ROM Shelf-win32-x64\resources\app.asar` contains `game.webSearch`, `Game search sources` equivalent, `openGamePage(state.session.game)`, and `browse?query=`.

- [ ] **Step 3: Rebuild and sign the APK**

Run `node node_modules/@capacitor/cli/bin/capacitor copy android` in `build/android-app`, then `.\gradlew.bat assembleDebug`; confirm `output-metadata.json` shows `versionCode 26` / `versionName 6.3.5`. Copy the APK to `E:\opencode-tmp\rom-shelf-unsigned.apk`, `zipalign -p -f 4`, then `apksigner sign --ks %USERPROFILE%\.android\debug.keystore ... --out build\ROM-Shelf-6.3.5.apk`, and `apksigner verify`. Use SDK build-tools `36.0.0`.

- [ ] **Step 4: Zip full and Lite packages**

Python `zipfile` with `ZIP_DEFLATED`: full tree `build/ROM-Shelf-6.3.5-win64` under that folder name; Lite tree `build/webview2/dist` at archive root (contains `ROM Shelf.exe`, the WebView2 DLLs, and `www/`). Confirm sizes are roughly 196 MB and 24 MB.

- [ ] **Step 5: Verify all three artifacts and smoke-test the EXEs**

Use a Python verifier checking, in lite `www/`, apk `assets/public/`, and full `app.asar`: `?v=6.3.5`, `rom-shelf-shell-v6.3.5`, `game.webSearch`, `session.game`, `browse?query=`, `search/results?q=`, `f=548`, `FMHYB64`; plus the 10-column grid and the 15-first toggle markers. Launch both EXEs for ~6 seconds, confirm a window titled `ROM Shelf` appears, then stop them.

- [ ] **Step 6: Report artifacts**

List the three artifact paths and sizes, the verification result, and the test totals. Do not commit generated binaries unless the user asks.
