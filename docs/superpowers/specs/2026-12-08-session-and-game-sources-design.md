# Session restore + game-page download sources — design

Date: 2026-12-08. Working baseline: current dirty working tree at `VERSION 6.3.4`
(do not discard or overwrite unrelated user changes).

## Intent / why

The user wants the installed app — Android APK and Windows EXE — to reopen with
the same settings and at the same place where they stopped, and wants the game
detail page to show ready-made search/download links for the game's title across
a named list of sites (Archive.org No-Intro, NoPayStation, r-roms, Wii U tools,
FMHYB64, hh.gbdev, hShop, MarioCube, RuTracker forum 548, BlueRoms, and several
Nintendo/Switch sites).

## What exists today (recon)

- Settings are persisted as one IndexedDB row (`DB.setSetting("settings", …)`
  in `assets/db.js`, `saveSettings()` in `assets/app.js`), applied at boot.
- `SESSION_KEY = "rom-shelf-session-v1"` stores only `{ view, scroll }` in
  localStorage; `boot()` restores view + scroll, `setView()`/`scroll` events
  save them. `history.scrollRestoration = "manual"`.
- Electron serves `www` from fixed `http://127.0.0.1:17890` so its WebView
  profile keeps IndexedDB/localStorage across launches. Capacitor APK uses the
  standard https origin. Both can persist settings.
- **Lite WebView2 EXE loads `https://romshelf.local/index.html?demo=1`
  unconditionally** (`build/webview2/Program.cs:145`): demo mode disables all
  IndexedDB writes, so settings/downloads are never saved there.
- `GAME_WEB_SOURCES` (`assets/app.js:115-225`) already has 15 link-only
  providers with `url(title, platform)` builders, rendered on the Classics
  detail page by `gameWebSourcesMarkup()` (`:4380-4400`). The regular game page
  has an empty `GAME_SOURCES = []` and a dead sources section (`:5511-5520`).
- `openGamePage(source)` (`:2976-3008`) builds `state.game` from a compact
  source object and opens it as an xl modal. `state.game` is never persisted.
- Several existing provider URLs are wrong for the live sites:
  NoPayStation `/search?q=` → `/browse?query=`; hShop `/search?q=` →
  `/search/results?q=`; Archive.org query lacks `sort=-week`; RuTracker lacks
  `f=548`; hh.gbdev and MarioCube have no working `?q=`/`?s=` search (their
  homepages ignore it). NPS/hShop/BlueRoms/Romslab/NSWGF direct parameters were
  verified against the live sites in December 2026.
- RuTracker returns HTTP 403 to this environment; nxbrew/nswpureroms are
  unreachable here. Browser-side CORS prevents in-app result scraping.

## Goals

1. On relaunch, restore the last view, its scroll offset, and the last opened
   game (the game modal) on both APK and EXE. Settings already persist; keep
   that working, including the Lite EXE.
2. On the game detail page, show a compact list of external source rows labelled
   with the game title (and platform where useful), opening each site's search
   in the system browser.
3. Cover the full list the user gave, adding what is missing and correcting
   broken URL patterns.
4. Rebuild and verify the release artifacts for the current version.

## Non-goals / anti-goals

- No in-app scraping or parsing of third-party result pages (CORS, 403, login).
- No storing of Cookies, credentials, or auth bypass for RuTracker/protected
  Switch sites; those entries are plain links. Protected/unavailable sites get
  a small "قد يتطلب تسجيل" note in the hint text.
- No change to the 10-per-row achievement grid, the 15-first toggle, the
  floating download dock, or the existing catalog/Mothdex download flows.
- Demo mode must stay available via `?demo=1` for smoke tests, but the shipped
  Lite EXE must not force it.

## Constraints / decisions

- Approach chosen: **link-only search sources** (option A). Alternatives
  rejected: in-app live results (option B — 403/CORS/login) and hybrid preview
  (option C — inconsistent and more code). The user's wording asked for direct
  links, so A is the call.
- Session scope chosen by the user: **view + scroll + last game**. Filters,
  tabs, sort and open non-game modals are left in memory (their own call).
- Persist the game as a *compact source snapshot* in the existing localStorage
  session (`{title, baseTitle, system, titleId, region, alternativeNames,
  baseGameKey, downloadGroup}`), not the whole `state.game` (which contains
  large catalog/download arrays). Rehydrate by passing the snapshot to
  `openGamePage()` at boot. Clear it in `closeModal()` and in `setView()` so a
  dismissed game is not resurrected.
- Reuse `gameWebSourcesMarkup()` row markup/CSS; add a game-page wrapper with
  a new i18n key instead of duplicating styles. New keys go in all four locale
  blocks (`ar/en/fr/es`).
- Keep every external anchor `target="_blank" rel="noopener noreferrer"` and
  put URLs/hosts under `dir="ltr"`.

## Builder's plan outline

1. **Session** (`assets/app.js`): extend `loadSession()` to accept
   `game` (validated plain object) alongside `view`/`scroll`; save the compact
   snapshot in `openGamePage()`; clear in `closeModal()`; in `boot()` after
   `renderView()`/`restoreScrollPosition()`, reopen the saved game with
   `openGamePage(state.session.game)` when one exists. Guard against demo
   entries without a title and against recursive re-save loops.
2. **Game-page sources** (`assets/app.js`): replace the dead `GAME_SOURCES`
   block in `renderGame()` with a section built from `GAME_WEB_SOURCES`, using
   `gameSearchTitle(g)` and a platform label derived from `g.system` via
   `INDEX_PLATFORM_LABELS`/`systemName`. Keep the Classics page unchanged.
3. **Provider corrections/additions** (`assets/app.js`): fix Archive.org
   (`No-Intro <title> <platform>&sort=-week`), NoPayStation (`/browse?query=`),
   hShop (`/search/results?q=`), RuTracker (`&f=548`); for hh.gbdev and
   MarioCube use a Google `site:` query (their sites ignore query params).
   Add: FMHYB64 (`rentry.co/FMHYB64#picowesome`, static guide), JNUSTool
   (GitHub repo) beside WiiUDownloader, and individual Switch entries using
   verified direct searches: NSWGameROMs → `https://nswgf.com/?s=<title>`
   (the site redirects `nswgame.com` to `nswgf.com`), ROMSLAB →
   `https://romslab.com/?s=<title>`. Keep one platform-gated grouped row named
   "Switch · more sites" with a Google search by title plus the names NXBrew,
   Tensearch, NSWPUREROMs, RomSim and nswvault — it covers the sites whose
   domains could not be confirmed, so no domain is invented. The old generic
   `switchsources` row is replaced by these explicit rows (no duplicate
   catch-all). Titles/hosts stay plain text, no credentials.
4. **i18n** (`assets/i18n.js`): add `game.webSearch` and `game.webSearchHint`
   in ar/en/fr/es (hint mentions browser opening and sites that may need login).
5. **Lite EXE** (`build/webview2/Program.cs`): remove `?demo=1` from the normal
   navigation; keep the smoke-test branch. Recompile with the documented `csc`
   command so the EXE matches its source.
6. **Release hygiene**: bump `VERSION` in `assets/app.js`, every `?v=` in
   `index.html`, `CACHE` in `sw.js`, package manifests (desktop/Android) and
   assembly versions; add a CHANGELOG entry; run `node build/prepare-www.js`.
7. **Tests** (`tests/`): add URL-builder/session-markup tests in the repo's
   existing text/V style (no new runtime deps); run `node --test tests` and
   `node --check`.
8. **Artifacts**: rebuild Electron package, re-zip full + Lite, rebuild/sign
   APK (versionCode +1), smoke-launch both EXEs, verify package contents for
   the new keys, URLs, session code, and that demo mode is not forced in Lite.

## Calls made by the designer (reviewed, no user input needed)

- Exact domains for Tensearch, NSWPUREROMs, RomSim and nswvault could not be
  confirmed here; they stay inside the one grouped name-based Google search
  rather than inventing domains. NSWGF and ROMSLAB domains were verified live
  and are now written into the provider list.
- The old generic `switchsources` row is replaced by explicit per-site rows
  plus one clearly-labelled grouped row, so the game page never shows two
  overlapping catch-all Switch links.
- Source labels stay in English (host/brand names), matching the existing
  provider list; only section title and hint are translated.
- Version number: next patch after current `6.3.4`.
