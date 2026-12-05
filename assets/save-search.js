/* ROM Shelf — live save/cheat search.
   Fetches actual save files and written cheat codes from public databases.
   No DOM here: the UI renders the returned records. */
(function (root, factory) {
  "use strict";
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.RomShelfSaveSearch = api;
})(typeof window !== "undefined" ? window : globalThis, function () {
  "use strict";

  const GITHUB_API = "https://api.github.com/repos/";
  const APOLLO_REPO = "bucanero/apollo-saves";
  const APOLLO_RAW = "https://raw.githubusercontent.com/bucanero/apollo-saves/master/";
  const SWITCH_REPO = "OldManKain/Switch-Cheats-Mods-Saves";
  const SWITCH_RAW = "https://raw.githubusercontent.com/OldManKain/Switch-Cheats-Mods-Saves/main/";
  const LIBRETRO_REPO = "libretro/libretro-database";
  const LIBRETRO_RAW = "https://raw.githubusercontent.com/libretro/libretro-database/master/";
  const ARCHIVE_SEARCH = "https://archive.org/advancedsearch.php";
  const ARCHIVE_META = "https://archive.org/metadata/";
  const ARCHIVE_DOWNLOAD = "https://archive.org/download/";
  const GAMEFAQS_SEARCH = "https://gamefaqs.gamespot.com/search?game=";
  const GAMEFAQS_BASE = "https://gamefaqs.gamespot.com";
  const RETROPIE_REPO = "madmodder123/retropie_saves";
  const RETROPIE_RAW = "https://raw.githubusercontent.com/madmodder123/retropie_saves/master/";
  const MEMCARD_REPO = "Pezz82/MemCard-Pro-Packs";
  const MEMCARD_RAW = "https://raw.githubusercontent.com/Pezz82/MemCard-Pro-Packs/main/";
  const ZOPHAR_SEARCH = "https://www.zophar.net/search?search=";
  const ZOPHAR_BASE = "https://www.zophar.net";
  const ZOPHAR_SAVESTATES = "https://www.zophar.net/savestates.html";
  const SAVEGAMEWORLD_SEARCH = "https://www.savegameworld.com/?s=";

  const SAVE_FILE = /\.(zip|7z|rar|psu|cbs|ps2|mcr|mcd|sav|srm|gci|max|dct|xps|sps)$/i;
  const ARCHIVE_SAVE = /\.(psu|cbs|ps2|mcr|mcd|sav|srm|gci|max|dct|xps|sps)$/i;

  const cache = new Map();
  const resultCache = new Map();

  function memo(key, fn) {
    if (!cache.has(key)) {
      const promise = Promise.resolve().then(fn).catch((error) => {
        cache.delete(key);
        throw error;
      });
      cache.set(key, promise);
    }
    return cache.get(key);
  }

  async function fetchText(url, timeout) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeout || 18000);
    try {
      const response = await fetch(url, {
        signal: controller.signal,
        headers: { Accept: "text/plain, application/json" }
      });
      if (!response.ok) throw new Error("HTTP " + response.status);
      return await response.text();
    } finally {
      clearTimeout(timer);
    }
  }

  async function fetchJson(url, timeout) {
    const text = await fetchText(url, timeout);
    return JSON.parse(text);
  }

  function encodePath(path) {
    return String(path || "").split("/").map((part) => encodeURIComponent(part)).join("/");
  }

  function decodeEntities(value) {
    return String(value == null ? "" : value)
      .replace(/&amp;/gi, "&")
      .replace(/&quot;/gi, '"')
      .replace(/&#39;|&apos;/gi, "'")
      .replace(/&lt;/gi, "<")
      .replace(/&gt;/gi, ">")
      .replace(/&nbsp;/gi, " ")
      .replace(/&ndash;|&mdash;/gi, "-");
  }

  // Only strip tags that describe a release, not tags that describe a different
  // game. "(USA)" and "(Rev 1)" are the same title; "(Rumbles)" is a ROM hack.
  const REGION_TAG = /^(?:usa|us|europe|eu|japan|jp|world|asia|korea|china|taiwan|brazil|australia|canada|france|germany|spain|italy|netherlands|sweden|russia|poland|portugal)(?:[,\s/]+(?:usa|us|europe|eu|japan|jp|world|asia|korea|china|taiwan|brazil|australia|canada|france|germany|spain|italy|netherlands|sweden|russia|poland|portugal))*$/i;
  const LANGUAGE_TAG = /^(?:en|fr|de|es|it|nl|pt|ru|ja|ko|zh|sv|no|da|fi)(?:[,\s/-]+(?:en|fr|de|es|it|nl|pt|ru|ja|ko|zh|sv|no|da|fi))*$/i;
  const REVISION_TAG = /^(?:rev(?:ision)?|ver(?:sion)?|v)\s*[0-9][0-9a-z.\- ]*$/i;
  const EDITION_TAG = /^(?:beta|proto(?:type)?|demo|sample|unl|np|virtual console|wii|switch online|game genie|action replay|classic series|player'?s choice|greatest hits|platinum|nintendo selects)$/i;
  const PLATFORM_TAG = /^(?:ps[1-4]|psp|psv|ps vita|xbox(?: 360| one)?|pc|dos|switch|nsw|gamecube|wii u|wiiu|3ds|nds|gba|gbc|gb|snes|nes|n64|genesis|mega drive|master system|game gear|saturn|dreamcast|arcade)$/i;
  const SAVE_TAG = /^(?:saves?|save ?games?|save ?data|save ?files?)$/i;
  const DISC_TAG = /^(?:disc|disk|side)\s*[0-9a-z]+$/i;
  const CHEAT_DEVICE_TAG = /^(?:game ?shark|game ?buster|action ?replay|xploder|code ?breaker|game ?genie)(?:\s*v?\s*[0-9.]+)?$/i;

  function isReleaseTag(inner) {
    const text = String(inner || "").trim();
    if (!text) return false;
    return REGION_TAG.test(text)
      || LANGUAGE_TAG.test(text)
      || REVISION_TAG.test(text)
      || EDITION_TAG.test(text)
      || PLATFORM_TAG.test(text)
      || SAVE_TAG.test(text)
      || DISC_TAG.test(text)
      || CHEAT_DEVICE_TAG.test(text);
  }

  function stripTags(value) {
    let text = decodeEntities(value).replace(/[™®©]/g, " ").trim();
    let previous = "";
    while (text && text !== previous) {
      previous = text;
      text = text
        .replace(/\s*\(([^()]*)\)\s*$/g, (match, inner) => (isReleaseTag(inner) ? "" : match))
        .replace(/\s*\[([^\[\]]*)\]\s*$/g, (match, inner) => (isReleaseTag(inner) ? "" : match))
        .trim();
    }
    return text;
  }

  function normalizeTitle(value) {
    return stripTags(value)
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/&/g, " and ")
      .replace(/[^\p{L}\p{N}]+/gu, " ")
      .trim();
  }

  function sameTitle(left, right) {
    const a = normalizeTitle(left);
    const b = normalizeTitle(right);
    return Boolean(a) && a === b;
  }

  /** Strip ROM filename noise before searching: extensions, brackets, regions. */
  function cleanRomName(value) {
    let text = String(value || "").replace(/\.[a-z0-9]{2,5}$/i, "");
    text = text.replace(/[\(\[][^\)\]]*(?:rev|alt|alternate|beta|proto|hack|mod|charset|crc|md5|disc|disk|region|ntsc|pal|usa|europe|japan|world|!)[^\)\]]*[\)\]]/gi, " ");
    text = text.replace(/[\(\[][^\)\]]*[\)\]]/g, " ").replace(/[\{\}][^\{\}]*[\{\}]/g, " ");
    return text.replace(/[_-]+/g, " ").replace(/\s+/g, " ").trim();
  }

  /** Exact-title candidates from the game record (no fuzzy, no extra words). */
  function titleCandidates(game) {
    const raw = [game && (game.baseTitle || game.title) || ""];
    for (const value of (game && game.alternates) || []) raw.push(value);
    for (const value of (game && game.gameAlternateNames) || []) raw.push(value && value.name ? value.name : value);
    const seen = new Set();
    const result = [];
    for (const value of raw) {
      const text = stripTags(cleanRomName(value)).trim();
      const key = normalizeTitle(text);
      if (!text || !key || seen.has(key)) continue;
      seen.add(key);
      result.push(text);
    }
    return result.slice(0, 4);
  }

  function matchesCandidate(value, candidates) {
    return (candidates || []).some((candidate) => sameTitle(value, candidate));
  }

  /** Turn a save-page URL slug into a plain title ("psp-x-savegame" -> "x"). */
  function slugTitle(href) {
    let slug = String(href || "").split("?")[0].split("#")[0]
      .replace(/\/+$/, "").split("/").pop() || "";
    slug = slug.replace(/\.(html?|php)$/i, "");
    return slug.replace(/^(psp|ps2|ps3|ps4|psv|pc|switch|wii|wiiu|3ds|nds|gba|gbc|gb|snes|nes|n64|genesis|saturn|dc)-/i, "")
      .replace(/[-_]+/g, " ")
      .replace(/\b(save\s*game|savegame|save\s*file|save\s*state|savestate|saves|download|free)\b/gi, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  /** Prefer the visible label, then the exact game title, then the URL slug. */
  function preferredLabel(label, href, candidates) {
    if (label) return label;
    const slug = slugTitle(href);
    return (candidates || []).find((candidate) => sameTitle(slug, candidate)) || slug;
  }

  /** Match save-page labels that carry "Savegame"/"[PSP]"/format noise. */
  function saveLabelMatches(value, href, candidates) {
    if (matchesCandidate(slugTitle(href), candidates)) return true;
    const label = String(value || "")
      .replace(/\[[^\]]*\]|\([^)]*\)/g, " ")
      .replace(/\b(save\s*game|savegame|save\s*file|save\s*state|savestate|saves|download|free)\b/gi, " ")
      .replace(/\s+/g, " ")
      .trim();
    return matchesCandidate(label, candidates);
  }

  function titleIdOf(game) {
    if (!game) return "";
    const raw = String(game.titleId || game.titleID || "").trim();
    const match = raw.match(/([0-9a-f]{16})|([a-z]{4}[-_]?\d{5})/i);
    return match ? (match[1] || match[2]).replace(/[-_]/g, "").toUpperCase() : "";
  }

  function platformKey(game) {
    return String((game && (game.platform || game.platformName || game.system)) || "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "");
  }

  function apolloPlatform(game) {
    const key = platformKey(game);
    if (/(playstation3|ps3)/.test(key)) return "PS3";
    if (/(playstation4|ps4)/.test(key)) return "PS4";
    if (/(playstation2|ps2)/.test(key)) return "PS2";
    if (/(playstationportable|psp)/.test(key)) return "PSP";
    if (/(playstationvita|psvita|psv)/.test(key)) return "PSV";
    if (/(dreamcast|^dc$)/.test(key)) return "DC";
    if (/(playstation|ps1)/.test(key)) return "PS1";
    return "";
  }

  function isSwitch(game) {
    return /(nintendoswitch|switch)/.test(platformKey(game));
  }

  function libretroSystem(game) {
    const key = platformKey(game);
    if (/(supernintendo|snes)/.test(key)) return "Nintendo - Super Nintendo Entertainment System";
    if (/(nintendoentertainmentsystem|famicom|^nes$)/.test(key)) return "Nintendo - Nintendo Entertainment System";
    if (/(nintendo64|^n64$)/.test(key)) return "Nintendo - Nintendo 64";
    if (/(gameboyadvance|gba)/.test(key)) return "Nintendo - Game Boy Advance";
    if (/(gameboycolor|gbc)/.test(key)) return "Nintendo - Game Boy Color";
    if (/(gameboy|^gb$)/.test(key)) return "Nintendo - Game Boy";
    if (/(nintendods|^nds$|^ds$)/.test(key)) return "Nintendo - Nintendo DS";
    if (/virtualboy/.test(key)) return "Nintendo - Virtual Boy";
    if (/(megadrive|segagenesis|^genesis$)/.test(key)) return "Sega - Mega Drive - Genesis";
    if (/(mastersystem|markiii)/.test(key)) return "Sega - Master System - Mark III";
    if (/gamegear/.test(key)) return "Sega - Game Gear";
    if (/(megacd|segacd)/.test(key)) return "Sega - Mega-CD - Sega CD";
    if (/(sega32x|^32x$)/.test(key)) return "Sega - 32X";
    if (/saturn/.test(key)) return "Sega - Saturn";
    if (/dreamcast/.test(key)) return "Sega - Dreamcast";
    if (/sg1000/.test(key)) return "Sega - SG-1000";
    if (/(playstationportable|psp)/.test(key)) return "Sony - PlayStation Portable";
    if (/(playstation|ps1)/.test(key) && !/(playstation2|playstation3|playstation4|ps2|ps3|ps4)/.test(key)) return "Sony - PlayStation";
    if (/atari2600/.test(key)) return "Atari - 2600";
    if (/atari5200/.test(key)) return "Atari - 5200";
    if (/atari7800/.test(key)) return "Atari - 7800";
    if (/atarijaguar/.test(key)) return "Atari - Jaguar";
    if (/atarilynx/.test(key)) return "Atari - Lynx";
    if (/atari8bit|atari800/.test(key)) return "Atari - 8-bit Family";
    if (/colecovision/.test(key)) return "Coleco - ColecoVision";
    if (/intellivision/.test(key)) return "Mattel - Intellivision";
    if (/msx2/.test(key)) return "Microsoft - MSX2";
    if (/msx/.test(key)) return "Microsoft - MSX";
    if (/(pcenginecd|turbografxcd)/.test(key)) return "NEC - PC Engine CD - TurboGrafx-CD";
    if (/(pcengine|turbografx)/.test(key)) return "NEC - PC Engine - TurboGrafx 16";
    if (/neogeopocketcolor/.test(key)) return "SNK - Neo Geo Pocket Color";
    if (/neogeopocket/.test(key)) return "SNK - Neo Geo Pocket";
    if (/wonderswancolor/.test(key)) return "Bandai - WonderSwan Color";
    if (/wonderswan/.test(key)) return "Bandai - WonderSwan";
    if (/zxspectrum/.test(key)) return "Sinclair - ZX Spectrum +3";
    if (/(msdos|^dos$|dosbox)/.test(key)) return "DOS";
    return "";
  }

  function parseApolloIndex(text) {
    const rows = [];
    for (const line of String(text || "").split(/\r?\n/)) {
      const match = line.match(/^\|\s*\[([^\]]+)\]\(([^)]+)\)\s*\|\s*([^|]+)\|/);
      if (!match) continue;
      rows.push({
        name: decodeEntities(match[1]).trim(),
        folder: match[2].trim().replace(/\/+$/, ""),
        titleId: match[3].trim()
      });
    }
    return rows;
  }

  function parseApolloGames(text) {
    const rows = [];
    for (const line of String(text || "").split(/\r?\n/)) {
      const match = line.match(/^\s*([A-Z0-9]{4,12})\s*=\s*(.+?)\s*$/);
      if (!match) continue;
      rows.push({ name: match[2].trim(), folder: match[1].trim(), titleId: match[1].trim() });
    }
    return rows;
  }

  function switchDownloadUrl(url) {
    return String(url || "")
      .replace(/OldManKain\/Ryujinx-Cheats-Mods-Saves/gi, "OldManKain/Switch-Cheats-Mods-Saves")
      .replace(/raw\.githubusercontent\.com\/OldManKain\/Ryujinx-Cheats-Mods-Saves/gi, "raw.githubusercontent.com/OldManKain/Switch-Cheats-Mods-Saves");
  }

  function parseSwitchSaves(text) {
    const rows = [];
    for (const line of String(text || "").split(/\r?\n/)) {
      const match = line.match(/^\|\s*([^|]+?)\s*\|\s*([0-9a-f]{16})\s*\|\s*([^|]*)\|\s*\[[^\]]*\]\(([^)]+)\)\s*\|/i);
      if (!match) continue;
      rows.push({
        name: decodeEntities(match[1]).trim(),
        titleId: match[2].toUpperCase(),
        description: decodeEntities(match[3]).trim(),
        url: switchDownloadUrl(match[4].trim())
      });
    }
    return rows;
  }

  function parseSwitchCheatsIndex(text) {
    const rows = [];
    for (const line of String(text || "").split(/\r?\n/)) {
      const match = line.match(/^\|\s*([^|]+?)\s*\|\s*\[([0-9a-f]{16})\]\(([^)]+)\)\s*\|/i);
      if (!match) continue;
      rows.push({
        name: decodeEntities(match[1]).trim(),
        titleId: match[2].toUpperCase(),
        url: match[3].trim()
      });
    }
    return rows;
  }

  function parseCht(text) {
    const entries = new Map();
    for (const line of String(text || "").split(/\r?\n/)) {
      const match = line.match(/^\s*cheat(\d+)_(desc|code)\s*=\s*"?([\s\S]*?)"?\s*$/);
      if (!match) continue;
      const index = match[1];
      const field = match[2];
      const value = match[3].replace(/"\s*$/, "").trim();
      if (!entries.has(index)) entries.set(index, {});
      entries.get(index)[field] = value;
    }
    return [...entries.entries()]
      .sort((a, b) => Number(a[0]) - Number(b[0]))
      .map(([, entry]) => ({ desc: entry.desc || "", code: entry.code || "" }))
      .filter((entry) => entry.code);
  }

  function parseSwitchCheatText(text) {
    const sections = [];
    let current = null;
    for (const rawLine of String(text || "").split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line) continue;
      const header = line.match(/^\[(.+)\]$/);
      if (header) {
        current = { desc: header[1].trim(), lines: [] };
        sections.push(current);
        continue;
      }
      if (current && /^[0-9a-f]{8}\s+[0-9a-f]{8}/i.test(line)) current.lines.push(line);
    }
    return sections
      .filter((section) => section.lines.length)
      .map((section) => ({ desc: section.desc, code: section.lines.join("\n") }));
  }

  function libretroRank(path) {
    const file = path.split("/").pop() || "";
    const variant = /\((game genie|action replay)\)/i.test(file) ? 1 : 0;
    if (/\(usa\)/i.test(file)) return variant;
    if (/\(world\)/i.test(file)) return 2 + variant;
    if (/\(europe\)/i.test(file)) return 4 + variant;
    if (/\(japan\)/i.test(file)) return 6 + variant;
    return 8 + variant;
  }

  function matchLibretroPaths(paths, system, title) {
    if (!system) return [];
    const prefix = "cht/" + system + "/";
    const raw = Array.isArray(title) ? title : [title];
    const targets = raw.map(normalizeTitle).filter(Boolean);
    if (!targets.length) return [];
    return (paths || [])
      .filter((path) => path.startsWith(prefix) && /\.cht$/i.test(path))
      .filter((path) => targets.some((target) =>
        sameTitle(path.slice(prefix.length).replace(/\.cht$/i, ""), target)))
      .sort((left, right) => libretroRank(left) - libretroRank(right));
  }

  async function apolloRows(platform) {
    return memo("apollo-rows-" + platform, async () => {
      if (platform === "PS1") {
        try {
          const games = await fetchText(APOLLO_RAW + "PS1/games.txt");
          const rows = parseApolloGames(games);
          if (rows.length) return rows;
        } catch (_) { /* fall through to the README */ }
      }
      const text = await fetchText(APOLLO_RAW + platform + "/README.md");
      return parseApolloIndex(text);
    });
  }

  // Only the platform subtree is needed. The whole repository tree is ~5 MB
  // and took half a minute, which made every save lookup time out.
  async function apolloPlatformPaths(platform) {
    return memo("apollo-paths-" + platform, async () => {
      const data = await fetchJson(GITHUB_API + APOLLO_REPO + "/git/trees/master:" + encodeURIComponent(platform) + "?recursive=1", 45000);
      return (data.tree || []).map((entry) => entry.path);
    });
  }

  async function switchPaths() {
    return memo("switch-paths", async () => {
      const data = await fetchJson(GITHUB_API + SWITCH_REPO + "/git/trees/main?recursive=1", 40000);
      return (data.tree || []).map((entry) => entry.path);
    });
  }

  async function libretroPaths() {
    return memo("libretro-paths", async () => {
      const data = await fetchJson(GITHUB_API + LIBRETRO_REPO + "/git/trees/master?recursive=1", 60000);
      return (data.tree || []).map((entry) => entry.path);
    });
  }

  async function searchApolloSaves(game) {
    const platform = apolloPlatform(game);
    if (!platform) return [];
    let rows;
    try {
      rows = await apolloRows(platform);
    } catch (_) {
      return [];
    }
    const wantedId = titleIdOf(game);
    const candidates = titleCandidates(game);
    const matches = rows.filter((row) =>
      matchesCandidate(row.name, candidates) ||
      (wantedId && row.titleId && row.titleId.toUpperCase() === wantedId)
    );
    if (!matches.length) return [];
    let paths;
    try {
      paths = await apolloPlatformPaths(platform);
    } catch (_) {
      return [];
    }
    const results = [];
    for (const row of matches.slice(0, 3)) {
      const prefix = row.folder + "/";
      const files = paths.filter((path) => path.startsWith(prefix) && !path.slice(prefix.length).includes("/"));
      const saveFiles = files.filter((path) => SAVE_FILE.test(path) && !/\/(readme\.md|icon0\.png)$/i.test(path));
      const descriptions = {};
      const savesPath = files.find((path) => /(^|\/)saves\.txt$/i.test(path));
      if (savesPath) {
        try {
          const text = await fetchText(APOLLO_RAW + encodePath(platform + "/" + savesPath));
          for (const line of text.split(/\r?\n/)) {
            const split = line.indexOf("=");
            if (split > 0) descriptions[line.slice(0, split).trim()] = line.slice(split + 1).trim();
          }
        } catch (_) { /* description is optional */ }
      }
      for (const path of saveFiles) {
        const filename = path.split("/").pop();
        results.push({
          source: "Apollo Saves",
          sourceId: "apollo-saves",
          filename,
          url: APOLLO_RAW + encodePath(platform + "/" + path),
          description: descriptions[filename] || "",
          size: 0,
          titleId: row.titleId,
          platform
        });
      }
    }
    return dedupe(results).slice(0, 12);
  }

  async function searchSwitchSaves(game) {
    if (!isSwitch(game)) return [];
    const rows = await memo("switch-saves-index", async () => {
      const text = await fetchText(SWITCH_RAW + "Saves.md");
      return parseSwitchSaves(text);
    });
    const candidates = titleCandidates(game);
    return rows
      .filter((row) => matchesCandidate(row.name, candidates))
      .map((row) => ({
        source: "Switch Saves DB",
        sourceId: "switch-saves",
        filename: row.url.split("/").pop() || "switch-save.7z",
        url: row.url,
        description: row.description,
        size: 0,
        titleId: row.titleId,
        platform: "Switch"
      }))
      .slice(0, 6);
  }

  async function searchSwitchCheats(game) {
    if (!isSwitch(game)) return [];
    const rows = await memo("switch-cheats-index", async () => {
      const text = await fetchText(SWITCH_RAW + "Cheats.md");
      return parseSwitchCheatsIndex(text);
    });
    const candidates = titleCandidates(game);
    const match = rows.find((row) => matchesCandidate(row.name, candidates));
    if (!match) return [];
    const paths = await switchPaths();
    const prefix = "Titles/" + match.titleId + "/cheats/";
    const files = paths.filter((path) => path.startsWith(prefix) && /\.txt$/i.test(path)).slice(0, 3);
    const results = [];
    for (const path of files) {
      try {
        const text = await fetchText(SWITCH_RAW + encodePath(path));
        const codes = parseSwitchCheatText(text);
        for (const code of codes.slice(0, 24)) {
          results.push({
            source: "Switch Cheats DB",
            sourceId: "switch-cheats",
            title: match.name,
            titleId: match.titleId,
            desc: code.desc,
            code: code.code,
            fileUrl: SWITCH_RAW + encodePath(path)
          });
        }
      } catch (_) { /* try the next file */ }
    }
    return results.slice(0, 30);
  }

  /* Libretro file names follow No-Intro, so "Game: Subtitle" is stored as
     "Game - Subtitle" and a leading "The" moves to ", The" before the region
     tag. Trying the real file names directly is far cheaper than downloading
     the multi-megabyte repository tree. */
  // GitHub's contents API caps a directory listing at 1000 entries, which cut
  // off large systems. The subtree tree API returns every file name in one go.
  const LIBRETRO_TREE = "https://api.github.com/repos/libretro/libretro-database/git/trees/master:cht/";

  function cheatNameVariants(title) {
    const base = stripTags(cleanRomName(title)).trim();
    if (!base) return [];
    const names = [];
    const add = (value) => {
      const name = String(value || "").replace(/\s+/g, " ").trim();
      if (name && names.indexOf(name) === -1) names.push(name);
    };
    add(base.replace(/\s*:\s*/g, " - "));
    add(base);
    const moved = base.replace(/^the\s+/i, "");
    if (moved !== base) {
      add(moved.replace(/\s*:\s*/g, " - ") + ", The");
      add(moved + ", The");
    }
    return names;
  }

  function directCheatUrls(system, titles) {
    const folder = "cht/" + system + "/";
    const urls = [];
    const add = (url) => { if (url && urls.indexOf(url) === -1) urls.push(url); };
    for (const title of (titles || []).slice(0, 1)) {
      const names = cheatNameVariants(title).slice(0, 3);
      for (const name of names) {
        for (const region of ["USA", "World", "Europe", "Japan"]) {
          add(LIBRETRO_RAW + encodePath(folder + name + " (" + region + ").cht"));
        }
        add(LIBRETRO_RAW + encodePath(folder + name + ".cht"));
      }
    }
    return urls;
  }

  async function libretroSystemCheats(system) {
    return memo("libretro-cht-" + system, async () => {
      const data = await fetchJson(LIBRETRO_TREE + encodePath(system), 45000);
      if (!data || !Array.isArray(data.tree)) throw new Error("Unexpected GitHub listing");
      return data.tree
        .filter((entry) => entry && entry.type === "blob" && /\.cht$/i.test(entry.path || ""))
        .map((entry) => {
          const file = String(entry.path);
          return {
            name: file.replace(/\.cht$/i, ""),
            url: LIBRETRO_RAW + encodePath("cht/" + system + "/" + file)
          };
        });
    });
  }

  function matchCheatFiles(files, titles) {
    const targets = (titles || []).map(normalizeTitle).filter(Boolean);
    if (!targets.length) return [];
    return (files || [])
      .filter((file) => targets.some((target) => sameTitle(file.name, target)))
      .sort((left, right) => libretroRank(left.name) - libretroRank(right.name));
  }

  async function searchLibretroCheats(game) {
    const system = libretroSystem(game);
    if (!system) return [];
    const candidates = titleCandidates(game);
    if (!candidates.length) return [];
    const results = [];
    const seen = new Set();
    const collect = (text, title, fileUrl) => {
      for (const code of parseCht(text)) {
        const key = title + "|" + code.desc + "|" + code.code;
        if (seen.has(key)) continue;
        seen.add(key);
        results.push({
          source: "Libretro Cheats",
          sourceId: "libretro-cheats",
          title,
          desc: code.desc,
          code: code.code,
          fileUrl
        });
        if (results.length >= 40) return true;
      }
      return false;
    };

    for (const url of directCheatUrls(system, candidates)) {
      try {
        const text = await fetchText(url, 9000);
        const title = decodeURIComponent(url.split("/").pop() || "").replace(/\.cht$/i, "");
        if (collect(text, title, url)) break;
      } catch (_) { /* try the next real file name */ }
      if (results.length >= 40) break;
    }
    if (results.length) return results.slice(0, 40);

    // The direct guesses missed: read the system's cheat folder once and match
    // the file names we do have.
    let files = [];
    try {
      files = await libretroSystemCheats(system);
    } catch (_) {
      return [];
    }
    for (const file of matchCheatFiles(files, candidates).slice(0, 3)) {
      try {
        const text = await fetchText(file.url, 12000);
        if (collect(text, file.name, file.url)) break;
      } catch (_) { /* try the next file */ }
    }
    return results.slice(0, 40);
  }

  async function searchArchiveSaves(game) {
    const candidates = titleCandidates(game);
    if (!candidates.length) return [];
    const results = [];
    const seenDocs = new Set();
    const queries = [];
    for (const candidate of candidates.slice(0, 2)) {
      const exact = candidate.replace(/"/g, '\\"');
      queries.push('title:"' + exact + '"');
      queries.push('title:"' + exact + '" AND (save OR saves OR eXoDOS)');
    }
    let docs = [];
    for (const query of queries) {
      const url = ARCHIVE_SEARCH
        + "?q=" + encodeURIComponent(query)
        + "&fl%5B%5D=identifier&fl%5B%5D=title&fl%5B%5D=collection&fl%5B%5D=subject"
        + "&rows=8&output=json";
      try {
        const data = await fetchJson(url, 10000);
        docs = docs.concat((data.response && data.response.docs) || []);
      } catch (_) { /* try the next query */ }
    }
    for (const doc of docs) {
      if (seenDocs.has(doc.identifier)) continue;
      seenDocs.add(doc.identifier);
      if (!matchesCandidate(doc.title, candidates)) continue;
      let meta;
      try {
        meta = await fetchJson(ARCHIVE_META + encodeURIComponent(doc.identifier), 10000);
      } catch (_) {
        continue;
      }
      const files = meta.files || [];
      const saveFiles = files.filter((file) => {
        const name = String(file.name || "");
        if (ARCHIVE_SAVE.test(name)) return true;
        return /save/i.test(name) && /\.(zip|7z|rar)$/i.test(name);
      });
      if (!saveFiles.length) continue;
      const collection = JSON.stringify(doc.collection || []);
      const subject = JSON.stringify(doc.subject || "");
      const exodos = /exodos/i.test(collection) || /exodos/i.test(subject) || /exodos/i.test(String(doc.title || ""));
      for (const file of saveFiles.slice(0, 6)) {
        results.push({
          source: exodos ? "eXoDOS / Archive.org" : "Archive.org",
          sourceId: exodos ? "exodos-saves" : "archive-saves",
          filename: String(file.name || "").split("/").pop(),
          url: ARCHIVE_DOWNLOAD + encodeURIComponent(doc.identifier) + "/" + encodePath(file.name),
          description: decodeEntities(doc.title || ""),
          size: Number(file.size) || 0,
          platform: ""
        });
      }
      if (results.length >= 12) break;
    }
    return dedupe(results).slice(0, 12);
  }

  async function searchRepoSaves(game, repo, rawBase, source, sourceId, opts) {
    const candidates = titleCandidates(game);
    if (!candidates.length) return [];
    const branch = (opts && opts.branch) || "master";
    const limit = (opts && opts.limit) || 8;
    const query = '"' + candidates[0] + '" repo:' + repo;
    const url = "https://api.github.com/search/code?q=" + encodeURIComponent(query) + "&per_page=10";
    let data;
    try {
      data = await fetchJson(url, 10000);
    } catch (_) {
      data = null;
    }
    const results = [];
    const seen = new Set();
    const pushEntry = (path, size, desc) => {
      if (!SAVE_FILE.test(path)) return;
      const key = repo + "|" + path;
      if (seen.has(key)) return;
      seen.add(key);
      results.push({
        source,
        sourceId,
        filename: path.split("/").pop(),
        url: rawBase + encodePath(path),
        description: desc || repo,
        size: Number(size) || 0,
        titleId: "",
        platform: String((game && (game.system || game.platform)) || "")
      });
    };
    if (data && Array.isArray(data.items)) {
      for (const item of data.items) {
        const path = String(item.path || "");
        const pathTitle = path.split("/").slice(0, -1).join(" ").replace(/[-_]/g, " ");
        if (!matchesCandidate(pathTitle, candidates) && !matchesCandidate(path.split("/").pop(), candidates)) continue;
        pushEntry(path, item.size, item.repository && item.repository.full_name ? item.repository.full_name : repo);
        if (results.length >= limit) return dedupe(results).slice(0, limit);
      }
    }
    // Fallback: scan repo tree once and match by path/title.
    try {
      const tree = await fetchJson(GITHUB_API + repo + "/git/trees/" + encodeURIComponent(branch) + "?recursive=1", 15000);
      for (const entry of (tree.tree || [])) {
        if (entry.type !== "blob" || !SAVE_FILE.test(entry.path)) continue;
        const pathTitle = entry.path.split("/").slice(0, -1).join(" ").replace(/[-_]/g, " ");
        const fileTitle = entry.path.split("/").pop().replace(/[-_]/g, " ");
        if (!matchesCandidate(pathTitle, candidates) && !matchesCandidate(fileTitle, candidates)) continue;
        pushEntry(entry.path, entry.size, repo);
        if (results.length >= limit) break;
      }
    } catch (_) { /* ignore */ }
    return dedupe(results).slice(0, limit);
  }

  async function searchRetropieSaves(game) {
    return searchRepoSaves(game, RETROPIE_REPO, RETROPIE_RAW, "RetroPie Saves", "retropie-saves", { branch: "master", limit: 8 });
  }

  async function searchMemcardProSaves(game) {
    return searchRepoSaves(game, MEMCARD_REPO, MEMCARD_RAW, "MemCard Pro Packs", "memcard-pro", { branch: "main", limit: 8 });
  }

  async function searchZopharSaves(game) {
    const candidates = titleCandidates(game);
    if (!candidates.length) return [];
    const title = candidates[0];
    try {
      const html = await fetchText(ZOPHAR_SEARCH + encodeURIComponent(title), 12000);
      const results = [];
      const seen = new Set();
      const linkRe = /<a[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
      let m;
      while ((m = linkRe.exec(html)) !== null) {
        const href = String(m[1] || "");
        const label = stripTags(decodeEntities(m[2] || ""))
          .replace(/<[^>]*>/g, " ")
          .replace(/\s+/g, " ")
          .trim();
        const text = preferredLabel(label, href, candidates);
        if (!href || !text) continue;
        if (!/\/savestates?\//i.test(href)) continue;
        if (!saveLabelMatches(text, href, candidates)) continue;
        const url = href.startsWith("http") ? href : ZOPHAR_BASE + (href.startsWith("/") ? href : "/" + href);
        if (seen.has(url)) continue;
        seen.add(url);
        results.push({
          source: "Zophar Saves",
          sourceId: "zophar-saves",
          filename: text,
          url,
          description: decodeEntities(text),
          size: 0,
          titleId: "",
          platform: String((game && (game.system || game.platform)) || "")
        });
        if (results.length >= 10) break;
      }
      return dedupe(results);
    } catch (_) {
      return [];
    }
  }

  async function searchSavegameworldSaves(game) {
    const candidates = titleCandidates(game);
    if (!candidates.length) return [];
    const title = candidates[0];
    try {
      const html = await fetchText(SAVEGAMEWORLD_SEARCH + encodeURIComponent(title), 12000);
      const results = [];
      const seen = new Set();
      const linkRe = /<a[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
      let m;
      while ((m = linkRe.exec(html)) !== null) {
        const href = String(m[1] || "");
        const label = stripTags(decodeEntities(m[2] || ""))
          .replace(/<[^>]*>/g, " ")
          .replace(/\s+/g, " ")
          .trim();
        const text = preferredLabel(label, href, candidates);
        if (!href || text.length < 3) continue;
        if (!/-savegame\/?$/i.test(href.split("?")[0]) && !/\bsave\s*game\b/i.test(text)) continue;
        if (!saveLabelMatches(text, href, candidates)) continue;
        const url = href.startsWith("http") ? href : "https://www.savegameworld.com/" + href.replace(/^\/+/, "");
        if (seen.has(url)) continue;
        seen.add(url);
        results.push({
          source: "SaveGameWorld",
          sourceId: "savegameworld",
          filename: text,
          url,
          description: decodeEntities(text),
          size: 0,
          titleId: "",
          platform: String((game && (game.system || game.platform)) || "")
        });
        if (results.length >= 10) break;
      }
      return dedupe(results);
    } catch (_) {
      return [];
    }
  }

  async function searchGithubSaves(game) {
    const platform = apolloPlatform(game);
    if (!platform) return [];
    const candidates = titleCandidates(game);
    if (!candidates.length) return [];
    const query = candidates[0] + " " + platform + " save";
    const url = "https://api.github.com/search/repositories?q=" + encodeURIComponent(query) + "&per_page=3";
    let data;
    try {
      data = await fetchJson(url, 10000);
    } catch (_) {
      return [];
    }
    const results = [];
    for (const repo of (data.items || []).slice(0, 3)) {
      const repoTitle = repo.name.replace(/[-_]/g, " ");
      if (!matchesCandidate(repoTitle, candidates)) continue;
      try {
        const branch = repo.default_branch || "master";
        const tree = await fetchJson(GITHUB_API + repo.full_name + "/git/trees/" + encodeURIComponent(branch) + "?recursive=1", 15000);
        for (const entry of (tree.tree || [])) {
          if (entry.type !== "blob" || !SAVE_FILE.test(entry.path)) continue;
          const pathTitle = entry.path.split("/").slice(0, -1).join(" ").replace(/[-_]/g, " ");
          if (!matchesCandidate(pathTitle, candidates)) continue;
          results.push({
            source: "GitHub Save Archive",
            sourceId: "github-saves",
            filename: entry.path.split("/").pop(),
            url: "https://raw.githubusercontent.com/" + repo.full_name + "/" + branch + "/" + encodePath(entry.path),
            description: decodeEntities(repo.description || repo.full_name),
            size: Number(entry.size) || 0,
            titleId: "",
            platform
          });
          if (results.length >= 8) break;
        }
      } catch (_) { /* try the next repository */ }
      if (results.length >= 8) break;
    }
    return dedupe(results);
  }

  // GameFAQs cheat/save scraping
  async function searchGameFAQsCheats(game) {
    const title = String(game && (game.baseTitle || game.title) || "").trim();
    if (!title) return [];
    try {
      const searchUrl = GAMEFAQS_SEARCH + encodeURIComponent(title);
      const searchHtml = await fetchText(searchUrl, 15000);
      // Find the first game result link
      const gameLinkMatch = searchHtml.match(/<a[^>]*class="sr_name"[^>]*href="([^"]+)"[^>]*>/i);
      if (!gameLinkMatch) return [];
      const gameUrl = GAMEFAQS_BASE + gameLinkMatch[1];
      // Navigate to the cheats page
      const cheatsUrl = gameUrl + "/cheats";
      const cheatsHtml = await fetchText(cheatsUrl, 15000);
      // Extract cheat codes from the page
      return parseGameFAQsCheats(cheatsHtml, game);
    } catch (_) {
      return [];
    }
  }

  async function searchGameFAQsSaves(game) {
    const title = String(game && (game.baseTitle || game.title) || "").trim();
    if (!title) return [];
    try {
      const searchUrl = GAMEFAQS_SEARCH + encodeURIComponent(title);
      const searchHtml = await fetchText(searchUrl, 15000);
      // Find the first game result link
      const gameLinkMatch = searchHtml.match(/<a[^>]*class="sr_name"[^>]*href="([^"]+)"[^>]*>/i);
      if (!gameLinkMatch) return [];
      const gameUrl = GAMEFAQS_BASE + gameLinkMatch[1];
      // Navigate to the saves page
      const savesUrl = gameUrl + "/saves";
      const savesHtml = await fetchText(savesUrl, 15000);
      // Extract save files from the page
      return parseGameFAQsSaves(savesHtml, game);
    } catch (_) {
      return [];
    }
  }

  function parseGameFAQsCheats(html, game) {
    const results = [];
    // Look for cheat codes in various formats
    const cheatPatterns = [
      /<td[^>]*class="cheat_code"[^>]*>([^<]+)<\/td>/gi,
      /<pre[^>]*class="cheat"[^>]*>([^<]+)<\/pre>/gi,
      /<div[^>]*class="cheat"[^>]*>([^<]+)<\/div>/gi,
      /<code[^>]*>([^<]+)<\/code>/gi
    ];
    for (const pattern of cheatPatterns) {
      let match;
      while ((match = pattern.exec(html)) !== null) {
        const code = decodeEntities(match[1]).trim();
        if (code.length > 4) {
          results.push({
            source: "GameFAQs Cheats",
            sourceId: "gamefaqs-cheats",
            title: code,
            code: code,
            url: "",
            platform: game.system || game.platform || ""
          });
        }
      }
    }
    // Also look for links to cheat pages
    const linkPattern = /<a[^>]*href="([^"]*\/cheats\/[^"]*)"[^>]*>([^<]+)<\/a>/gi;
    let linkMatch;
    while ((linkMatch = linkPattern.exec(html)) !== null) {
      const url = GAMEFAQS_BASE + linkMatch[1];
      const title = decodeEntities(linkMatch[2]).trim();
      if (title.length > 2) {
        results.push({
          source: "GameFAQs Cheats",
          sourceId: "gamefaqs-cheats",
          title: title,
          code: "",
          url: url,
          platform: game.system || game.platform || ""
        });
      }
    }
    return dedupe(results).slice(0, 20);
  }

  function parseGameFAQsSaves(html, game) {
    const results = [];
    // Look for save file links
    const savePatterns = [
      /<a[^>]*href="([^"]+\.(?:zip|7z|rar|psu|cbs|ps2|mcr|mcd|sav|srm|gci|max|dct|xps|sps))"[^>]*>([^<]+)<\/a>/gi,
      /<a[^>]*href="([^"]+\.(?:zip|7z|rar))"[^>]*>([^<]+)<\/a>/gi
    ];
    for (const pattern of savePatterns) {
      let match;
      while ((match = pattern.exec(html)) !== null) {
        const url = match[1].startsWith("http") ? match[1] : GAMEFAQS_BASE + match[1];
        const filename = decodeEntities(match[2]).trim();
        if (filename.length > 1) {
          results.push({
            source: "GameFAQs Saves",
            sourceId: "gamefaqs-saves",
            filename: filename,
            url: url,
            description: "",
            size: 0,
            titleId: "",
            platform: game.system || game.platform || ""
          });
        }
      }
    }
    // Also look for save description pages
    const descPattern = /<a[^>]*href="([^"]*\/saves\/[^"]*)"[^>]*>([^<]+)<\/a>/gi;
    let descMatch;
    while ((descMatch = descPattern.exec(html)) !== null) {
      const url = GAMEFAQS_BASE + descMatch[1];
      const title = decodeEntities(descMatch[2]).trim();
      if (title.length > 2) {
        results.push({
          source: "GameFAQs Saves",
          sourceId: "gamefaqs-saves",
          title: title,
          filename: "",
          url: url,
          description: "",
          size: 0,
          titleId: "",
          platform: game.system || game.platform || ""
        });
      }
    }
    return dedupe(results).slice(0, 12);
  }

  function dedupe(items) {
    const seen = new Set();
    return (items || []).filter((item) => {
      const key = item.url || [item.source, item.title, item.desc, item.code].join("|");
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }

  function retry(task, attempts) {
    return Promise.resolve().then(task).catch((error) => {
      if (attempts <= 1) throw error;
      return Promise.resolve().then(task);
    });
  }

  async function collect(tasks) {
    const settled = await Promise.allSettled(tasks.map((task) =>
      retry(typeof task === "function" ? task : () => task, 2)));
    const items = [];
    const errors = [];
    for (const result of settled) {
      if (result.status === "fulfilled") items.push(...(result.value || []));
      else errors.push(String((result.reason && result.reason.message) || result.reason || "search failed"));
    }
    return { items: dedupe(items), errors };
  }

  async function searchSaves(game) {
    return collect([
      () => searchApolloSaves(game),
      () => searchSwitchSaves(game),
      () => searchArchiveSaves(game),
      () => searchGithubSaves(game),
      () => searchRetropieSaves(game),
      () => searchMemcardProSaves(game),
      () => searchZopharSaves(game),
      () => searchSavegameworldSaves(game),
      () => searchGameFAQsSaves(game)
    ]);
  }

  async function searchCheats(game) {
    return collect([
      () => searchLibretroCheats(game),
      () => searchSwitchCheats(game),
      () => searchGameFAQsCheats(game)
    ]);
  }

  async function searchAll(game) {
    const [saves, cheats] = await Promise.all([searchSaves(game), searchCheats(game)]);
    return {
      saves: saves.items,
      cheats: cheats.items,
      errors: saves.errors.concat(cheats.errors)
    };
  }

  function searchGame(game, options) {
    const opts = options || {};
    const ttl = Number(opts.ttl) || 10 * 60 * 1000;
    const key = [normalizeTitle(game && (game.baseTitle || game.title)), platformKey(game)].join("|");
    const hit = resultCache.get(key);
    if (hit && Date.now() - hit.at < ttl) return hit.promise;
    const promise = searchAll(game).catch((error) => {
      resultCache.delete(key);
      throw error;
    });
    resultCache.set(key, { at: Date.now(), promise });
    return promise;
  }

  function clearCache() {
    cache.clear();
    resultCache.clear();
  }

  return {
    searchGame,
    searchAll,
    searchSaves,
    searchCheats,
    searchApolloSaves,
    searchSwitchSaves,
    searchSwitchCheats,
    searchLibretroCheats,
    searchArchiveSaves,
    searchGithubSaves,
    searchRetropieSaves,
    searchMemcardProSaves,
    searchZopharSaves,
    searchSavegameworldSaves,
    searchGameFAQsCheats,
    searchGameFAQsSaves,
    cleanRomName,
    titleCandidates,
    parseApolloIndex,
    parseApolloGames,
    parseSwitchSaves,
    parseSwitchCheatsIndex,
    parseCht,
    parseSwitchCheatText,
    matchLibretroPaths,
    cheatNameVariants,
    directCheatUrls,
    matchCheatFiles,
    libretroSystem,
    apolloPlatform,
    normalizeTitle,
    stripTags,
    sameTitle,
    slugTitle,
    saveLabelMatches,
    titleIdOf,
    parseGameFAQsCheats,
    parseGameFAQsSaves,
    clearCache
  };
});
