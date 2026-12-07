/* ROM Shelf — application logic.
   Vanilla JS, no build step. The app works from a static server (recommended)
   and keeps all library metadata in IndexedDB on the device. */
(function () {
  "use strict";

  const $ = (selector, root) => (root || document).querySelector(selector);
  const $$ = (selector, root) => Array.from((root || document).querySelectorAll(selector));
  const VERSION = "6.3.2";
  const HLTB = window.HLTB_DATA || null;
  const IGDB = window.RomShelfIgdb || null;
  const META = window.RomShelfMeta || null;
  const ART = window.RomShelfArt || null;
  const MB = 1024 * 1024;
  const GB = 1024 * MB;
  const IS_DEMO = new URLSearchParams(location.search).get("demo") === "1";
  const VIEWS = ["dashboard", "classics", "downloads", "settings", "game"];
  // Old links/bookmarks still work, but all of these sections now live in Settings.
  const LEGACY_VIEWS = { library: "settings", extras: "settings", sources: "settings" };
  const REGIONS = [
    "USA", "Europe", "Japan", "World", "Korea", "China", "Taiwan", "Brazil",
    "Germany", "France", "Spain", "Italy", "Australia", "Canada", "Netherlands",
    "Russia", "Asia"
  ];
  const REGION_COLORS = {
    USA: "#7cc4ff",
    Europe: "#c9f45c",
    Japan: "#ff8fb1",
    World: "#ffb454",
    Korea: "#b28cff",
    China: "#ff7373",
    Taiwan: "#6fe3d2",
    Brazil: "#8ee08b",
    Germany: "#d0a0ff",
    France: "#7aa7ff",
    Spain: "#ffc46b",
    Italy: "#9fe07a",
    Australia: "#ffb454",
    Canada: "#ff9a9a",
    Netherlands: "#ffa94d",
    Russia: "#9ab0ff",
    Asia: "#b0b0b0",
    Unknown: "#6f8071"
  };
  const TYPE_TONE = {
    update: "blue",
    dlc: "amber",
    hack: "rose",
    homebrew: "accent",
    bios: "muted",
    patch: "blue",
    manual: "muted",
    archive: "amber"
  };
  const COVER_PALETTES = [
    ["#d95c58", "#7b2b32"],
    ["#8a72df", "#4d3c99"],
    ["#e0a33c", "#9c641c"],
    ["#3b9d8f", "#1b5a54"],
    ["#4e86d8", "#264a8c"],
    ["#c75c9c", "#7c2e60"],
    ["#6b9e4a", "#365c28"],
    ["#d77b45", "#87401e"],
    ["#7a8bd8", "#414f9c"],
    ["#b36ac7", "#663a75"],
    ["#c4a34a", "#78601f"],
    ["#4fa8a0", "#24615c"]
  ];
  const BUILTIN_SOURCES = [];
  const SAVE_SOURCES = window.RomShelfSaveSources || null;
  const SAVE_SEARCH = window.RomShelfSaveSearch || null;
  const LIVE_SOURCES = window.RomShelfLiveSources || null;
  const saveSearchCache = new Map();
  const BUILTIN_CATALOGS = [
    { name: "Redump", url: "https://wkeynhk.online/redump.json" },
    { name: "No-Intro", url: "https://wkeynhk.online/no-intro.json" },
    { name: "ROMs Português", url: "https://hydralinks.cloud/sources/roms-portugues.json" },
    { name: "Redump PS", url: "https://wkeynhk.online/rt_ps.json" },
    { name: "MiNERVA Archive", url: "https://minerva-archive.org/api/dashboard/latest" },
    { name: "Internet Archive", url: "https://archive.org/advancedsearch.php?q=mediatype%3Asoftware%20AND%20games&fl%5B%5D=identifier&fl%5B%5D=title&rows=40&page=1&output=json" },
    { name: "NoPayStation", url: "https://nopaystation.com/tsv/PSX_GAMES.tsv" },
    { name: "MarioCube", url: "https://repo.mariocube.com/Wii/" },
    { name: "Mothdex", url: "https://api.mothdex.net/v1", type: "mothdex" },
    { name: "tinfoil-shops", url: "https://github.com/melogabriel/tinfoil-shops" }
  ];
  const GAME_SOURCES = [];
  /* Community ROM-hack databases. Kept for a future re-enable; the game page
     no longer renders this column (6.1.4). */
  const HACK_SOURCES = [
    {
      id: "plaza",
      name: "Romhack Plaza",
      url: "https://romhackplaza.org/database?sort=total_downloads",
      icon: "i-database",
      noteKey: "classics.hackSourcePlaza"
    },
    {
      id: "rhdi",
      name: "RHDI · romhack.ing",
      url: "https://www.romhack.ing/",
      icon: "i-globe",
      noteKey: "classics.hackSourceRhdi"
    },
    {
      id: "rhdn",
      name: "ROMhacking.net",
      url: "https://www.romhacking.net/hacks/",
      icon: "i-wrench",
      noteKey: "classics.hackSourceRhdn"
    }
  ];
  /* External game databases shown beside Mothdex in the game page. They are
     link-only sources: the sites do not expose a CORS-enabled API, so search
     happens in the browser instead of inside the app. */
  const GAME_WEB_SOURCES = [
    {
      id: "lolroms",
      name: "LoLRoms",
      host: "lolroms.com",
      url: (title, platform) => "https://www.google.com/search?q=" + encodeURIComponent(`site:lolroms.com ${title} ${platform}`),
      icon: "i-database"
    },
    {
      id: "dlpsgame",
      name: "DLPSGame",
      host: "dlpsgame.com",
      url: (title) => "https://dlpsgame.com/?s=" + encodeURIComponent(title),
      icon: "i-disc"
    },
    {
      id: "romshq",
      name: "RomsHQ",
      host: "romshq.com",
      url: (title) => "https://romshq.com/?s=" + encodeURIComponent(title),
      icon: "i-globe"
    },
    {
      id: "minerva",
      name: "MiNERVA Archive",
      host: "minerva-archive.org",
      url: (title) => "https://minerva-archive.org/search?q=" + encodeURIComponent(title),
      icon: "i-database"
    },
    {
      id: "sakura",
      name: "Sakura Shop",
      host: "sakurashop.st",
      url: (title, platform) => /switch/i.test(String(platform || ""))
        ? "https://sakurashop.st/games?q=" + encodeURIComponent(title)
        : "",
      icon: "i-globe"
    },
    {
      id: "rroms",
      name: "r-roms",
      host: "r-roms.github.io",
      url: (title, platform) => "https://www.google.com/search?q=" + encodeURIComponent(`site:r-roms.github.io ${title} ${platform}`),
      icon: "i-database"
    }
  ];
  const INDEX_PLATFORM_LABELS = {
    psvita: "PS Vita", ps2: "PlayStation 2", ps3: "PlayStation 3", ps4: "PlayStation 4",
    ps5: "PlayStation 5", psp: "PSP", ps1: "PlayStation", switch: "Switch",
    "3ds": "3DS", wiiu: "Wii U", wii: "Wii", gamecube: "GameCube", n64: "N64",
    snes: "SNES", nes: "NES", gba: "GBA", xbox360: "Xbox 360", xboxone: "Xbox One",
    xbox: "Xbox", dreamcast: "Dreamcast", sega: "Mega Drive", pc: "PC"
  };
  const DOWNLOAD_SYSTEM_IDS = {
    psvita: "vita", ps2: "ps2", ps3: "ps3", ps4: "ps4", ps5: "ps5", psp: "psp",
    ps1: "psx", switch: "switch", "3ds": "3ds", wiiu: "wiiu", wii: "wii",
    gamecube: "gc", n64: "n64", snes: "snes", nes: "nes", gba: "gba",
    xbox360: "xbox360", xboxone: "xboxone", xbox: "xbox", dreamcast: "dc",
    sega: "megadrive", pc: "pc"
  };
  // Download catalog engine (plain scripts loaded before app.js).
  const Engine = {
    Types: window.DownloadTypes || null,
    Normalizer: window.TitleNormalizer || null,
    Matcher: window.GameMatcher || null,
    SourceManager: window.SourceManager || null,
    Bidi: window.Bidi || null,
    Covers: window.Covers || null,
    LaunchBox: window.LaunchBox || null
  };
  const MEDIA_DIRS = new Set([
    "media", "images", "image", "videos", "video", "manuals", "manual",
    "downloaded_images", "downloaded_videos", "miximages", "marquees", "wheel",
    "wheels", "fanart", "screenshots", "screenshot", "covers", "boxart", "box2d",
    "box3d", "snap", "titles", "banners", "artwork", "thumbnails", "thumbs",
    "cheats", "patches", "carts",
    "gamelist.xml", "$recycle.bin", "system volume information", "node_modules",
    ".git", ".svn", "__macosx"
  ]);
  const SAVE_DIRS = new Set(["saves", "savestates", "save states", "states"]);
  const SAVE_EXTENSIONS = new Set([
    ".sav", ".srm", ".state", ".mcr", ".mcd", ".mrx", ".sra", ".sps",
    ".dat", ".psv", ".gci", ".gcs", ".sav1", ".sav2", ".sav3", ".srm1"
  ]);
  const CHEAT_EXTENSIONS = new Set([".cht", ".cheat", ".cheats"]);

  const state = {
    view: "dashboard",
    navDirection: "forward",
    items: [],
    roots: [],
    catalogs: [],
    downloads: [],
    settings: null,
    filters: createFilters(),
    sort: "added",
    visible: 60,
    selectedId: null,
    extrasSystem: "all",
    scan: { active: false, rootId: null, name: "", found: 0, current: "", cancelled: false, totalSize: 0, silent: false },
    archiveEntries: new Map(),
    catalogCache: new Map(),
    downloadCatalog: null,
    downloadModal: null,
    downloadImportSourceId: "",
    settingsFocus: "",
    sourceStatus: {},
    fileCache: new Map(),
    realSnapshot: null,
    downloading: new Set(),
    abortControllers: new Map(),
    demo: IS_DEMO,
    game: null,
    classics: {
      games: [],
      index: null,
      ready: false,
      loading: false,
      query: "",
      platforms: new Set(),
      genres: new Set(),
      developers: new Set(),
      publishers: new Set(),
      sources: new Set(),
      platformBrand: "all",
      sort: "popularity",
      draft: {
        platforms: new Set(), genres: new Set(), developers: new Set(),
        publishers: new Set(), sources: new Set(), platformBrand: "all"
      },
      page: 1,
      pageSize: 40,
      detail: null,
      detailRegion: "All",
      openSections: new Set(["platforms"])
    },
    deferredPrompt: null,
    waitingWorker: null,
    modalOnClose: null,
    reloading: false,
    ready: false
  };

  function createFilters() {
    return {
      q: "",
      systems: new Set(),
      regions: new Set(),
      types: new Set(),
      tags: new Set(),
      minSize: 0,
      maxSize: 0,
      favorites: false,
      includeArchives: true,
      includeBios: true
    };
  }

  function defaultSettings() {
    return {
      locale: "ar",
      theme: "dark",
      design: "m3",
      accent: "blue",
      preferredRegion: "USA",
      includeBios: true,
      includeArchives: true,
      sizeUnit: "auto",
      dataSource: 3,
      artProvider: "auto",
      sgdbKey: "",
      layout: "grid",
      classicsLayout: "grid",
      sound: true,
      soundVolume: 0.5
    };
  }

  function t(key, vars) {
    return window.I18N.t(key, vars);
  }

  function esc(value) {
    return String(value == null ? "" : value).replace(/[&<>"']/g, (character) => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;"
    })[character]);
  }

  function safeUrl(value) {
    try {
      const url = new URL(String(value), location.href);
      return url.protocol === "http:" || url.protocol === "https:" ? url.href : "";
    } catch (_) {
      return "";
    }
  }

  function uid() {
    if (window.crypto && typeof window.crypto.randomUUID === "function") {
      return window.crypto.randomUUID();
    }
    return "id-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 10);
  }

  function hashString(value) {
    let hash = 2166136261;
    const text = String(value || "");
    for (let index = 0; index < text.length; index += 1) {
      hash ^= text.charCodeAt(index);
      hash = Math.imul(hash, 16777619);
    }
    return hash >>> 0;
  }

  function paletteFor(seed) {
    return COVER_PALETTES[hashString(seed) % COVER_PALETTES.length];
  }

  function unique(values) {
    return Array.from(new Set(values.filter(Boolean)));
  }

  function debounce(fn, wait) {
    let timer = 0;
    return function debounced() {
      const args = arguments;
      window.clearTimeout(timer);
      timer = window.setTimeout(() => fn.apply(null, args), wait);
    };
  }

  function initials(title) {
    const words = String(title || "")
      .replace(/[^\p{L}\p{N}\s]/gu, " ")
      .trim()
      .split(/\s+/)
      .filter(Boolean);
    if (words.length >= 2) {
      return (Array.from(words[0])[0] + Array.from(words[1])[0]).toUpperCase();
    }
    return Array.from(words[0] || "?").slice(0, 2).join("").toUpperCase();
  }

  function coverMetaFor(item) {
    const title = item && (item.baseTitle || item.title) || "";
    const system = item && item.system || "";
    return {
      key: Engine.Covers ? Engine.Covers.coverKey(system, title) : "",
      system,
      title,
      region: item && item.region || ""
    };
  }

  function coverImgMarkup(meta, id) {
    return `<img${id ? ` id="${esc(id)}"` : ""} class="cover-art js-cover-art" alt="" loading="lazy" decoding="async" hidden data-cover-key="${esc(meta.key)}" data-cover-system="${esc(meta.system)}" data-cover-title="${esc(meta.title)}" data-cover-region="${esc(meta.region || "")}">`;
  }

  function applyCoverImage(img, dataUrl, source) {
    if (!img || !dataUrl) return;
    const frame = img.closest(".cover, .game-hero-cover, .drawer-cover, .mini-cover");
    const backdrop = frame ? frame.querySelector(".cover-bg") : null;
    if (backdrop) backdrop.style.backgroundImage = 'url("' + String(dataUrl).replace(/"/g, "%22") + '")';
    img.src = dataUrl;
    img.hidden = false;
    if (frame) {
      frame.classList.add("has-art");
      if (source) frame.dataset.coverSource = source;
    }
  }

  function hydrateCovers(rootNode) {
    if (!Engine.Covers) return;
    const scope = rootNode || document;
    $$(".js-cover-art", scope).forEach((img) => {
      if (img.dataset.coverBound === "1") return;
      img.dataset.coverBound = "1";
      const meta = {
        key: img.dataset.coverKey || "",
        system: img.dataset.coverSystem || "",
        title: img.dataset.coverTitle || "",
        region: img.dataset.coverRegion || ""
      };
      if (!meta.title) return;
      // Demo titles are fictional; only show covers the user saved locally.
      if (state.demo) {
        const cached = Engine.Covers.peek(meta);
        if (cached && cached.dataUrl) applyCoverImage(img, cached.dataUrl, cached.source);
        return;
      }
      Engine.Covers.load(meta, { settings: state.settings }).then((record) => {
        if (!record || record.status !== "ok" || !record.dataUrl) return;
        if (!document.documentElement.contains(img)) return;
        applyCoverImage(img, record.dataUrl, record.source);
      }).catch(() => undefined);
    });
  }

  function fmtNum(value) {
    return new Intl.NumberFormat(state.settings ? state.settings.locale : "en").format(Number(value) || 0);
  }

  /** Render `chunk` images first, then "show more" reveals +chunk until done. */
  const shotImg = (url) => `<img src="${esc(url)}" alt="" loading="lazy" decoding="async" data-action="view-image">`;
  function renderShots(urls, id, chunk) {
    const size = chunk || 5;
    const list = (urls || []).filter(Boolean);
    const shown = list.slice(0, size);
    const rest = list.slice(size);
    const grid = `<div class="classic-shots" id="${esc(id)}">${shown.map(shotImg).join("")}</div>`;
    const more = rest.length
      ? `<button class="btn btn-sm show-more-images" type="button" data-action="show-more-images" data-target="${esc(id)}" data-chunk="${size}" data-rest="${esc(JSON.stringify(rest))}">${esc(t("classics.showMore"))}</button>`
      : "";
    return grid + more;
  }

  // Size units and digits stay in English everywhere (KB/MB/GB/TB), in every locale.
  function fmtNumEn(value) {
    return new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 }).format(Number(value) || 0);
  }

  function fmtBytes(bytes, forceUnit) {
    const value = Number(bytes) || 0;
    if (!value) return "0 B";
    const unit = forceUnit || (state.settings && state.settings.sizeUnit) || "auto";
    if (unit === "mb") return fmtNumEn(Math.round((value / MB) * 10) / 10) + " MB";
    if (unit === "gb") return fmtNumEn(Math.round((value / GB) * 10) / 10) + " GB";
    if (value >= 1024 * GB) return fmtNumEn(value / (1024 * GB)) + " TB";
    if (value >= GB) return fmtNumEn(value / GB) + " GB";
    if (value >= MB) return fmtNumEn(value / MB) + " MB";
    if (value >= 1024) return fmtNumEn(value / 1024) + " KB";
    return fmtNumEn(value) + " B";
  }

  function trimNumber(value) {
    return fmtNumEn(value);
  }

  function fmtDate(timestamp) {
    if (!timestamp) return t("roots.never");
    try {
      return new Intl.DateTimeFormat(state.settings ? state.settings.locale : "en", {
        year: "numeric",
        month: "short",
        day: "numeric"
      }).format(new Date(timestamp));
    } catch (_) {
      return new Date(timestamp).toLocaleDateString();
    }
  }

  function fmtSpeed(bytesPerSecond) {
    if (!bytesPerSecond) return "—";
    return fmtBytes(bytesPerSecond) + "/s";
  }

  function fmtDuration(seconds) {
    const s = Math.max(0, Math.round(Number(seconds) || 0));
    if (s < 60) return s + "s";
    const m = Math.floor(s / 60);
    if (m < 60) return m + "m " + (s % 60) + "s";
    const h = Math.floor(m / 60);
    return h + "h " + (m % 60) + "m";
  }

  function systemName(id) {
    if (!id || id === "unknown") return t("systems.unknown");
    return window.Systems.label(id, state.settings ? state.settings.locale : "en") || t("systems.unknown");
  }

  function systemShort(id) {
    if (!id || id === "unknown") return "?";
    return window.Systems.short(id);
  }

  function systemColor(id) {
    return window.Systems.color(id);
  }

  function systemIcon(id) {
    const family = window.Systems.family(id);
    return {
      cart: "i-cart",
      disc: "i-disc",
      handheld: "i-handheld",
      arcade: "i-arcade",
      computer: "i-computer",
      card: "i-card",
      fantasy: "i-sparkles"
    }[family] || "i-cart";
  }

  function regionLabel(region) {
    const key = "region." + (region || "Unknown");
    const value = t(key);
    return value === key ? region || t("region.Unknown") : value;
  }

  function typeLabel(type) {
    const key = "type." + (type || "unknown");
    const value = t(key);
    return value === key ? type : value;
  }

  function tagLabel(tag) {
    const key = "tag." + tag;
    const value = t(key);
    return value === key ? tag : value;
  }

  function icon(name, className) {
    return '<svg class="icon ' + (className || "") + '"><use href="#' + name + '"></use></svg>';
  }

  function systemLabelShort(id) {
    if (!id || id === "unknown") return t("systems.unknown");
    return window.Systems.short(id) || id.toUpperCase();
  }

  function sortTitle(title) {
    let value = String(title || "")
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\s]/gu, " ")
      .replace(/\s+/g, " ")
      .trim();
    value = value.replace(/^(the|a|an)\s+/, "");
    return value || String(title || "").toLowerCase();
  }

  function canonicalTitle(title) {
    const value = String(title || "")
      .replace(/[\[(]([^\])]*)[\])]/g, (match, inner) => {
        const tokens = String(inner || "").split(/[,/|]+/).map((token) => token.trim()).filter(Boolean);
        if (!tokens.length) return " ";
        const metadataOnly = tokens.every((token) => {
          const lower = token.toLowerCase().replace(/\.$/, "");
          return Boolean(REGION_ALIASES[lower] || LANGUAGE_CODES.has(lower)) ||
            /^(?:disc|disk|cd)\s*\d+$/i.test(token) ||
            /^v\d+(?:\.\d+)*$/i.test(token) ||
            /^[0-9a-f]{16}$/i.test(token) || lower === "!";
        });
        return metadataOnly ? " " : " " + inner + " ";
      })
      .replace(/\s*[-–—,]\s*(?:USA|U\.S\.A\.|US|EUR|EU|Europe|Japan|JPN|JP|Korea|Australia|Brazil|China|Taiwan|Germany|France|Spain|Italy|Canada|Russia|Asia)\s*$/i, " ")
      .replace(/\s+/g, " ")
      .trim();
    return sortTitle(value);
  }

  function sameGame(a, b) {
    return Boolean(a) && Boolean(b) && canonicalTitle(a) === canonicalTitle(b);
  }

  function baseKey(item) {
    if (!item) return "";
    return "title:" + canonicalTitle(item.baseTitle || item.title);
  }

  const REGION_FLAGS = [
    { code: "", flag: "🌐" },
    { code: "us", flag: "🇺🇸" },
    { code: "eu", flag: "🇪🇺" },
    { code: "jp", flag: "🇯🇵" },
    { code: "kr", flag: "🇰🇷" },
    { code: "au", flag: "🇦🇺" },
    { code: "world", flag: "🌍" },
    { code: "br", flag: "🇧🇷" },
    { code: "cn", flag: "🇨🇳" },
    { code: "tw", flag: "🇹🇼" },
    { code: "de", flag: "🇩🇪" },
    { code: "fr", flag: "🇫🇷" },
    { code: "es", flag: "🇪🇸" },
    { code: "it", flag: "🇮🇹" },
    { code: "ca", flag: "🇨🇦" },
    { code: "nl", flag: "🇳🇱" },
    { code: "ru", flag: "🇷🇺" },
    { code: "asia", flag: "🌏" }
  ];
  const CANONICAL_TO_CODE = {
    USA: "us", Europe: "eu", Japan: "jp", Korea: "kr", Australia: "au",
    World: "world", Brazil: "br", China: "cn", Taiwan: "tw", Germany: "de",
    France: "fr", Spain: "es", Italy: "it", Canada: "ca", Netherlands: "nl",
    Russia: "ru", Asia: "asia"
  };
  function regionFlag(value) {
    const code = regionCode(value);
    const found = REGION_FLAGS.find((r) => r.code === code);
    return found ? found.flag : "🌐";
  }

  function regionCode(value) {
    if (!value) return "";
    const lower = String(value).toLowerCase();
    if (REGION_FLAGS.some((r) => r.code === lower)) return lower;
    const alias = REGION_ALIASES[lower];
    if (alias) return CANONICAL_TO_CODE[alias] || "";
    return CANONICAL_TO_CODE[value] || "";
  }

  const REGION_ALIASES = {
    usa: "USA", us: "USA", "u.s.a.": "USA", america: "USA", "north america": "USA",
    europe: "Europe", eur: "Europe", eu: "Europe", pal: "Europe",
    japan: "Japan", jp: "Japan", jpn: "Japan", ntsc: "Japan",
    world: "World", worldwide: "World", global: "World",
    korea: "Korea", kor: "Korea", "south korea": "Korea",
    china: "China", chn: "China", taiwan: "Taiwan", twn: "Taiwan",
    brazil: "Brazil", bra: "Brazil", germany: "Germany", ger: "Germany", de: "Germany",
    france: "France", fra: "France", fr: "France", spain: "Spain", esp: "Spain", es: "Spain",
    italy: "Italy", ita: "Italy", it: "Italy", australia: "Australia", aus: "Australia",
    canada: "Canada", can: "Canada", netherlands: "Netherlands", nl: "Netherlands",
    russia: "Russia", rus: "Russia", asia: "Asia"
  };

  const LANGUAGE_CODES = new Set([
    "en", "fr", "de", "es", "it", "ja", "jp", "nl", "pt", "ru", "ko", "zh", "sv",
    "no", "da", "fi", "pl", "tr", "ar", "he", "hi", "th", "vi", "id", "cs", "hu",
    "el", "ro", "uk", "ca", "eu", "gl"
  ]);

  const TAG_ALIASES = {
    hack: "hack", hacks: "hack", h: "hack",
    translation: "translation", translated: "translation", "t+": "translation", trans: "translation",
    beta: "beta", b: "beta", proto: "proto", prototype: "proto",
    demo: "demo", homebrew: "homebrew", "home brew": "homebrew",
    unl: "unlicensed", unlicensed: "unlicensed", pirate: "unlicensed",
    bios: "bios", update: "update", patch: "patch", dlc: "dlc",
    manual: "manual", "manual included": "manual"
  };

  function parseName(filename, path) {
    const original = String(filename || "");
    const pathText = String(path || "").replace(/\\/g, "/").toLowerCase();
    let name = original;
    if (/\.p8\.png$/i.test(name)) {
      name = name.replace(/\.p8\.png$/i, "");
    } else {
      name = name.replace(/\.[^.]+$/, "");
    }

    const titleIdMatch = original.match(/[\[(]([0-9a-fA-F]{16})[\])]/);
    const versionMatch = original.match(/\[v(\d+)\]/i) || original.match(/\((v\d+(?:\.\d+)*)\)/i);
    const groups = [];
    name.replace(/\(([^()]*)\)|\[([^\[\]]*)\]/g, (match, round, square) => {
      groups.push(round != null ? round : square);
      return " ";
    });

    let title = name
      .replace(/\([^()]*\)|\[[^\[\]]*\]/g, " ")
      .replace(/_/g, " ")
      .replace(/\s+/g, " ")
      .trim();

    const regions = [];
    const languages = [];
    const tags = [];
    let revision = "";
    let disc = "";
    let titleId = titleIdMatch ? titleIdMatch[1].toUpperCase() : "";
    let version = versionMatch ? versionMatch[1] : "";

    groups.forEach((rawGroup) => {
      const group = String(rawGroup || "").trim();
      if (!group) return;
      const tokens = group.split(/[,/|]+/).map((token) => token.trim()).filter(Boolean);
      const lowerGroup = group.toLowerCase();

      if (/^(disc|disk|cd)\s*\d+$/i.test(group)) {
        disc = (group.match(/\d+/) || [""])[0];
        return;
      }
      if (/^rev(?:ision)?\s*\d+$/i.test(group)) {
        revision = group;
        return;
      }
      if (/^v\d+(?:\.\d+)*$/i.test(group)) {
        version = group.replace(/^v/i, "");
        return;
      }
      if (/^[0-9a-f]{16}$/i.test(group)) {
        titleId = group.toUpperCase();
        return;
      }
      if (/^h\d*$/i.test(group)) {
        tags.push("hack");
        return;
      }
      if (/^t[+-]$/i.test(group)) {
        tags.push("translation");
        return;
      }
      if (lowerGroup === "!") return;

      let handled = false;
      tokens.forEach((token) => {
        const lower = token.toLowerCase().replace(/\.$/, "");
        if (REGION_ALIASES[lower]) {
          regions.push(REGION_ALIASES[lower]);
          handled = true;
          return;
        }
        if (LANGUAGE_CODES.has(lower)) {
          languages.push(lower);
          handled = true;
          return;
        }
        if (TAG_ALIASES[lower]) {
          tags.push(TAG_ALIASES[lower]);
          handled = true;
          return;
        }
        const discMatch = lower.match(/^(?:disc|disk|cd)\s*(\d+)$/);
        if (discMatch) {
          disc = discMatch[1];
          handled = true;
          return;
        }
        const revMatch = lower.match(/^rev(?:ision)?\s*(\d+)$/);
        if (revMatch) {
          revision = "Rev " + revMatch[1];
          handled = true;
          return;
        }
        const versionToken = lower.match(/^v(\d+(?:\.\d+)*)$/);
        if (versionToken) {
          version = versionToken[1];
          handled = true;
        }
      });
      if (!handled && lowerGroup === "unlicensed") tags.push("unlicensed");
    });

    title = title.replace(/\s*,\s*(the|a|an)$/i, "").replace(/\s+/g, " ").trim();
    if (!title) title = original.replace(/\.[^.]+$/, "");

    let type = "game";
    if (tags.includes("update")) type = "update";
    else if (tags.includes("dlc")) type = "dlc";
    else if (tags.includes("bios")) type = "bios";
    else if (tags.includes("patch")) type = "patch";
    else if (tags.includes("manual")) type = "manual";
    else if (tags.includes("hack")) type = "hack";
    else if (tags.includes("homebrew")) type = "homebrew";

    if (/(^|\/)(updates?)(\/|$)/.test(pathText)) type = "update";
    else if (/(^|\/)(dlc|addons?|downloadable content)(\/|$)/.test(pathText)) type = "dlc";
    else if (/(^|\/)(patches?)(\/|$)/.test(pathText)) type = "patch";
    else if (/(^|\/)(hacks?)(\/|$)/.test(pathText)) type = "hack";
    else if (/(^|\/)(homebrew)(\/|$)/.test(pathText)) type = "homebrew";
    else if (/(^|\/)(bios)(\/|$)/.test(pathText)) type = "bios";
    else if (/(^|\/)(manuals?)(\/|$)/.test(pathText)) type = "manual";

    if (type === "update") tags.push("update");
    if (type === "dlc") tags.push("dlc");
    if (type === "bios") tags.push("bios");
    if (type === "patch") tags.push("patch");
    if (type === "manual") tags.push("manual");
    if (type === "hack") tags.push("hack");
    if (type === "homebrew") tags.push("homebrew");

    return {
      title,
      regions: unique(regions),
      languages: unique(languages),
      tags: unique(tags),
      type,
      revision,
      disc,
      titleId,
      version
    };
  }

  function buildItem(options) {
    const opts = options || {};
    const filename = opts.filename || "unknown";
    const path = opts.path || filename;
    const parsed = parseName(filename, path);
    const ext = window.Systems.extensionOf(filename);
    const system = opts.system || window.Systems.detectPath(path.split("/").slice(0, -1), null) || window.Systems.detectExtension(ext) || "unknown";
    const isArchive = opts.isArchive != null ? opts.isArchive : window.Systems.isArchive(filename);
    const title = opts.title || parsed.title;
    const type = opts.type || (isArchive && system === "unknown" ? "archive" : parsed.type);
    const regions = opts.regions || parsed.regions;
    const region = opts.region || regions[0] || "Unknown";
    const tags = unique([].concat(opts.tags || parsed.tags, isArchive ? ["archive"] : []));
    const item = {
      id: opts.id || ((opts.rootId || "local") + "|" + path),
      rootId: opts.rootId || "local",
      source: opts.source || "scan",
      path,
      dir: path.split("/").slice(0, -1).join("/"),
      filename,
      ext,
      system,
      title,
      baseTitle: opts.baseTitle || parsed.title || title,
      titleSort: sortTitle(opts.baseTitle || parsed.title || title),
      region,
      regions: regions.length ? unique(regions) : ["Unknown"],
      languages: opts.languages || parsed.languages,
      type,
      tags,
      revision: opts.revision || parsed.revision || "",
      disc: opts.disc || parsed.disc || "",
      titleId: opts.titleId || parsed.titleId || "",
      version: opts.version || parsed.version || "",
      size: Number(opts.size) || 0,
      lastModified: Number(opts.lastModified) || 0,
      addedAt: Number(opts.addedAt) || Date.now(),
      lastSeenAt: Date.now(),
      favorite: Boolean(opts.favorite),
      isArchive,
      searchText: ""
    };
    item.searchText = [
      item.title,
      item.baseTitle,
      item.filename,
      item.path,
      item.system,
      item.region,
      item.tags.join(" "),
      item.ext,
      item.titleId
    ].join(" ").toLowerCase();
    return item;
  }

  function makeDemoItem(spec, index) {
    return buildItem({
      id: "demo-" + index,
      rootId: "demo",
      source: "scan",
      filename: spec.filename,
      path: spec.path,
      title: spec.title,
      system: spec.system,
      region: spec.region,
      regions: spec.regions || [spec.region],
      type: spec.type || "game",
      tags: spec.tags || [],
      size: spec.size,
      lastModified: Date.now() - index * 86400000,
      addedAt: Date.now() - index * 43200000,
      favorite: Boolean(spec.favorite),
      titleId: spec.titleId || "",
      version: spec.version || "",
      disc: spec.disc || "",
      isArchive: Boolean(spec.isArchive)
    });
  }

  function demoData() {
    const specs = [
      { title: "Neon Drift", filename: "Neon Drift (World).nes", path: "roms/nes/Neon Drift (World).nes", system: "nes", region: "World", size: 245760, tags: ["homebrew"], favorite: true },
      { title: "Pixel Quest", filename: "Pixel Quest (USA).sfc", path: "roms/snes/Pixel Quest (USA).sfc", system: "snes", region: "USA", size: 1258291 },
      { title: "Starfall Tactics", filename: "Starfall Tactics (Europe) (En,Fr,De).gba", path: "roms/gba/Starfall Tactics (Europe) (En,Fr,De).gba", system: "gba", region: "Europe", size: 5033164 },
      { title: "Iron Harbor", filename: "Iron Harbor (Japan) (Disc 1).chd", path: "roms/psx/Iron Harbor (Japan) (Disc 1).chd", system: "psx", region: "Japan", size: 327155712, disc: "1" },
      { title: "Orbit Runner", filename: "Orbit Runner [0100ABCDEF123000][v0].nsp", path: "roms/switch/Orbit Runner [0100ABCDEF123000][v0].nsp", system: "switch", region: "World", size: 2576980377, titleId: "0100ABCDEF123000" },
      { title: "Orbit Runner", filename: "Orbit Runner [0100ABCDEF123000][v65536][Update].nsp", path: "roms/switch/updates/Orbit Runner [0100ABCDEF123000][v65536][Update].nsp", system: "switch", region: "World", size: 88080384, type: "update", tags: ["update"], titleId: "0100ABCDEF123000", version: "65536" },
      { title: "Orbit Runner", filename: "Orbit Runner [0100ABCDEF123000][DLC].nsp", path: "roms/switch/dlc/Orbit Runner [0100ABCDEF123000][DLC].nsp", system: "switch", region: "World", size: 125829120, type: "dlc", tags: ["dlc"], titleId: "0100ABCDEF123000" },
      { title: "Crystal Caverns", filename: "Crystal Caverns (USA).z64", path: "roms/n64/Crystal Caverns (USA).z64", system: "n64", region: "USA", size: 12582912 },
      { title: "Hyper Blade", filename: "Hyper Blade (Europe) [Hack].md", path: "roms/megadrive/Hyper Blade (Europe) [Hack].md", system: "megadrive", region: "Europe", size: 1153433, type: "hack", tags: ["hack"] },
      { title: "Moon Patrol Redux", filename: "Moon Patrol Redux (World).zip", path: "roms/arcade/Moon Patrol Redux (World).zip", system: "arcade", region: "World", size: 2202009, isArchive: true, tags: ["homebrew"] },
      { title: "Echoes of Arra", filename: "Echoes of Arra (USA).nds", path: "roms/nds/Echoes of Arra (USA).nds", system: "nds", region: "USA", size: 33554432 },
      { title: "Sky Circuit", filename: "Sky Circuit (Japan).gdi", path: "roms/dreamcast/Sky Circuit (Japan).gdi", system: "dreamcast", region: "Japan", size: 713031680 },
      { title: "Tiny Kingdom", filename: "Tiny Kingdom (World).gb", path: "roms/gb/Tiny Kingdom (World).gb", system: "gb", region: "World", size: 131072, favorite: true },
      { title: "Rogue Signal", filename: "Rogue Signal (USA).iso", path: "roms/ps2/Rogue Signal (USA).iso", system: "ps2", region: "USA", size: 1932735283 },
      { title: "Garden of Bytes", filename: "Garden of Bytes (World).p8.png", path: "roms/pico8/Garden of Bytes (World).p8.png", system: "pico8", region: "World", size: 32768, tags: ["homebrew"] },
      { title: "Aether Wing", filename: "Aether Wing (Europe).cso", path: "roms/psp/Aether Wing (Europe).cso", system: "psp", region: "Europe", size: 251658240 },
      { title: "Hollow Byte", filename: "Hollow Byte (World) [Hack].gbc", path: "roms/gbc/Hollow Byte (World) [Hack].gbc", system: "gbc", region: "World", size: 524288, type: "hack", tags: ["hack"], favorite: true },
      { title: "Mecha Mesa", filename: "Mecha Mesa (USA).3ds", path: "roms/3ds/Mecha Mesa (USA).3ds", system: "3ds", region: "USA", size: 1288490188 },
      { title: "Sable", filename: "Sable (Europe).chd", path: "roms/saturn/Sable (Europe).chd", system: "saturn", region: "Europe", size: 440401920 },
      { title: "Rift Racer", filename: "Rift Racer [0100FEDCBA987000][v0].nsp", path: "roms/switch/Rift Racer [0100FEDCBA987000][v0].nsp", system: "switch", region: "USA", size: 1610612736, titleId: "0100FEDCBA987000" },
      { title: "Rift Racer", filename: "Rift Racer [0100FEDCBA987000][DLC].nsp", path: "roms/switch/dlc/Rift Racer [0100FEDCBA987000][DLC].nsp", system: "switch", region: "USA", size: 94371840, type: "dlc", tags: ["dlc"], titleId: "0100FEDCBA987000" },
      { title: "Blue Hour", filename: "Blue Hour (Japan).chd", path: "roms/pcecd/Blue Hour (Japan).chd", system: "pcecd", region: "Japan", size: 387973120 },
      { title: "Tiny Kingdom", filename: "Tiny Kingdom (World) [Update].gb", path: "roms/gb/updates/Tiny Kingdom (World) [Update].gb", system: "gb", region: "World", size: 131072, type: "update", tags: ["update"] },
      { title: "Astro Farmer", filename: "Astro Farmer (World).ws", path: "roms/wonderswan/Astro Farmer (World).ws", system: "wonderswan", region: "World", size: 1048576 }
    ];
    const items = specs.map((spec, index) => makeDemoItem(spec, index));
    return {
      items,
      roots: [{
        id: "demo",
        name: "Demo library",
        demo: true,
        pseudo: true,
        addedAt: Date.now() - 86400000,
        lastScanAt: Date.now() - 3600000,
        itemCount: items.length,
        totalSize: items.reduce((sum, item) => sum + item.size, 0),
        permission: "granted"
      }]
    };
  }

  function normalizeView(view) {
    return LEGACY_VIEWS[view] || (VIEWS.includes(view) ? view : "dashboard");
  }

  function parseHash() {
    const value = location.hash.replace(/^#\/?/, "").trim();
    return normalizeView(value);
  }

  function applySettings() {
    if (!state.settings) return;
    const settings = state.settings;
    const prefersDark = window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches;
    const theme = settings.theme === "system" ? (prefersDark ? "dark" : "light") : settings.theme;
    const design = ["m3", "win11", "glass"].includes(settings.design) ? settings.design : "m3";
    document.documentElement.dataset.theme = theme;
    document.documentElement.dataset.design = design;
    document.documentElement.dataset.accent = settings.accent || "blue";
    document.documentElement.lang = settings.locale;
    document.documentElement.dir = settings.locale === "ar" ? "rtl" : "ltr";
    window.I18N.setLocale(settings.locale);
    if (window.UISound) window.UISound.configure(settings);
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) {
      const themeColors = {
        m3: { dark: "#111318", light: "#f9f9ff" },
        win11: { dark: "#202020", light: "#f3f3f3" },
        glass: { dark: "#070b14", light: "#eaf0f8" }
      };
      meta.setAttribute("content", (themeColors[design] || themeColors.m3)[theme] || "#111318");
    }
  }

  function applyTranslations() {
    $$("[data-i18n]").forEach((element) => {
      element.textContent = t(element.dataset.i18n);
    });
    $$("[data-i18n-placeholder]").forEach((element) => {
      element.setAttribute("placeholder", t(element.dataset.i18nPlaceholder));
    });
    $$("[data-i18n-title]").forEach((element) => {
      element.setAttribute("title", t(element.dataset.i18nTitle));
    });
    $$("[data-i18n-aria]").forEach((element) => {
      element.setAttribute("aria-label", t(element.dataset.i18nAria));
    });
    const languageLabel = $("#languageLabel");
    if (languageLabel) {
      const current = window.I18N.locales.find((locale) => locale.id === state.settings.locale);
      languageLabel.textContent = current ? current.label : state.settings.locale;
    }
  }

  function updateInstallButton() {
    const button = $("#installBtn");
    if (!button) return;
    const installed = window.matchMedia && window.matchMedia("(display-mode: standalone)").matches;
    button.disabled = installed;
    const strong = button.querySelector("strong");
    const small = button.querySelector("small");
    if (installed) {
      if (strong) strong.textContent = t("common.installed");
      if (small) small.textContent = t("settings.installed");
    } else {
      if (strong) strong.textContent = t("common.install");
      if (small) small.textContent = t("install.hint");
    }
  }

  function renderShell() {
    if (!state.settings) return;
    applySettings();
    applyTranslations();
    const titles = {
      dashboard: "nav.dashboard",
      classics: "nav.classics",
      downloads: "nav.downloads",
      sources: "nav.sources",
      settings: "nav.settings"
    };
    const pageTitle = $("#pageTitle");
    if (pageTitle) pageTitle.textContent = t(titles[state.view] || "nav.dashboard");
    document.title = t("app.name") + " — " + t("app.tagline");
    document.body.dataset.view = state.view;
    const themeButton = $('[data-action="toggle-theme"]');
    if (themeButton) {
      const dark = document.documentElement.dataset.theme !== "light";
      themeButton.innerHTML = `<svg class="icon"><use href="#${dark ? "i-sun" : "i-moon"}"></use></svg>`;
    }

    $$("[data-nav]").forEach((element) => {
      element.classList.toggle("active", element.dataset.nav === state.view);
    });

    const libraryCount = state.items.length;
    const extrasCount = state.items.filter((item) => item.type === "update" || item.type === "dlc").length;
    const activeDownloads = activeDownloadJobs().length;
    $$('[data-count="library"]').forEach((element) => { element.textContent = libraryCount ? fmtNum(libraryCount) : ""; });
    $$('[data-count="extras"]').forEach((element) => { element.textContent = extrasCount ? fmtNum(extrasCount) : ""; });
    $$('[data-count="downloads"]').forEach((element) => { element.textContent = activeDownloads ? fmtNum(activeDownloads) : ""; });

    const demoBanner = $("#demoBanner");
    if (demoBanner) demoBanner.hidden = !state.demo;
    updateInstallButton();
    syncDownloadDock();
  }

  function setView(view, options) {
    const opts = options || {};
    const target = normalizeView(view);
    const order = ["dashboard", "classics", "downloads", "settings"];
    const from = order.indexOf(state.view);
    const to = order.indexOf(target);
    state.navDirection = to >= from ? "forward" : "back";
    state.view = target;
    state.visible = 60;
    closeDrawer();
    const modalRoot = $("#modalRoot");
    if (modalRoot && modalRoot.children.length) closeModal();
    renderView();
    if (opts.syncSearch !== false) {
      const search = $("#globalSearch");
      if (search) search.value = state.filters.q;
    }
    if (opts.scroll !== false) window.scrollTo({ top: 0, behavior: "auto" });
    closeSidebar();
    const focus = opts.focus || state.settingsFocus;
    state.settingsFocus = "";
    if (focus && state.view === "settings") {
      window.requestAnimationFrame(() => {
        const target = document.getElementById("settings" + focus.charAt(0).toUpperCase() + focus.slice(1));
        if (!target) return;
        target.scrollIntoView({ behavior: "smooth", block: "start" });
        target.classList.add("section-flash");
        window.setTimeout(() => target.classList.remove("section-flash"), 1200);
      });
    }
    if (opts.focusSearch) {
      window.requestAnimationFrame(() => {
        const search = $("#globalSearch");
        if (search) {
          search.focus();
          search.setSelectionRange(search.value.length, search.value.length);
        }
      });
    }
  }

  function navigate(view, options) {
    const target = normalizeView(view);
    if (options && options.focus) state.settingsFocus = options.focus;
    if (state.view === target) {
      setView(target, options);
      return;
    }
    location.hash = "#/" + target;
  }

  function renderView() {
    if (!state.ready) return;
    renderShell();
    const main = $("#main");
    if (!main) return;
    let html = "";
    switch (state.view) {
      case "extras":
      case "sources":
        html = renderSettings();
        break;
      case "classics":
        html = renderClassics();
        break;
      case "downloads":
        html = renderDownloads();
        break;
      case "game":
        html = renderGame();
        break;
      case "settings":
        html = renderSettings();
        break;
      case "dashboard":
      default:
        html = renderDashboard();
        break;
    }
    main.innerHTML = html;
    if (state.view === "game") scheduleGameMothdexLinks();
    // Keep routed-view classes for styling/state, but do not force synchronous
    // layout (`offsetWidth`) or replay animation on every render. M3 feedback
    // is reserved for state changes; routed re-renders should stay calm/fast.
    main.classList.remove("view-enter", "view-forward", "view-back");
    main.classList.add("view-enter", state.navDirection === "back" ? "view-back" : "view-forward");
    updateScanBar();
    if (state.view === "settings") updateStorageUI();
    const sort = $("#sortSelect");
    if (sort) sort.value = state.sort;
    hydrateCovers(main);
    if (state.view === "classics") {
      bindClassicsEvents(main);
      ensureClassics();
    }
    if (state.view === "downloads") ensureClassics();
  }

  function countMap(items, keyFn) {
    const map = new Map();
    items.forEach((item) => {
      const keys = [].concat(keyFn(item)).filter(Boolean);
      keys.forEach((key) => map.set(key, (map.get(key) || 0) + 1));
    });
    return map;
  }

  function sumSize(items) {
    return items.reduce((sum, item) => sum + (Number(item.size) || 0), 0);
  }

  function renderDashboard() {
    return [
      renderHero(),
      !state.items.length ? renderOnboarding() : "",
      renderRootsPanel(),
      renderLegalStrip()
    ].join("");
  }

  function renderHero() {
    const art = ART && ART.heroScene ? ART.heroScene() : "";
    const ticker = [
      [t("hero.ticker1"), t("hero.ticker1v")],
      [t("hero.ticker2"), t("hero.ticker2v")],
      [t("hero.ticker3"), t("hero.ticker3v")],
      [t("hero.ticker4"), t("hero.ticker4v")]
    ].map(([label, value]) => `<span><i></i>${esc(label)} <b>${esc(value)}</b></span>`).join("");
    return `
      <section class="hero">
        <div class="hero-copy">
          <span class="kicker"><span class="dot"></span>${esc(t("hero.eyebrow"))}</span>
          <h1>${esc(t("hero.title"))}</h1>
          <p>${esc(t("hero.subtitle"))}</p>
          <div class="hero-actions">
            <button class="btn btn-primary btn-lg" type="button" data-action="add-root">
              ${icon("i-folder-plus")} ${esc(t("hero.scan"))}
            </button>
            <button class="btn btn-lg" type="button" data-action="import-files">
              ${icon("i-upload")} ${esc(t("hero.import"))}
            </button>
          </div>
          <div class="hero-meta">
            <span>${icon("i-monitor")}${esc(t("hero.meta1"))}</span>
            <span>${icon("i-shield")}${esc(t("hero.meta2"))}</span>
          </div>
        </div>
        <div class="hero-art" aria-hidden="true">${art}</div>
        <div class="hero-ticker" aria-hidden="true"><div class="hero-ticker-track">${ticker}${ticker}</div></div>
      </section>`;
  }

  function libraryFolderHint() {
    return `<div class="structure-box">
      <div class="structure-tree">
        <div><b>roms/</b></div>
        <div>├─ nes/</div>
        <div>├─ snes/</div>
        <div>├─ psx/</div>
        <div>├─ switch/</div>
        <div>│  ├─ updates/</div>
        <div>│  └─ dlc/</div>
        <div>└─ arcade/</div>
      </div>
      <div class="structure-copy">
        <strong>${esc(t("empty.structure"))}</strong>
        <p>${esc(t("empty.structureHint"))}</p>
      </div>
    </div>`;
  }

  function renderOnboarding() {
    return `
      <section class="empty-state">
        ${ART && ART.emptyLibrary ? ART.emptyLibrary() : '<div class="empty-cartridge" aria-hidden="true"></div>'}
        <h3>${esc(t("empty.title"))}</h3>
        <p>${esc(t("empty.subtitle"))}</p>
        <div class="hero-actions">
          <button class="btn btn-primary" type="button" data-action="add-root">${icon("i-folder-plus")} ${esc(t("empty.step1"))}</button>
          <button class="btn" type="button" data-action="import-files">${icon("i-upload")} ${esc(t("hero.import"))}</button>
        </div>
      </section>`;
  }

  function renderRootsPanel() {
    const roots = state.roots;
    const body = roots.length
      ? `<div class="root-list">${roots.map(renderRootCard).join("")}</div>`
      : `<div class="empty-inline">
          <span>${esc(t("roots.empty"))}</span>
          <button class="btn btn-sm" type="button" data-action="add-root">${icon("i-plus")} ${esc(t("roots.add"))}</button>
        </div>`;
    return `
      <section class="panel">
        <div class="panel-head">
          <div>
            <div class="panel-title"><span class="section-num">01</span> ${icon("i-folder")} ${esc(t("roots.title"))}</div>
            <div class="panel-sub">${esc(t("roots.subtitle"))}</div>
          </div>
          <button class="btn btn-sm" type="button" data-action="add-root">${icon("i-plus")} ${esc(t("roots.add"))}</button>
        </div>
        ${body}
      </section>`;
  }

  function renderRootCard(root) {
    const rootItems = state.items.filter((item) => item.rootId === root.id);
    const count = rootItems.length;
    const size = sumSize(rootItems);
    const demo = root.demo || state.demo;
    const pseudo = root.pseudo && !demo;
    const permission = demo || pseudo ? "granted" : (root.permission || "prompt");
    const online = permission === "granted";
    const statusClass = demo ? "demo" : pseudo ? "imported" : online ? "" : "offline";
    const name = demo ? t("demo.title") : pseudo ? t("roots.imported") : root.name;
    const typeLabelText = demo ? t("roots.demo") : pseudo ? t("roots.imported") : t("roots.local");
    const scanText = root.lastScanAt ? fmtDate(root.lastScanAt) : t("roots.never");
    const actions = [];
    if (!demo && !pseudo) {
      actions.push(`<button class="icon-btn" type="button" data-action="view-root-folders" data-id="${esc(root.id)}" title="${esc(t("roots.viewFolders"))}">${icon("i-folder")}</button>`);
      actions.push(`<button class="icon-btn" type="button" data-action="scan-root" data-id="${esc(root.id)}" title="${esc(t("roots.rescan"))}">${icon("i-refresh")}</button>`);
      if (!online) {
        actions.push(`<button class="icon-btn" type="button" data-action="reconnect-root" data-id="${esc(root.id)}" title="${esc(t("roots.reconnect"))}">${icon("i-key")}</button>`);
      }
    }
    if (!demo) {
      actions.push(`<button class="icon-btn" type="button" data-action="remove-root" data-id="${esc(root.id)}" title="${esc(t("roots.remove"))}">${icon("i-trash")}</button>`);
    }
    return `
      <div class="root-card">
        <span class="root-icon">${icon(pseudo ? "i-upload" : "i-folder")}</span>
        <div class="root-info">
          <div class="root-name"><span class="status-dot ${statusClass}"></span>${esc(name)}</div>
          <div class="root-meta">
            <span>${esc(typeLabelText)}</span>
            <span>${icon("i-library")}${esc(t("roots.itemCount", { count: fmtNum(count) }))}</span>
            ${root.folderMode ? `<span>${icon("i-folder")}${esc(t("roots.folderCount", { count: fmtNum((root.folders || []).length) }))}</span>` : ""}
            <span>${icon("i-hard-drive")}${esc(fmtBytes(size))}</span>
            <span>${icon("i-clock")}${esc(scanText)}</span>
          </div>
          ${!online ? `<div class="root-meta"><span class="danger">${esc(t("roots.permission"))}</span><span>${esc(t("roots.permissionHint"))}</span></div>` : ""}
        </div>
        <div class="root-actions">${actions.join("")}</div>
      </div>`;
  }

  function renderQuickPanel(counts) {
    const cards = [
      { key: "hacks", label: t("quick.hacks"), count: counts.hacks, icon: "i-sparkles", tone: "var(--rose)" },
      { key: "updates", label: t("quick.updates"), count: counts.updates, icon: "i-layers", tone: "var(--blue)" },
      { key: "archives", label: t("quick.archives"), count: counts.archives, icon: "i-archive", tone: "var(--amber)" },
      { key: "favorites", label: t("quick.favorites"), count: counts.favorites, icon: "i-heart", tone: "var(--accent)" }
    ];
    return `
      <section class="panel">
        <div class="panel-head">
          <div>
            <div class="panel-title"><span class="section-num">02</span> ${icon("i-sparkles")} ${esc(t("quick.title"))}</div>
            <div class="panel-sub">${esc(t("library.subtitle"))}</div>
          </div>
        </div>
        <div class="quick-grid">
          ${cards.map((card) => `
            <button class="quick-card" type="button" data-action="quick-filter" data-quick="${card.key}" style="--tone:${card.tone}">
              <span class="quick-icon">${icon(card.icon)}</span>
              <span class="quick-copy"><strong>${esc(card.label)}</strong><small>${fmtNum(card.count)}</small></span>
            </button>`).join("")}
        </div>
        <div class="legal-strip" style="margin-top:12px">
          ${icon("i-shield")}
          <span><strong>${esc(t("legal.short"))}</strong> — ${esc(t("legal.long"))}</span>
        </div>
      </section>`;
  }

  function renderSystemsPanel(knownSystems, items) {
    const map = countMap(items, (item) => item.system || "unknown");
    const sizeMap = new Map();
    items.forEach((item) => {
      const id = item.system || "unknown";
      sizeMap.set(id, (sizeMap.get(id) || 0) + (Number(item.size) || 0));
    });
    const entries = Array.from(map.entries())
      .filter(([id, count]) => id && count > 0)
      .sort((a, b) => b[1] - a[1]);
    const visible = entries.slice(0, 10);
    return `
      <section class="panel" style="margin-top:16px">
        <div class="panel-head">
          <div>
            <div class="panel-title"><span class="section-num">03</span> ${icon("i-library")} ${esc(t("systems.title"))}</div>
            <div class="panel-sub">${esc(t("systems.subtitle"))}</div>
          </div>
          <button class="btn btn-sm" type="button" data-action="show-all-systems">${esc(t("systems.viewAll"))}</button>
        </div>
        ${visible.length ? `<div class="system-grid">${visible.map(([id, count]) => renderSystemTile(id, count, sizeMap.get(id) || 0)).join("")}</div>` : `<div class="empty-inline">${esc(t("systems.empty"))}</div>`}
      </section>`;
  }

  function renderSystemTile(id, count, size) {
    const color = systemColor(id);
    return `
      <button class="system-tile" type="button" data-action="filter-system" data-system="${esc(id)}" style="--sys:${color}">
        <div class="system-top">
          <span class="system-icon">${icon(systemIcon(id))}</span>
          <span class="system-count">${fmtNum(count)}</span>
        </div>
        <span class="system-name">${esc(systemName(id))}</span>
        <span class="system-size">${esc(fmtBytes(size))}</span>
      </button>`;
  }

  function renderRecentPanel(items) {
    const recent = items.slice().sort((a, b) => (b.addedAt || 0) - (a.addedAt || 0)).slice(0, 6);
    return `
      <section class="panel">
        <div class="panel-head">
          <div>
            <div class="panel-title"><span class="section-num">04</span> ${icon("i-clock")} ${esc(t("recent.title"))}</div>
            <div class="panel-sub">${esc(t("library.subtitle"))}</div>
          </div>
        </div>
        ${recent.length ? `<div class="recent-list">${recent.map(renderRecentRow).join("")}</div>` : `<div class="empty-inline">${esc(t("recent.empty"))}</div>`}
      </section>`;
  }

  function renderRecentRow(item) {
    const palette = paletteFor(item.title + item.id);
    return `
      <button class="recent-row" type="button" data-action="open-item" data-id="${esc(item.id)}">
        <span class="mini-cover" style="--c1:${palette[0]};--c2:${palette[1]}">
          ${icon(systemIcon(item.system))}
          <span>${esc(systemShort(item.system))}</span>
        </span>
        <span class="recent-main">
          <span class="recent-title">${esc(item.title)}</span>
          <span class="recent-meta"><span>${esc(regionLabel(item.region))}</span><span>•</span><span>${esc(typeLabel(item.type))}</span></span>
        </span>
        <span class="recent-size">${esc(fmtBytes(item.size))}</span>
      </button>`;
  }

  function renderRegionsPanel(items) {
    const counts = new Map();
    items.forEach((item) => {
      const region = item.region || "Unknown";
      counts.set(region, (counts.get(region) || 0) + 1);
    });
    const entries = Array.from(counts.entries()).sort((a, b) => b[1] - a[1]);
    const total = entries.reduce((sum, entry) => sum + entry[1], 0);
    const shown = entries.slice(0, 6);
    const other = entries.slice(6).reduce((sum, entry) => sum + entry[1], 0);
    if (other) shown.push(["Other", other]);
    return `
      <section class="panel">
        <div class="panel-head">
          <div>
            <div class="panel-title"><span class="section-num">05</span> ${icon("i-globe")} ${esc(t("regions.title"))}</div>
            <div class="panel-sub">${esc(t("library.subtitle"))}</div>
          </div>
        </div>
        ${total ? `
          <div class="region-bar">
            ${shown.map(([region, count]) => `<span class="region-seg" style="width:${(count / total) * 100}%;background:${region === "Other" ? "var(--muted-2)" : (REGION_COLORS[region] || "var(--muted)")}" title="${esc(region)} ${fmtNum(count)}"></span>`).join("")}
          </div>
          <div class="region-legend">
            ${shown.map(([region, count]) => `
              <div class="region-row">
                <span class="region-dot" style="background:${region === "Other" ? "var(--muted-2)" : (REGION_COLORS[region] || "var(--muted)")}"></span>
                <span class="region-name">${esc(region === "Other" ? t("regions.other") : regionLabel(region))}</span>
                <span class="region-value">${fmtNum(count)}</span>
              </div>`).join("")}
          </div>` : `<div class="empty-inline">${esc(t("regions.empty"))}</div>`}
      </section>`;
  }

  function renderLegalStrip() {
    return `
      <div class="legal-strip">
        ${icon("i-shield")}
        <span><strong>${esc(t("legal.short"))}</strong> — ${esc(t("legal.long"))} <a href="#/settings" data-focus="sources">${esc(t("nav.sources"))}</a></span>
      </div>`;
  }

  /* ------------------------------------------------------------------------
     Library
     ------------------------------------------------------------------------ */

  function matchesFilters(item, filters) {
    if (!filters.includeArchives && item.isArchive) return false;
    if (!filters.includeBios && item.type === "bios") return false;
    if (filters.favorites && !item.favorite) return false;
    if (filters.systems.size && !filters.systems.has(item.system)) return false;
    if (filters.regions.size && !item.regions.some((region) => filters.regions.has(region))) return false;
    if (filters.types.size && !filters.types.has(item.type)) return false;
    if (filters.tags.size && !item.tags.some((tag) => filters.tags.has(tag))) return false;
    if (filters.minSize && (Number(item.size) || 0) < filters.minSize * MB) return false;
    if (filters.maxSize && (Number(item.size) || 0) > filters.maxSize * MB) return false;
    if (filters.q) {
      const terms = filters.q.toLowerCase().split(/\s+/).filter(Boolean);
      if (!terms.every((term) => item.searchText.includes(term))) return false;
    }
    return true;
  }

  function sortItems(items) {
    const collator = new Intl.Collator(state.settings.locale, { sensitivity: "base", numeric: true });
    const preferred = state.settings.preferredRegion;
    const list = items.slice();
    const byName = (a, b) => collator.compare(a.titleSort || a.title, b.titleSort || b.title);
    switch (state.sort) {
      case "oldest":
        list.sort((a, b) => (a.addedAt || 0) - (b.addedAt || 0));
        break;
      case "name":
        list.sort(byName);
        break;
      case "size":
        list.sort((a, b) => (Number(b.size) || 0) - (Number(a.size) || 0) || byName(a, b));
        break;
      case "system":
        list.sort((a, b) => collator.compare(systemName(a.system), systemName(b.system)) || byName(a, b));
        break;
      case "region":
        list.sort((a, b) => {
          const rankA = a.region === preferred ? 0 : 1;
          const rankB = b.region === preferred ? 0 : 1;
          return rankA - rankB || collator.compare(regionLabel(a.region), regionLabel(b.region)) || byName(a, b);
        });
        break;
      case "added":
      default:
        list.sort((a, b) => (b.addedAt || 0) - (a.addedAt || 0) || byName(a, b));
        break;
    }
    return list;
  }

  function filteredItems() {
    return sortItems(state.items.filter((item) => matchesFilters(item, state.filters)));
  }

  function renderLibrary(embedded) {
    const filtered = filteredItems();
    const shown = filtered.slice(0, state.visible);
    const layout = state.settings.layout === "list" ? "list" : "grid";
    const chips = renderFilterChips();
    const body = !state.items.length
      ? renderOnboarding()
      : !filtered.length
        ? `<div class="empty-state">
            <div class="empty-cartridge" aria-hidden="true"></div>
            <h3>${esc(t("library.noResults"))}</h3>
            <p>${esc(t("library.noResultsHint"))}</p>
            <div class="hero-actions">
              <button class="btn btn-primary" type="button" data-action="clear-filters">${icon("i-refresh")} ${esc(t("common.clearAll"))}</button>
            </div>
          </div>`
        : layout === "list"
          ? renderRomList(shown)
          : `<div class="rom-grid">${shown.map(renderRomCard).join("")}</div>`;

    return `
      ${embedded ? "" : `
      <div class="page-head">
        <div>
          <span class="kicker"><span class="dot"></span>${esc(t("app.short"))}</span>
          <h1>${esc(t("library.title"))}</h1>
          <p>${esc(t("library.subtitle"))}</p>
        </div>
        <div class="hero-actions" style="margin-top:0">
          <button class="btn" type="button" data-action="import-files">${icon("i-upload")} ${esc(t("hero.import"))}</button>
          <button class="btn btn-primary" type="button" data-action="add-root">${icon("i-folder-plus")} ${esc(t("roots.add"))}</button>
        </div>
      </div>`}
      <div class="library-layout">
        <aside class="filter-panel" id="filterPanel">
          ${renderFilterPanel()}
        </aside>
        <section>
          <div class="results-toolbar">
            <div class="results-toolbar-left">
              <span class="results-count"><strong>${fmtNum(filtered.length)}</strong> ${esc(t("library.result"))}</span>
              <button class="btn btn-sm mobile-only" type="button" data-action="open-filters">${icon("i-filter")} ${esc(t("library.filterButton"))}</button>
            </div>
            <div class="results-toolbar-right">
              <label class="sr-only" for="sortSelect">${esc(t("library.sort"))}</label>
              <select class="select" id="sortSelect" data-action="sort">
                ${["added", "name", "size", "system", "region", "oldest"].map((key) => `<option value="${key}" ${state.sort === key ? "selected" : ""}>${esc(t("sort." + key))}</option>`).join("")}
              </select>
              <div class="segmented" role="group" aria-label="${esc(t("library.grid"))}">
                <button type="button" class="${layout === "grid" ? "active" : ""}" data-action="set-layout" data-layout="grid" title="${esc(t("library.grid"))}">${icon("i-grid")}</button>
                <button type="button" class="${layout === "list" ? "active" : ""}" data-action="set-layout" data-layout="list" title="${esc(t("library.list"))}">${icon("i-list")}</button>
              </div>
            </div>
          </div>
          ${chips ? `<div class="active-filters">${chips}</div>` : ""}
          ${body}
          ${filtered.length > shown.length ? `<div class="load-more"><button class="btn" type="button" data-action="load-more">${icon("i-arrow-down")} ${esc(t("library.loadMore"))}</button></div>` : ""}
        </section>
      </div>`;
  }

  function renderFilterPanel() {
    const systemCounts = countMap(state.items, (item) => item.system || "unknown");
    const regionCounts = countMap(state.items, (item) => item.regions && item.regions.length ? item.regions : [item.region || "Unknown"]);
    const typeCounts = countMap(state.items, (item) => item.type || "game");
    const tagCounts = countMap(state.items, (item) => item.tags || []);
    const systems = Array.from(systemCounts.entries())
      .filter(([id]) => id && id !== "unknown")
      .sort((a, b) => b[1] - a[1] || systemName(a[0]).localeCompare(systemName(b[0])));
    const regions = Array.from(regionCounts.entries()).sort((a, b) => b[1] - a[1]);
    const types = Array.from(typeCounts.entries()).sort((a, b) => b[1] - a[1]);
    const tags = Array.from(tagCounts.entries()).sort((a, b) => b[1] - a[1]).slice(0, 12);

    const check = (filter, value, checked, label, count) => `
      <label class="filter-check">
        <input type="checkbox" data-filter="${filter}" data-value="${esc(value)}" ${checked ? "checked" : ""}>
        <span>${esc(label)}</span>
        <b>${fmtNum(count)}</b>
      </label>`;

    return `
      <div class="filter-panel-head">
        <strong>${esc(t("common.filters"))}</strong>
        <button class="text-btn" type="button" data-action="clear-filters">${esc(t("common.clearAll"))}</button>
      </div>
      <div class="filter-group">
        <h4>${esc(t("tag.favorite"))}</h4>
        ${check("favorites", "1", state.filters.favorites, t("library.favoritesOnly"), state.items.filter((item) => item.favorite).length)}
      </div>
      <div class="filter-group">
        <h4>${esc(t("common.system"))}</h4>
        <div class="filter-list">
          ${systems.length ? systems.map(([id, count]) => check("systems", id, state.filters.systems.has(id), systemName(id), count)).join("") : `<span class="muted" style="font-size:10px">${esc(t("systems.empty"))}</span>`}
        </div>
      </div>
      <div class="filter-group">
        <h4>${esc(t("common.region"))}</h4>
        <div class="filter-list">
          ${regions.map(([region, count]) => check("regions", region, state.filters.regions.has(region), regionLabel(region), count)).join("")}
        </div>
      </div>
      <div class="filter-group">
        <h4>${esc(t("common.type"))}</h4>
        <div class="filter-list">
          ${types.map(([type, count]) => check("types", type, state.filters.types.has(type), typeLabel(type), count)).join("")}
        </div>
      </div>
      ${tags.length ? `<div class="filter-group">
        <h4>${esc(t("detail.tags"))}</h4>
        <div class="filter-list">
          ${tags.map(([tag, count]) => check("tags", tag, state.filters.tags.has(tag), tagLabel(tag), count)).join("")}
        </div>
      </div>` : ""}
      <div class="filter-group">
        <h4>${esc(t("common.size"))}</h4>
        <div class="filter-size">
          <input class="input" type="number" min="0" inputmode="decimal" id="filterMinSize" value="${state.filters.minSize || ""}" placeholder="${esc(t("library.sizeMin"))}">
          <input class="input" type="number" min="0" inputmode="decimal" id="filterMaxSize" value="${state.filters.maxSize || ""}" placeholder="${esc(t("library.sizeMax"))}">
        </div>
        <div class="filter-actions">
          <button class="btn btn-sm" type="button" data-action="apply-size">${esc(t("library.applySize"))}</button>
        </div>
      </div>
      <div class="filter-group">
        <h4>${esc(t("common.more"))}</h4>
        <label class="filter-check"><input type="checkbox" data-filter="includeArchives" ${state.filters.includeArchives ? "checked" : ""}><span>${esc(t("library.includeArchives"))}</span></label>
        <label class="filter-check"><input type="checkbox" data-filter="includeBios" ${state.filters.includeBios ? "checked" : ""}><span>${esc(t("library.includeBios"))}</span></label>
      </div>`;
  }

  function renderFilterChips() {
    const chips = [];
    const add = (filter, value, label) => {
      chips.push(`<span class="filter-chip">${esc(label)}<button type="button" data-action="remove-filter" data-filter="${filter}" data-value="${esc(value)}" aria-label="${esc(t("common.remove"))}">${icon("i-x")}</button></span>`);
    };
    state.filters.systems.forEach((id) => add("systems", id, systemName(id)));
    state.filters.regions.forEach((region) => add("regions", region, regionLabel(region)));
    state.filters.types.forEach((type) => add("types", type, typeLabel(type)));
    state.filters.tags.forEach((tag) => add("tags", tag, tagLabel(tag)));
    if (state.filters.favorites) add("favorites", "1", t("library.favoritesOnly"));
    if (state.filters.minSize) add("minSize", String(state.filters.minSize), "≥ " + fmtNumEn(state.filters.minSize) + " MB");
    if (state.filters.maxSize) add("maxSize", String(state.filters.maxSize), "≤ " + fmtNumEn(state.filters.maxSize) + " MB");
    return chips.join("");
  }

  function renderRomCard(item) {
    const palette = paletteFor(item.title + item.id);
    const meta = coverMetaFor(item);
    const tags = item.tags.slice(0, 3);
    return `
      <article class="rom-card" data-action="open-item" data-id="${esc(item.id)}" tabindex="0" role="button" aria-label="${esc(item.title)}">
        <div class="cover" style="--c1:${palette[0]};--c2:${palette[1]}">
          <div class="cover-bg" aria-hidden="true"></div>
          ${coverImgMarkup(meta)}
          <div class="cover-top">
            <span class="cover-badge">${icon(systemIcon(item.system))}${esc(systemShort(item.system))}</span>
            <button class="fav-btn ${item.favorite ? "active" : ""}" type="button" data-action="toggle-favorite" data-id="${esc(item.id)}" aria-label="${esc(item.favorite ? t("detail.unfavorite") : t("detail.favorite"))}">
              ${icon(item.favorite ? "i-heart-fill" : "i-heart")}
            </button>
          </div>
          <span class="cover-initials">${esc(initials(item.title))}</span>
          <span class="cover-watermark" aria-hidden="true">${icon(systemIcon(item.system))}</span>
        </div>
        <div class="rom-body">
          <div class="rom-title">${esc(item.title)}</div>
          <div class="rom-meta">
            <span>${esc(regionLabel(item.region))}</span>
            <span class="dot-sep"></span>
            <span>${esc(typeLabel(item.type))}</span>
            <span class="rom-size">${esc(fmtBytes(item.size))}</span>
          </div>
          <div class="tag-row">
            ${tags.map((tag) => `<span class="tag ${tag}">${esc(tagLabel(tag))}</span>`).join("")}
          </div>
        </div>
      </article>`;
  }

  function renderRomList(items) {
    return `
      <div class="rom-list">
        <div class="rom-list-head">
          <span>${esc(t("common.name"))}</span>
          <span>${esc(t("common.system"))}</span>
          <span>${esc(t("common.region"))}</span>
          <span>${esc(t("common.type"))}</span>
          <span>${esc(t("common.size"))}</span>
          <span></span>
        </div>
        ${items.map((item) => {
          const palette = paletteFor(item.title + item.id);
          return `
            <div class="rom-row" data-action="open-item" data-id="${esc(item.id)}" tabindex="0" role="button">
              <div class="rom-row-main">
                <span class="mini-cover" style="--c1:${palette[0]};--c2:${palette[1]}">${icon(systemIcon(item.system))}<span>${esc(systemShort(item.system))}</span></span>
                <div style="min-width:0">
                  <div class="rom-row-title">${esc(item.title)}</div>
                  <div class="rom-row-sub">${esc(item.filename)}</div>
                </div>
              </div>
              <span class="rom-row-cell">${esc(systemName(item.system))}</span>
              <span class="rom-row-cell">${esc(regionLabel(item.region))}</span>
              <span class="rom-row-cell">${esc(typeLabel(item.type))}</span>
              <span class="rom-row-cell">${esc(fmtBytes(item.size))}</span>
              <span class="rom-row-actions">
                <button class="icon-btn sm" type="button" data-action="toggle-favorite" data-id="${esc(item.id)}" title="${esc(item.favorite ? t("detail.unfavorite") : t("detail.favorite"))}">${icon(item.favorite ? "i-heart-fill" : "i-heart")}</button>
              </span>
            </div>`;
        }).join("")}
      </div>`;
  }

  /* ------------------------------------------------------------------------
     Extras (updates + DLC)
     ------------------------------------------------------------------------ */

  function buildExtrasGroups() {
    const extras = state.items.filter((item) => item.type === "update" || item.type === "dlc");
    const groups = new Map();
    extras.forEach((item) => {
      const key = baseKey(item);
      if (!groups.has(key)) {
        groups.set(key, { key, title: item.baseTitle || item.title, titleId: item.titleId || "", system: item.system, items: [], base: null });
      }
      const group = groups.get(key);
      group.items.push(item);
      if (!group.titleId && item.titleId) group.titleId = item.titleId;
      if (!group.system || group.system === "unknown") group.system = item.system;
    });
    groups.forEach((group) => {
      group.base = state.items.find((item) =>
        item.type !== "update" && item.type !== "dlc" &&
        (item.titleId && group.titleId ? item.titleId === group.titleId : baseKey(item) === group.key)
      ) || null;
      group.items.sort((a, b) => {
        if (a.type !== b.type) return a.type === "update" ? -1 : 1;
        return (a.title || "").localeCompare(b.title || "");
      });
    });
    return Array.from(groups.values()).sort((a, b) => (a.title || "").localeCompare(b.title || ""));
  }

  function renderExtras() {
    const all = buildExtrasGroups();
    const groups = state.extrasSystem === "all" ? all : all.filter((group) => group.system === state.extrasSystem);
    const updates = state.items.filter((item) => item.type === "update").length;
    const dlc = state.items.filter((item) => item.type === "dlc").length;
    const systems = unique(state.items.filter((item) => item.type === "update" || item.type === "dlc").map((item) => item.system));
    const cards = [
      { tone: "var(--blue)", icon: "i-layers", value: updates, label: t("extras.updates") },
      { tone: "var(--amber)", icon: "i-archive", value: dlc, label: t("extras.dlc") },
      { tone: "var(--accent)", icon: "i-library", value: all.length, label: t("extras.groups") }
    ];
    return `
      <div class="page-head">
        <div>
          <span class="kicker"><span class="dot"></span>${esc(t("nav.extras"))}</span>
          <h1>${esc(t("extras.title"))}</h1>
          <p>${esc(t("extras.subtitle"))}</p>
        </div>
        <div class="hero-actions" style="margin-top:0">
          <select class="select" data-action="extras-system" style="width:auto;min-width:170px">
            <option value="all">${esc(t("extras.filterSystem"))}</option>
            ${systems.map((id) => `<option value="${esc(id)}" ${state.extrasSystem === id ? "selected" : ""}>${esc(systemName(id))}</option>`).join("")}
          </select>
          <button class="btn" type="button" data-action="add-root">${icon("i-folder-plus")} ${esc(t("common.rescan"))}</button>
        </div>
      </div>
      <div class="extras-summary">
        ${cards.map((card) => `
          <div class="stat-card" style="--tone:${card.tone}">
            <span class="stat-icon">${icon(card.icon)}</span>
            <div class="stat-body">
              <div class="stat-value">${fmtNum(card.value)}</div>
              <div class="stat-label">${esc(card.label)}</div>
            </div>
          </div>`).join("")}
      </div>
      ${groups.length ? groups.map(renderExtrasGroup).join("") : `<div class="empty-state">
        <div class="empty-cartridge" aria-hidden="true"></div>
        <h3>${esc(t("extras.empty"))}</h3>
        <p>${esc(t("extras.emptyHint"))}</p>
        <p class="muted" style="margin-top:8px;font-family:var(--font-mono);font-size:9.5px">${esc(t("extras.naming"))}</p>
      </div>`}`;
  }

  function renderExtrasGroup(group) {
    const updates = group.items.filter((item) => item.type === "update").length;
    const dlc = group.items.filter((item) => item.type === "dlc").length;
    return `
      <section class="extra-group">
        <div class="extra-group-head">
          <span class="mini-cover" style="--c1:${paletteFor(group.title + group.key)[0]};--c2:${paletteFor(group.title + group.key)[1]}">${icon(systemIcon(group.system))}<span>${esc(systemShort(group.system))}</span></span>
          <div class="extra-group-title">
            <strong>${esc(group.title)}</strong>
            <small>${esc(systemName(group.system))}${group.titleId ? " • " + esc(group.titleId) : ""}</small>
          </div>
          ${group.base ? `<button class="btn btn-sm btn-soft" type="button" data-action="open-item" data-id="${esc(group.base.id)}">${icon("i-play")} ${esc(t("extras.openBase"))}</button>` : `<span class="badge amber">${esc(t("extras.baseMissing"))}</span>`}
          <span class="badge blue">${esc(t("extras.updateCount", { count: fmtNum(updates) }))}</span>
          <span class="badge amber">${esc(t("extras.dlcCount", { count: fmtNum(dlc) }))}</span>
        </div>
        <div class="extra-items">
          ${group.items.map((item) => `
            <button class="extra-row" type="button" data-action="open-item" data-id="${esc(item.id)}">
              <span class="quick-icon" style="--tone:${item.type === "update" ? "var(--blue)" : "var(--amber)"};width:26px;height:26px">${icon(item.type === "update" ? "i-layers" : "i-archive")}</span>
              <span class="extra-row-main">
                <span class="extra-row-title">${esc(item.title)}</span>
                <span class="extra-row-meta">${esc(item.filename)}${item.version ? " • v" + esc(item.version) : ""}</span>
              </span>
              <span class="badge ${item.type === "update" ? "blue" : "amber"}">${esc(typeLabel(item.type))}</span>
              <span class="recent-size">${esc(fmtBytes(item.size))}</span>
            </button>`).join("")}
        </div>
      </section>`;
  }

  /* ------------------------------------------------------------------------
     Downloads
     ------------------------------------------------------------------------ */

  // Artwork for a download is resolved once from the bundled Classics catalog
  // and stored on the job, so it is still there after the app is closed.
  function normalizeDownloadTitle(value) {
    return String(value || "")
      .replace(/\.[a-z0-9]+$/i, "")
      .replace(/\((?:USA|Europe|Japan|World|US|EU|JP|Rev\s*\d+|NTSC|PAL)[^)]*\)/gi, " ")
      .replace(/\[[^\]]*\]/g, " ")
      .replace(/[^a-z0-9]+/gi, " ")
      .trim()
      .toLocaleLowerCase("en-US");
  }

  function downloadArtFor(job) {
    if (!job) return { cover: "", fanart: "", banner: "" };
    if (job.fanart) {
      const games = (state.classics && state.classics.games) || [];
      if (!games.length || job.banner || !window.CLASSICS_MEDIA) {
        return { cover: job.cover || "", fanart: job.fanart, banner: job.banner || "" };
      }
    }
    const games = (state.classics && state.classics.games) || [];
    if (!games.length) return { cover: "", fanart: "", banner: "" };
    const target = normalizeDownloadTitle(job.title || String(job.filename || "").replace(/\.[^.]+$/, ""));
    if (!target) return { cover: "", fanart: "", banner: "" };
    let best = null;
    let bestScore = 0;
    for (const game of games) {
      const candidate = normalizeDownloadTitle(game.title || game.normalizedTitle);
      if (!candidate) continue;
      let score = candidate === target ? 3 : (candidate.includes(target) || target.includes(candidate)) ? 2 : 0;
      if (!score) continue;
      if (job.system && Engine.LaunchBox && Engine.LaunchBox.normalizePlatform &&
          Engine.LaunchBox.normalizePlatform(game.platformName || game.platform) === job.system) score += 1;
      if (score > bestScore) {
        bestScore = score;
        best = game;
      }
    }
    if (!best || !Engine.LaunchBox) return { cover: "", fanart: "", banner: "" };
    const LB = Engine.LaunchBox;
    const detailBest = LB.withExtraMedia ? LB.withExtraMedia(best) : best;
    const cover = LB.coverUrl ? LB.coverUrl(detailBest) : "";
    const fanart = (LB.getFanartBackground ? LB.getFanartBackground(detailBest) : [])[0] || cover;
    const banner = (LB.getBanner ? LB.getBanner(detailBest) : [])[0] || fanart;
    job.cover = cover;
    job.fanart = fanart;
    job.banner = banner;
    job.gameId = best.id || "";
    if (!state.demo) window.DB.putDownload(job).catch(() => undefined);
    return { cover, fanart, banner };
  }

  function downloadArtMarkup(job, className, art) {
    const resolved = art || downloadArtFor(job);
    const palette = paletteFor(job.title || job.filename || job.url);
    return `<span class="${className}${resolved.cover ? " has-art" : ""}" style="--c1:${palette[0]};--c2:${palette[1]}">
      <span class="cover-fallback">${icon(systemIcon(job.system))}</span>
      ${resolved.cover ? `<img src="${esc(resolved.cover)}" alt="" loading="lazy" decoding="async">` : ""}
    </span>`;
  }

  function renderBuiltinCatalogs() {
    return `<section class="panel builtin-catalog-panel">
      <div class="panel-head">
        <div>
          <div class="panel-title"><span class="section-num">01</span> ${icon("i-globe")} ${esc(t("sources.builtinCatalogs"))}</div>
          <div class="panel-sub">${esc(t("sources.builtinCatalogsHint"))}</div>
        </div>
      </div>
      <div class="source-grid">${BUILTIN_CATALOGS.map((catalog) => {
        const added = state.catalogs.some((entry) => entry.url === catalog.url)
          || !!(state.downloadCatalog && state.downloadCatalog.listSources().some((entry) => entry.url === catalog.url));
        return `<div class="source-card">
          <div class="source-top"><strong>${esc(catalog.name)}</strong><span class="badge">${esc(t("common.catalog"))}</span></div>
          <a class="source-link" href="${esc(catalog.url)}" target="_blank" rel="noopener noreferrer" dir="ltr">${esc(catalog.url)}</a>
          <button class="btn btn-sm" type="button" data-action="add-builtin-catalog" data-name="${esc(catalog.name)}" data-url="${esc(catalog.url)}" ${added ? "disabled" : ""}>${icon("i-plus")} ${added ? "✓" : esc(t("sources.addCatalog"))}</button>
        </div>`;
      }).join("")}</div>
    </section>`;
  }

  function renderDownloads() {
    if (!window.CLASSICS_MEDIA && !classicsMediaPromise) {
      loadClassicsMedia().then(() => { if (state.view === "downloads") renderView(); });
    }
    const active = state.downloads.filter((job) => job.status === "downloading" || job.status === "queued");
    const history = state.downloads.filter((job) => job.status !== "downloading" && job.status !== "queued")
      .sort((a, b) => (b.finishedAt || b.addedAt || 0) - (a.finishedAt || a.addedAt || 0));
    const backdropJob = active.concat(history).find((job) => downloadArtFor(job).fanart);
    const backdropArt = backdropJob ? downloadArtFor(backdropJob) : null;
    const backdrop = backdropArt
      ? `<div class="downloads-backdrop" style="background-image:url('${esc(backdropArt.banner || backdropArt.fanart)}')"></div>`
      : "";
    return `
      <div class="downloads-page">
        ${backdrop}
        <div class="page-head">
          <div>
            <span class="kicker"><span class="dot"></span>${esc(t("nav.downloads"))}</span>
            <h1>${esc(t("downloads.title"))}</h1>
            <p>${esc(t("downloads.subtitle"))}</p>
          </div>
          <div class="hero-actions" style="margin-top:0">
            <button class="btn btn-primary" type="button" data-action="open-download">${icon("i-download")} ${esc(t("downloads.add"))}</button>
          </div>
        </div>
        ${!state.roots.some((root) => root.handle) ? `<div class="legal-strip" style="margin:0 0 16px">
          ${icon("i-info")}
          <span>${esc(t("downloads.noRoot"))} <button class="text-btn" type="button" data-action="add-root">${esc(t("downloads.chooseRoot"))}</button></span>
        </div>` : ""}
        ${renderBuiltinCatalogs()}
        ${active.length ? `<section class="detail-section">
          <h4>${esc(t("downloads.active"))}</h4>
          <div class="download-active">${active.map(renderDownloadCard).join("")}</div>
        </section>` : ""}
        ${history.length ? `<section class="detail-section">
          <div class="panel-head" style="margin-bottom:8px">
            <h4 style="margin:0">${esc(t("downloads.history"))}</h4>
            <button class="text-btn" type="button" data-action="clear-downloads">${esc(t("downloads.clearHistory"))}</button>
          </div>
          <div class="dl-done-list">${history.map(renderHistoryRow).join("")}</div>
        </section>` : !active.length ? `<div class="download-empty">
          ${ART && ART.emptyDownloads ? ART.emptyDownloads() : icon("i-download")}
          <strong>${esc(t("downloads.empty"))}</strong>
          <p>${esc(t("downloads.emptyHint"))}</p>
          <button class="btn btn-primary" type="button" data-action="open-download">${icon("i-plus")} ${esc(t("downloads.add"))}</button>
        </div>` : ""}
        <div class="legal-strip">${icon("i-shield")}<span>${esc(t("downloads.legal"))}</span></div>
      </div>`;
  }

  function parseByteSize(value) {
    if (typeof value === "number") return Number.isFinite(value) && value > 0 ? value : 0;
    const raw = String(value == null ? "" : value).trim();
    if (!raw) return 0;
    if (/^\d+(?:\.\d+)?$/.test(raw)) {
      const n = Number(raw);
      return Number.isFinite(n) && n > 0 ? n : 0;
    }
    const match = raw.match(/([\d.,]+)\s*(b|bytes?|kb|kib|mb|mib|gb|gib|tb|tib)\b/i);
    if (!match) return 0;
    const num = Number(match[1].replace(/,/g, ""));
    if (!Number.isFinite(num) || num <= 0) return 0;
    const unit = match[2].toLowerCase();
    const mult = unit.startsWith("t") ? 1024 ** 4
      : unit.startsWith("g") ? 1024 ** 3
        : unit.startsWith("m") ? 1024 ** 2
          : unit.startsWith("k") ? 1024
            : 1;
    return Math.round(num * mult);
  }

  function effectiveDownloadTotal(job) {
    if (!job) return 0;
    return Number(job.total) || Number(job.estimatedTotal) || 0;
  }

  function downloadPercent(job) {
    const exactTotal = Number(job && job.total) || 0;
    const total = effectiveDownloadTotal(job);
    const received = Number(job && job.received) || 0;
    if (job && (job.status === "done" || job.status === "completed")) return 100;
    if (total > 0) {
      const raw = (received / total) * 100;
      const cap = exactTotal > 0 ? 100 : 99;
      return Math.max(0, Math.min(cap, raw));
    }
    return 0;
  }

  function downloadPercentLabel(job) {
    if (job && (job.status === "done" || job.status === "completed")) return "100%";
    const total = effectiveDownloadTotal(job);
    const percent = downloadPercent(job);
    if (total > 0) return (percent >= 10 || percent === 0 ? Math.round(percent) : percent.toFixed(1)) + "%";
    if (job && (job.status === "downloading" || job.status === "queued")) {
      return Number(job.received) > 0 ? "…%" : "0%";
    }
    return "0%";
  }

  function renderDownloadCard(job) {
    const total = effectiveDownloadTotal(job);
    const received = Number(job.received) || 0;
    const percent = downloadPercent(job);
    const percentLabel = downloadPercentLabel(job);
    const indeterminate = !total && (job.status === "downloading" || job.status === "queued");
    const palette = paletteFor(job.title || job.filename || job.url);
    const speed = Number(job.speed) || 0;
    const eta = speed && total > received ? Math.max(0, Math.round((total - received) / speed)) : 0;
    const art = downloadArtFor(job);
    const heroArt = art.banner || art.fanart;
    const bars = Array.from({ length: 24 }, (_, i) => {
      const h = 20 + ((hashString(job.id + i) % 80));
      const on = total ? ((i + 1) / 24) * 100 <= percent : (indeterminate && i < 6);
      return `<span style="height:${h}%" class="${on ? "on" : ""}"></span>`;
    }).join("");
    return `
      <div class="dl-hero${heroArt ? " has-fanart" : ""}" data-download-id="${esc(job.id)}" style="--c1:${palette[0]};--c2:${palette[1]}${heroArt ? `;--fanart:url('${esc(heroArt)}')` : ""}">
        ${downloadArtMarkup(job, "dl-hero-poster", art)}
        <div class="dl-hero-main">
          <div class="dl-hero-title">${esc(job.title || job.filename || job.url)}</div>
          <div class="dl-hero-sub">${icon(systemIcon(job.system))} ${esc(systemName(job.system))} • <span class="dl-hero-status">${esc(t("downloads.status." + (job.status || "queued")))}</span></div>
          <div class="dl-hero-stats">
            <span class="dl-hero-bytes">${icon("i-download")} <bdi dir="ltr">${fmtBytes(received)}${total ? " / " + fmtBytes(total) : ""}</bdi></span>
            <span class="dl-hero-eta"${eta ? "" : " hidden"}>${icon("i-clock")} ${esc(fmtDuration(eta))}</span>
          </div>
          <div class="dl-hero-percent" dir="ltr">${esc(percentLabel)}</div>
          <div class="download-progress${indeterminate ? " is-indeterminate" : ""}" role="progressbar" aria-valuemin="0" aria-valuemax="100"${total ? ` aria-valuenow="${Math.round(percent)}"` : ""}><span style="width:${indeterminate ? "36%" : percent.toFixed(2) + "%"}"></span></div>
          <div class="dl-hero-actions">
            ${job.status === "downloading" || job.status === "queued" ? `<button class="btn btn-sm" type="button" data-action="cancel-download" data-id="${esc(job.id)}">${icon("i-x")} ${esc(t("downloads.cancel"))}</button>` : ""}
          </div>
        </div>
        <div class="dl-net-panel">
          <div class="dl-net-row"><span>${esc(t("downloads.network"))}</span><b class="dl-hero-speed">${speed ? esc(fmtSpeed(speed)) : "—"}</b></div>
          <div class="dl-net-row"><span>${esc(t("downloads.peak"))}</span><b class="dl-hero-peak">${esc(fmtSpeed(job.peak || speed))}</b></div>
          <div class="dl-bars">${bars}</div>
        </div>
        ${job.error ? `<div class="note warn dl-hero-error">${icon("i-alert")}<span>${esc(job.error)}</span></div>` : ""}
      </div>`;
  }

  function renderHistoryRow(job) {
    const art = downloadArtFor(job);
    const savedItem = job.savedPath ? state.items.find((entry) => entry.path === job.savedPath) : null;
    return `
      <div class="dl-done-row">
        ${downloadArtMarkup(job, "dl-done-cover", art)}
        <div class="dl-done-info">
          <div class="dl-done-title">${esc(job.title || job.filename || job.url)}</div>
          <div class="dl-done-meta">${esc(systemName(job.system))} • ${esc(fmtBytes(job.received || job.total || 0))} • <span class="${job.status === "done" || job.status === "browser" ? "accent" : job.status === "error" ? "danger" : ""}">${esc(t("downloads.status." + (job.status || "queued")))}</span>${job.viaBrowser ? ` <span class="badge accent">${icon("i-globe")} ${esc(t("downloads.status.browser"))}</span>` : ""}</div>
        </div>
        <span class="download-actions">
          ${savedItem ? `<button class="btn btn-sm btn-play" type="button" data-action="open-item" data-id="${esc(savedItem.id)}">${icon("i-play")} ${esc(t("downloads.play"))}</button>` : ""}
          ${job.url ? `<button class="icon-btn" type="button" data-action="open-download-url" data-id="${esc(job.id)}" title="${esc(t("downloads.openBrowser"))}" aria-label="${esc(t("downloads.openBrowser"))}">${icon("i-external")}</button>` : ""}
          ${job.status === "error" || job.status === "cancelled" || job.status === "interrupted" ? `<button class="icon-btn" type="button" data-action="retry-download" data-id="${esc(job.id)}" title="${esc(t("downloads.retry"))}">${icon("i-refresh")}</button>` : ""}
          <button class="icon-btn" type="button" data-action="remove-download" data-id="${esc(job.id)}" title="${esc(t("downloads.removeHistory"))}">${icon("i-trash")}</button>
        </span>
      </div>`;
  }

  async function saveDownloadJob(job) {
    if (state.demo) return;
    try {
      await window.DB.putDownload(job);
    } catch (_) {
      /* The queue still works for this session. */
    }
  }

  /* Sites that do not send CORS headers cannot be fetched by the app, but the
     browser itself can still download them. A hidden frame starts that download
     without navigating away, and the history row keeps an explicit "open in
     browser" action as a visible fallback. */
  function launchBrowserDownload(url) {
    try {
      const frame = document.createElement("iframe");
      frame.setAttribute("aria-hidden", "true");
      frame.tabIndex = -1;
      frame.style.cssText = "position:fixed;width:1px;height:1px;border:0;opacity:0;pointer-events:none";
      frame.src = url;
      document.body.appendChild(frame);
      window.setTimeout(() => frame.remove(), 120000);
      return true;
    } catch (_) {
      return false;
    }
  }

  function openUrlInBrowser(url) {
    try {
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.target = "_blank";
      anchor.rel = "noopener noreferrer";
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      return true;
    } catch (_) {
      return false;
    }
  }

  async function fallbackToBrowser(job) {
    const launched = launchBrowserDownload(job.url);
    job.mode = "browser";
    job.viaBrowser = true;
    job.status = launched ? "browser" : "error";
    job.error = launched ? "" : t("downloads.corsError");
    job.speed = 0;
    job.finishedAt = Date.now();
    await saveDownloadJob(job);
    refreshDownloadsView();
    if (launched) toast("info", t("toast.downloadBrowser"), t("downloads.browserHint"));
    else toast("error", t("toast.downloadError"), job.error);
    return launched;
  }

  async function startDownload(job) {
    if (!job || state.downloading.has(job.id)) return;

    // Explicit browser mode from the download dialog.
    if (job.viaBrowser) {
      job.mode = "browser";
      const launched = launchBrowserDownload(job.url);
      job.status = launched ? "browser" : "error";
      job.error = launched ? "" : t("downloads.corsError");
      job.finishedAt = Date.now();
      await saveDownloadJob(job);
      refreshDownloadsView();
      if (launched) toast("info", t("toast.downloadBrowser"), job.title || job.filename || job.url);
      else toast("error", t("toast.downloadError"), job.error);
      return;
    }

    const controller = new AbortController();
    state.abortControllers.set(job.id, controller);
    state.downloading.add(job.id);
    job.status = "downloading";
    job.received = 0;
    job.speed = 0;
    job.error = "";
    job.startedAt = Date.now();
    await saveDownloadJob(job);
    refreshDownloadsView();

    try {
      const response = await fetch(job.url, { signal: controller.signal, mode: "cors", credentials: "omit", redirect: "follow" });
      if (!response.ok) {
        if ([401, 403, 407, 451].includes(response.status)) {
          await fallbackToBrowser(job);
          return;
        }
        throw new Error(t("downloads.corsError") + " HTTP " + response.status);
      }
      const contentType = String(response.headers.get("content-type") || "").toLowerCase();
      if (contentType.includes("text/html")) {
        const error = new Error(t("downloads.pageError") + " " + t("downloads.pageHint"));
        error.code = "page";
        throw error;
      }
      const total = Number(response.headers.get("content-length")) || 0;
      if (total > 0) job.total = total;
      else if (!Number(job.estimatedTotal) && Number(job.total) > 0) job.estimatedTotal = Number(job.total);
      refreshDownloadsView();
      const reader = response.body ? response.body.getReader() : null;
      const chunks = [];
      let received = 0;
      let lastTick = Date.now();
      let lastBytes = 0;

      if (reader) {
        for (;;) {
          const result = await reader.read();
          if (result.done) break;
          chunks.push(result.value);
          received += result.value.length;
          job.received = received;
          const now = Date.now();
          if (now - lastTick >= 250) {
            job.speed = ((received - lastBytes) * 1000) / Math.max(1, now - lastTick);
            job.peak = Math.max(Number(job.peak) || 0, job.speed);
            lastTick = now;
            lastBytes = received;
            refreshDownloadsView();
          }
        }
      } else {
        const blob = await response.blob();
        chunks.push(new Uint8Array(await blob.arrayBuffer()));
        received = blob.size;
        job.received = received;
      }

      if (!job.total && received > 0) job.total = received;
      job.speed = 0;
      refreshDownloadsView();
      const blob = new Blob(chunks, { type: contentType || "application/octet-stream" });
      job.filename = safeFilename(job.filename || filenameFromResponse(response, job.url));
      const root = state.roots.find((candidate) => candidate.id === job.rootId && candidate.handle);
      let saved = false;

      if (root && root.handle) {
        try {
          if (root.permission !== "granted" && root.handle.requestPermission) {
            const permission = await root.handle.requestPermission({ mode: "readwrite" });
            if (permission !== "granted") throw new Error(t("scan.permission"));
          }
          const parts = [];
          if (!(root.scope === "system" && root.system === job.system)) {
            parts.push(window.Systems.folderFor(job.system || "unknown"));
          }
          const directory = await ensureDirectory(root.handle, parts);
          if (!job.overwrite) job.filename = await uniqueFilename(directory, job.filename);
          const fileHandle = await directory.getFileHandle(job.filename, { create: true });
          const writable = await fileHandle.createWritable();
          await writable.write(blob);
          await writable.close();
          job.savedPath = parts.concat(job.filename).join("/");
          job.mode = "handle";
          saved = true;
          const ext = window.Systems.extensionOf(job.filename);
          const item = buildItem({
            id: (root.id || "local") + "|" + job.savedPath,
            rootId: root.id,
            source: "download",
            filename: job.filename,
            path: job.savedPath,
            title: job.title || undefined,
            system: job.system,
            type: job.kind || undefined,
            size: blob.size,
            isArchive: window.Systems.isArchive(job.filename)
          });
          const existing = state.items.findIndex((entry) => entry.id === item.id);
          if (existing >= 0) state.items[existing] = Object.assign({}, state.items[existing], item, { addedAt: state.items[existing].addedAt, favorite: state.items[existing].favorite });
          else state.items.push(item);
          if (!state.demo) await window.DB.putItems([item]);
        } catch (saveError) {
          job.error = saveError.message || String(saveError);
        }
      }

      if (!saved) {
        const blobUrl = URL.createObjectURL(blob);
        const anchor = document.createElement("a");
        anchor.href = blobUrl;
        anchor.download = job.filename || "download";
        anchor.rel = "noopener";
        document.body.appendChild(anchor);
        anchor.click();
        anchor.remove();
        window.setTimeout(() => URL.revokeObjectURL(blobUrl), 60000);
        job.mode = "browser";
      }

      job.status = job.error ? "error" : "done";
      job.finishedAt = Date.now();
      await saveDownloadJob(job);
      if (job.status === "done") {
        toast("success", t("toast.downloadDone"), job.savedPath ? job.savedPath : job.filename);
        if (job.savedPath) {
          renderShell();
          if (state.view === "library" || state.view === "dashboard") renderView();
        }
      } else {
        toast("error", t("toast.downloadError"), job.error);
      }
    } catch (error) {
      if (error && error.name === "AbortError") {
        job.status = "cancelled";
        job.error = "";
      } else if (
        error instanceof TypeError ||
        /failed to fetch|networkerror|load failed|network request failed/i.test(String((error && error.message) || ""))
      ) {
        // CORS/network failure: hand the file to the browser download manager
        // instead of failing the job outright.
        await fallbackToBrowser(job);
        return;
      } else {
        job.status = "error";
        job.error = error && error.code === "page" ? error.message : ((error && error.message) || t("toast.downloadError"));
        if (!(error && error.code === "page")) {
          job.error += " — " + t("downloads.corsHint");
        }
        toast("error", t("toast.downloadError"), job.error);
      }
      job.finishedAt = Date.now();
      job.speed = 0;
      await saveDownloadJob(job);
    } finally {
      state.downloading.delete(job.id);
      state.abortControllers.delete(job.id);
      refreshDownloadsView();
    }
  }

  function activeDownloadJobs() {
    return state.downloads.filter((job) => job.status === "downloading" || job.status === "queued");
  }

  function updateDownloadBadges() {
    const active = activeDownloadJobs().length;
    $$('[data-count="downloads"]').forEach((element) => {
      element.textContent = active ? fmtNum(active) : "";
    });
  }

  /* The compact download card stays docked at the bottom-right of the content
     area on every view, mirroring desktop updaters: an icon, the game/update
     name, "Downloading 56%" and a slim progress track. It shows the busiest
     three jobs; the rest open in the Downloads view. */
  function downloadDockCard(job) {
    const total = effectiveDownloadTotal(job);
    const percent = downloadPercent(job);
    const indeterminate = !total;
    const kind = String(job.kind || "game").toLowerCase();
    const kindLabel = kind === "update" ? t("download.kindUpdate") : kind === "dlc" ? t("download.kindDlc") : "";
    const kindIcon = kind === "update" ? "i-upload" : kind === "dlc" ? "i-layers" : "i-download";
    const status = t("downloads.status." + (job.status || "queued"));
    return `
      <button class="dl-dock-card" type="button" data-action="open-downloads" data-dock-id="${esc(job.id)}">
        <span class="dl-dock-head">
          <span class="dl-dock-icon" aria-hidden="true">${icon(kindIcon)}</span>
          <span class="dl-dock-title">${esc(job.title || job.filename || job.url || "")}</span>
          ${kindLabel ? `<span class="dl-dock-kind">${esc(kindLabel)}</span>` : ""}
        </span>
        <span class="dl-dock-line">
          <span class="dl-dock-status">${esc(status)} <bdi class="dl-dock-percent" dir="ltr">${esc(downloadPercentLabel(job))}</bdi></span>
        </span>
        <span class="download-progress${indeterminate ? " is-indeterminate" : ""}" role="progressbar" aria-valuemin="0" aria-valuemax="100"${total ? ` aria-valuenow="${Math.round(percent)}"` : ""}><span style="width:${indeterminate ? "36%" : percent.toFixed(2) + "%"}"></span></span>
      </button>`;
  }

  function syncDownloadDock() {
    const dock = $("#downloadDock");
    if (!dock) return;
    dock.setAttribute("aria-label", t("downloads.active"));
    const jobs = activeDownloadJobs();
    if (!jobs.length) {
      if (!dock.hidden) dock.hidden = true;
      if (dock.innerHTML) dock.innerHTML = "";
      delete dock.dataset.ids;
      return;
    }
    const visible = jobs.slice(0, 3);
    const ids = visible.map((job) => job.id).join("|");
    const locale = (state.settings && state.settings.locale) || "";
    if (dock.hidden || dock.dataset.ids !== ids || dock.dataset.locale !== locale) {
      dock.innerHTML = visible.map(downloadDockCard).join("")
        + (jobs.length > visible.length
          ? `<button class="dl-dock-more" type="button" data-action="open-downloads">${icon("i-layers")}<span>${esc(t("downloads.active"))} · ${esc(fmtNum(jobs.length - visible.length))}</span></button>`
          : "");
      dock.dataset.ids = ids;
      dock.dataset.locale = locale;
      dock.hidden = false;
    }
    // Patch the live numbers in place; rebuilding every 250 ms made the dock
    // flash and dropped keyboard focus while the user tabbed through the app.
    const cards = dock.querySelectorAll(".dl-dock-card");
    visible.forEach((job, index) => {
      const card = cards[index];
      if (!card) return;
      const total = effectiveDownloadTotal(job);
      const percent = downloadPercent(job);
      const indeterminate = !total;
      const statusEl = card.querySelector(".dl-dock-status");
      const bar = card.querySelector(".download-progress");
      const fill = bar && bar.querySelector("span");
      if (statusEl) {
        statusEl.innerHTML = esc(t("downloads.status." + (job.status || "queued")))
          + ' <bdi class="dl-dock-percent" dir="ltr">' + esc(downloadPercentLabel(job)) + "</bdi>";
      }
      if (bar) {
        bar.classList.toggle("is-indeterminate", indeterminate);
        if (total) bar.setAttribute("aria-valuenow", String(Math.round(percent)));
        else bar.removeAttribute("aria-valuenow");
      }
      if (fill) fill.style.width = indeterminate ? "36%" : percent.toFixed(2) + "%";
    });
  }

  function refreshDownloadsView() {
    // Progress ticks used to rebuild the entire shell every 350ms, which made
    // the UI stutter during downloads. Update only the counters and the dock
    // here; the download cards below are patched in place.
    updateDownloadBadges();
    syncDownloadDock();
    if (state.view !== "downloads") return;
    const main = $("#main");
    if (!main) return;
    const cards = main.querySelectorAll("[data-download-id]");
    if (!cards.length || cards.length !== state.downloads.filter((j) => j.status === "downloading" || j.status === "queued").length) {
      main.innerHTML = renderDownloads();
      return;
    }
    let rerender = false;
    cards.forEach((card) => {
      const job = state.downloads.find((j) => j.id === card.dataset.downloadId);
      if (!job) { rerender = true; return; }
      if (job.status !== "downloading" && job.status !== "queued") { rerender = true; return; }
      const total = effectiveDownloadTotal(job);
      const received = Number(job.received) || 0;
      const percent = downloadPercent(job);
      const percentLabel = downloadPercentLabel(job);
      const indeterminate = !total;
      const speed = Number(job.speed) || 0;
      const eta = speed && total > received ? Math.max(0, Math.round((total - received) / speed)) : 0;
      const percentEl = card.querySelector(".dl-hero-percent");
      const bytesEl = card.querySelector(".dl-hero-bytes");
      const etaEl = card.querySelector(".dl-hero-eta");
      const speedEl = card.querySelector(".dl-hero-speed");
      const peakEl = card.querySelector(".dl-hero-peak");
      const statusEl = card.querySelector(".dl-hero-status");
      const bar = card.querySelector(".download-progress");
      const fill = card.querySelector(".download-progress > span");
      const barSpans = card.querySelectorAll(".dl-bars > span");
      if (percentEl) percentEl.textContent = percentLabel;
      if (bytesEl) bytesEl.innerHTML = icon("i-download") + ' <bdi dir="ltr">' + esc(fmtBytes(received)) + (total ? " / " + esc(fmtBytes(total)) : "") + "</bdi>";
      if (etaEl) {
        etaEl.hidden = !eta;
        if (eta) etaEl.innerHTML = icon("i-clock") + " " + esc(fmtDuration(eta));
      }
      if (speedEl) speedEl.textContent = speed ? fmtSpeed(speed) : "—";
      if (peakEl) peakEl.textContent = fmtSpeed(job.peak || speed);
      if (statusEl) statusEl.textContent = t("downloads.status." + (job.status || "queued"));
      if (bar) {
        bar.classList.toggle("is-indeterminate", indeterminate);
        if (total) bar.setAttribute("aria-valuenow", String(Math.round(percent)));
        else bar.removeAttribute("aria-valuenow");
      }
      if (fill) fill.style.width = indeterminate ? "36%" : percent.toFixed(2) + "%";
      if (barSpans.length) {
        barSpans.forEach((span, i) => {
          const on = total ? ((i + 1) / barSpans.length) * 100 <= percent : (indeterminate && i < 6);
          span.classList.toggle("on", on);
        });
      }
    });
    if (rerender) main.innerHTML = renderDownloads();
  }

  function safeFilename(name) {
    const base = String(name || "").split(/[\\/]/).pop().trim();
    const cleaned = base
      .replace(/[<>:"|?*\u0000-\u001f]/g, "_")
      .replace(/^\.+$/, "")
      .slice(0, 180);
    return cleaned || "download";
  }

  async function uniqueFilename(directory, filename) {
    const dot = filename.lastIndexOf(".");
    const base = dot > 0 ? filename.slice(0, dot) : filename;
    const ext = dot > 0 ? filename.slice(dot) : "";
    let candidate = filename;
    let counter = 2;
    for (;;) {
      try {
        await directory.getFileHandle(candidate);
      } catch (_) {
        return candidate;
      }
      candidate = base + " (" + counter + ")" + ext;
      counter += 1;
      if (counter > 999) return base + "-" + Date.now() + ext;
    }
  }

  function filenameFromResponse(response, url) {
    const disposition = response.headers.get("content-disposition") || "";
    const match = disposition.match(/filename\*?=(?:UTF-8'')?["']?([^"';]+)/i);
    if (match) {
      try {
        return safeFilename(decodeURIComponent(match[1].trim()));
      } catch (_) {
        return safeFilename(match[1].trim());
      }
    }
    try {
      const parsed = new URL(url, location.href);
      const name = decodeURIComponent(parsed.pathname.split("/").filter(Boolean).pop() || "");
      if (name) return safeFilename(name);
    } catch (_) {
      /* ignore */
    }
    return "download";
  }

  function openDownloadModal(prefill) {
    const options = state.roots.filter((root) => root.handle && !root.demo);
    const data = prefill || {};
    const initialSystem = data.system || (data.filename ? window.Systems.detectExtension(window.Systems.extensionOf(data.filename)) : null) || window.Systems.detectPath(String(data.url || "").split("/").slice(0, -1), null) || "nes";
    openModal({
      title: t("downloads.add"),
      subtitle: data.hint ? esc(data.hint) : t("downloads.urlHint"),
      size: "lg",
      body: `
        <form id="downloadForm" class="form-grid">
          <div class="field full">
            <label for="dlUrl">${esc(t("downloads.url"))} <span class="req">*</span></label>
            <input class="input" id="dlUrl" name="url" type="url" required placeholder="https://example.com/game.zip" value="${esc(data.url || "")}">
            <span class="field-hint">${esc(t("downloads.urlHint"))}</span>
          </div>
          <div class="field">
            <label for="dlTitle">${esc(t("downloads.titleField"))}</label>
            <input class="input" id="dlTitle" name="title" placeholder="${esc(t("downloads.titlePlaceholder"))}" value="${esc(data.title || "")}">
          </div>
          <div class="field">
            <label for="dlFilename">${esc(t("downloads.filename"))}</label>
            <input class="input" id="dlFilename" name="filename" placeholder="game.zip" value="${esc(data.filename || "")}">
            <span class="field-hint">${esc(t("downloads.filenameHint"))}</span>
          </div>
          <div class="field">
            <label for="dlSystem">${esc(t("downloads.system"))}</label>
            <select class="select" id="dlSystem" name="system">
              ${window.Systems.list.map((system) => `<option value="${esc(system.id)}" ${system.id === initialSystem ? "selected" : ""}>${esc(systemName(system.id))}</option>`).join("")}
            </select>
          </div>
          <div class="field">
            <label for="dlKind">${esc(t("downloads.kind"))}</label>
            <select class="select" id="dlKind" name="kind">
              ${["game", "update", "dlc", "hack", "homebrew", "bios", "patch"].map((type) => `<option value="${type}">${esc(typeLabel(type))}</option>`).join("")}
            </select>
          </div>
          <div class="field full">
            <label for="dlRoot">${esc(t("downloads.destination"))}</label>
            <select class="select" id="dlRoot" name="rootId" ${options.length ? "" : "disabled"}>
              ${options.length ? options.map((root) => `<option value="${esc(root.id)}">${esc(root.name)}</option>`).join("") : `<option value="">${esc(t("downloads.noRoot"))}</option>`}
            </select>
            <span class="field-hint">${esc(t("downloads.destinationHint"))}</span>
          </div>
          <div class="field full">
            <label class="check-row"><input type="checkbox" name="overwrite"> <span>${esc(t("downloads.overwrite"))}</span></label>
          </div>
          <div class="field full">
            <label class="check-row"><input type="checkbox" name="viaBrowser"> <span>${esc(t("downloads.browserMode"))}</span></label>
            <span class="field-hint">${esc(t("downloads.browserHint"))}</span>
          </div>
        </form>`,
      footer: `
        <button class="btn" type="button" data-action="close-modal">${esc(t("common.cancel"))}</button>
        <button class="btn btn-primary" type="submit" form="downloadForm">${icon("i-download")} ${esc(t("downloads.start"))}</button>`,
      onMount: (root) => {
        const form = $("#downloadForm", root);
        if (!form) return;
        form.addEventListener("submit", (event) => {
          event.preventDefault();
          const values = new FormData(form);
          const url = safeUrl(values.get("url"));
          if (!url) {
            toast("error", t("downloads.corsError"), t("downloads.urlHint"));
            return;
          }
          const filename = safeFilename(String(values.get("filename") || "").trim() || filenameFromResponse(new Response(), url));
          const job = {
            id: uid(),
            url,
            title: String(values.get("title") || "").trim(),
            filename,
            system: String(values.get("system") || "nes"),
            kind: String(values.get("kind") || "game"),
            rootId: String(values.get("rootId") || ""),
            overwrite: Boolean(values.get("overwrite")),
            viaBrowser: Boolean(values.get("viaBrowser")),
            status: "queued",
            received: 0,
            total: 0,
            speed: 0,
            error: "",
            addedAt: Date.now(),
            finishedAt: 0,
            savedPath: ""
          };
          state.downloads.unshift(job);
          closeModal();
          if (state.view !== "downloads") navigate("downloads");
          startDownload(job);
        });
      }
    });
  }

  /* ------------------------------------------------------------------------
     Sources
     ------------------------------------------------------------------------ */

  function downloadCatalogPanel() {
    const manager = state.downloadCatalog;
    const stats = manager ? manager.stats() : { items: 0, extras: 0, lastUpdated: 0 };
    const groups = indexedGroups();
    const sources = manager ? manager.listSources() : [];
    return `
      <section class="panel download-index-panel">
        <div class="panel-head">
          <div>
            <div class="panel-title">${icon("i-database")} ${esc(t("download.catalogTitle"))}</div>
            <div class="panel-sub">${esc(t("download.catalogHint"))}</div>
          </div>
          <div class="hero-actions" style="margin-top:0">
            <button class="btn btn-sm" type="button" data-action="dl-import-source">${icon("i-upload")} ${esc(t("download.importJson"))}</button>
            <button class="btn btn-sm btn-primary" type="button" data-action="dl-refresh-all">${icon("i-refresh")} ${esc(t("sources.refresh"))}</button>
          </div>
        </div>
        <div class="dl-stat-grid">
          <div><strong>${fmtNum(stats.items)}</strong><span>${esc(t("download.statItems"))}</span></div>
          <div><strong>${fmtNum(groups.length)}</strong><span>${esc(t("download.statGames"))}</span></div>
          <div><strong>${fmtNum(stats.extras)}</strong><span>${esc(t("download.statExtras"))}</span></div>
          <div><strong>${stats.lastUpdated ? esc(fmtDate(stats.lastUpdated)) : "—"}</strong><span>${esc(t("download.statUpdated"))}</span></div>
        </div>
        <div class="dl-source-list">
          ${sources.map((source) => `
            <div class="dl-source-row">
              <span class="source-icon">${icon("i-database")}</span>
              <div class="dl-source-info">
                <div>${Engine.Bidi.title(source.name, "bidi-title")}</div>
                <div class="dl-source-url">${Engine.Bidi.ltr(source.url, "bidi-url")}</div>
              </div>
              <span class="badge">${fmtNum(source.itemCount || 0)}</span>
              <button class="icon-btn" type="button" data-action="dl-toggle-source" data-id="${esc(source.id)}" title="${esc(t("download.toggleSource"))}">${icon(source.isEnabled === false ? "i-x" : "i-check")}</button>
              <button class="icon-btn" type="button" data-action="dl-refresh-source" data-id="${esc(source.id)}" title="${esc(t("sources.refresh"))}">${icon("i-refresh")}</button>
            </div>`).join("") || `<p class="muted">${esc(t("download.noSources"))}</p>`}
        </div>
        <input type="file" id="downloadSourceFile" accept="application/json,.json" hidden>
      </section>`;
  }

  function renderSources(embedded) {
    return `
      ${embedded ? "" : `
      <div class="page-head">
        <div>
          <span class="kicker"><span class="dot"></span>${esc(t("nav.sources"))}</span>
          <h1>${esc(t("sources.title"))}</h1>
          <p>${esc(t("sources.subtitle"))}</p>
        </div>
        <div class="hero-actions" style="margin-top:0">
          <button class="btn btn-primary" type="button" data-action="add-catalog">${icon("i-plus")} ${esc(t("sources.addCatalog"))}</button>
        </div>
      </div>`}
      ${downloadCatalogPanel()}
      ${BUILTIN_SOURCES.length ? `<section class="panel">
        <div class="panel-head">
          <div>
            <div class="panel-title">${icon("i-globe")} ${esc(t("sources.builtin"))}</div>
            <div class="panel-sub">${esc(t("sources.legalNote"))}</div>
          </div>
        </div>
        <div class="source-grid">
          ${BUILTIN_SOURCES.map((source) => `
            <a class="source-card" href="${esc(source.url)}" target="_blank" rel="noopener noreferrer">
              <div class="source-top">
                <span class="source-icon">${icon(source.icon)}</span>
                <span class="badge accent">${esc(t("common.external"))}</span>
              </div>
              <h3>${esc(source.label || (function(){try{return new URL(source.url).hostname.replace(/^www\./,"");}catch(_){return source.key;}})())}</h3>
              <p>${esc(source.desc || source.url)}</p>
              <span class="source-link">${esc(t("sources.openExternal"))} ${icon("i-external")}</span>
            </a>`).join("")}
        </div>
      </section>` : ""}
      <section class="panel" style="margin-top:16px">
        <div class="panel-head">
          <div>
            <div class="panel-title">${icon("i-database")} ${esc(t("sources.builtinCatalogs"))}</div>
            <div class="panel-sub">${esc(t("sources.builtinCatalogsHint"))}</div>
          </div>
        </div>
        <div class="source-grid">
          ${BUILTIN_CATALOGS.map((catalog) => `
            <div class="source-card">
              <div class="source-top">
                <span class="source-icon">${icon("i-database")}</span>
                <span class="badge accent">${esc(t("common.catalog"))}</span>
              </div>
              <h3>${esc(catalog.name)}</h3>
              <p class="mono" style="font-size:11px;word-break:break-all">${esc(catalog.url)}</p>
              <button class="btn btn-sm" type="button" data-action="add-builtin-catalog" data-name="${esc(catalog.name)}" data-url="${esc(catalog.url)}">${icon("i-plus")} ${esc(t("sources.addCatalog"))}</button>
            </div>`).join("")}
        </div>
      </section>
      <section class="panel" style="margin-top:16px">
        <div class="panel-head">
          <div>
            <div class="panel-title">${icon("i-database")} ${esc(t("sources.custom"))}</div>
            <div class="panel-sub">${esc(t("sources.schemaHint"))}</div>
          </div>
          <button class="btn btn-sm" type="button" data-action="add-catalog">${icon("i-plus")} ${esc(t("sources.addCatalog"))}</button>
        </div>
        ${state.catalogs.length ? `<div class="catalog-list">${state.catalogs.map(renderCatalogCard).join("")}</div>` : `<div class="empty-inline">
          <span>${esc(t("sources.empty"))}</span>
          <span class="muted">${esc(t("sources.emptyHint"))}</span>
          <button class="btn btn-sm" type="button" data-action="add-catalog">${icon("i-plus")} ${esc(t("sources.addCatalog"))}</button>
        </div>`}
      </section>
      <div class="legal-strip">${icon("i-shield")}<span>${esc(t("sources.legalNote"))}</span></div>`;
  }

  function renderCatalogCard(catalog) {
    const cached = state.catalogCache.get(catalog.id);
    return `
      <div class="catalog-card">
        <span class="catalog-icon">${icon("i-database")}</span>
        <div class="catalog-info">
          <div class="catalog-name">${esc(catalog.name)}</div>
          <div class="catalog-url" title="${esc(catalog.url)}">${esc(catalog.url)}</div>
        </div>
        <span class="badge">${esc(t("sources.items", { count: fmtNum(catalog.itemCount || (cached ? cached.length : 0)) }))}</span>
        <div class="catalog-actions">
          <button class="icon-btn" type="button" data-action="browse-catalog" data-id="${esc(catalog.id)}" title="${esc(t("sources.browse"))}">${icon("i-eye")}</button>
          <button class="icon-btn" type="button" data-action="refresh-catalog" data-id="${esc(catalog.id)}" title="${esc(t("sources.refresh"))}">${icon("i-refresh")}</button>
          <button class="icon-btn" type="button" data-action="remove-catalog" data-id="${esc(catalog.id)}" title="${esc(t("sources.remove"))}">${icon("i-trash")}</button>
        </div>
      </div>`;
  }

  function normalizeCatalog(raw, fallbackName) {
    if (!raw || typeof raw !== "object") throw new Error("Invalid catalog.");
    const items = Array.isArray(raw.items) ? raw.items : Array.isArray(raw.roms) ? raw.roms : [];
    const clean = items.map((item) => {
      if (!item || typeof item !== "object") return null;
      const url = safeUrl(item.url || item.download || item.href);
      if (!url || !item.title) return null;
      return {
        title: String(item.title).slice(0, 240),
        url,
        filename: item.filename ? String(item.filename) : "",
        system: item.system ? String(item.system) : "",
        size: Number(item.size) || 0,
        region: item.region ? String(item.region) : "Unknown",
        tags: Array.isArray(item.tags) ? item.tags.map(String) : [],
        version: item.version ? String(item.version) : "",
        license: item.license ? String(item.license) : "",
        sha256: item.sha256 ? String(item.sha256) : ""
      };
    }).filter(Boolean);
    if (!clean.length) throw new Error("The catalog has no usable items.");
    return {
      name: String(raw.name || fallbackName || "Catalog").slice(0, 120),
      description: raw.description ? String(raw.description) : "",
      items: clean
    };
  }

  function catalogError(error) {
    if (error instanceof TypeError || /failed to fetch|networkerror|load failed/i.test(String(error && error.message))) {
      return t("sources.corsError");
    }
    return String((error && error.message) || error || t("sources.loadError"));
  }

  async function loadCatalog(catalog, options) {
    const opts = options || {};
    if (!opts.force && state.catalogCache.has(catalog.id)) return state.catalogCache.get(catalog.id);
    if (Array.isArray(catalog.items)) {
      const local = normalizeCatalog({ name: catalog.name, items: catalog.items }, catalog.name);
      state.catalogCache.set(catalog.id, local.items);
      return local.items;
    }
    const response = await fetch(catalog.url, { mode: "cors", credentials: "omit" });
    if (!response.ok) throw new Error("HTTP " + response.status);
    const data = normalizeCatalog(await response.json(), catalog.name);
    state.catalogCache.set(catalog.id, data.items);
    catalog.itemCount = data.items.length;
    if (data.name && (!catalog.name || catalog.name === "Catalog")) catalog.name = data.name;
    if (!state.demo) await window.DB.putCatalog(catalog);
    return data.items;
  }

  async function browseCatalog(catalogId) {
    const catalog = state.catalogs.find((entry) => entry.id === catalogId);
    if (!catalog) return;
    let items;
    try {
      items = await loadCatalog(catalog, { force: true });
    } catch (error) {
      toast("error", t("sources.loadError"), catalogError(error));
      return;
    }
    openModal({
      title: catalog.name,
      subtitle: t("sources.items", { count: fmtNum(items.length) }),
      size: "lg",
      body: `<div class="catalog-items">${items.map((item) => `
        <div class="catalog-item">
          <span class="quick-icon" style="--tone:var(--accent);width:28px;height:28px">${icon(systemIcon(item.system))}</span>
          <div class="catalog-item-main">
            <div class="catalog-item-title">${esc(item.title)}</div>
            <div class="catalog-item-meta">
              ${item.system ? `<span>${esc(systemName(item.system))}</span>` : ""}
              ${item.size ? `<span>${esc(fmtBytes(item.size))}</span>` : ""}
              ${item.license ? `<span>${esc(item.license)}</span>` : ""}
            </div>
          </div>
          <a class="icon-btn" href="${esc(item.url)}" target="_blank" rel="noopener noreferrer" title="${esc(t("common.external"))}">${icon("i-external")}</a>
          <button class="btn btn-sm" type="button" data-action="catalog-quick-download" data-url="${esc(item.url)}" data-title="${esc(item.title)}" data-filename="${esc(item.filename)}" data-system="${esc(item.system)}">${icon("i-download")} ${esc(t("common.quickDownload"))}</button>
          <button class="btn btn-sm btn-soft" type="button" data-action="catalog-download" data-catalog="${esc(catalog.id)}" data-url="${esc(item.url)}" data-title="${esc(item.title)}" data-filename="${esc(item.filename)}" data-system="${esc(item.system)}">${icon("i-download")} ${esc(t("common.download"))}</button>
        </div>`).join("")}</div>`,
      footer: `<button class="btn" type="button" data-action="close-modal">${esc(t("common.close"))}</button>`
    });
  }

  async function importCatalogFile(file) {
    if (!file) return;
    try {
      const text = await file.text();
      const data = normalizeCatalog(JSON.parse(text), file.name.replace(/\.json$/i, ""));
      const catalog = {
        id: uid(),
        name: data.name || file.name,
        url: "",
        local: true,
        items: data.items,
        addedAt: Date.now(),
        itemCount: data.items.length
      };
      state.catalogCache.set(catalog.id, data.items);
      if (!state.demo) await window.DB.putCatalog(catalog);
      state.catalogs.unshift(catalog);
      closeModal();
      toast("success", t("toast.catalogAdded"), t("sources.items", { count: fmtNum(data.items.length) }));
      renderView();
    } catch (error) {
      toast("error", t("sources.loadError"), catalogError(error));
    }
  }

  function openCatalogModal() {
    openModal({
      title: t("sources.addCatalog"),
      subtitle: t("sources.schemaHint"),
      size: "lg",
      body: `
        <form id="catalogForm" class="form-grid">
          <div class="field">
            <label for="catalogName">${esc(t("sources.catalogName"))}</label>
            <input class="input" id="catalogName" name="name" placeholder="${esc(t("sources.catalogNamePlaceholder"))}">
          </div>
          <div class="field">
            <label for="catalogUrl">${esc(t("sources.catalogUrl"))} <span class="req">*</span></label>
            <input class="input" id="catalogUrl" name="url" type="url" required placeholder="https://example.com/catalog.json">
          </div>
          <div class="field full">
            <label>${esc(t("sources.schema"))}</label>
            <pre class="schema-code">{
  "name": "My homebrew shelf",
  "items": [
    {
      "title": "Neon Drift",
      "url": "https://example.com/neon-drift.zip",
      "system": "nes",
      "region": "World",
      "size": 245760,
      "license": "CC BY 4.0"
    }
  ]
}</pre>
            <span class="field-hint">${esc(t("sources.legalNote"))}</span>
          </div>
        </form>`,
      footer: `
        <button class="btn" type="button" data-action="close-modal">${esc(t("common.cancel"))}</button>
        <button class="btn" type="button" data-action="catalog-import-file">${icon("i-upload")} ${esc(t("sources.importFile"))}</button>
        <input type="file" id="catalogFile" accept=".json,application/json" hidden>
        <button class="btn btn-primary" type="submit" form="catalogForm">${icon("i-plus")} ${esc(t("sources.addCatalog"))}</button>`,
      onMount: (root) => {
        const fileInput = $("#catalogFile", root);
        if (fileInput) {
          fileInput.addEventListener("change", () => {
            const file = fileInput.files && fileInput.files[0];
            fileInput.value = "";
            if (file) importCatalogFile(file);
          });
        }
        const form = $("#catalogForm", root);
        if (!form) return;
        form.addEventListener("submit", async (event) => {
          event.preventDefault();
          const values = new FormData(form);
          const url = safeUrl(values.get("url"));
          if (!url) return;
          const name = String(values.get("name") || "").trim() || t("sources.custom");
          const catalog = { id: uid(), name, url, addedAt: Date.now(), itemCount: 0 };
          try {
            const items = await loadCatalog(catalog, { force: true });
            catalog.itemCount = items.length;
            if (!state.demo) await window.DB.putCatalog(catalog);
            state.catalogs.unshift(catalog);
            closeModal();
            toast("success", t("toast.catalogAdded"), t("sources.items", { count: fmtNum(items.length) }));
            renderView();
          } catch (error) {
            toast("error", t("sources.loadError"), catalogError(error));
          }
        });
      }
    });
  }

  function openGamePage(source) {
    if (!source || !source.title) return;
    const title = source.baseTitle || source.title;
    state.game = {
      title: source.title,
      baseKey: "title:" + canonicalTitle(title),
      system: source.system || "",
      titleId: source.titleId || "",
      region: "",
      alternativeNames: source.alternativeNames || [],
      baseGameKey: source.baseGameKey || "",
      downloadGroup: source.downloadGroup || "",
      downloadOptions: null,
      catalogs: [],
      coverTitle: title,
      coverRegion: source.region || "",
      coverKey: Engine.Covers ? Engine.Covers.coverKey(source.system || "", title) : "",
      coverSource: "",
      loading: true
    };
    openModal({
      title: source.title,
      subtitle: source.system ? systemName(source.system) : "",
      size: "xl",
      body: renderGame(),
      footer: `<button class="btn" type="button" data-action="close-modal">${esc(t("common.close"))}</button>`,
      onMount: (root) => {
        bindGameCoverControls(root);
        runSaveSearch(state.game, root, "game");
      }
    });
    hydrateGame();
  }

  async function importGameSaves(files) {
    const g = state.game;
    if (!g || !files || !files.length) return;
    const root = state.roots.find((candidate) => candidate.handle && !candidate.demo);
    if (!root) {
      toast("error", t("downloads.noRoot"));
      return;
    }
    try {
      if (root.permission !== "granted" && root.handle.requestPermission) {
        const permission = await root.handle.requestPermission({ mode: "readwrite" });
        if (permission !== "granted") throw new Error(t("scan.permission"));
      }
      const parts = ["saves", window.Systems.folderFor(g.system || "unknown"), safeFilename(g.title).replace(/[\\/]/g, "_")];
      const directory = await ensureDirectory(root.handle, parts);
      const added = [];
      for (const file of Array.from(files)) {
        if (!SAVE_EXTENSIONS.has(window.Systems.extensionOf(file.name))) continue;
        const filename = await uniqueFilename(directory, safeFilename(file.name));
        const fileHandle = await directory.getFileHandle(filename, { create: true });
        const writable = await fileHandle.createWritable();
        await writable.write(file);
        await writable.close();
        const path = parts.concat(filename).join("/");
        const item = buildItem({
          id: root.id + "|" + path,
          rootId: root.id,
          source: "import",
          filename,
          path,
          title: g.title,
          baseTitle: g.title,
          system: g.system || "unknown",
          type: "save",
          size: file.size
        });
        const existing = state.items.findIndex((entry) => entry.id === item.id);
        if (existing >= 0) state.items[existing] = item;
        else state.items.push(item);
        added.push(item);
      }
      if (!added.length) {
        toast("warn", t("game.noSaves"));
        return;
      }
      if (!state.demo) await window.DB.putItems(added);
      const savesEl = $("#gameSaves");
      if (savesEl) savesEl.innerHTML = renderGameSaves(gameLocalVersions().filter((entry) => SAVE_EXTENSIONS.has(entry.ext) || entry.type === "save"));
      renderShell();
      toast("success", t("game.savesImported"), parts.join("/"));
    } catch (error) {
      toast("error", t("game.importError"), error.message || String(error));
    }
  }

  function gameLocalVersions() {
    const g = state.game;
    if (!g) return [];
    return state.items.filter((entry) => baseKey(entry) === g.baseKey);
  }

  /* ------------------------------------------------------------------------
     Integrated download catalog: grouped versions, DLC separation and options
     ------------------------------------------------------------------------ */

  /* ------------------------------------------------------------------------
     Classics Catalog — separate LaunchBox GamesDB view. Main-library covers
     continue to come only from Libretro; these covers come from GamesDB.
     ------------------------------------------------------------------------ */

  let classicsSnapshotPromise = null;
  let classicsMediaPromise = null;

  // Supplemental GamesDB artwork (all gameplay screenshots, banners and cart
  // fanart) is loaded only when a game detail or the downloads page needs it.
  function loadClassicsMedia() {
    if (window.CLASSICS_MEDIA) return Promise.resolve(window.CLASSICS_MEDIA);
    if (classicsMediaPromise) return classicsMediaPromise;
    classicsMediaPromise = new Promise((resolve) => {
      let settled = false;
      const finish = () => {
        if (settled) return;
        settled = true;
        resolve(window.CLASSICS_MEDIA || null);
      };
      // The supplement is 18 MB. On a slow device it must never hold a game
      // detail hostage, so the promise always settles.
      const timer = window.setTimeout(finish, 30000);
      const script = document.createElement("script");
      script.src = "./assets/classics-media.js";
      script.async = true;
      script.onload = () => { window.clearTimeout(timer); finish(); };
      script.onerror = () => { window.clearTimeout(timer); finish(); };
      document.head.appendChild(script);
    });
    return classicsMediaPromise;
  }

  // The LaunchBox snapshot is large, so it loads only when Classics or
  // Downloads is opened instead of blocking the dashboard at startup.
  function loadClassicsSnapshot() {
    if (window.CLASSICS_DATA) return Promise.resolve(window.CLASSICS_DATA);
    if (classicsSnapshotPromise) return classicsSnapshotPromise;
    classicsSnapshotPromise = new Promise((resolve) => {
      const script = document.createElement("script");
      script.src = "./assets/classics-data.js";
      script.async = true;
      script.onload = () => resolve(window.CLASSICS_DATA || null);
      script.onerror = () => resolve(null);
      document.head.appendChild(script);
    });
    return classicsSnapshotPromise;
  }

  async function ensureClassics() {
    const cs = state.classics;
    if (cs.ready || cs.loading) return;
    if (!Engine.LaunchBox) {
      cs.ready = true;
      return;
    }
    cs.loading = true;
    try {
      const snapshot = window.CLASSICS_DATA || await loadClassicsSnapshot();
      const bundled = snapshot && snapshot.games;
      const fields = (snapshot && snapshot.fields) || [];
      const platformNames = (snapshot && snapshot.platforms) || {};
      let games = Array.isArray(bundled)
        ? bundled.map((row) => {
          if (!Array.isArray(row)) return row;
          const game = {};
          fields.forEach((key, index) => {
            if (key && row[index] !== null && row[index] !== undefined) game[key] = row[index];
          });
          if (!game.platformName && game.platform && platformNames[game.platform]) {
            game.platformName = platformNames[game.platform];
          }
          return game;
        })
        : [];
      const fromBundle = games.length > 0;
      if (!games.length && !state.demo && window.DB && typeof window.DB.getClassicGames === "function") {
        games = (await window.DB.getClassicGames()) || [];
      }
      cs.games = games;
      cs.ready = true;
      // The bundled snapshot is already on disk; writing 190k rows to IndexedDB
      // on every launch only slows startup down.
      if (!fromBundle && !state.demo && games.length && window.DB && typeof window.DB.putClassicGames === "function") {
        window.DB.putClassicGames(games).catch(() => undefined);
      }
    } catch (_) {
      cs.ready = true;
    } finally {
      cs.loading = false;
      if (state.view === "classics" || state.view === "downloads") renderView();
    }
  }

  let classicFilterCacheKey = null;
  let classicFilterCache = [];
  function classicFiltered() {
    const cs = state.classics;
    if (!Engine.LaunchBox) return [];
    // Filtering 189k titles is the heaviest step on a filter change; cache it
    // and recompute only when a real input changes. Page turns reuse the list.
    const key = JSON.stringify([
      cs.games ? cs.games.length : 0,
      cs.query, [...(cs.platforms || [])].sort(),
      [...(cs.genres || [])].sort(), [...(cs.developers || [])].sort(),
      [...(cs.publishers || [])].sort(), [...(cs.sources || [])].sort(), cs.sort
    ]);
    if (key === classicFilterCacheKey) return classicFilterCache;
    classicFilterCacheKey = key;
    classicFilterCache = Engine.LaunchBox.queryGames(cs.games, {
      q: cs.query,
      platforms: cs.platforms,
      genres: cs.genres,
      developers: cs.developers,
      publishers: cs.publishers,
      sources: cs.sources,
      sort: cs.sort
    });
    return classicFilterCache;
  }

  // RetroAchievements: the full games list changes rarely, so keep it for an
  // hour and cache each game's achievements for ten minutes. One detail view
  // then costs a single small request instead of downloading the whole list.
  const raCache = { list: null, listAt: 0, games: new Map(), inflight: new Map(), consoleLists: new Map() };

  function raClearCache() {
    raCache.list = null;
    raCache.listAt = 0;
    raCache.games.clear();
    raCache.inflight.clear();
    if (raCache.consoleLists) raCache.consoleLists.clear();
  }

  // Official RetroAchievements Web API:
  //   GET https://retroachievements.org/API/API_*.php?u=<user>&y=<API_KEY>
  // `y` is the account web API key; `t` is NOT the API key.
  async function raFetch(path, timeout) {
    const settings = state.settings || {};
    const cleanPath = String(path || "").replace(/^\/+/, "");
    const auth = "u=" + encodeURIComponent(settings.raUser || "")
      + "&y=" + encodeURIComponent(settings.raToken || "");
    const sep = cleanPath.includes("?") ? "&" : "?";
    const url = "https://retroachievements.org/API/" + cleanPath + sep + auth;
    const controller = typeof AbortController === "function" ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), timeout || 8000) : 0;
    let response;
    try {
      response = await fetch(url, {
        mode: "cors",
        credentials: "omit",
        cache: "no-store",
        headers: { Accept: "application/json" },
        signal: controller ? controller.signal : undefined
      });
    } catch (_) {
      const error = new Error("offline");
      error.code = "offline";
      throw error;
    } finally {
      if (timer) clearTimeout(timer);
    }
    if (response.status === 401 || response.status === 403) {
      const error = new Error("auth");
      error.code = "auth";
      throw error;
    }
    if (!response.ok) {
      const error = new Error("http " + response.status);
      error.code = response.status === 429 ? "rate" : "http";
      throw error;
    }
    try {
      return await response.json();
    } catch (_) {
      const error = new Error("invalid json");
      error.code = "invalid";
      throw error;
    }
  }

  function raGamesList() {
    const now = Date.now();
    if (raCache.list && now - raCache.listAt < 3600000) return Promise.resolve(raCache.list);
    if (raCache.inflight.has("list")) return raCache.inflight.get("list");
    const promise = raFetch("API_GetGamesList.php", 10000).then((games) => {
      raCache.list = games || {};
      raCache.listAt = Date.now();
      return raCache.list;
    }).finally(() => raCache.inflight.delete("list"));
    raCache.inflight.set("list", promise);
    return promise;
  }

  function raGameKey(title) {
    if (!Engine.LaunchBox || !Engine.LaunchBox.normalizeTitle) return String(title || "").toLowerCase().replace(/[^a-z0-9]+/g, "");
    return Engine.LaunchBox.normalizeTitle(title || "").replace(/\s+/g, "");
  }

  function raPlatformKey(value) {
    const raw = String(value || "").trim();
    if (!raw) return "";
    if (Engine.Matcher && Engine.Matcher.normalizePlatform) return Engine.Matcher.normalizePlatform(raw);
    if (Engine.LaunchBox && Engine.LaunchBox.normalizePlatform) return Engine.LaunchBox.normalizePlatform(raw);
    return raw.toLowerCase().replace(/[^a-z0-9]+/g, "");
  }

  const RA_CONSOLE_IDS = {
    megadrive: 1, genesis: 1, n64: 2, snes: 3, gameboy: 4, gb: 4, gba: 5, gameboycolor: 6, gbc: 6,
    nes: 7, pcengine: 8, segacd: 9, sega32x: 10, mastersystem: 11, psx: 12, playstation: 12,
    atarilynx: 13, neogeopocket: 14, gamegear: 15, gamecube: 16, gc: 16, atarijaguar: 17, nds: 18,
    wii: 19, wiiu: 20, ps2: 21, xbox: 22, wonderswan: 23, pokemonmini: 24, atari2600: 25, dos: 26,
    arcade: 27, virtualboy: 28, msx: 29, commodore64: 30, zx81: 31, oric: 32, sg1000: 33, vic20: 34,
    amiga: 35, atarist: 36, amstradcpc: 37, appleiigs: 38, saturn: 39, dreamcast: 40, psp: 41,
    cdi: 42, "3do": 43, colecovision: 44, intellivision: 45, vectrex: 46, pc8800: 47, pc9800: 48,
    pcfx: 49, atari5200: 50, atari7800: 51, x68000: 52, wonderswancolor: 53, neogeocd: 56,
    fairchild: 57, fds: 58, zxspectrum: 59, gameandwatch: 60, nokiangage: 61, "3ds": 62,
    supervision: 63, sharpX1: 64, tic80: 65, thomson: 66, pc6000: 67, pikachu: 68, megaduck: 69,
    zeebo: 70, arduboy: 71, wasm4: 72, arcadia: 73, intertonvc4000: 74, elektor: 75, pcenginecd: 76,
    atarijaguarcd: 77, psvita: 78, uzebox: 80
  };

  function raConsoleIdFor(platform) {
    const key = raPlatformKey(platform || "");
    if (!key) return 0;
    if (RA_CONSOLE_IDS[key]) return RA_CONSOLE_IDS[key];
    const aliases = {
      megadrivegenesis: 1, gameboyadvance: 5, gameboycolor: 6, turbografx16: 8, turbografx: 8, sega_cd: 9,
      sega_32x: 10, playstation1: 12, ps1: 12, nintendods: 18, nintendo3ds: 62, playstation2: 21,
      playstationportable: 41, wonderswan_color: 53, pcengine_cd: 76
    };
    return aliases[key] || 0;
  }

  async function raGamesForConsole(consoleId) {
    const id = Number(consoleId) || 0;
    if (!id) return null;
    const key = "console:" + id;
    const cached = raCache.consoleLists.get(key);
    if (cached && Date.now() - cached.at < 3600000) return cached.data;
    if (raCache.inflight.has(key)) return raCache.inflight.get(key);
    const promise = raFetch("API_GetGameList.php?i=" + encodeURIComponent(id) + "&h=0&f=1", 12000)
      .then((games) => {
        const data = Array.isArray(games) ? games : Object.values(games || {});
        raCache.consoleLists.set(key, { at: Date.now(), data });
        return data;
      })
      .catch(() => null)
      .finally(() => raCache.inflight.delete(key));
    raCache.inflight.set(key, promise);
    return promise;
  }

  function raTitleMatches(sourceTitle, rawAlternatives, candidateTitle) {
    const LB = Engine.LaunchBox;
    if (LB && LB.matchesGameTitle) return LB.matchesGameTitle(sourceTitle, candidateTitle, rawAlternatives);
    const wanted = raGameKey(sourceTitle);
    return wanted && wanted === raGameKey(candidateTitle);
  }

  async function fetchRaGame(gameOrTitle) {
    const settings = state.settings || {};
    if (!settings.raUser || !settings.raToken) return null;
    const source = typeof gameOrTitle === "string" ? { title: gameOrTitle } : (gameOrTitle || {});
    const title = source.baseTitle || source.title || source.name || "";
    if (!title) return null;
    const targetPlatform = raPlatformKey(source.system || source.platform || source.platformName || "");
    const rawAlternatives = (source.alternates || source.alternativeNames || [])
      .map((alt) => typeof alt === "string" ? alt : alt.name)
      .filter(Boolean);
    const consoleId = raConsoleIdFor(targetPlatform);

    let candidates = [];
    if (consoleId) {
      const consoleGames = await raGamesForConsole(consoleId);
      if (Array.isArray(consoleGames) && consoleGames.length) candidates = consoleGames;
    }
    if (!candidates.length) {
      const games = await raGamesList();
      candidates = Object.values(games || {});
    }

    const exact = candidates.filter((game) => raTitleMatches(title, rawAlternatives, game.Title || game.title || ""));
    if (!exact.length) return null;
    const match = exact.find((game) => {
      const consoleName = game.ConsoleName || game.consoleName || game.Console || game.Platform || "";
      const consolePlatform = raPlatformKey(consoleName);
      return !targetPlatform || !consolePlatform || consolePlatform === targetPlatform;
    }) || (targetPlatform ? null : exact[0]);
    if (!match) return null;
    const id = match.ID || match.id || match.GameID;
    if (id == null || id === "") return null;
    const cached = raCache.games.get(String(id));
    if (cached && Date.now() - cached.at < 600000) return cached.data;
    if (raCache.inflight.has(String(id))) return raCache.inflight.get(String(id));
    // The extended endpoint is public and has no per-user progress, so every
    // achievement would look locked. Prefer the user-progress endpoint (it
    // returns DateEarned/DateEarnedHardcore) and fall back to extended data.
    const extendedPath = "API_GetGameExtended.php?i=" + encodeURIComponent(id);
    const promise = raFetch("API_GetGameInfoAndUserProgress.php?g=" + encodeURIComponent(id), 10000)
      .then((progress) => {
        if (progress && progress.Achievements && Object.keys(progress.Achievements).length) return progress;
        return raFetch(extendedPath, 10000);
      })
      .catch((error) => {
        if (error && /^(auth|offline|rate)$/.test(error.code || "")) throw error;
        return raFetch(extendedPath, 10000);
      })
      .then((data) => {
        if (data && data.message && /unauthenticated|invalid/i.test(String(data.message))) {
          const err = new Error("auth");
          err.code = "auth";
          throw err;
        }
        raCache.games.set(String(id), { at: Date.now(), data });
        return data;
      })
      .finally(() => raCache.inflight.delete(String(id)));
    raCache.inflight.set(String(id), promise);
    return promise;
  }

  function achievementsMarkup(game) {
    const settings = state.settings || {};
    if (!settings.raUser || !settings.raToken) {
      return `<section class="classic-section">
        <div class="classic-section-head"><h3>${icon("i-sparkles")} ${esc(t("classics.achievements"))}</h3></div>
        <div class="search-empty"><span>${esc(t("classics.linkRaHint"))}</span>
          <a class="btn btn-sm btn-ghost" href="https://retroachievements.org/" target="_blank" rel="noopener noreferrer">${icon("i-external")} ${esc(t("classics.linkRa"))}</a>
        </div>
      </section>`;
    }
    return `<section class="classic-section" id="raSection">
      <div class="classic-section-head"><h3>${icon("i-sparkles")} ${esc(t("classics.achievements"))}</h3><span class="badge" id="raCount">…</span></div>
      <div id="raAchievements" class="ra-status" role="status" aria-live="polite"><span class="md-circular-progress" aria-hidden="true"></span><p>${esc(t("classics.raLoading"))}</p></div>
    </section>`;
  }

  function hltbFor(game) {
    if (!HLTB || !Engine.LaunchBox) return null;
    const key = Engine.LaunchBox.normalizeTitle(game && (game.baseTitle || game.title)).replace(/\s+/g, "");
    return HLTB[key] || null;
  }

  function hltbMarkup(game) {
    const entry = hltbFor(game);
    if (!entry) return "";
    const cell = (label, value, polls) => {
      if (!value) return "";
      const percent = Math.min(100, Math.max(6, Math.round(value / (entry.c || Math.max(value, 1)) * 100)));
      return `<div class="hltb-cell">
        <span>${esc(label)}</span>
        <strong>${esc(value)}h</strong>
        <span class="hltb-bar"><span style="width:${percent}%"></span></span>
        <small>${fmtNum(polls || 0)} ${esc(t("classics.reports"))}</small>
      </div>`;
    };
    return `<section class="classic-section hltb-section">
      <div class="classic-section-head"><h3>${icon("i-clock")} ${esc(t("classics.hltb"))}</h3><span class="badge accent">${esc(t("classics.poweredByHltb"))}</span></div>
      <div class="hltb-grid">
        ${cell(t("classics.mainStory"), entry.m, entry.mp)}
        ${cell(t("classics.mainExtras"), entry.s, entry.sp)}
        ${cell(t("classics.completionist"), entry.c, entry.cp)}
      </div>
    </section>`;
  }

  const CLASSIC_ART_MEMORY = new Map();  // game id -> an artwork URL that loaded
  const CLASSIC_ART_MISSING = new Set(); // artwork URLs that already failed here

  function classicArtId(game) {
    const LB = Engine.LaunchBox;
    return String((game && game.id) || "") + "|" + String((LB && LB.normalizeTitle ? LB.normalizeTitle(game && game.title) : (game && game.title)) || "");
  }

  // Last-resort artwork from the Libretro Thumbnails project. LaunchBox titles
  // write "Game: Subtitle" where Libretro files use "Game - Subtitle", and they
  // omit the region tag, so several real file names are tried in order. When a
  // game has no box art, Libretro's title screenshots and gameplay snaps keep
  // the card from falling back to an empty placeholder.
  function libretroArtCandidates(game) {
    const Covers = Engine.Covers;
    const Systems = window.Systems;
    if (!Covers || !Systems || !Covers.buildUrl) return [];
    const source = String((game && (game.platformName || game.platform)) || "");
    let id = "";
    if (Systems.detectFolder) id = Systems.detectFolder(source) || "";
    if (!id && Engine.LaunchBox && Engine.LaunchBox.normalizePlatform) {
      id = Systems.detectFolder ? Systems.detectFolder(Engine.LaunchBox.normalizePlatform(source)) || "" : "";
    }
    if (!id) id = String((game && game.platform) || "").toLowerCase();
    if (id === "sega") id = "megadrive";
    const repo = Systems.libretroRepo ? Systems.libretroRepo(id) : "";
    if (!repo) return [];
    const raw = String((game && (game.baseTitle || game.title)) || "").replace(/\s*[\(\[][^\)\]]*[\)\]]\s*$/, "").trim();
    if (!raw) return [];
    const names = [];
    const addName = (value) => {
      const name = String(value || "").replace(/\s+/g, " ").trim();
      if (name && names.indexOf(name) === -1) names.push(name);
    };
    const colonDash = (value) => value.replace(/\s*:\s*/g, " - ");
    addName(raw);
    addName(colonDash(raw));
    // Many Libretro files use only the main title before a colon or dash.
    const mainTitle = raw.split(/\s*[:\-–—]\s*/)[0].trim();
    if (mainTitle && mainTitle !== raw) {
      addName(mainTitle);
      addName(colonDash(mainTitle));
    }
    // No-Intro moves a leading article to the end: "The Legend of Zelda" is
    // stored as "Legend of Zelda, The".
    const leadingThe = raw.match(/^the\s+(.+)$/i);
    if (leadingThe) {
      addName(colonDash(leadingThe[1]) + ", The");
      addName(leadingThe[1] + ", The");
      addName(leadingThe[1]);
    }
    const urls = [];
    const addUrl = (url) => { if (url && urls.indexOf(url) === -1) urls.push(url); };
    const kinds = ["Named_Boxarts"];
    // Interleave cover, title and snap for the same name so a missing box art
    // falls through to real artwork immediately instead of after every region.
    for (const name of names) {
      for (const region of ["USA", "World", "Europe"]) {
        for (const kind of kinds) addUrl(Covers.buildUrl(repo, kind, name + " (" + region + ")"));
      }
      for (const kind of kinds) addUrl(Covers.buildUrl(repo, kind, name));
    }
    return urls;
  }

  /* Cover scans from LaunchBox are 2–4 MB each, so a grid of 40 cards could
     download >100 MB before painting. The public wsrv.nl image proxy resizes
     them to a small WebP (tens of KB); the original URL stays in the fallback
     chain in case the proxy is unreachable. */
  function coverThumbUrl(url, width) {
    const raw = String(url || "").trim();
    if (!raw || /^(data|blob):/i.test(raw) || raw.includes("wsrv.nl")) return raw;
    return `https://wsrv.nl/?url=${encodeURIComponent(raw)}&w=${width || 400}&output=webp&q=80&fit=inside`;
  }

  function classicArtCandidates(game, options) {
    const LB = Engine.LaunchBox;
    const small = !!(options && options.small);
    const legacy = !!(options && options.legacy);
    const list = [];
    const fanartUrls = LB && LB.getFanartBackground ? LB.getFanartBackground(game) : [];
    const fanartSet = new Set(fanartUrls.map((u) => String(u || "")));
    const add = (url, allowFanart) => {
      const value = String(url || "");
      if (!value || CLASSIC_ART_MISSING.has(value) || list.indexOf(value) !== -1) return;
      if (!allowFanart && fanartSet.has(value)) return;
      list.push(value);
    };
    const memUrl = CLASSIC_ART_MEMORY.get(classicArtId(game));
    if (memUrl) add(memUrl, false);
    const boxes = LB && LB.getBoxFront ? LB.getBoxFront(game) : [];
    const reconstructed = LB && LB.getBoxFrontReconstructed ? LB.getBoxFrontReconstructed(game) : [];
    const indexed = LB && LB.titleArt ? LB.titleArt(game) : [];
    const libretro = libretroArtCandidates(game);
    if (legacy) {
      // Poster cards and list thumbnails: always prefer real Box - Front over Fanart.
      boxes.slice(0, 3).forEach((u) => add(u, true));
      libretro.slice(0, 3).forEach((u) => add(u, false));
      indexed.slice(0, 2).forEach((u) => add(u, false));
      if (LB && LB.coverCandidates) {
        LB.coverCandidates(game).slice(0, 4).forEach((u) => add(u, false));
      }
    } else if (small) {
      boxes.slice(0, 4).forEach((u) => add(u, true));
      reconstructed.slice(0, 2).forEach((u) => add(u, true));
      libretro.slice(0, 3).forEach((u) => add(u, false));
      indexed.slice(0, 2).forEach((u) => add(u, false));
    } else {
      boxes.forEach((u) => add(u, true));
      reconstructed.forEach((u) => add(u, true));
      libretro.forEach((u) => add(u, false));
      indexed.forEach((u) => add(u, false));
    }
    if (game && game.cover && LB && LB.imageUrl) add(LB.imageUrl(game.cover), false);
    if (!list.length && indexed.length) indexed.forEach((u) => add(u, true));
    const width = small ? 420 : 760;
    const out = [];
    list.forEach((url) => {
      const proxied = coverThumbUrl(url, width);
      if (proxied && out.indexOf(proxied) === -1) out.push(proxied);
      if (out.indexOf(url) === -1) out.push(url);
    });
    return out;
  }

  function classicCoverMarkup(game) {
    const candidates = classicArtCandidates(game, { small: true }).slice(0, 6);
    const url = candidates[0] || "";
    const rest = candidates.slice(1);
    const platform = classicPlatformLabel(game);
    return `<div class="classic-cover${url ? " has-art" : ""}" data-art-id="${esc(classicArtId(game))}">
      <div class="cover-bg"${url ? ` style="background-image:url('${esc(url)}')"` : ""}></div>
      <span class="cover-fallback">
        <span class="cover-fallback-initials">${esc(initials(game && game.title))}</span>
        ${platform ? `<span class="cover-fallback-platform">${esc(platform)}</span>` : ""}
      </span>
      ${url ? `<img class="classic-cover-img" src="${esc(url)}" alt="" loading="lazy" decoding="async"${rest.length ? ` data-art-next="${esc(rest.join("\n"))}"` : ""}>` : ""}
    </div>`;
  }

  const PLATFORM_SHORT = {
    ps1: "PS1", ps2: "PS2", ps3: "PS3", ps4: "PS4", ps5: "PS5", psp: "PSP", psvita: "PS Vita",
    nes: "NES", snes: "SNES", gba: "GBA", gbc: "GBC", gb: "GB", n64: "N64", gamecube: "GameCube",
    wii: "Wii", wiiu: "Wii U", "3ds": "3DS", switch: "Switch", ds: "DS",
    sms: "Master System", gamegear: "Game Gear", segacd: "Sega CD", sega: "Genesis", saturn: "Saturn",
    dreamcast: "Dreamcast", "32x": "32X", neogeo: "Neo Geo", tg16: "TurboGrafx-16", tgcd: "TurboGrafx-CD",
    "3do": "3DO", cdi: "CD-i", xbox: "Xbox", xbox360: "Xbox 360", xboxone: "Xbox One", pc: "PC"
  };

  function classicPlatformLabel(game) {
    const name = Engine.LaunchBox && Engine.LaunchBox.getPlatformName
      ? Engine.LaunchBox.getPlatformName(game)
      : String((game && game.platformName) || "");
    if (!name) return "";
    const id = Engine.LaunchBox && Engine.LaunchBox.normalizePlatform
      ? Engine.LaunchBox.normalizePlatform(name)
      : "";
    if (PLATFORM_SHORT[id]) return PLATFORM_SHORT[id];
    return name
      .replace(/^(Sony|Nintendo|Sega|NEC|SNK|Microsoft|Philips)\s+/i, "")
      .replace(/\s+Entertainment System$/i, "");
  }

  function classicRating(game) {
    const raw = Engine.LaunchBox && Engine.LaunchBox.getRating ? Engine.LaunchBox.getRating(game) : 0;
    if (!raw) return 0;
    const outOfTen = raw <= 5 ? raw * 2 : raw;
    return Math.round(outOfTen * 10) / 10;
  }

  function classicSourcesLine(game, limit) {
    const seen = new Set();
    const names = [];
    for (const entry of (game && game.downloads) || []) {
      const name = String((entry && entry.sourceName) || "").trim();
      if (!name || seen.has(name)) continue;
      seen.add(name);
      names.push(name);
      if (names.length >= (limit || 8)) break;
    }
    return names.join(" · ");
  }

  function classicGenresLine(game, limit) {
    return ((game && game.genres) || []).slice(0, limit || 4).join(", ");
  }

  function bindClassicImages(root) {
    $$(".classic-cover-img, .classic-main-cover, .classic-spine-img, .classic-clear-logo, .classic-cart-img", root || document).forEach((img) => {
      if (img.dataset.bound === "1") return;
      img.dataset.bound = "1";
      const isAuxiliary = img.classList.contains("classic-spine-img") || img.classList.contains("classic-clear-logo") || img.classList.contains("classic-cart-img");
      const frame = img.closest(".classic-cover, .classic-list-thumb, .classic-poster-cover, .classic-cover-wrapper, .game-hero-cover, .classic-box-spine, .classic-cart-art");
      const id = !isAuxiliary && frame && frame.dataset ? frame.dataset.artId : "";
      let alive = true;
      let timer = 0;
      if (frame && !isAuxiliary) frame.classList.add("is-loading");
      const clearTimer = () => {
        if (timer) window.clearTimeout(timer);
        timer = 0;
      };
      const settle = () => {
        clearTimer();
        if (frame) {
          frame.classList.remove("is-loading");
          frame.classList.add("is-loaded");
        }
      };
      const advance = (markMissing) => {
        if (!alive) return;
        clearTimer();
        const current = img.getAttribute("src") || "";
        if (markMissing && current) CLASSIC_ART_MISSING.add(current);
        const queued = String(img.dataset.artNext || "").split("\n").filter(Boolean);
        if (queued.length) {
          const next = queued.shift();
          img.dataset.artNext = queued.join("\n");
          const backdrop = frame && frame.querySelector ? frame.querySelector(".cover-bg") : null;
          if (backdrop) backdrop.style.backgroundImage = "url('" + next.replace(/'/g, "%27") + "')";
          if (frame) frame.classList.add("has-art");
          img.hidden = false;
          img.src = next;
          watchSlow();
          return;
        }
        alive = false;
        if (isAuxiliary) {
          if (img.classList.contains("classic-spine-img")) {
            const stage = img.closest(".classic-cover-stage");
            if (stage) stage.classList.remove("has-spine");
            if (frame) frame.remove();
          } else if (img.classList.contains("classic-cart-img")) {
            if (frame) frame.remove();
          } else {
            img.remove();
          }
          return;
        }
        if (frame) frame.classList.remove("has-art", "is-loading");
        img.hidden = true;
      };
      // A dead host or a huge scan must not hold an empty card forever: if the
      // image has not decoded in 6s, move to the next candidate.
      const watchSlow = () => {
        clearTimer();
        timer = window.setTimeout(() => {
          if (!alive) return;
          if (img.complete && img.naturalWidth > 0) {
            settle();
            return;
          }
          if (img.naturalWidth > 0) {
            settle();
            return;
          }
          advance(false);
        }, 6000);
      };
      img.addEventListener("load", () => {
        if (!alive) return;
        img.classList.add("loaded");
        settle();
        if (id) CLASSIC_ART_MEMORY.set(id, img.currentSrc || img.src || "");
      });
      img.addEventListener("error", () => {
        advance(true);
      });
      watchSlow();
    });
  }

  const overviewTranslationCache = new Map();

  function autoTranslateOverview(root, overview, currentLang) {
    const translatedEl = root.querySelector("#classicOverviewTranslated");
    const originalEl = root.querySelector("#classicOverviewText");
    if (!translatedEl || !originalEl || !overview) return;
    const targetLang = String(currentLang || "en").split("-")[0].toLowerCase();
    if (targetLang === "en") return;
    const key = targetLang + "|" + overview.slice(0, 2000);
    const apply = (text) => {
      if (!translatedEl.isConnected) return;
      translatedEl.textContent = text;
      translatedEl.hidden = false;
      originalEl.hidden = true;
    };
    if (overviewTranslationCache.has(key)) {
      apply(overviewTranslationCache.get(key));
      return;
    }
    translatedEl.hidden = false;
    translatedEl.textContent = t("classics.translating") + "...";
    originalEl.hidden = true;
    fetch(`https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=${encodeURIComponent(targetLang)}&dt=t&q=${encodeURIComponent(overview.slice(0, 4000))}`)
      .then((r) => r.ok ? r.json() : Promise.reject(new Error("http")))
      .then((data) => {
        const text = Array.isArray(data && data[0]) ? data[0].map((item) => item && item[0] ? item[0] : "").join("") : "";
        if (!text) throw new Error("empty");
        overviewTranslationCache.set(key, text);
        apply(text);
      })
      .catch(() => {
        if (!translatedEl.isConnected) return;
        translatedEl.hidden = true;
        originalEl.hidden = false;
      });
  }

  const CLASSIC_SORTS = [
    { value: "popularity", label: "classics.sortPopularity" },
    { value: "newest", label: "classics.sortNewest" },
    { value: "oldest", label: "classics.sortOldest" },
    { value: "title", label: "classics.sortTitle" },
    { value: "title-desc", label: "classics.sortTitleDesc" },
    { value: "rating", label: "classics.sortRating" },
    { value: "rating-asc", label: "classics.sortRatingAsc" }
  ];

  function classicLayout() {
    const value = state.settings && state.settings.classicsLayout;
    return value === "list" || value === "cards" ? value : "grid";
  }

  function classicThumbUrl(game) {
    const LB = Engine.LaunchBox;
    if (!LB) return "";
    return LB.displayCover ? LB.displayCover(game) : LB.coverUrl(game);
  }

  function classicThumbMarkup(game, className, url) {
    const candidates = url !== undefined
      ? (url ? [url] : [])
      : classicArtCandidates(game, { small: true, legacy: true }).slice(0, 6);
    const art = candidates[0] || "";
    const rest = candidates.slice(1);
    return `<span class="${className}${art ? " has-art" : ""}" data-art-id="${esc(classicArtId(game))}">
      <span class="cover-bg"${art ? ` style="background-image:url('${esc(art)}')"` : ""}></span>
      <span class="cover-fallback">${esc(initials(game && game.title))}</span>
      ${art ? `<img class="classic-cover-img" src="${esc(art)}" alt="" loading="lazy" decoding="async"${rest.length ? ` data-art-next="${esc(rest.join("\n"))}"` : ""}>` : ""}
    </span>`;
  }

  function classicPlatformIcon(game) {
    const source = (game && (game.platformName || game.platform)) || "";
    const id = Engine.LaunchBox && Engine.LaunchBox.normalizePlatform
      ? Engine.LaunchBox.normalizePlatform(source) || String((game && game.platform) || "").toLowerCase()
      : String((game && game.platform) || "").toLowerCase();
    const color = (window.Systems && window.Systems.color && window.Systems.color(id)) || "var(--muted-2)";
    return `<span class="platform-logo" style="--sys-color:${esc(color)}">${icon(systemIcon(id))}</span>`;
  }

  function classicCard(game) {
    const platform = classicPlatformLabel(game);
    const rating = classicRating(game);
    return `<button class="classic-card" type="button" data-action="classic-open" data-id="${esc(game.id)}" data-platform="${esc(game.platform || "")}">
      ${classicCoverMarkup(game)}
      ${rating ? `<span class="classic-card-rating">★ ${esc(rating.toFixed(1))}</span>` : ""}
      <span class="classic-card-body">
        <span class="classic-card-title">${esc(game.title)}</span>
        <span class="classic-card-platform">${classicPlatformIcon(game)}${esc(platform)}</span>
      </span>
    </button>`;
  }

  function classicListRow(game) {
    const rating = classicRating(game);
    const genres = classicGenresLine(game, 4);
    const sources = classicSourcesLine(game, 8);
    const platform = classicPlatformLabel(game);
    return `<button class="classic-list-row" type="button" data-action="classic-open" data-id="${esc(game.id)}" data-platform="${esc(game.platform || "")}">
      ${classicThumbMarkup(game, "classic-list-thumb")}
      <span class="classic-list-main">
        <span class="classic-list-title">${esc(game.title)}</span>
        ${genres ? `<span class="classic-list-genres">${esc(genres)}</span>` : ""}
        ${sources ? `<span class="classic-list-sources">${esc(sources)}</span>` : ""}
      </span>
      <span class="classic-list-side">
        ${rating ? `<span class="badge accent">★ ${esc(rating.toFixed(1))}</span>` : ""}
        ${platform ? `<span class="badge platform-badge">${classicPlatformIcon(game)}${esc(platform)}</span>` : ""}
      </span>
    </button>`;
  }

  function classicPosterCard(game) {
    const rating = classicRating(game);
    const genres = classicGenresLine(game, 4);
    const sources = classicSourcesLine(game, 4);
    const platform = classicPlatformLabel(game);
    return `<button class="classic-poster-card" type="button" data-action="classic-open" data-id="${esc(game.id)}" data-platform="${esc(game.platform || "")}">
      <span class="classic-poster-top">
        <span class="classic-poster-platform">${classicPlatformIcon(game)}${esc(platform)}</span>
        ${rating ? `<span class="classic-poster-rating">★ ${esc(rating.toFixed(1))}</span>` : ""}
      </span>
      ${classicThumbMarkup(game, "classic-poster-cover")}
      <span class="classic-poster-body">
        <span class="classic-poster-title">${esc(game.title)}</span>
        ${genres ? `<span class="classic-poster-genres">${esc(genres)}</span>` : ""}
        ${sources ? `<span class="classic-poster-sources">${esc(sources)}</span>` : ""}
      </span>
    </button>`;
  }

  function classicsResultsMarkup(precomputed) {
    const cs = state.classics;
    const filtered = precomputed || classicFiltered();
    const page = Engine.LaunchBox.paginate(filtered, cs.page, cs.pageSize);
    cs.page = page.page;
    if (!filtered.length) {
      return `<div class="empty-state">
        ${ART && ART.emptySearch ? ART.emptySearch() : ""}
        <h3>${esc(t("classics.emptyTitle"))}</h3>
        <p>${esc(t("classics.emptyHint"))}</p>
      </div>`;
    }
    const layout = classicLayout();
    const body = layout === "list"
      ? `<div class="classic-list">${page.items.map(classicListRow).join("")}</div>`
      : layout === "cards"
        ? `<div class="classic-poster-grid">${page.items.map(classicPosterCard).join("")}</div>`
        : `<div class="classic-grid">${page.items.map(classicCard).join("")}</div>`;
    return `${body}
      <nav class="classics-pager" aria-label="Pagination">
        <button class="btn btn-sm" type="button" data-action="classic-page" data-page="${page.page - 1}" ${page.page <= 1 ? "disabled" : ""}>${esc(t("classics.prev"))}</button>
        <span class="badge">${esc(t("classics.page", { page: page.page, pages: page.pages }))}</span>
        <button class="btn btn-sm" type="button" data-action="classic-page" data-page="${page.page + 1}" ${!page.hasMore ? "disabled" : ""}>${esc(t("classics.next"))}</button>
      </nav>`;
  }

  function refreshClassicsGrid() {
    const results = $("#classicsResults");
    if (!results) {
      renderView();
      return;
    }
    const filtered = classicFiltered();
    results.innerHTML = classicsResultsMarkup(filtered);
    bindClassicImages(results);
    const count = $("#classicsCount");
    if (count) count.textContent = t("classics.count", { count: fmtNum(filtered.length) });
    const cs = state.classics;
    const current = CLASSIC_SORTS.find((option) => option.value === cs.sort) || CLASSIC_SORTS[0];
    const label = $("#classicSortLabel");
    if (label) label.textContent = t(current.label);
    $$('[data-action="classic-sort-set"]').forEach((button) => {
      const active = button.dataset.sort === cs.sort;
      button.classList.toggle("active", active);
      button.setAttribute("aria-selected", active ? "true" : "false");
    });
    $$('[data-action="classic-layout"]').forEach((button) => {
      button.classList.toggle("active", button.dataset.layout === classicLayout());
    });
  }

  function applyClassicFilterVisibility(section) {
    const list = document.querySelector(`[data-filter-list="${section}"]`);
    if (!list) return;
    const search = document.querySelector(`[data-classic-filter-search="${section}"]`);
    const query = search ? String(search.value || "").trim().toLocaleLowerCase("en-US") : "";
    list.innerHTML = classicFilterRowsMarkup(section, 250, query);
  }

  function closeClassicSortMenu() {
    const menu = $("#classicSortMenu");
    const button = $('[data-action="classic-sort-toggle"]');
    if (menu && !menu.hidden) menu.hidden = true;
    if (button) button.setAttribute("aria-expanded", "false");
  }

  // NOTE: The active `bindClassicsEvents` implementation is defined below.
  // Keeping only one binder avoids duplicate listeners and extra work.

  function classicBrandOf(name) {
    const value = String(name || "").toLocaleLowerCase("en-US");
    if (/sony|playstation|psp|ps vita|psvita/.test(value)) return "sony";
    if (/nintendo|game boy|famicom|wii|gamecube|\bn64\b|\bds\b|3ds/.test(value)) return "nintendo";
    if (/sega|genesis|mega drive|dreamcast|saturn|game gear|master system/.test(value)) return "sega";
    return "other";
  }

  function classicSourceOptions(games) {
    const counts = new Map();
    for (const game of games || []) {
      const seen = new Set();
      for (const entry of game.downloads || []) {
        const name = String((entry && entry.sourceName) || "").trim();
        if (!name || seen.has(name)) continue;
        seen.add(name);
        counts.set(name, (counts.get(name) || 0) + 1);
      }
    }
    return Array.from(counts, ([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, "en"));
  }

  function classicFilterRow(kind, value, label, count, selected, brand) {
    return `<label class="cfilter-row" data-name="${esc(String(label).toLocaleLowerCase("en-US"))}"${brand ? ` data-brand="${esc(brand)}"` : ""}>
      <input type="checkbox" data-classic-filter="${esc(kind)}" data-value="${esc(value)}" ${selected.has(value) ? "checked" : ""}>
      <span class="cfilter-box" aria-hidden="true">${icon("i-check")}</span>
      <span class="cfilter-label">${esc(label)}</span>
      <b>${fmtNum(count)}</b>
    </label>`;
  }

  function classicFilterSection(key, title, total, inner) {
    const cs = state.classics;
    return `<details class="cfilter" data-section="${esc(key)}" ${cs.openSections.has(key) ? "open" : ""}>
      <summary class="cfilter-head">
        <span class="cfilter-title">${esc(title)}</span>
        <span class="cfilter-count">${fmtNum(total)}</span>
        ${icon("i-chevron-down", "cfilter-chevron")}
      </summary>
      <div class="cfilter-body">${inner}</div>
    </details>`;
  }

  function classicFilterSearch(key) {
    return `<input class="input cfilter-search" type="search" data-classic-filter-search="${esc(key)}" placeholder="${esc(t("classics.filterPlaceholder"))}" autocomplete="off" spellcheck="false">`;
  }

  function classicFilterRowsMarkup(section, limit, query) {
    const cs = state.classics;
    const options = (cs.filterOptions && cs.filterOptions[section]) || [];
    const brand = section === "platforms" ? cs.platformBrand : "all";
    const selected = cs[section] instanceof Set ? cs[section] : new Set();
    const needle = String(query || "").trim().toLocaleLowerCase("en-US");
    const rows = [];
    for (const entry of options) {
      if (brand !== "all" && section === "platforms" && classicBrandOf(entry.name) !== brand) continue;
      if (needle && !String(entry.name).toLocaleLowerCase("en-US").includes(needle)) continue;
      const value = section === "platforms" ? entry.id : entry.name;
      rows.push(classicFilterRow(section, value, entry.name, entry.count, selected));
      if (rows.length >= (limit || 250)) break;
    }
    return rows.join("");
  }

  function classicSortMarkup() {
    const cs = state.classics;
    const current = CLASSIC_SORTS.find((option) => option.value === cs.sort) || CLASSIC_SORTS[0];
    return `<div class="classic-sort-wrap">
      <button class="classic-sort-btn" type="button" data-action="classic-sort-toggle" aria-haspopup="listbox" aria-expanded="false">
        ${icon("i-sort")}
        <span id="classicSortLabel">${esc(t(current.label))}</span>
        ${icon("i-chevron-down", "sort-chevron")}
      </button>
      <div class="classic-sort-menu" id="classicSortMenu" role="listbox" hidden>
        ${CLASSIC_SORTS.map((option) => `<button class="classic-sort-option${option.value === cs.sort ? " active" : ""}" type="button" role="option" aria-selected="${option.value === cs.sort}" data-action="classic-sort-set" data-sort="${esc(option.value)}">
          <span>${esc(t(option.label))}</span>
          ${option.value === cs.sort ? icon("i-check") : ""}
        </button>`).join("")}
      </div>
    </div>`;
  }

  function classicLayoutMarkup() {
    const layout = classicLayout();
    const button = (value, iconName, labelKey) => `<button type="button" class="${layout === value ? "active" : ""}" data-action="classic-layout" data-layout="${value}" title="${esc(t(labelKey))}" aria-label="${esc(t(labelKey))}">${icon(iconName)}</button>`;
    return `<div class="segmented classic-layout-toggle" role="group" aria-label="${esc(t("classics.viewGrid"))}">
      ${button("grid", "i-grid", "classics.viewGrid")}
      ${button("list", "i-list", "classics.viewList")}
      ${button("cards", "i-card", "classics.viewCards")}
    </div>`;
  }

  function classicSelectMarkup(kind, labelKey, options, cs) {
    const selected = (cs.draft && cs.draft[kind]) || cs[kind];
    const current = selected && selected.size === 1 ? [...selected][0] : "";
    return `<label class="cf-select">
      <span>${esc(t(labelKey))}</span>
      <select class="select" data-classic-select="${esc(kind)}">
        <option value="">${esc(t("common.all"))}</option>
        ${(options || []).slice(0, 250).map((entry) => {
          const value = kind === "platforms" ? entry.id : entry.name;
          return `<option value="${esc(value)}"${String(value) === String(current) ? " selected" : ""}>${esc(entry.name)} (${fmtNum(entry.count)})</option>`;
        }).join("")}
      </select>
    </label>`;
  }

  function classicsLoadingMarkup() {
    const card = `<div class="m3-skeleton-card" aria-hidden="true">
      <div class="m3-skeleton m3-skeleton-media"></div>
      <div class="m3-skeleton m3-skeleton-title"></div>
      <div class="m3-skeleton m3-skeleton-text"></div>
      <div class="m3-skeleton m3-skeleton-text" style="width:62%"></div>
    </div>`;
    return `<div class="m3-loading-block" role="status" aria-live="polite">
      <div class="m3-loading-status"><span class="md-circular-progress" aria-hidden="true"></span><span>${esc(t("classics.loading"))}</span></div>
      <div class="m3-skeleton-grid" aria-hidden="true">${card.repeat(8)}</div>
    </div>`;
  }

  function renderClassics() {
    // The GamesDB art index is 18 MB and parsing it blocks the first paint.
    // Start it during idle time, then re-render the grid when it lands.
    if (!window.CLASSICS_MEDIA && !classicsMediaPromise) {
      const loadWhenIdle = () => {
        loadClassicsMedia().then(() => {
          if (state.view === "classics" && window.CLASSICS_MEDIA) refreshClassicsGrid();
        });
      };
      if (typeof window.requestIdleCallback === "function") {
        window.requestIdleCallback(loadWhenIdle, { timeout: 2500 });
      } else {
        window.setTimeout(loadWhenIdle, 900);
      }
    }
    const cs = state.classics;
    const head = `<section class="view-head classics-head">
      <div class="classics-head-main">
        <span class="kicker"><span class="dot"></span>${esc(t("classics.eyebrow"))}</span>
        <h1>${esc(t("classics.title"))}</h1>
        <p>${esc(t("classics.subtitle"))}</p>
      </div>
      <div class="classics-searchbar">
        <label class="classics-search-field">
          ${icon("i-search")}
          <input id="classicsSearch" class="input" type="search" autocomplete="off" spellcheck="false" placeholder="${esc(t("classics.searchPlaceholder"))}" value="${esc(cs.draft && cs.draft.query !== undefined ? cs.draft.query : cs.query)}">
        </label>
        <button class="btn btn-primary" type="button" data-action="classic-search">${icon("i-search")} ${esc(t("common.search"))}</button>
      </div>
    </section>
    ${ART && ART.shelfDivider ? `<div class="classics-divider">${ART.shelfDivider()}</div>` : ""}`;
    if (!Engine.LaunchBox) {
      return head + classicsLoadingMarkup();
    }
    if (!cs.ready) {
      return head + classicsLoadingMarkup();
    }

    if (!cs.filterOptions) {
      cs.filterOptions = {
        platforms: Engine.LaunchBox.platformOptions(cs.games),
        genres: Engine.LaunchBox.optionSet(cs.games, "genres"),
        developers: Engine.LaunchBox.optionSet(cs.games, "developer"),
        publishers: Engine.LaunchBox.optionSet(cs.games, "publisher"),
        sources: classicSourceOptions(cs.games)
      };
    }
    const { platforms: platformItems, genres: genreOptions, developers: developerOptions,
      publishers: publisherOptions, sources: sourceOptions } = cs.filterOptions;

    const brands = ["all", "sony", "nintendo", "sega", "other"];
    const draftBrand = (cs.draft && cs.draft.platformBrand) || cs.platformBrand;
    const tabs = brands.map((brand) => `<button class="cfilter-tab${draftBrand === brand ? " active" : ""}" type="button" data-action="classic-brand" data-brand="${brand}">${esc(t("classics.brand." + brand))}</button>`).join("");
    const filterBar = `<div class="classics-filterbar panel">
      ${classicSelectMarkup("platforms", "classics.platform", platformItems, cs)}
      ${classicSelectMarkup("genres", "classics.genres", genreOptions, cs)}
      ${classicSelectMarkup("sources", "classics.downloadSources", sourceOptions, cs)}
      ${classicSelectMarkup("developers", "classics.developers", developerOptions, cs)}
      ${classicSelectMarkup("publishers", "classics.publishers", publisherOptions, cs)}
      <label class="cf-select">
        <span>${esc(t("classics.sortBy"))}</span>
        <select class="select" data-classic-sort>
          ${CLASSIC_SORTS.map((option) => `<option value="${esc(option.value)}"${option.value === cs.sort ? " selected" : ""}>${esc(t(option.label))}</option>`).join("")}
        </select>
      </label>
      <div class="cfilter-tabs" role="tablist">${tabs}</div>
      <button class="text-btn cf-clear" type="button" data-action="classic-clear-filters">${esc(t("common.clearAll"))}</button>
    </div>`;

    const filtered = classicFiltered();
    const total = filtered.length;
    const resultsHtml = classicsResultsMarkup(filtered);
    return `${head}
      ${filterBar}
      <div class="classics-layout classics-layout-wide">
        <section class="classics-content">
          <div class="classics-toolbar">
            <span class="badge accent" id="classicsCount">${esc(t("classics.count", { count: fmtNum(total) }))}</span>
            <div class="classics-toolbar-actions">
              ${classicSortMarkup()}
              ${classicLayoutMarkup()}
            </div>
          </div>
          <div id="classicsResults">${resultsHtml}</div>
        </section>
      </div>`;
  }

  function bindClassicsEvents(root) {
    const search = $("#classicsSearch", root || document);
    if (search) {
      search.addEventListener("input", (event) => {
        if (!state.classics.draft) return;
        state.classics.draft.query = String(event.target.value || "").trim();
      });
    }
    bindClassicImages(root);
  }

  function classicDownloadsFor(game, region) {
    const manager = state.downloadCatalog;
    const indexed = manager ? manager.getIndex() : [];
    const bundled = Array.isArray(game && game.downloads) ? game.downloads : [];
    const items = indexed.concat(bundled);
    return Engine.LaunchBox.groupDiscs(Engine.LaunchBox.downloadsForGame(game, items, { region }));
  }

  function mothdexRegionId(region) {
    const map = { usa: "us", us: "us", europe: "eu", eu: "eu", japan: "jp", jp: "jp", jpn: "jp", world: "other", other: "other" };
    const key = String(region || "").toLowerCase();
    return map[key] || null;
  }

  function mothdexPlatformId(game) {
    const raw = String((game && (game.platform || game.platformName || game.system)) || "").trim();
    if (!raw) return null;
    const LB = Engine.LaunchBox;
    const normalized = LB && LB.normalizePlatform ? LB.normalizePlatform(raw) : raw.toLowerCase().replace(/[^a-z0-9]+/g, "");
    const aliases = {
      sfc: "snes", superfamicom: "snes", super_nintendo: "snes", snes: "snes",
      famicom: "nes", nes: "nes",
      gba: "gba", gameboyadvance: "gba",
      gamecube: "gc", ngc: "gc", gc: "gc",
      ps1: "psx", playstation: "psx", psx: "psx",
      ps2: "ps2", playstation2: "ps2",
      sega: "genesis", genesis: "genesis", megadrive: "genesis"
    };
    const key = String(normalized || raw.toLowerCase()).replace(/[^a-z0-9]+/g, "");
    return aliases[key] || aliases[normalized] || normalized || null;
  }

  function mothdexMatchesGame(item, title, platform, alternatives) {
    if (!item || !item.title) return false;
    const LB = Engine.LaunchBox;
    if (!LB || !LB.matchesGameTitle) return false;
    if (item.itemKind === "dlc" || item.itemKind === "update") return false;
    if (!LB.matchesGameTitle(title, item.title, alternatives || [])) return false;
    const itemPlatform = mothdexPlatformId({ platform: item.platform || "" });
    if (platform && itemPlatform && itemPlatform !== "unknown" && itemPlatform !== platform) return false;
    return true;
  }

  async function loadMothdexLinks(game, region) {
    const Mothdex = window.RomShelfMothdex;
    const manager = state.downloadCatalog;
    const detail = state.classics.detail;
    if (!Mothdex || !manager || !detail || !game) {
      if (detail) {
        detail.mothdexBusy = false;
        refreshClassicDownloads();
      }
      return;
    }
    const sources = manager.listSources().filter((s) => s.type === "mothdex" || Mothdex.isMothdexUrl(s.url)).filter((s) => s.isEnabled !== false);
    if (!sources.length) return;
    const platform = mothdexPlatformId(game);
    const regionId = mothdexRegionId(region);
    const title = game.baseTitle || game.title || "";
    try {
      const results = await Promise.all(sources.map((source) => Mothdex.search(Object.assign({}, source, {
        filters: Object.assign({}, source.filters || {}, {
          search_key: title,
          platforms: platform ? [platform] : undefined,
          regions: regionId ? [regionId] : undefined
        })
      }), { max_results: 100 }).catch(() => ({ results: [] }))));
      const raw = [];
      for (const result of results) {
        for (const entry of (result && result.results) || []) raw.push(...Mothdex.toRawDownloadItems(entry));
      }
      // Keep only entries whose title still matches this game after search.
      // Search APIs can return sequels/spin-offs; never show those as this game.
      const key = Engine.LaunchBox.normalizeTitle(title).replace(/\s+/g, "");
      const wantedPlatform = platform ? platform : null;
      const alternatives = (game.alternates || game.alternativeNames || []).map((alt) => typeof alt === "string" ? alt : alt.name).filter(Boolean);
      const matchingRaw = raw.filter((item) => mothdexMatchesGame(item, title, platform, alternatives));
      detail.mothdex = matchingRaw.map((item) => ({
        title: item.title,
        uris: item.uris,
        fileSize: item.fileSize,
        sizeBytes: Number(item.fileSize) || 0,
        sizeStr: item.size_str || "",
        platform: item.platform || wantedPlatform || "",
        sourceName: "Mothdex",
        sourceUrl: item.sourceUrl || "",
        sourceId: "mothdex-live",
        slug: item.slug || "",
        serial: item.serial || "",
        regions: Array.isArray(item.regions) ? item.regions : [],
        coverUrl: item.cover_url || "",
        link: item.link || null,
        itemKind: "base",
        baseGameKey: key,
        sequelNumber: 1,
        tokens: []
      })).filter((item) => item.uris && item.uris.length);
    } catch (_) {
      // Mothdex is additive; existing links keep working offline.
    }
    detail.mothdexBusy = false;
    refreshClassicDownloads();
  }

  /* Classify a download row by what its file/title says. The second column of
     the game page lists updates, DLC and specific versions; everything else
     stays in the main game column. */
  function classicDownloadExtraKind(item) {
    if (!item) return "";
    const explicit = String(item.itemKind || item.kind || item.type || "").toLowerCase();
    if (explicit === "dlc") return "dlc";
    if (explicit === "update") return "update";
    const link = item.link || {};
    const text = [
      item.title,
      item.filename,
      link.filename,
      ...(Array.isArray(item.uris) ? item.uris.map((uri) => {
        try {
          return decodeURIComponent(String(uri).split("/").pop() || "");
        } catch (_) {
          return String(uri).split("/").pop() || "";
        }
      }) : [])
    ].filter(Boolean).join(" ").toLowerCase();
    if (/\bdlc\b|\badd-?on\b|downloadable content/.test(text)) return "dlc";
    if (/\bupdate\b|\bpatch\b/.test(text)) return "update";
    if (/\[v\d|\(v\d|\bv\d+(?:\.\d+)+\b|\brev(?:ision)?\s*\d|\brev\s*[a-z0-9]\b|\bbeta\b|\bproto(?:type)?\b|\bsample\b|\bdemo\b/.test(text)) {
      return "version";
    }
    return "";
  }

  function classicDownloadRowMarkup(entry) {
    const item = entry.item;
    const index = entry.index;
    const links = (item.uris || [])
      .map((uri, uriIndex) => ({ uri: downloadUri(uri), index: uriIndex }))
      .filter((link) => link.uri);
    const isMothdex = entry.source === "mothdex";
    const linkMeta = item.link || {};
    const kindBadge = entry.kind === "dlc"
      ? `<span class="badge accent">${esc(t("classics.dlc"))}</span>`
      : entry.kind === "update"
        ? `<span class="badge blue">${esc(t("extras.updates"))}</span>`
        : entry.kind === "version"
          ? `<span class="badge amber">${esc(t("download.versions"))}</span>`
          : "";
    const meta = isMothdex
      ? [
          linkMeta.filename || (links[0] && links[0].uri ? (links[0].uri.split("/").pop() || "") : ""),
          linkMeta.format || "",
          linkMeta.source_name || item.sourceName || "",
          linkMeta.size_str || indexedSizeLabel(item),
          (Array.isArray(item.regions) && item.regions.length ? item.regions.join("/") : ""),
          item.platform || ""
        ].filter(Boolean).map((value) => `<span class="badge">${esc(value)}</span>`).join("")
      : [
          (Engine.LaunchBox.regionFromTitle(item.title) || item.region)
            ? `<span class="badge">${esc(Engine.LaunchBox.regionFromTitle(item.title) || item.region)}</span>`
            : "",
          indexedSizeLabel(item) ? Engine.Bidi.size(indexedSizeLabel(item), "bidi-size") : "",
          `<span class="badge accent">${esc(item.sourceName || downloadSourceName(item.sourceId))}</span>`
        ].filter(Boolean).join("");
    return `<div class="classic-dl-row${isMothdex ? " mothdex-row" : ""}">
      <div class="classic-dl-main">
        ${Engine.Bidi.title(item.title, "classic-dl-title")}
        <div class="dl-row-meta">
          ${kindBadge}
          ${meta}
          ${isMothdex ? `<span class="badge accent">Mothdex</span>` : ""}
        </div>
      </div>
      ${links.map((link) => `<div class="classic-dl-links">
        ${Engine.Bidi.ltr(link.uri, "dl-link-url")}
        <button class="icon-btn sm" type="button" data-action="classic-copy" data-index="${index}" data-uri="${link.index}" title="${esc(t("download.copyLink"))}">${icon("i-copy")}</button>
        <button class="btn btn-sm btn-primary" type="button" data-action="classic-download" data-index="${index}" data-uri="${link.index}">${icon("i-download")} ${esc(t("common.download"))}</button>
      </div>`).join("")}
    </div>`;
  }

  /* Build one stable item order (detail.flat) and split it into the main game
     column and the updates/DLC/versions column. Indices stay valid for the
     copy/download handlers because every row is assigned exactly once. */
  function planClassicDownloads() {
    const detail = state.classics.detail;
    const plan = {
      flat: [],
      baseGroups: [],
      mothdexBase: [],
      extras: { dlc: [], update: [], version: [] },
      baseCount: 0,
      extrasCount: 0
    };
    if (!detail) return plan;

    const pushEntry = (item, kind, source) => {
      const index = plan.flat.push(item) - 1;
      return { item, index, kind, source };
    };

    (detail.groups || []).forEach((group) => {
      const base = [];
      (group.items || []).forEach((item) => {
        const kind = classicDownloadExtraKind(item);
        if (kind) {
          plan.extras[kind].push(pushEntry(item, kind, "index"));
        } else {
          const index = plan.flat.push(item) - 1;
          base.push({ item, index, kind: "", source: "index" });
        }
      });
      if (base.length) {
        plan.baseGroups.push({ label: group.label, disc: group.disc, items: base });
      }
    });

    (detail.mothdex || []).forEach((item) => {
      const kind = classicDownloadExtraKind(item);
      if (kind) {
        plan.extras[kind].push(pushEntry(item, kind, "mothdex"));
      } else {
        plan.mothdexBase.push(pushEntry(item, "", "mothdex"));
      }
    });

    plan.baseCount = plan.baseGroups.reduce((sum, group) => sum + group.items.length, 0) + plan.mothdexBase.length;
    plan.extrasCount = plan.extras.dlc.length + plan.extras.update.length + plan.extras.version.length;
    detail.flat = plan.flat;
    return plan;
  }

  function mothdexStatusMarkup(detail) {
    if (detail && detail.mothdexBusy) return t("common.loading");
    return t("classics.mothdexEmpty");
  }

  function gameSearchTitle(game) {
    const raw = String((game && (game.baseTitle || game.title)) || "").trim();
    const cleaned = raw
      .replace(/\s*[\(\[][^\)\]]*[\)\]]\s*/g, " ")
      .replace(/\.(zip|7z|rar|iso|nsp|xci|cso)$/i, "")
      .replace(/\s+/g, " ")
      .trim();
    return cleaned || raw;
  }

  function gameWebSourcesMarkup(game) {
    const title = gameSearchTitle(game);
    const platform = String((game && (game.platformName || game.platform)) || "");
    const rows = GAME_WEB_SOURCES.map((source) => {
      const href = source.url(title, platform);
      if (!href) return "";
      return `<a class="game-source-row" href="${esc(href)}" target="_blank" rel="noopener noreferrer" title="${esc(source.name + " · " + title)}">
        <span class="game-source-icon">${icon(source.icon)}</span>
        <span class="game-source-body">
          <strong>${esc(source.name)}</strong>
          <small>${esc(source.host)}</small>
        </span>
        <span class="game-source-open">${icon("i-external")}</span>
      </a>`;
    }).filter(Boolean).join("");
    return `<section class="classic-disc external-game-sources">
      <h4>${icon("i-globe")} ${esc(t("classics.gameSources"))}</h4>
      <p class="pane-note">${esc(t("classics.gameSourcesHint"))}</p>
      <div class="game-source-list">${rows}</div>
    </section>`;
  }

  function classicBaseDownloadsMarkup(plan) {
    const detail = state.classics.detail;
    if (!detail) return "";
    const groups = plan.baseGroups.map((group) => `
      <section class="classic-disc">
        ${group.label ? `<h4>${esc(t("classics.disc", { number: group.disc }))}</h4>` : ""}
        ${group.items.map(classicDownloadRowMarkup).join("")}
      </section>`).join("");
    const mothdex = `<section class="classic-disc mothdex-links">
      <h4>${icon("i-globe")} Mothdex</h4>
      ${plan.mothdexBase.map(classicDownloadRowMarkup).join("")}
      ${plan.mothdexBase.length ? "" : `<p class="pane-note mothdex-status">${esc(mothdexStatusMarkup(detail))}</p>`}
    </section>`;
    const hasAnything = plan.baseGroups.length || plan.mothdexBase.length;
    return (hasAnything ? groups : `<p class="pane-note">${esc(t("classics.noDownloads"))}</p>`)
      + mothdex
      + gameWebSourcesMarkup(detail.game);
  }

  function classicExtrasDownloadsMarkup(plan) {
    const groups = [
      ["dlc", "i-layers", t("classics.dlc")],
      ["update", "i-refresh", t("extras.updates")],
      ["version", "i-tag", t("download.versions")]
    ];
    const body = groups.map(([kind, iconName, label]) => {
      const items = plan.extras[kind];
      if (!items.length) return "";
      return `<section class="classic-disc classic-extras-group" data-kind="${kind}">
        <h4>${icon(iconName)} ${esc(label)} <span class="badge">${fmtNum(items.length)}</span></h4>
        ${items.map(classicDownloadRowMarkup).join("")}
      </section>`;
    }).filter(Boolean).join("");
    return body || `<p class="pane-note">${esc(t("classics.noExtras"))}</p>`;
  }

  function hackSourcesMarkup() {
    return HACK_SOURCES.map((source) => `
      <a class="hack-source" href="${esc(source.url)}" target="_blank" rel="noopener noreferrer">
        <span class="hack-source-icon">${icon(source.icon)}</span>
        <span class="hack-source-body">
          <strong>${esc(source.name)}</strong>
          <small>${esc(t(source.noteKey))}</small>
        </span>
        <span class="hack-source-open">${icon("i-external")}</span>
      </a>`).join("");
  }

  function refreshClassicDownloads() {
    const detail = state.classics.detail;
    if (!detail) return;
    detail.groups = classicDownloadsFor(detail.game, state.classics.detailRegion);
    const plan = planClassicDownloads();
    const base = $("#classicDownloads");
    if (base) base.innerHTML = classicBaseDownloadsMarkup(plan);
    const extras = $("#classicExtras");
    if (extras) extras.innerHTML = classicExtrasDownloadsMarkup(plan);
    const pane = $("#classicExtrasPane");
    if (pane) pane.hidden = plan.extrasCount === 0;
    const split = $("#classicDownloadsSplit");
    if (split) split.classList.toggle("has-extras", plan.extrasCount > 0);
    const baseCount = $("#classicBaseCount");
    if (baseCount) baseCount.textContent = fmtNum(plan.baseCount);
    const extrasCount = $("#classicExtrasCount");
    if (extrasCount) extrasCount.textContent = fmtNum(plan.extrasCount);
  }

  function scheduleMothdexLinks() {
    const detail = state.classics.detail;
    if (!detail || !detail.game) return;
    loadMothdexLinks(detail.game, state.classics.detailRegion);
  }

  function mergeGameData(primary, fallback) {
    const result = Object.assign({}, primary || {});
    for (const [key, value] of Object.entries(fallback || {})) {
      const current = result[key];
      const empty = current === undefined || current === null || current === "" ||
        (Array.isArray(current) && !current.length) || (typeof current === "number" && !current);
      if (empty && value !== undefined && value !== null && value !== "" &&
          !(Array.isArray(value) && !value.length)) result[key] = value;
    }
    return result;
  }

  function withTimeout(promise, ms, fallback) {
    return Promise.race([
      Promise.resolve(promise).catch(() => fallback),
      new Promise((resolve) => window.setTimeout(() => resolve(fallback), ms))
    ]);
  }

  async function applyDataSource(found) {
    if (!found) return found;
    const mode = Number((state.settings || {}).dataSource) || 1;
    if (mode === 1) return Object.assign({}, found, { __source: "launchbox" });

    const lang = state.lang || (state.settings && state.settings.locale) || "en";

    // IGDB is used silently when the build/user already has an app token.
    // It is never required: the automatic public engine covers the rest.
    let igdbRecord = null;
    if (IGDB && IGDB.search) {
      try {
        igdbRecord = await withTimeout(IGDB.search(found.title, state.settings || {}), 4500, null);
      } catch (_) {
        igdbRecord = null;
      }
    }
    const igdbComplete = !!(igdbRecord && IGDB.isComplete && IGDB.isComplete(igdbRecord));

    let autoRecord = null;
    if (!igdbComplete && META && META.enrich) {
      try {
        autoRecord = await withTimeout(
          META.enrich(found.title, found.platformName || found.platform, { lang, timeout: 7000 }),
          7500,
          null
        );
      } catch (_) {
        autoRecord = null;
      }
    }

    let external = null;
    if (igdbRecord) external = mergeGameData(igdbRecord, autoRecord || {});
    else if (autoRecord) external = mergeGameData(autoRecord, {});
    if (!external) return Object.assign({}, found, { __source: "launchbox" });

    // A public Wikipedia thumbnail fills games that have no LaunchBox art at
    // all. It is only a URL — no image bytes are written to the device.
    if (autoRecord && autoRecord.image && !(Engine.LaunchBox && Engine.LaunchBox.displayCover(found))) {
      external.cover = autoRecord.image;
      if (!external.boxFront || !external.boxFront.length) external.boxFront = [autoRecord.image];
    }

    external.__source = igdbRecord ? "igdb" : "auto";
    let merged;
    if (mode === 2) merged = mergeGameData(external, found);
    else if (mode === 3) merged = (IGDB && IGDB.isComplete && IGDB.isComplete(found))
      ? Object.assign({}, found, { __source: "launchbox" })
      : mergeGameData(found, external);
    else merged = igdbComplete ? mergeGameData(external, found) : mergeGameData(found, external);

    // The local catalogue always owns identity + download mapping.
    merged.id = found.id;
    merged.title = found.title;
    merged.platform = found.platform;
    merged.downloads = found.downloads;
    merged.__source = external.__source;
    return merged;
  }

  /* Every section of the game page can be collapsed independently. The header
     stays visible; its content is wrapped once so later async fills (saves,
     cheats, Mothdex links) remain inside the collapsible body. */
  function initClassicSections(root) {
    const makeToggle = (host, head) => {
      head.classList.add("section-toggle");
      head.setAttribute("role", "button");
      head.tabIndex = 0;
      head.setAttribute("aria-expanded", "true");
      const button = document.createElement("button");
      button.type = "button";
      button.className = "section-toggle-btn";
      button.innerHTML = icon("i-chevron-down", "section-chevron");
      const toggle = () => {
        const collapsed = host.classList.toggle("is-collapsed");
        head.setAttribute("aria-expanded", String(!collapsed));
        button.setAttribute("aria-label", t(collapsed ? "common.showAll" : "common.showLess"));
      };
      button.setAttribute("aria-label", t("common.showLess"));
      head.addEventListener("click", (event) => {
        if (event.target.closest("button, a, select, input, textarea, label")) return;
        toggle();
      });
      head.addEventListener("keydown", (event) => {
        if (event.key !== "Enter" && event.key !== " ") return;
        if (event.target !== head) return;
        event.preventDefault();
        toggle();
      });
      button.addEventListener("click", toggle);
      head.appendChild(button);
    };

    const wrap = (host, head) => {
      if (!host || !head || host.querySelector(":scope > .section-collapse")) return;
      const body = document.createElement("div");
      body.className = "section-collapse";
      Array.from(host.childNodes).forEach((node) => {
        if (node !== head) body.appendChild(node);
      });
      host.appendChild(body);
      makeToggle(host, head);
    };

    root.querySelectorAll(".classic-section").forEach((section) => {
      wrap(section, section.querySelector(":scope > .classic-section-head"));
    });
    root.querySelectorAll(".game-downloads-pane, .game-extras-pane, .game-hacks-pane").forEach((pane) => {
      wrap(pane, pane.querySelector(":scope > .pane-head"));
    });
  }

  async function openClassicGame(id, platform) {
    await withTimeout(loadClassicsMedia(), 25000, null);
    const wantedPlatform = String(platform || "");
    let game = state.classics.games.find((entry) =>
      String(entry.id) === String(id) &&
      (!wantedPlatform || String(entry.platform || "") === wantedPlatform)
    ) || state.classics.games.find((entry) => String(entry.id) === String(id));
    if (!game || !Engine.LaunchBox) return;
    game = await applyDataSource(game);
    if (!game) return;
    const cs = state.classics;
    cs.detail = {
      game,
      groups: classicDownloadsFor(game, cs.detailRegion),
      flat: [],
      mothdex: [],
      mothdexBusy: true
    };
    const rating = Number(game.rating) || 0;
    const votes = Number(game.votes) || 0;
    const LB = Engine.LaunchBox;
    
    // Merge the lazy-loaded GamesDB supplement so every available artwork is shown.
    const detailGame = LB.withExtraMedia ? LB.withExtraMedia(game) : game;
    const boxFronts = LB.getBoxFront ? LB.getBoxFront(detailGame) : [];
    const boxSpines = LB.getBoxSpine ? LB.getBoxSpine(detailGame) : [];
    const clearLogos = LB.getClearLogo ? LB.getClearLogo(detailGame) : [];
    const screenshotTitles = LB.getScreenshotTitle ? LB.getScreenshotTitle(detailGame) : [];
    const screenshotGameplay = LB.getScreenshotGameplay ? LB.getScreenshotGameplay(detailGame) : [];
    const fanartBackgrounds = LB.getFanartBackground ? LB.getFanartBackground(detailGame) : [];
    const banners = LB.getBanner ? LB.getBanner(detailGame) : [];
    const cartFronts = LB.getCartFront ? LB.getCartFront(detailGame) : [];
    const cartArts = LB.getFanartCartFront ? LB.getFanartCartFront(detailGame) : [];
    const discArts = LB.getDisc ? LB.getDisc(detailGame) : [];

    const expandArt = (urls, width) => {
      const out = [];
      for (const u of urls || []) {
        if (!u) continue;
        const p = coverThumbUrl(u, width);
        if (p && out.indexOf(p) === -1) out.push(p);
        if (out.indexOf(u) === -1) out.push(u);
      }
      return out;
    };

    const spineCandidates = expandArt(boxSpines, 240).slice(0, 6);
    const boxSpine = spineCandidates[0] || "";
    const boxSpineRest = spineCandidates.slice(1);

    const sideArtRaw = [...new Set([...cartFronts, ...cartArts, ...discArts])];
    const sideArtCandidates = expandArt(sideArtRaw, 560).slice(0, 8);
    const sideArt = sideArtCandidates[0] || "";
    const sideArtRest = sideArtCandidates.slice(1);

    const heroBackdrop = banners[0] || fanartBackgrounds[0] || "";
    const videoUrl = LB.getVideoUrl ? LB.getVideoUrl(game) : "";
    const platformName = LB.getPlatformName ? LB.getPlatformName(game) : (game.platformName || "");
    const genres = LB.getGenres ? LB.getGenres(game) : (game.genres || []);
    const overview = LB.getOverview ? LB.getOverview(game) : (game.overview || "");
    const apiRating = LB.getRating ? LB.getRating(game) : rating;
    const releaseYear = LB.getReleaseYear ? LB.getReleaseYear(game) : (game.year || 0);
    const totalVotes = LB.getTotalVotes ? LB.getTotalVotes(game) : votes;
    
    // Box - Front first, then Libretro boxart; never Fanart - Background when Box - Front exists.
    const mainCoverCandidates = classicArtCandidates(detailGame).slice(0, 6);
    const mainCover = mainCoverCandidates[0] || "";
    const mainCoverRest = mainCoverCandidates.slice(1);

    const clearLogoCandidates = expandArt(clearLogos, 480).slice(0, 4);
    const clearLogo = clearLogoCandidates[0] || "";
    const clearLogoRest = clearLogoCandidates.slice(1);
    
    // Community ratings are 5-point on GamesDB; show them out of 10.
    const ratingOutOf10 = apiRating ? (apiRating <= 5 ? apiRating * 2 : apiRating) : 0;
    const sourceLabel = game.__source === "igdb" ? t("classics.sourceIgdb")
      : game.__source === "auto" ? t("classics.sourceAuto") : t("classics.sourceLaunchbox");
    
    // Age rating (ESRB/PEGI) and max players
    const esrb = LB.getESRB ? LB.getESRB(game) : null;
    const pegi = LB.getPEGI ? LB.getPEGI(game) : null;
    const ageRating = esrb || pegi;
    const ageRatingLabel = esrb ? "ESRB" : pegi ? "PEGI" : "";
    const maxPlayers = LB.getMaxPlayers ? LB.getMaxPlayers(game) : null;
    
    const meta = [
      `<span class="badge accent" title="${esc(t("classics.sourceHint"))}">${icon("i-sparkles")} ${esc(sourceLabel)}</span>`,
      ageRating ? `<span class="badge accent">${icon("i-shield")} ${esc(ageRatingLabel)} ${esc(ageRating)}</span>` : "",
      totalVotes ? `<span class="badge">${icon("i-users")} ${esc(t("classics.votes", { count: fmtNum(totalVotes) }))}</span>` : ""
    ].filter(Boolean).join("");
    
    const verifiedDb = !!game.gamesDbId;
    const links = verifiedDb && LB.gameUrl ? LB.gameUrl(game)
      : (LB.gameSearchUrl ? LB.gameSearchUrl(game.title) : "");
    const linksLabel = verifiedDb ? t("classics.openGamesDb") : t("classics.searchGamesDb");
    
    // Separate screenshot sections
    const titleScreenshots = screenshotTitles;
    const gameplayScreenshots = screenshotGameplay;
    const allShots = [...titleScreenshots, ...gameplayScreenshots];
    
    const currentLang = String((state.settings && state.settings.locale) || state.lang || "en").split("-")[0].toLowerCase();
    const needsAutoTranslation = Boolean(overview && currentLang !== "en" && overview.length > 40);
    const downloadPlan = planClassicDownloads();
    
    openModal({
      title: t("classics.details"),
      subtitleHtml: Engine.Bidi.title(game.title, "bidi-title"),
      size: "game",
      body: `<div class="classic-detail">
        <div class="classic-hero${heroBackdrop ? " has-backdrop" : ""}"${heroBackdrop ? ` style="--hero-art:url('${esc(heroBackdrop)}')"` : ""}>
          <div class="classic-cover-stage${boxSpine ? " has-spine" : ""}">
            ${boxSpine ? `<div class="classic-box-spine"><img class="classic-spine-img" src="${esc(boxSpine)}" alt="" loading="lazy" decoding="async" data-action="view-image"${boxSpineRest.length ? ` data-art-next="${esc(boxSpineRest.join("\n"))}"` : ""}></div>` : ""}
            <div class="classic-cover-wrapper" data-art-id="${esc(classicArtId(game))}">
              ${mainCover ? `<img class="classic-main-cover" src="${esc(mainCover)}" alt="" loading="lazy" decoding="async" data-action="view-image"${mainCoverRest.length ? ` data-art-next="${esc(mainCoverRest.join("\n"))}"` : ""}>` : classicCoverMarkup(game)}
              ${clearLogo ? `<img class="classic-clear-logo" src="${esc(clearLogo)}" alt="" loading="lazy" decoding="async" data-action="view-image"${clearLogoRest.length ? ` data-art-next="${esc(clearLogoRest.join("\n"))}"` : ""}>` : ""}
            </div>
          </div>
          <div class="classic-hero-info">
            <span class="classic-eyebrow">${icon("i-sparkles")} ${esc(sourceLabel)}${platformName ? ` · ${esc(platformName)}` : ""}</span>
            <h1 class="classic-title">${esc(game.title)}</h1>
            <div class="classic-meta">${meta}</div>
            ${genres.length ? `<div class="classic-genres">${genres.map((g) => `<span class="badge">${esc(g)}</span>`).join("")}</div>` : ""}
            <dl class="game-facts classic-facts">
              <div><dt>${esc(t("classics.platform"))}</dt><dd>${esc(platformName || t("common.unknown"))}</dd></div>
              <div><dt>${esc(t("classics.released"))}</dt><dd>${releaseYear ? esc(String(releaseYear)) : "—"}</dd></div>
              <div><dt>${esc(t("classics.rating"))}</dt><dd>${ratingOutOf10 ? esc(ratingOutOf10.toFixed(1)) + "<span class=\"fact-unit\">/10</span>" : "—"}</dd></div>
              <div><dt>${esc(t("classics.maxPlayers"))}</dt><dd>${maxPlayers != null ? esc(String(maxPlayers)) : "—"}</dd></div>
            </dl>
            <div class="classic-hero-actions">
              <button class="btn btn-primary" type="button" data-scroll="classicDownloadsSection">${icon("i-download")} ${esc(t("classics.gameDownloads"))}</button>
              ${videoUrl ? `<a class="btn" href="${esc(videoUrl)}" target="_blank" rel="noopener noreferrer">${icon("i-play")} ${esc(t("classics.watchVideo"))}</a>` : ""}
              ${links ? `<a class="btn btn-soft" href="${esc(links)}" target="_blank" rel="noopener noreferrer">${icon("i-external")} ${esc(linksLabel)}</a>` : ""}
            </div>
            ${(game.developer || game.publisher) ? `<p class="classic-credits">
              ${game.developer ? `<span>${icon("i-users")} ${esc(t("classics.developer"))}: <b>${esc(game.developer)}</b></span>` : ""}
              ${game.publisher ? `<span>${icon("i-tag")} ${esc(t("classics.publisher"))}: <b>${esc(game.publisher)}</b></span>` : ""}
            </p>` : ""}
          </div>
          ${sideArt ? `<div class="classic-cart-art"><img class="classic-cart-img" src="${esc(sideArt)}" alt="" loading="lazy" decoding="async" data-action="view-image"${sideArtRest.length ? ` data-art-next="${esc(sideArtRest.join("\n"))}"` : ""}></div>` : ""}
        </div>
        <div class="classic-story-columns">
          ${overview ? `<section class="classic-section classic-story">
            <div class="classic-section-head">
              <h3>${esc(t("classics.overview"))}</h3>
            </div>
            <p class="classic-overview" id="classicOverviewText" ${needsAutoTranslation ? "hidden" : ""}>${esc(overview)}</p>
            ${needsAutoTranslation ? `<p class="classic-overview classic-overview-translated" id="classicOverviewTranslated" aria-live="polite">${esc(t("classics.translating"))}...</p>` : ""}
          </section>` : "<div></div>"}
          ${hltbMarkup(game)}
        </div>
        ${achievementsMarkup(game)}
        ${allShots.length ? `<section class="classic-section">
          <div class="classic-section-head"><h3>${esc(t("classics.screenshots"))}</h3><span class="badge">${fmtNum(allShots.length)}</span></div>
          ${renderShots(allShots, "classicShots", 8)}
        </section>` : ""}
        ${fanartBackgrounds.length ? `<section class="classic-section">
          <div class="classic-section-head"><h3>${esc(t("classics.fanart"))}</h3><span class="badge">${fmtNum(fanartBackgrounds.length)}</span></div>
          ${renderShots(fanartBackgrounds, "classicFanart", 8)}
        </section>` : ""}
        <div class="classic-media-columns">
        <section class="classic-section">
          <div class="classic-section-head">
            <h3>${icon("i-hard-drive")} ${esc(t("classics.savesSection"))}</h3>
            <span class="badge" id="classicSavesCount">…</span>
          </div>
          <p class="muted classic-source-note">${esc(t("classics.exactOnly"))}</p>
          <div id="classicSaves" class="save-results">${saveSearchLoading(t("classics.savesLoading"))}</div>
        </section>
        <section class="classic-section">
          <div class="classic-section-head">
            <h3>${icon("i-wrench")} ${esc(t("classics.cheatsSection"))}</h3>
            <span class="badge" id="classicCheatsCount">…</span>
          </div>
          <p class="muted classic-source-note">${esc(t("classics.exactOnly"))}</p>
          <div id="classicCheats" class="cheat-results">${saveSearchLoading(t("classics.cheatsLoading"))}</div>
        </section>
        </div>
        <section class="classic-section classic-downloads-section" id="classicDownloadsSection">
          <div class="classic-section-head classic-downloads-head">
            <div>
              <h3>${icon("i-download")} ${esc(t("classics.downloads"))}</h3>
            </div>
            <label class="classic-region">
              <span>${esc(t("classics.region"))}</span>
              <select class="select" data-action="classic-region">
                ${["All", "USA", "Europe", "Japan", "World"].map((region) => `<option value="${region}" ${cs.detailRegion === region ? "selected" : ""}>${region === "All" ? esc(t("classics.allRegions")) : esc(region)}</option>`).join("")}
              </select>
            </label>
          </div>
          <div class="game-downloads-split${downloadPlan.extrasCount ? " has-extras" : ""}" id="classicDownloadsSplit">
            <div class="game-downloads-pane">
              <div class="pane-head">
                <h4>${icon("i-hard-drive")} ${esc(t("classics.gameDownloads"))}</h4>
                <span class="badge accent" id="classicBaseCount">${fmtNum(downloadPlan.baseCount)}</span>
              </div>
              <div id="classicDownloads" class="pane-body">${classicBaseDownloadsMarkup(downloadPlan)}</div>
            </div>
            <aside class="game-extras-pane" id="classicExtrasPane"${downloadPlan.extrasCount ? "" : " hidden"}>
              <div class="pane-head">
                <h4>${icon("i-layers")} ${esc(t("classics.extrasTitle"))}</h4>
                <span class="badge accent" id="classicExtrasCount">${fmtNum(downloadPlan.extrasCount)}</span>
              </div>
              <p class="pane-hint">${esc(t("classics.extrasHint"))}</p>
              <div id="classicExtras" class="pane-body">${classicExtrasDownloadsMarkup(downloadPlan)}</div>
            </aside>
          </div>
        </section>
      </div>`,
      onMount: (root) => {
        bindClassicImages(root);
        initClassicSections(root);
        root.querySelectorAll("[data-scroll]").forEach((button) => {
          button.addEventListener("click", () => {
            const target = root.querySelector("#" + button.dataset.scroll);
            if (!target) return;
            if (target.classList.contains("is-collapsed")) {
              target.classList.remove("is-collapsed");
              const head = target.querySelector(":scope > .section-toggle");
              if (head) head.setAttribute("aria-expanded", "true");
            }
            const reduce = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
            target.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
          });
        });
        if (needsAutoTranslation) autoTranslateOverview(root, overview, currentLang);
        runSaveSearch(game, root, "classic");
        scheduleMothdexLinks();
        const raBox = root.querySelector("#raAchievements");
        if (raBox) {
          fetchRaGame(game).then((data) => {
            if (!raBox.isConnected) return;
            const badge = root.querySelector("#raCount");
            if (!data) {
              if (badge) badge.textContent = "0";
              raBox.className = "ra-status";
              raBox.innerHTML = `<span>${icon("i-info")}</span><p>${esc(t("classics.raNoGame"))}</p>`;
              return;
            }
            const ach = data.Achievements || data.achievements || {};
            const list = Object.values(ach).map((item) => {
              const rawImage = item.BadgeName ? "/Badge/" + String(item.BadgeName) + ".png" : (item.ImageIcon || item.image || item.badge || "");
              const image = !rawImage ? "" : (/^https?:/i.test(rawImage) ? rawImage : "https://media.retroachievements.org" + (rawImage.startsWith("/") ? rawImage : "/" + rawImage));
              const earned = !!(item.DateEarnedHardcore || item.DateEarned || item.dateEarnedHardcore || item.dateEarned
                || item.DateUnlocked || item.dateUnlocked || item.Awarded || item.awarded || item.isAwarded || item.unlocked);
              return {
                name: item.Title || item.Name || item.name || "",
                description: item.Description || item.description || "",
                points: Number(item.Points || item.points || 0),
                image,
                earned
              };
            }).filter((item) => item.name);
            const pts = list.reduce((sum, item) => sum + item.points, 0);
            const earnedCount = list.filter((item) => item.earned).length;
            if (badge) badge.textContent = earnedCount + "/" + list.length + " · " + fmtNum(pts) + " pts";
            if (!list.length) {
              raBox.className = "ra-status";
              raBox.innerHTML = `<span>${icon("i-info")}</span><p>${esc(t("classics.raNoGame"))}</p>`;
              return;
            }
            raBox.className = "";
            const INITIAL_ACHIEVEMENTS = 15;
            let raExpanded = false;
            const cardMarkup = (item) => `
              <article class="ra-card ${item.earned ? "earned" : "locked"}" role="listitem" title="${esc(item.description || item.name)}">
                <div class="ra-card-media">
                  ${item.image ? `<img src="${esc(item.image)}" alt="${esc(item.name)}" loading="lazy" decoding="async" fetchpriority="low" width="96" height="96">` : `<span class="ra-item-icon">${icon("i-sparkles")}</span>`}
                  ${item.points ? `<span class="ra-card-points">${esc(String(item.points))}</span>` : ""}
                </div>
                <div class="ra-card-name">${esc(item.name)}</div>
              </article>`;
            const renderAchievementGrid = () => {
              const shown = raExpanded ? list : list.slice(0, INITIAL_ACHIEVEMENTS);
              const canToggle = list.length > INITIAL_ACHIEVEMENTS;
              raBox.innerHTML = `<div class="ra-grid" role="list" aria-label="${esc(t("classics.achievements"))}">${shown.map(cardMarkup).join("")}</div>`
                + (canToggle ? `<div class="ra-toggle"><button class="btn btn-tonal btn-sm" type="button" data-action="ra-toggle" aria-expanded="${raExpanded}">${icon("i-chevron-down")}<span>${esc(raExpanded ? t("classics.raShowLess") : t("classics.raShowMore"))}</span></button></div>` : "");
              // Inline column count wins over any stale cached stylesheet: the
              // desktop grid is always 10 achievements per row, wrapping until
              // the list ends. Narrow screens step down so squares stay usable.
              const grid = raBox.querySelector(".ra-grid");
              if (grid) {
                const width = window.innerWidth || document.documentElement.clientWidth || 1280;
                const columns = width >= 900 ? 10 : width >= 720 ? 8 : width >= 520 ? 6 : width >= 400 ? 4 : 3;
                grid.style.gridTemplateColumns = "repeat(" + columns + ", minmax(0, 1fr))";
              }
              const toggle = raBox.querySelector('[data-action="ra-toggle"]');
              if (toggle) toggle.addEventListener("click", () => {
                if (!raBox.isConnected) return;
                raExpanded = !raExpanded;
                renderAchievementGrid();
              });
            };
            renderAchievementGrid();
          }).catch((error) => {
            if (!raBox.isConnected) return;
            const key = error && error.code === "auth" ? "classics.raErrorAuth"
              : error && error.code === "offline" ? "classics.raErrorOffline"
              : error && error.code === "rate" ? "classics.raErrorRate" : "classics.raError";
            const badge = root.querySelector("#raCount");
            if (badge) badge.textContent = "!";
            raBox.className = "ra-status warn";
            raBox.innerHTML = `<span>${icon("i-alert")}</span><p>${esc(t(key))}</p>`;
          });
        }
      }
    });
  }

  function indexedGroups() {
    const manager = state.downloadCatalog;
    if (!manager || !Engine.Matcher) return [];
    return Engine.Matcher.groupItems(manager.getIndex());
  }

  function downloadGroupFor(title, platform) {
    if (!Engine.Normalizer || !Engine.Matcher) return null;
    const info = Engine.Normalizer.normalizeTitle(String(title || ""));
    const platformId = Engine.Matcher.normalizePlatform(String(platform || "") || info.platform);
    const groups = indexedGroups();
    const allowed = (group) => !platformId || group.platform === "any" || group.platform === platformId;
    let group = groups.find((entry) => entry.baseGameKey === info.baseGameKey && allowed(entry));
    // No `startsWith` fallback: a sequel/spin-off is a different base game.
    return group || null;
  }

  function downloadSystemId(platform) {
    const id = Engine.Matcher ? Engine.Matcher.normalizePlatform(String(platform || "")) : "";
    const candidates = [DOWNLOAD_SYSTEM_IDS[id], id, String(platform || "")];
    for (const candidate of candidates) {
      if (candidate && window.Systems && window.Systems.byId(candidate)) return candidate;
    }
    return "nes";
  }

  function uploadTime(item) {
    const raw = item && item.uploadDate;
    if (typeof raw === "number") return raw;
    if (!raw) return 0;
    const parsed = Date.parse(String(raw));
    return Number.isFinite(parsed) ? parsed : 0;
  }

  function uploadDateLabel(item) {
    const time = uploadTime(item);
    return time ? fmtDate(time) : "";
  }

  function extractRegion(title) {
    const match = String(title || "").match(/\((USA|Europe|Japan|World|Korea|China|Taiwan|Brazil|Germany|France|Spain|Italy|Australia|Canada|Netherlands|Russia|Asia|Worldwide|USA & Europe|En,Fr,De)\)/i);
    return match ? match[1] : "";
  }

  function downloadSourceName(id) {
    const manager = state.downloadCatalog;
    const source = manager && manager.listSources().find((entry) => entry.id === id);
    return source ? source.name : String(id || "");
  }

  function indexedSizeLabel(item) {
    if (item && Number(item.sizeBytes) > 0) return fmtBytes(item.sizeBytes);
    return item && item.fileSize ? String(item.fileSize) : "";
  }

  function downloadUri(value) {
    const raw = String(value || "").trim();
    if (/^(magnet:|ed2k:)/i.test(raw)) return raw;
    return safeUrl(raw);
  }

  function renderIndexedRow(item, kind) {
    const size = indexedSizeLabel(item);
    const date = uploadDateLabel(item);
    const region = extractRegion(item.title);
    const tag = kind === "update" ? t("download.kindUpdate") : kind === "dlc" ? t("download.kindDlc") : t("download.kindBase");
    return `<div class="catalog-item dl-row">
      <span class="dl-row-icon">${icon(item.itemKind === "update" ? "i-layers" : "i-archive")}</span>
      <div class="dl-row-main">
        ${Engine.Bidi.title(item.title, "dl-row-title")}
        <div class="dl-row-meta">
          <span class="badge">${esc(tag)}</span>
          ${region ? Engine.Bidi.region(region, "badge bidi-region") : ""}
          ${size ? Engine.Bidi.size(size, "bidi-size") : ""}
          ${date ? `<span class="muted">${esc(date)}</span>` : ""}
          <span class="badge accent">${esc(item.sourceName || downloadSourceName(item.sourceId))}</span>
        </div>
      </div>
      <button class="btn btn-sm btn-primary" type="button" data-action="dl-open-options">${icon("i-download")} ${esc(t("download.options"))} <span class="badge">${(item.uris || []).length}</span></button>
    </div>`;
  }

  function downloadOptionsForGame(game) {
    const manager = state.downloadCatalog;
    if (!game || !manager || !Engine.Matcher) return { versions: [], extras: [], total: 0 };
    if (game.downloadGroup) {
      const group = indexedGroups().find((entry) => entry.key === game.downloadGroup);
      if (group) {
        const versions = Engine.Matcher.sortResults(group.base || []);
        const extras = Engine.Matcher.sortResults(group.extras || []);
        return { versions, extras, total: versions.length + extras.length };
      }
    }
    const items = manager.getIndex();
    const matches = Engine.Matcher.findMatches({
      officialTitle: game.baseTitle || game.title,
      alternativeNames: (game.alternativeNames || []).concat((game.alternates || []).map((alt) => typeof alt === "string" ? alt : alt.name)),
      platform: game.system || game.platform || game.platformName || "",
      items
    });
    const versions = matches.filter((item) => item.itemKind === "base");
    const extras = [];
    const seen = new Set();
    versions.forEach((base) => {
      const options = manager.optionsForGame({
        baseGameKey: base.baseGameKey,
        platform: game.system || game.platform || game.platformName || "",
        sequelNumber: base.sequelNumber
      });
      options.extras.forEach((entry) => {
        if (!seen.has(entry.id)) {
          seen.add(entry.id);
          extras.push(entry);
        }
      });
    });
    return { versions, extras, total: versions.length + extras.length };
  }

  // Live Mothdex link provider for the regular game page. Searches POST /v1/search
  // by game name + platform + region and appends every `links[]` entry as an
  // independent, source-tagged download option next to the existing sources.
  async function fetchMothdexLinks(game, region) {
    const Mothdex = window.RomShelfMothdex;
    const manager = state.downloadCatalog;
    if (!Mothdex || !manager || !game) return [];
    const sources = manager.listSources()
      .filter((s) => s.type === "mothdex" || Mothdex.isMothdexUrl(s.url))
      .filter((s) => s.isEnabled !== false);
    if (!sources.length) return [];
    const platform = mothdexPlatformId(game);
    const regionId = mothdexRegionId(region);
    const title = String(game.baseTitle || game.title || "").trim();
    if (!title) return [];
    const results = await Promise.all(sources.map((source) => Mothdex.search(Object.assign({}, source, {
      filters: Object.assign({}, source.filters || {}, {
        search_key: title,
        platforms: platform ? [platform] : undefined,
        regions: regionId ? [regionId] : undefined
      })
    }), { max_results: 100 }).catch(() => ({ results: [] }))));
    const raw = [];
    for (const result of results) {
      for (const entry of (result && result.results) || []) raw.push(...Mothdex.toRawDownloadItems(entry));
    }
    const key = Engine.LaunchBox ? Engine.LaunchBox.normalizeTitle(title).replace(/\s+/g, "") : title.toLowerCase();
    const wantedPlatform = platform ? platform : null;
    const DownloadTypes = window.DownloadTypes;
    const source = { id: "mothdex-live", name: "Mothdex", type: "mothdex", url: Mothdex.BASE };
    const alternatives = (game.alternates || game.alternativeNames || []).map((alt) => typeof alt === "string" ? alt : alt.name).filter(Boolean);
    return raw
      .filter((item) => item.uris && item.uris.length)
      .filter((item) => mothdexMatchesGame(item, title, platform, alternatives))
      .map((item) => {
      let out;
      if (DownloadTypes && typeof DownloadTypes.createIndexedItem === "function") {
        out = DownloadTypes.createIndexedItem(item, source, null);
      } else {
        out = Object.assign({}, item, { id: "mothdex:" + (item.slug || "") + ":" + ((item.uris || [])[0] || ""), sourceId: "mothdex-live", sourceName: "Mothdex", tokens: [], baseGameKey: key, sequelNumber: 1, itemKind: "base" });
      }
      out.sourceId = "mothdex-live";
      out.sourceName = "Mothdex"; // source badge; link.source_name stays in `link`
      out.liveMothdex = true;
      out.platform = out.platform || wantedPlatform || "";
      out.itemKind = "base";
      out.sequelNumber = 1;
      out.tokens = Array.isArray(out.tokens) ? out.tokens : [];
      out.baseGameKey = key;
      out.sizeBytes = Number(out.sizeBytes || out.fileSize || (out.link && out.link.size) || 0) || 0;
      out.sizeStr = out.sizeStr || out.size_str || (out.link && out.link.size_str) || "";
      out.filename = (out.link && out.link.filename) || out.filename || "";
      out.format = (out.link && out.link.format) || out.format || "";
      out.regions = Array.isArray(out.regions) ? out.regions : [];
      return out;
    });
  }

  async function refreshGameMothdex(game, region) {
    const g = game || state.game;
    if (!g) return [];
    const extra = await fetchMothdexLinks(g, region || g.region || "").catch(() => []);
    const base = g.downloadOptions || downloadOptionsForGame(g);
    const keep = (item) => !(item && (item.liveMothdex || item.sourceId === "mothdex-live"));
    const versions = (base.versions || []).filter(keep).concat(extra);
    const extras = (base.extras || []).filter(keep);
    g.downloadOptions = { versions, extras, total: versions.length + extras.length };
    const versionsEl = document.getElementById("gameVersions");
    if (versionsEl) versionsEl.innerHTML = renderGameVersions();
    const countBadge = $("#modalRoot .game-versions-head .badge.accent") || document.querySelector(".game-versions-head .badge.accent");
    if (countBadge && g.downloadOptions) countBadge.textContent = fmtNum(g.downloadOptions.total) + " " + t("download.versions");
    return extra;
  }

  function refreshGameOptionsView() {
    const g = state.game;
    const versionsEl = document.getElementById("gameVersions");
    if (versionsEl && g) versionsEl.innerHTML = renderGameVersions();
    const countBadge = $("#modalRoot .game-versions-head .badge.accent") || document.querySelector(".game-versions-head .badge.accent");
    if (countBadge && g && g.downloadOptions) countBadge.textContent = fmtNum(g.downloadOptions.total) + " " + t("download.versions");
    const sourceGrid = document.getElementById("gameSourceGrid");
    if (sourceGrid && g) sourceGrid.innerHTML = renderGameDownloadSourceCards();
  }

  // Live lookups from the four API-accessible catalogs. Their stored indexes are
  // generic (one archive query, one TSV, one folder listing), so asking each
  // source for this exact game is what makes them real options in the section.
  async function fetchLiveSourceItems(game, only) {
    if (!LIVE_SOURCES || !game) return { items: [], status: [] };
    return LIVE_SOURCES.search(game, only && only.length ? { sources: only } : undefined)
      .catch(() => ({ items: [], status: [] }));
  }

  function mergeLiveSourceItems(game, items) {
    const base = game.downloadOptions || downloadOptionsForGame(game);
    const keep = (entry) => entry && !entry.liveSource;
    const versions = (base.versions || []).filter(keep);
    const extras = (base.extras || []).filter(keep);
    for (const entry of items || []) versions.push(entry);
    game.downloadOptions = { versions, extras, total: versions.length + extras.length };
    return { versions, extras };
  }

  async function refreshGameLiveSources(game, only) {
    const g = game || state.game;
    if (!g) return 0;
    const result = await fetchLiveSourceItems(g, only);
    mergeLiveSourceItems(g, result.items);
    const previous = Array.isArray(g.liveSources) ? g.liveSources : [];
    const merged = new Map(previous.map((entry) => [entry.id, entry]));
    for (const entry of result.status || []) {
      if (entry && entry.id) merged.set(entry.id, entry);
    }
    g.liveSources = [...merged.values()];
    if (state.game === g) refreshGameOptionsView();
    return (result.items || []).length;
  }

  function scheduleGameMothdexLinks() {
    if (!state.game) return;
    refreshGameMothdex(state.game, state.game.region).catch(() => {});
  }

  function renderDownloadOption(item, index) {
    const size = indexedSizeLabel(item) || item.sizeStr || (item.link && item.link.size_str) || "";
    const date = uploadDateLabel(item);
    const mothdexRegions = Array.isArray(item.regions) ? item.regions.map((r) => String(r).toUpperCase()).join("/") : "";
    const region = extractRegion(item.title) || mothdexRegions;
    const kind = item.itemKind === "update" ? t("download.kindUpdate") : item.itemKind === "dlc" ? t("download.kindDlc") : t("download.kindBase");
    const links = (item.uris || []).map(downloadUri).filter(Boolean);
    return `<article class="dl-option">
      <div class="dl-option-head">
        <div class="dl-option-title-wrap">
          <span class="badge">${esc(kind)}</span>
          ${Engine.Bidi.title(item.title, "dl-option-title")}
        </div>
        <div class="dl-option-meta">
          ${region ? Engine.Bidi.region(region, "badge bidi-region") : ""}
          ${size ? Engine.Bidi.size(size, "bidi-size") : ""}
          ${date ? `<span class="muted">${esc(date)}</span>` : ""}
          <span class="badge accent">${esc(item.sourceName || downloadSourceName(item.sourceId))}</span>
        </div>
      </div>
      <div class="dl-option-links">
        ${links.length ? links.map((uri, uriIndex) => `
          <div class="dl-link-row">
            ${Engine.Bidi.ltr(uri, "dl-link-url")}
            <button class="icon-btn sm" type="button" data-action="dl-option-copy" data-index="${index}" data-uri="${uriIndex}" title="${esc(t("download.copyLink"))}">${icon("i-copy")}</button>
            <button class="btn btn-sm btn-primary" type="button" data-action="dl-option-download" data-index="${index}" data-uri="${uriIndex}">${icon("i-download")} ${esc(t("common.download"))}</button>
          </div>`).join("") : `<p class="muted">${esc(t("download.noLinks"))}</p>`}
        ${item.link ? `<div class="dl-link-meta muted">${[
          item.link.type ? `type: ${esc(item.link.type)}` : "",
          item.link.extras ? `extras: ${esc(item.link.extras)}` : "",
          item.link.format ? `format: ${esc(item.link.format)}` : "",
          item.link.filename ? `filename: ${esc(item.link.filename)}` : "",
          item.link.url ? `url: ${esc(item.link.url)}` : "",
          item.link.size ? `size: ${esc(String(item.link.size))}` : "",
          item.link.size_str ? `size_str: ${esc(item.link.size_str)}` : "",
          item.link.source_name ? `source_name: ${esc(item.link.source_name)}` : "",
          item.link.source_url ? `source_url: ${esc(item.link.source_url)}` : ""
        ].filter(Boolean).join(" · ")}</div>` : ""}
      </div>
    </article>`;
  }

  function renderDownloadSourceStrip(statuses) {
    const byId = new Map((statuses || []).map((entry) => [entry.id, entry]));
    const items = (state.downloadModal && state.downloadModal.items) || [];
    const mothdexCount = items.filter((entry) => entry.sourceId === "mothdex-live").length;
    return BUILTIN_CATALOGS.map((catalog) => {
      const liveId = LIVE_SOURCE_BY_CATALOG[catalog.name] || "";
      const live = liveId ? byId.get(liveId) : null;
      const count = live ? live.count : (catalog.type === "mothdex" ? mothdexCount : 0);
      const failed = live && live.error;
      return `<a class="dl-source-chip${count ? " has-links" : ""}${failed ? " is-error" : ""}" href="${esc(catalog.url)}" target="_blank" rel="noopener noreferrer" dir="ltr" title="${esc(catalog.name)}">
        <span class="dl-source-name">${esc(catalog.name)}</span>
        <span class="badge">${failed ? "!" : count ? fmtNum(count) : "—"}</span>
      </a>`;
    }).join("");
  }

  function openDownloadOptionsModal(config) {
    const items = config && Array.isArray(config.items) ? config.items : [];
    const title = config && config.title ? config.title : (state.game && state.game.title) || "";
    const sources = unique(items.map((item) => item.sourceId)).map((id) => {
      const match = items.find((item) => item.sourceId === id);
      return { id, name: (match && match.sourceName) || downloadSourceName(id) };
    });
    state.downloadModal = { items, title, sourceStatus: (config && config.sources) || [] };
    openModal({
      title: t("download.optionsTitle"),
      subtitle: Engine.Bidi.title(title, "bidi-title"),
      size: "xl",
      body: `
        <div class="dl-source-strip" id="dlOptionsSources">${renderDownloadSourceStrip(state.downloadModal.sourceStatus)}</div>
        <div class="dl-filter-bar">
          <label class="dl-filter-search">
            ${icon("i-search")}
            <input class="input" id="dlOptionsFilter" type="search" autocomplete="off" spellcheck="false" placeholder="${esc(t("download.filterRepacks"))}">
          </label>
          <label class="dl-filter-select">
            <span>${esc(t("download.filterSource"))}</span>
            <select class="select" id="dlOptionsSource">
              <option value="">${esc(t("download.allSources"))}</option>
              ${sources.map((source) => `<option value="${esc(source.id)}">${esc(source.name)}</option>`).join("")}
            </select>
          </label>
          <span class="badge accent" id="dlOptionsCount">${fmtNum(items.length)}</span>
        </div>
        <div id="dlOptionsList" class="dl-options-list"></div>`,
      onMount: (root) => {
        const list = $("#dlOptionsList", root);
        const filter = $("#dlOptionsFilter", root);
        const select = $("#dlOptionsSource", root);
        const count = $("#dlOptionsCount", root);
        if (!list || !filter || !select) return;
        const render = () => {
          const text = filter.value.trim().toLocaleLowerCase("en-US");
          const sourceId = select.value;
          const visible = state.downloadModal.items.filter((item) => {
            if (sourceId && item.sourceId !== sourceId) return false;
            if (!text) return true;
            return String(item.title || "").toLocaleLowerCase("en-US").includes(text) ||
              String(item.normalizedTitle || "").toLocaleLowerCase("en-US").includes(text);
          });
          if (count) count.textContent = fmtNum(visible.length) + " / " + fmtNum(state.downloadModal.items.length);
          list.innerHTML = visible.length
            ? visible.map((item) => renderDownloadOption(item, state.downloadModal.items.indexOf(item))).join("")
            : `<p class="muted">${esc(t("download.noMatches"))}</p>`;
        };
        state.downloadModal.refresh = render;
        filter.addEventListener("input", render);
        select.addEventListener("change", render);
        render();
      }
    });
  }

  async function copyToClipboard(value) {
    const text = String(value || "");
    if (!text) return;
    let copied = false;
    if (navigator.clipboard && navigator.clipboard.writeText) {
      try {
        copied = await Promise.race([
          navigator.clipboard.writeText(text).then(() => true).catch(() => false),
          new Promise((resolve) => window.setTimeout(() => resolve(false), 1200))
        ]);
      } catch (_) { copied = false; }
    }
    if (copied) {
      toast("success", t("toast.copied"));
      return;
    }
    const area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    try {
      copied = document.execCommand("copy");
    } catch (_) { copied = false; }
    area.remove();
    toast(copied ? "success" : "error", copied ? t("toast.copied") : t("toast.unsupported"));
  }

  function startIndexedDownload(item, uri) {
    const link = (item && item.link) || {};
    const url = downloadUri(uri || link.url || (item && item.uris || [])[0] || "");
    if (!url || !item) return;
    const options = state.roots.filter((root) => root.handle && !root.demo);
    const job = {
      id: uid(),
      url,
      title: item.title || "",
      filename: safeFilename(link.filename || item.filename || filenameFromResponse(new Response(), url)),
      system: downloadSystemId(item.platform || item.detectedPlatform),
      kind: item.itemKind === "update" ? "update" : item.itemKind === "dlc" ? "dlc" : "game",
      rootId: options.length ? options[0].id : "",
      overwrite: false,
      status: "queued",
      received: 0,
      total: parseByteSize(link.size) || parseByteSize(item.sizeBytes) || parseByteSize(item.fileSize) || parseByteSize(link.size_str || item.sizeStr) || 0,
      estimatedTotal: parseByteSize(link.size) || parseByteSize(item.sizeBytes) || parseByteSize(item.fileSize) || parseByteSize(link.size_str || item.sizeStr) || 0,
      size_str: link.size_str || item.sizeStr || "",
      sourceName: link.source_name || item.sourceName || "",
      sourceUrl: link.source_url || item.sourceUrl || "",
      speed: 0,
      error: "",
      addedAt: Date.now(),
      finishedAt: 0,
      savedPath: ""
    };
    state.downloads.unshift(job);
    closeModal();
    if (state.view !== "downloads") navigate("downloads");
    startDownload(job);
  }

  function openSourceImportModal() {
    const manager = state.downloadCatalog;
    const sources = manager ? manager.listSources() : [];
    if (!sources.length) {
      toast("warn", t("download.noSources"));
      return;
    }
    openModal({
      title: t("download.importJson"),
      subtitle: t("download.importHint"),
      size: "sm",
      body: `<div class="dl-import-list">${sources.map((source) => `
        <button class="related-row" type="button" data-action="dl-import-into" data-id="${esc(source.id)}">
          ${icon("i-database")}
          <span class="related-title">${esc(source.name)}</span>
          <span class="muted">${fmtNum(source.itemCount || 0)}</span>
          ${icon("i-upload")}
        </button>`).join("")}</div>`
    });
  }

  const LIVE_SOURCE_BY_CATALOG = {
    "Internet Archive": "internet-archive-live",
    "MiNERVA Archive": "minerva-live",
    "NoPayStation": "nopaystation-live",
    "MarioCube": "mariocube-live"
  };

  function liveSourceStatus(catalog) {
    const g = state.game;
    const id = LIVE_SOURCE_BY_CATALOG[catalog.name];
    if (!g || !id || !Array.isArray(g.liveSources)) return null;
    return g.liveSources.find((entry) => entry.id === id) || null;
  }

  function renderGameDownloadSourceCards() {
    const manager = state.downloadCatalog;
    const records = manager ? manager.listSources() : [];
    return BUILTIN_CATALOGS.map((catalog) => {
      const record = records.find((entry) => entry.url === catalog.url || entry.id === "builtin:" + catalog.url);
      const added = !!record;
      const enabled = !record || record.isEnabled !== false;
      const liveId = LIVE_SOURCE_BY_CATALOG[catalog.name];
      const live = liveSourceStatus(catalog);
      const liveUnit = t("sources.items", { count: "" }).replace(/[{}]/g, "").trim();
      const liveText = live
        ? (live.error ? t("classics.searchError") : fmtNum(live.count) + " " + liveUnit)
        : "";
      return `<div class="source-card">
        <div class="source-top"><strong>${esc(catalog.name)}</strong><span class="badge ${added && enabled ? "accent" : ""}">${added ? (enabled ? "✓" : "—") : esc(t("sources.addCatalog"))}</span></div>
        <a class="source-link" href="${esc(catalog.url)}" target="_blank" rel="noopener noreferrer" dir="ltr">${esc(catalog.url)}</a>
        ${liveText ? `<span class="badge ${live && live.count ? "accent" : ""}">${esc(liveText)}</span>` : ""}
        <div class="source-actions">
          ${liveId ? `<button class="btn btn-sm" type="button" data-action="dl-live-search" data-source="${esc(liveId)}">${icon("i-search")} ${esc(t("common.search"))}</button>` : ""}
          ${added
            ? `<button class="btn btn-sm" type="button" data-action="dl-refresh-source" data-id="${esc(record.id)}">${icon("i-refresh")} ${esc(t("common.refresh"))}</button>`
            : `<button class="btn btn-sm" type="button" data-action="add-builtin-catalog" data-name="${esc(catalog.name)}" data-url="${esc(catalog.url)}">${icon("i-plus")} ${esc(t("sources.addCatalog"))}</button>`}
        </div>
      </div>`;
    }).join("");
  }

  function renderGameDownloadSources() {
    return `<section class="panel game-panel">
      <div class="panel-head">
        <div class="panel-title">${icon("i-globe")} ${esc(t("classics.downloadSources"))}</div>
        <div class="game-versions-tools">
          <button class="btn btn-sm" type="button" data-action="dl-live-search">${icon("i-search")} ${esc(t("common.search"))}</button>
          <button class="btn btn-sm" type="button" data-action="dl-refresh-all">${icon("i-refresh")} ${esc(t("common.refresh"))}</button>
        </div>
      </div>
      <div class="source-grid" id="gameSourceGrid">${renderGameDownloadSourceCards()}</div>
    </section>`;
  }

  function renderGame() {
    const g = state.game;
    if (!g) return `<div class="game-empty"><strong>${esc(t("game.empty"))}</strong></div>`;
    const local = gameLocalVersions();
    const cheats = local.filter((entry) => CHEAT_EXTENSIONS.has(entry.ext) || (entry.tags || []).includes("cheat"));
    const saves = local.filter((entry) => SAVE_EXTENSIONS.has(entry.ext) || entry.type === "save");
    const palette = paletteFor(g.title + g.baseKey);
    const coverMeta = {
      key: g.coverKey,
      system: g.system || "",
      title: g.coverTitle || g.title,
      region: g.coverRegion || ""
    };
    return `
      <div class="game-hero" style="--c1:${palette[0]};--c2:${palette[1]}">
        <div class="game-hero-cover">
          <div class="cover-bg" aria-hidden="true"></div>
          ${coverImgMarkup(coverMeta, "gameCover")}
          <span class="hero-initials">${esc(initials(g.title))}</span>
        </div>
        <div class="game-hero-info">
          <span class="kicker"><span class="dot"></span>${esc(t("game.title"))}</span>
          <h1>${esc(g.title)}</h1>
          <p>${esc(g.system ? systemName(g.system) : t("common.unknown"))}${g.titleId ? " • " + esc(g.titleId) : ""}</p>
          <dl class="game-facts" id="gameMeta">
            <div><dt>${esc(t("common.system"))}</dt><dd>${esc(g.system ? systemName(g.system) : t("common.unknown"))}</dd></div>
            <div><dt>${esc(t("common.region"))}</dt><dd>${esc(g.coverRegion ? regionLabel(g.coverRegion) : t("common.all"))}</dd></div>
            <div><dt>${esc(t("game.local"))}</dt><dd>${fmtNum(local.length)}</dd></div>
            <div><dt>${esc(t("detail.titleId"))}</dt><dd class="mono">${esc(g.titleId || "—")}</dd></div>
          </dl>
          <div class="cover-tools">
            <div class="cover-tools-head">
              <span class="badge accent">${icon("i-sparkles")} ${esc(t("cover.title"))}</span>
              <span class="cover-source" id="coverSource"></span>
            </div>
            <div class="cover-actions">
              <button class="btn btn-sm" type="button" data-action="cover-upload">${icon("i-upload")} ${esc(t("cover.upload"))}</button>
              <button class="btn btn-sm" type="button" data-action="cover-auto">${icon("i-refresh")} ${esc(t("cover.auto"))}</button>
              <button class="btn btn-sm btn-danger" type="button" data-action="cover-remove">${icon("i-trash")} ${esc(t("cover.remove"))}</button>
            </div>
            <form class="cover-search" id="coverSearchForm">
              <input class="input" id="coverSearchInput" type="search" autocomplete="off" spellcheck="false" value="${esc(g.title)}" placeholder="${esc(t("cover.searchPlaceholder"))}">
              <button class="btn btn-sm" type="submit">${icon("i-search")} ${esc(t("cover.searchAction"))}</button>
            </form>
            <p class="cover-status" id="coverStatus"></p>
            <p class="cover-hint">${esc(t("cover.hint"))}</p>
            <input id="coverUploadInput" type="file" accept="image/png,image/jpeg,image/webp,image/gif" hidden>
          </div>
        </div>
      </div>
      <section class="panel game-panel">
        <div class="panel-head game-versions-head">
          <div class="panel-title">${icon("i-layers")} ${esc(t("game.versions"))}
            ${g.downloadOptions ? `<span class="badge accent">${fmtNum(g.downloadOptions.total)} ${esc(t("download.versions"))}</span>` : ""}
          </div>
          <div class="game-versions-tools">
            <button class="btn btn-sm btn-primary" type="button" data-action="dl-open-options">${icon("i-download")} ${esc(t("download.options"))}</button>
            <div class="region-flags" role="group" aria-label="${esc(t("common.region"))}">
              ${REGION_FLAGS.map((r) => `<button class="region-flag ${g.region === r.code ? "active" : ""}" type="button" data-action="game-region" data-region="${esc(r.code)}" title="${esc(r.code || t("common.all"))}">${r.flag}</button>`).join("")}
            </div>
          </div>
        </div>
        <div id="gameVersions">${renderGameVersions()}</div>
      </section>
      ${renderGameDownloadSources()}
      <section class="panel game-panel">
        <div class="panel-head"><div class="panel-title">${icon("i-sparkles")} ${esc(t("game.dlc"))}</div></div>
        <div id="gameExtras">${renderGameExtras()}</div>
      </section>
      <section class="panel game-panel">
        <div class="panel-head"><div class="panel-title">${icon("i-wrench")} ${esc(t("detail.cheats"))}</div></div>
        <div id="gameCheats">${cheats.length ? cheats.map((entry) => `
          <div class="catalog-item"><span class="related-title">${esc(entry.filename)}</span>
            <button class="btn btn-sm" type="button" data-action="game-read-cheat" data-id="${esc(entry.id)}">${icon("i-eye")} ${esc(t("game.viewCodes"))}</button>
          </div>`).join("") : `<p class="muted">${esc(t("game.noCheats"))}</p>`}
          <div id="gameCheatCodes"></div>
        </div>
        <p class="muted classic-source-note">${esc(t("classics.exactOnly"))}</p>
        <div id="gameCheatsOnline" class="cheat-results">${saveSearchLoading(t("classics.cheatsLoading"))}</div>
      </section>
      <section class="panel game-panel">
        <div class="panel-head">
          <div>
            <div class="panel-title">${icon("i-hard-drive")} ${esc(t("detail.saves"))}</div>
            <div class="panel-sub">${esc(t("game.savesLocation"))}</div>
          </div>
          <button class="btn btn-sm" type="button" data-action="game-import-saves">${icon("i-plus")} ${esc(t("game.importSave"))}</button>
        </div>
        <input id="gameSaveInput" type="file" multiple hidden accept=".sav,.srm,.state,.mcr,.mcd,.sra,.dat,.psv,.gci">
        <div id="gameSaves">${renderGameSaves(saves)}</div>
        <p class="muted classic-source-note">${esc(t("classics.exactOnly"))}</p>
        <div id="gameSavesOnline" class="save-results">${saveSearchLoading(t("classics.savesLoading"))}</div>
      </section>
      ${GAME_SOURCES.length ? `<section class="panel game-panel">
        <div class="panel-head"><div class="panel-title">${icon("i-globe")} ${esc(t("game.sources"))}</div></div>
        <div class="source-grid">
          ${GAME_SOURCES.map((site) => `
            <a class="source-card" href="${esc(site.search(g.title))}" target="_blank" rel="noopener noreferrer">
              <h3>${esc(site.name)}</h3>
              <span class="source-link">${esc(t("sources.openExternal"))} ${icon("i-external")}</span>
            </a>`).join("")}
        </div>
      </section>` : ""}`;
  }

  function renderGameSaves(saves) {
    return `${saves.length ? saves.map((entry) => `
      <div class="catalog-item"><span class="related-title">${esc(entry.filename)}</span>
        <span class="badge">${esc(entry.path.split("/").slice(0, -1).join("/") || t("game.local"))}</span>
        <button class="btn btn-sm" type="button" data-action="open-item" data-id="${esc(entry.id)}">${icon("i-eye")} ${esc(t("common.details"))}</button>
        <button class="btn btn-sm btn-primary" type="button" data-action="save-copy" data-id="${esc(entry.id)}">${icon("i-download")} ${esc(t("common.download"))}</button>
      </div>`).join("") : `<p class="muted">${esc(t("game.noSaves"))}</p>`}`;
  }

  function saveSearchLoading(message) {
    return `<div class="search-loading">${esc(message)}</div>`;
  }

  function saveSearchEmpty(message, game, kind) {
    const fallback = game && SAVE_SOURCES && SAVE_SOURCES.gamefaqsUrl
      ? `<a class="btn btn-sm btn-ghost" href="${esc(SAVE_SOURCES.gamefaqsUrl(game))}" target="_blank" rel="noopener noreferrer">${icon("i-external")} ${esc(t("classics.openGamefaqs"))}</a>`
      : "";
    return `<div class="search-empty"><span>${esc(message)}</span>${fallback}</div>`;
  }

  function renderSaveSearchResults(items, errors, game) {
    if (!items || !items.length) {
      return saveSearchEmpty(t("classics.savesEmpty"), game, "saves")
        + (errors && errors.length ? `<p class="muted search-error">${esc(t("classics.searchError"))}</p>` : "");
    }
    return items.map((item) => {
      const url = safeUrl(item.url);
      if (!url) return "";
      const size = Number(item.size) > 0 ? `<span class="muted">${esc(fmtBytes(item.size))}</span>` : "";
      const platform = item.platform ? `<span class="badge">${esc(item.platform)}</span>` : "";
      const titleId = item.titleId ? `<span class="badge mono">${esc(item.titleId)}</span>` : "";
      return `<div class="save-item">
        <div class="save-item-main">
          <strong title="${esc(item.filename)}">${esc(item.filename)}</strong>
          <span class="save-item-meta"><span class="badge accent">${esc(item.source)}</span>${platform}${titleId}${size}</span>
          ${item.description ? `<p class="muted">${esc(item.description)}</p>` : ""}
        </div>
        <a class="btn btn-sm btn-primary" href="${esc(url)}" target="_blank" rel="noopener noreferrer" download>${icon("i-download")} ${esc(t("classics.saveDownload"))}</a>
      </div>`;
    }).join("")
      + (errors && errors.length ? `<p class="muted search-error">${esc(t("classics.searchError"))}</p>` : "");
  }

  function groupCheats(items) {
    const groups = new Map();
    for (const item of items || []) {
      const key = [item.source, item.title, item.titleId || ""].join("|");
      if (!groups.has(key)) groups.set(key, { source: item.source, title: item.title, titleId: item.titleId || "", codes: [] });
      groups.get(key).codes.push(item);
    }
    return [...groups.values()];
  }

  function renderCheatSearchResults(items, errors, game) {
    if (!items || !items.length) {
      return saveSearchEmpty(t("classics.cheatsEmpty"), game, "cheats")
        + (errors && errors.length ? `<p class="muted search-error">${esc(t("classics.searchError"))}</p>` : "");
    }
    const groups = groupCheats(items);
    const total = items.length;
    let displayed = 0;
    const html = groups.map((group) => {
      const codes = group.codes.slice(0, Math.max(0, 60 - displayed));
      displayed += codes.length;
      if (!codes.length) return "";
      return `<div class="cheat-group">
        <div class="cheat-group-head">
          <div class="cheat-group-title">
            <strong>${esc(group.title)}</strong>
            <span class="badge accent">${esc(group.source)}</span>
            ${group.titleId ? `<span class="badge mono">${esc(group.titleId)}</span>` : ""}
          </div>
          <button class="btn btn-sm btn-ghost" type="button" data-action="copy-all-codes">${icon("i-copy")} ${esc(t("classics.copyAllCodes"))}</button>
        </div>
        <div class="cheat-list">${codes.map((code, index) => `
          <div class="cheat-item">
            <div class="cheat-item-head">
              <strong>${esc(code.desc || t("classics.codeN", { n: index + 1 }))}</strong>
              <button class="btn btn-sm btn-ghost" type="button" data-action="copy-code">${icon("i-copy")} ${esc(t("classics.copyCode"))}</button>
            </div>
            <pre class="cheat-code">${esc(code.code)}</pre>
          </div>`).join("")}</div>
      </div>`;
    }).join("");
    const more = displayed < total ? `<p class="muted search-error">${esc(t("classics.codesTruncated", { shown: displayed, total }))}</p>` : "";
    return html + more
      + (errors && errors.length ? `<p class="muted search-error">${esc(t("classics.searchError"))}</p>` : "");
  }

  function saveSearchKey(game) {
    if (!game) return "";
    return [game.baseTitle || game.title || "", game.platform || game.system || game.platformName || ""].join("|");
  }

  function updateSaveSearchCount(root, id, count, labelKey) {
    const badge = root && root.querySelector("#" + id);
    if (badge) badge.textContent = count ? t(labelKey, { count: fmtNum(count) }) : "0";
  }

  function runSaveSearch(game, root, prefix) {
    if (!SAVE_SEARCH || !game || !root) return;
    const p = prefix || "classic";
    const savesBox = root.querySelector("#" + p + "Saves");
    const cheatsBox = root.querySelector("#" + p + "Cheats");
    if (!savesBox && !cheatsBox) return;
    const key = saveSearchKey(game);
    let entry = saveSearchCache.get(key);
    if (!entry) {
      entry = {
        saves: SAVE_SEARCH.searchSaves(game),
        cheats: SAVE_SEARCH.searchCheats(game)
      };
      saveSearchCache.set(key, entry);
    }
    const alive = (element) => element && element.isConnected;
    if (savesBox) {
      savesBox.innerHTML = saveSearchLoading(t("classics.savesLoading"));
      entry.saves.then((result) => {
        if (!alive(savesBox)) return;
        savesBox.innerHTML = renderSaveSearchResults(result.items, result.errors, game);
        updateSaveSearchCount(root, p + "SavesCount", result.items.length, "classics.savesCount");
      }).catch(() => {
        if (alive(savesBox)) savesBox.innerHTML = saveSearchEmpty(t("classics.searchError"), game, "saves");
      });
    }
    if (cheatsBox) {
      cheatsBox.innerHTML = saveSearchLoading(t("classics.cheatsLoading"));
      entry.cheats.then((result) => {
        if (!alive(cheatsBox)) return;
        cheatsBox.innerHTML = renderCheatSearchResults(result.items, result.errors, game);
        updateSaveSearchCount(root, p + "CheatsCount", result.items.length, "classics.codesCount");
      }).catch(() => {
        if (alive(cheatsBox)) cheatsBox.innerHTML = saveSearchEmpty(t("classics.searchError"), game, "cheats");
      });
    }
  }

  function renderGameExtras() {
    const g = state.game;
    if (!g) return "";
    const local = gameLocalVersions().filter((entry) => entry.type === "update" || entry.type === "dlc");
    const remote = g.catalogs.filter((entry) => (entry.tags || []).some((tag) => /^(update|dlc)$/i.test(tag)));
    const indexed = g.downloadOptions ? g.downloadOptions.extras : [];
    if (!local.length && !remote.length && !indexed.length) return `<p class="muted">${esc(t("game.noDlc"))}</p>`;
    return `${local.length ? `<div class="related-list">${local.map((entry) => `
      <button class="related-row" type="button" data-action="open-item" data-id="${esc(entry.id)}">
        ${icon(entry.type === "update" ? "i-layers" : "i-archive")}
        <span class="related-title">${esc(entry.title)}</span>
        <span class="badge ${entry.type === "update" ? "blue" : "amber"}">${esc(typeLabel(entry.type))}</span>
        <span class="muted">${esc(fmtBytes(entry.size))}</span>
      </button>`).join("")}</div>` : ""}
      ${remote.length ? `<div class="related-list">${remote.map((entry) => `
        <div class="catalog-item">
          <span class="related-title">${esc(entry.title)}</span>
          <span class="badge amber">${esc(typeLabel((entry.tags || []).find((tag) => /^(update|dlc)$/i.test(tag)) || "dlc"))}</span>
          <button class="btn btn-sm btn-primary" type="button" data-action="catalog-quick-download" data-url="${esc(entry.url)}" data-title="${esc(entry.title)}" data-filename="${esc(entry.filename)}" data-system="${esc(entry.system)}" data-kind="${(entry.tags || []).some((tag) => /^update$/i.test(tag)) ? "update" : "dlc"}">${icon("i-download")} ${esc(t("common.quickDownload"))}</button>
        </div>`).join("")}</div>` : ""}
      ${indexed.length ? `<div class="related-list">${indexed.map((item) => renderIndexedRow(item, item.itemKind === "update" ? "update" : "dlc")).join("")}</div>` : ""}`;
  }

  function renderGameVersions() {
    const g = state.game;
    if (!g) return "";
    const local = gameLocalVersions().filter((entry) => !g.region || regionCode(entry.region) === g.region);
    const catalog = g.catalogs.filter((entry) => !g.region || regionCode(entry.region) === g.region);
    let html = "";
    if (local.length) {
      html += `<h4>${esc(t("game.local"))}</h4><div class="related-list">${local.map((entry) => `
        <button class="related-row" type="button" data-action="open-item" data-id="${esc(entry.id)}">
          ${icon(systemIcon(entry.system))}
          <span class="related-title">${esc(entry.title)}</span>
          <span class="badge">${regionFlag(entry.region)}</span>
          <span class="badge ${TYPE_TONE[entry.type] || ""}">${esc(typeLabel(entry.type))}</span>
          <span class="muted">${esc(fmtBytes(entry.size))}</span>
        </button>`).join("")}</div>`;
    }
    if (catalog.length) {
      html += `<h4>${esc(t("game.catalogs"))}</h4><div class="related-list">${catalog.map((entry) => `
        <div class="catalog-item">
          <span class="related-title">${esc(entry.title)}</span>
          <span class="badge">${regionFlag(entry.region)}</span>
          ${entry.source ? `<span class="badge accent">${esc(entry.source)}</span>` : ""}
          <button class="btn btn-sm btn-primary" type="button" data-action="catalog-quick-download" data-url="${esc(entry.url)}" data-title="${esc(entry.title)}" data-filename="${esc(entry.filename)}" data-system="${esc(entry.system)}">${icon("i-download")} ${esc(t("common.quickDownload"))}</button>
        </div>`).join("")}</div>`;
    }
    const indexed = g.downloadOptions ? g.downloadOptions.versions : [];
    const visibleIndexed = indexed.filter((item) => {
      if (!g.region) return true;
      if (item.liveMothdex || item.sourceId === "mothdex-live") return true; // already filtered by Mothdex query region
      const region = extractRegion(item.title);
      return !region || regionCode(region) === g.region;
    });
    if (visibleIndexed.length) {
      html += `<h4>${esc(t("download.catalogTitle"))}</h4><div class="related-list">${visibleIndexed.map((item) => renderIndexedRow(item, "base")).join("")}</div>`;
    }
    if (!html) html = `<p class="muted">${esc(t("game.noVersions"))}</p>`;
    return html;
  }

  function refreshGameDownloads() {
    const g = state.game;
    if (!g) return;
    const versions = document.getElementById("gameVersions");
    if (versions) versions.innerHTML = renderGameVersions();
    const extras = document.getElementById("gameExtras");
    if (extras) extras.innerHTML = renderGameExtras();
    const countBadge = $("#modalRoot .game-versions-head .badge.accent");
    if (countBadge && g.downloadOptions) {
      countBadge.textContent = fmtNum(g.downloadOptions.total) + " " + t("download.versions");
    }
  }

  function gameCoverMeta(query) {
    const g = state.game;
    if (!g) return null;
    return {
      key: g.coverKey,
      system: g.system || "",
      title: g.coverTitle || g.title,
      region: g.coverRegion || "",
      query: query || g.coverTitle || g.title
    };
  }

  function setCoverStatus(messageKey, tone) {
    const status = document.getElementById("coverStatus");
    if (!status) return;
    status.textContent = messageKey ? t(messageKey) : "";
    status.dataset.tone = tone || "";
  }

  function updateCoverSource(record) {
    const label = document.getElementById("coverSource");
    if (!label) return;
    if (record && record.status === "ok") {
      label.textContent = record.source === "manual" ? t("cover.sourceManual")
        : record.source === "steamgriddb" ? t("cover.sourceSgdb")
        : record.source === "libretro" ? t("cover.sourceAuto")
        : t("cover.sourceAuto");
    } else {
      label.textContent = "";
    }
  }

  async function hydrateGameCover(options) {
    const g = state.game;
    if (!g || !Engine.Covers) return null;
    const opts = options || {};
    const meta = gameCoverMeta(opts.query);
    if (!meta) return null;
    setCoverStatus("cover.loading");
    const record = await Engine.Covers.load(meta, { force: Boolean(opts.force), query: opts.query, settings: state.settings });
    if (!state.game || state.game.coverKey !== g.coverKey) return null;
    const cover = document.getElementById("gameCover");
    if (!cover) return null;
    if (record && record.status === "ok" && record.dataUrl) {
      applyCoverImage(cover, record.dataUrl, record.source);
      g.coverSource = record.source;
      updateCoverSource(record);
      $$(".js-cover-art").forEach((other) => {
        if (other !== cover && other.dataset.coverKey === g.coverKey) applyCoverImage(other, record.dataUrl, record.source);
      });
      setCoverStatus(opts.force ? "cover.found" : "", "ok");
    } else {
      g.coverSource = "";
      updateCoverSource(null);
      setCoverStatus(opts.force ? "cover.notFound" : "", "warn");
    }
    return record;
  }

  function bindGameCoverControls(rootNode) {
    const rootEl = rootNode || document;
    const input = $("#coverUploadInput", rootEl);
    if (input) {
      input.addEventListener("change", async () => {
        const file = input.files && input.files[0];
        input.value = "";
        if (!file || !Engine.Covers) return;
        try {
          const g = state.game;
          const dataUrl = await Engine.Covers.readFile(file);
          const record = await Engine.Covers.saveManual(gameCoverMeta(), dataUrl);
          const cover = document.getElementById("gameCover");
          if (cover && record) applyCoverImage(cover, record.dataUrl, record.source);
          if (state.game) state.game.coverSource = record ? record.source : "";
          updateCoverSource(record);
          $$(".js-cover-art").forEach((other) => {
            if (other !== cover && record && other.dataset.coverKey === g.coverKey) applyCoverImage(other, record.dataUrl, record.source);
          });
          setCoverStatus("cover.uploaded", "ok");
          renderView();
          toast("success", t("cover.uploaded"));
        } catch (_) {
          setCoverStatus("cover.invalid", "warn");
          toast("error", t("cover.invalid"));
        }
      });
    }
    const form = $("#coverSearchForm", rootEl);
    if (form) {
      form.addEventListener("submit", (event) => {
        event.preventDefault();
        const field = $("#coverSearchInput", rootEl);
        const query = field ? field.value.trim() : "";
        if (!query) return;
        hydrateGameCover({ force: true, query });
      });
    }
    if (state.game && state.game.coverSource === "manual") updateCoverSource({ status: "ok", source: "manual" });
  }

  async function removeGameCover() {
    const g = state.game;
    if (!g || !Engine.Covers) return;
    await Engine.Covers.hide(gameCoverMeta());
    const cover = document.getElementById("gameCover");
    if (cover) {
      cover.hidden = true;
      cover.removeAttribute("src");
      const frame = cover.closest(".game-hero-cover");
      if (frame) {
        frame.classList.remove("has-art");
        delete frame.dataset.coverSource;
        const backdrop = frame.querySelector(".cover-bg");
        if (backdrop) backdrop.style.backgroundImage = "";
      }
    }
    $$(".js-cover-art").forEach((other) => {
      if (other.dataset.coverKey !== g.coverKey) return;
      other.hidden = true;
      other.removeAttribute("src");
      const frame = other.closest(".cover, .drawer-cover, .mini-cover");
      if (frame) {
        frame.classList.remove("has-art");
        const backdrop = frame.querySelector(".cover-bg");
        if (backdrop) backdrop.style.backgroundImage = "";
      }
    });
    g.coverSource = "";
    updateCoverSource(null);
    setCoverStatus("cover.removed", "ok");
    renderView();
  }

  async function hydrateGame() {
    const g = state.game;
    if (!g) return;
    g.downloadOptions = downloadOptionsForGame(g);
    refreshGameDownloads();
    g.catalogs = [];
    const catalogSources = state.catalogs.concat(BUILTIN_CATALOGS.map((c) => ({ id: "builtin:" + c.url, name: c.name, url: c.url })));
    for (const catalog of catalogSources) {
      try {
        const items = await loadCatalog(catalog);
        g.catalogs = g.catalogs.concat(items
          .filter((entry) => sameGame(entry.title, g.title))
          .map((entry) => Object.assign({}, entry, { source: catalog.name })));
      } catch (_) { /* ignore */ }
    }
    g.loading = false;
    refreshGameDownloads();
    hydrateGameCover();
  }

  async function readGameCheat(id) {
    const item = state.items.find((entry) => entry.id === id);
    const target = document.getElementById("gameCheatCodes");
    if (!item || !target) return;
    const file = await getFileForItem(item);
    if (!file) { target.innerHTML = `<p class="muted">${esc(t("detail.fileMissing"))}</p>`; return; }
    const text = await file.text();
    target.innerHTML = `<pre class="mono" style="white-space:pre-wrap;background:var(--panel);padding:10px;border-radius:8px">${esc(text.slice(0, 20000))}</pre>`;
  }

  /* ------------------------------------------------------------------------
     Settings
     ------------------------------------------------------------------------ */

  function primaryRootId() {
    const root = state.roots.find((entry) => entry.handle && !entry.demo) || state.roots.find((entry) => !entry.demo);
    return root ? root.id : "";
  }

  function detectedSystemChips() {
    const ids = unique(state.items.map((item) => item.system).filter((id) => id && id !== "unknown"));
    if (!ids.length) return `<span class="muted">${esc(t("settings.noSystemsYet"))}</span>`;
    return ids.slice(0, 16).map((id) => `<span class="badge system-chip">${icon(systemIcon(id))}${esc(systemName(id))}</span>`).join("");
  }

  function settingsRootPanel() {
    const roots = state.roots;
    return `
      <section class="settings-section wide primary-panel" id="settingsRoot">
        <div class="primary-panel-head">
          <span class="primary-icon">${icon("i-folder-plus")}</span>
          <div>
            <h3>${esc(t("settings.selectRomsFolder"))}</h3>
            <p>${esc(t("settings.selectRomsHint"))}</p>
          </div>
        </div>
        <div class="primary-actions">
          <button class="btn btn-primary" type="button" data-action="add-root">${icon("i-folder-plus")} ${esc(t("settings.selectRomsFolder"))}</button>
          ${roots.length ? `<button class="btn" type="button" data-action="scan-all-roots">${icon("i-refresh")} ${esc(t("settings.scanAll"))}</button>` : ""}
          <button class="btn btn-soft" type="button" data-action="import-files">${icon("i-upload")} ${esc(t("hero.import"))}</button>
        </div>
        <div class="detected-systems">
          <span class="detected-label">${esc(t("settings.detectedSystems"))}</span>
          <div class="chip-row">${detectedSystemChips()}</div>
        </div>
        <p class="panel-sub">${esc(t("settings.downloadRootHint"))}</p>
        ${libraryFolderHint()}
        ${roots.length ? `<div class="root-list">${roots.map(renderRootCard).join("")}</div>` : `<div class="empty-inline">${esc(t("settings.noRoots"))}</div>`}
      </section>`;
  }

  async function scanAllRoots() {
    if (state.scan.active) {
      toast("info", t("scan.scanning", { name: state.scan.name }));
      return;
    }
    const roots = state.roots.filter((root) => root.handle && !root.demo && !root.folderMode);
    if (!roots.length) {
      toast("warn", t("settings.noRoots"));
      return;
    }
    for (const root of roots) await scanRoot(root.id);
  }

  function renderMothdexSettings() {
    const sources = state.downloadCatalog ? state.downloadCatalog.listSources() : [];
    const mothdex = sources.find((s) => s.type === "mothdex" || s.id === "builtin:https://api.mothdex.net/v1") || null;
    const enabled = !mothdex || mothdex.isEnabled !== false;
    const customs = sources.filter((s) => s.type === "mothdex" && s.id !== (mothdex && mothdex.id));
    return `<div class="mothdex-settings" id="mothdexSettings">
      <h4 style="margin:14px 0 6px">${icon("i-disc")} ${esc(t("settings.mothdex"))}</h4>
      <p class="panel-sub" style="margin-bottom:10px">${esc(t("settings.mothdexHint"))}</p>
      <div class="setting-row">
        <div class="setting-copy"><strong>${esc(mothdex ? mothdex.name : "Mothdex")}</strong><small>https://api.mothdex.net/v1</small></div>
        <div class="setting-control"><label class="switch"><input type="checkbox" data-action="toggle-mothdex" ${enabled ? "checked" : ""}><span class="switch-track" aria-hidden="true"></span></label></div>
      </div>
      ${customs.length ? `<ul class="mothdex-customs">${customs.map((s) => `<li><span>${esc(s.name)}</span> <code dir="ltr">${esc(s.url)}</code> <button class="text-btn" type="button" data-action="remove-mothdex-source" data-id="${esc(s.id)}">${esc(t("common.remove"))}</button></li>`).join("")}</ul>` : ""}
      <form class="mothdex-add" data-form="mothdex-add" style="display:grid;gap:8px;margin-top:10px">
        <input class="input" name="mothdexName" placeholder="${esc(t("settings.mothdexName"))}">
        <input class="input" name="mothdexUrl" dir="ltr" placeholder="https://api.mothdex.net/v1" value="https://api.mothdex.net/v1">
        <input class="input" name="mothdexKey" placeholder="${esc(t("settings.mothdexKey"))}">
        <input class="input" name="mothdexPlatforms" dir="ltr" placeholder="${esc(t("settings.mothdexPlatforms"))}">
        <input class="input" name="mothdexRegions" dir="ltr" placeholder="${esc(t("settings.mothdexRegions"))}">
        <button class="btn btn-sm" type="button" data-action="add-mothdex-source">${icon("i-plus")} ${esc(t("settings.mothdexAdd"))}</button>
      </form>
    </div>`;
  }

  function designPreviewSvg(id) {
    if (id === "win11") {
      return `<svg class="design-preview-svg" viewBox="0 0 280 164" fill="none" aria-hidden="true">
        <defs>
          <linearGradient id="dp-win-bg" x1="0" y1="0" x2="280" y2="164" gradientUnits="userSpaceOnUse">
            <stop offset="0" stop-color="#1b212a"/><stop offset="1" stop-color="#202020"/>
          </linearGradient>
        </defs>
        <rect width="280" height="164" rx="10" fill="url(#dp-win-bg)"/>
        <rect x="8" y="8" width="264" height="148" rx="8" fill="#252527" stroke="rgba(255,255,255,0.12)"/>
        <rect x="14" y="14" width="60" height="136" rx="5" fill="#2c2c2e" stroke="rgba(255,255,255,0.06)"/>
        <rect x="20" y="24" width="48" height="12" rx="3" fill="rgba(255,255,255,0.09)"/>
        <rect x="20" y="26" width="3" height="8" rx="1.5" fill="#60cdff"/>
        <rect x="28" y="28" width="28" height="4" rx="2" fill="#ffffff" opacity="0.88"/>
        <rect x="20" y="42" width="48" height="10" rx="3" fill="transparent"/>
        <rect x="28" y="45" width="30" height="4" rx="2" fill="#ffffff" opacity="0.38"/>
        <rect x="20" y="56" width="48" height="10" rx="3" fill="transparent"/>
        <rect x="28" y="59" width="24" height="4" rx="2" fill="#ffffff" opacity="0.38"/>
        <rect x="82" y="14" width="184" height="22" rx="4" fill="#2e2e30" stroke="rgba(255,255,255,0.08)"/>
        <rect x="90" y="22" width="66" height="5" rx="2" fill="#ffffff" opacity="0.45"/>
        <rect x="82" y="34" width="184" height="2" rx="1" fill="#60cdff" opacity="0.9"/>
        <rect x="218" y="18" width="42" height="14" rx="4" fill="#60cdff"/>
        <rect x="82" y="44" width="56" height="50" rx="6" fill="#2f2f32" stroke="rgba(255,255,255,0.10)"/>
        <rect x="87" y="49" width="46" height="28" rx="3" fill="#3a4c66"/>
        <rect x="87" y="81" width="34" height="4" rx="1.5" fill="#ffffff" opacity="0.82"/>
        <rect x="87" y="87" width="20" height="3" rx="1.5" fill="#ffffff" opacity="0.4"/>
        <rect x="146" y="44" width="56" height="50" rx="6" fill="#2f2f32" stroke="rgba(255,255,255,0.10)"/>
        <rect x="151" y="49" width="46" height="28" rx="3" fill="#4f3e66"/>
        <rect x="151" y="81" width="38" height="4" rx="1.5" fill="#ffffff" opacity="0.82"/>
        <rect x="151" y="87" width="24" height="3" rx="1.5" fill="#ffffff" opacity="0.4"/>
        <rect x="210" y="44" width="56" height="50" rx="6" fill="#2f2f32" stroke="rgba(255,255,255,0.10)"/>
        <rect x="215" y="49" width="46" height="28" rx="3" fill="#35584b"/>
        <rect x="215" y="81" width="30" height="4" rx="1.5" fill="#ffffff" opacity="0.82"/>
        <rect x="215" y="87" width="18" height="3" rx="1.5" fill="#ffffff" opacity="0.4"/>
        <rect x="82" y="102" width="184" height="48" rx="6" fill="#2a2a2d" stroke="rgba(255,255,255,0.08)"/>
        <rect x="92" y="112" width="70" height="6" rx="2" fill="#ffffff" opacity="0.72"/>
        <rect x="92" y="124" width="120" height="4" rx="2" fill="#ffffff" opacity="0.32"/>
        <rect x="92" y="136" width="164" height="4" rx="2" fill="rgba(255,255,255,0.1)"/>
        <rect x="92" y="136" width="102" height="4" rx="2" fill="#60cdff"/>
      </svg>`;
    }
    if (id === "glass") {
      return `<svg class="design-preview-svg" viewBox="0 0 280 164" fill="none" aria-hidden="true">
        <defs>
          <linearGradient id="dp-gl-bg" x1="0" y1="0" x2="280" y2="164" gradientUnits="userSpaceOnUse">
            <stop offset="0" stop-color="#0a1226"/><stop offset="0.55" stop-color="#111d38"/><stop offset="1" stop-color="#1a1130"/>
          </linearGradient>
          <radialGradient id="dp-gl-orb1" cx="50%" cy="50%" r="50%">
            <stop offset="0" stop-color="#38bdf8" stop-opacity="0.75"/><stop offset="1" stop-color="#38bdf8" stop-opacity="0"/>
          </radialGradient>
          <radialGradient id="dp-gl-orb2" cx="50%" cy="50%" r="50%">
            <stop offset="0" stop-color="#c084fc" stop-opacity="0.65"/><stop offset="1" stop-color="#c084fc" stop-opacity="0"/>
          </radialGradient>
          <linearGradient id="dp-gl-sheen" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stop-color="#ffffff" stop-opacity="0.24"/><stop offset="0.5" stop-color="#ffffff" stop-opacity="0.06"/><stop offset="1" stop-color="#ffffff" stop-opacity="0.14"/>
          </linearGradient>
        </defs>
        <rect width="280" height="164" rx="10" fill="url(#dp-gl-bg)"/>
        <circle cx="72" cy="40" r="64" fill="url(#dp-gl-orb1)"/>
        <circle cx="222" cy="126" r="68" fill="url(#dp-gl-orb2)"/>
        <rect x="12" y="12" width="58" height="140" rx="16" fill="rgba(255,255,255,0.10)" stroke="rgba(255,255,255,0.28)"/>
        <rect x="18" y="22" width="46" height="14" rx="7" fill="rgba(255,255,255,0.22)" stroke="rgba(255,255,255,0.35)"/>
        <rect x="26" y="27" width="28" height="4" rx="2" fill="#ffffff" opacity="0.92"/>
        <rect x="26" y="45" width="30" height="4" rx="2" fill="#ffffff" opacity="0.5"/>
        <rect x="26" y="59" width="24" height="4" rx="2" fill="#ffffff" opacity="0.5"/>
        <rect x="80" y="12" width="188" height="24" rx="12" fill="rgba(255,255,255,0.12)" stroke="rgba(255,255,255,0.32)"/>
        <rect x="92" y="22" width="76" height="4" rx="2" fill="#ffffff" opacity="0.55"/>
        <rect x="220" y="17" width="40" height="14" rx="7" fill="rgba(96,205,255,0.55)" stroke="rgba(255,255,255,0.55)"/>
        <rect x="80" y="44" width="58" height="54" rx="14" fill="url(#dp-gl-sheen)" stroke="rgba(255,255,255,0.32)"/>
        <rect x="86" y="50" width="46" height="28" rx="9" fill="rgba(56,189,248,0.28)" stroke="rgba(255,255,255,0.22)"/>
        <rect x="88" y="83" width="32" height="4" rx="2" fill="#ffffff" opacity="0.9"/>
        <rect x="145" y="44" width="58" height="54" rx="14" fill="url(#dp-gl-sheen)" stroke="rgba(255,255,255,0.32)"/>
        <rect x="151" y="50" width="46" height="28" rx="9" fill="rgba(192,132,252,0.28)" stroke="rgba(255,255,255,0.22)"/>
        <rect x="153" y="83" width="36" height="4" rx="2" fill="#ffffff" opacity="0.9"/>
        <rect x="210" y="44" width="58" height="54" rx="14" fill="url(#dp-gl-sheen)" stroke="rgba(255,255,255,0.32)"/>
        <rect x="216" y="50" width="46" height="28" rx="9" fill="rgba(110,231,183,0.26)" stroke="rgba(255,255,255,0.22)"/>
        <rect x="218" y="83" width="28" height="4" rx="2" fill="#ffffff" opacity="0.9"/>
        <rect x="80" y="106" width="188" height="46" rx="16" fill="rgba(255,255,255,0.10)" stroke="rgba(255,255,255,0.28)"/>
        <rect x="92" y="116" width="84" height="5" rx="2.5" fill="#ffffff" opacity="0.86"/>
        <rect x="92" y="128" width="132" height="4" rx="2" fill="#ffffff" opacity="0.45"/>
        <rect x="92" y="138" width="164" height="5" rx="2.5" fill="rgba(255,255,255,0.18)"/>
        <rect x="92" y="138" width="110" height="5" rx="2.5" fill="#7dd3fc"/>
      </svg>`;
    }
    return `<svg class="design-preview-svg" viewBox="0 0 280 164" fill="none" aria-hidden="true">
      <rect width="280" height="164" rx="10" fill="#111318"/>
      <rect x="0" y="0" width="68" height="164" fill="#171a21"/>
      <rect x="10" y="20" width="48" height="16" rx="8" fill="#004a77"/>
      <rect x="18" y="26" width="28" height="4" rx="2" fill="#c2e7ff"/>
      <rect x="18" y="46" width="30" height="4" rx="2" fill="#c4c6d0" opacity="0.5"/>
      <rect x="18" y="60" width="24" height="4" rx="2" fill="#c4c6d0" opacity="0.5"/>
      <rect x="80" y="12" width="140" height="22" rx="11" fill="#1e222b"/>
      <rect x="92" y="21" width="68" height="4" rx="2" fill="#c4c6d0" opacity="0.6"/>
      <rect x="226" y="12" width="42" height="22" rx="11" fill="#a8c7fa"/>
      <rect x="236" y="21" width="22" height="4" rx="2" fill="#062e6f"/>
      <rect x="80" y="44" width="58" height="54" rx="14" fill="#1b1f27"/>
      <rect x="86" y="50" width="46" height="28" rx="10" fill="#27364f"/>
      <rect x="88" y="83" width="34" height="4" rx="2" fill="#e2e2e9"/>
      <rect x="88" y="90" width="20" height="3" rx="1.5" fill="#8e9099"/>
      <rect x="145" y="44" width="58" height="54" rx="14" fill="#1b1f27"/>
      <rect x="151" y="50" width="46" height="28" rx="10" fill="#3a2d4c"/>
      <rect x="153" y="83" width="38" height="4" rx="2" fill="#e2e2e9"/>
      <rect x="153" y="90" width="24" height="3" rx="1.5" fill="#8e9099"/>
      <rect x="210" y="44" width="58" height="54" rx="14" fill="#1b1f27"/>
      <rect x="216" y="50" width="46" height="28" rx="10" fill="#274239"/>
      <rect x="218" y="83" width="30" height="4" rx="2" fill="#e2e2e9"/>
      <rect x="218" y="90" width="18" height="3" rx="1.5" fill="#8e9099"/>
      <rect x="80" y="106" width="188" height="46" rx="16" fill="#191c24"/>
      <rect x="92" y="116" width="76" height="5" rx="2.5" fill="#e2e2e9"/>
      <rect x="92" y="127" width="124" height="4" rx="2" fill="#8e9099"/>
      <rect x="92" y="138" width="164" height="5" rx="2.5" fill="#2a2f3a"/>
      <rect x="92" y="138" width="104" height="5" rx="2.5" fill="#a8c7fa"/>
    </svg>`;
  }

  function renderSettings() {
    const settings = state.settings;
    const activeDesign = ["m3", "win11", "glass"].includes(settings.design) ? settings.design : "m3";
    const designs = [
      { id: "m3", badge: "Google" },
      { id: "win11", badge: "Fluent 2" },
      { id: "glass", badge: "Glass" }
    ];
    const accents = ["blue", "cyan", "amber", "rose", "violet", "green"];
    const accentColors = {
      blue: "#38bdf8",
      cyan: "#6fe3d2",
      amber: "#ffb454",
      rose: "#ff9ab8",
      violet: "#cfbcff",
      green: "#9be8b4"
    };
    return `
      <div class="page-head">
        <div>
          <span class="kicker"><span class="dot"></span>${esc(t("nav.settings"))}</span>
          <h1>${esc(t("settings.title"))}</h1>
          <p>${esc(t("settings.subtitle"))}</p>
        </div>
      </div>
      <div class="settings-grid">
        ${settingsRootPanel()}
        <section class="settings-section wide">
          <h3><span class="section-num">01</span> ${icon("i-sparkles")} ${esc(t("settings.design"))}</h3>
          <p class="setting-design-hint">${esc(t("settings.designHint"))}</p>
          <div class="design-picker" role="radiogroup" aria-label="${esc(t("settings.design"))}">
            ${designs.map((entry) => {
              const selected = activeDesign === entry.id;
              return `<button type="button" class="design-card${selected ? " active" : ""}" data-action="set-design" data-design="${entry.id}" role="radio" aria-checked="${selected ? "true" : "false"}">
                <div class="design-preview">
                  ${designPreviewSvg(entry.id)}
                  <span class="design-badge">${esc(entry.badge)}</span>
                  <span class="design-check" aria-hidden="true">${icon("i-check")}</span>
                </div>
                <div class="design-meta">
                  <strong>${esc(t("settings.design." + entry.id))}</strong>
                  <small>${esc(t("settings.design." + entry.id + "Desc"))}</small>
                </div>
              </button>`;
            }).join("")}
          </div>
        </section>
        <section class="settings-section">
          <h3><span class="section-num">02</span> ${icon("i-sun")} ${esc(t("settings.appearance"))}</h3>
          <div class="setting-row">
            <div class="setting-copy"><strong>${esc(t("settings.theme"))}</strong></div>
            <div class="setting-control">
              <div class="theme-options">
                ${[["dark", "i-moon"], ["light", "i-sun"], ["system", "i-monitor"]].map(([theme, iconName]) => `
                  <button type="button" class="${settings.theme === theme ? "active" : ""}" data-action="set-theme" data-theme="${theme}">
                    ${icon(iconName)}<span>${esc(t("settings.theme." + theme))}</span>
                  </button>`).join("")}
              </div>
            </div>
          </div>
          <div class="setting-row">
            <div class="setting-copy"><strong>${esc(t("settings.accent"))}</strong><small>${esc(t("settings.accent." + settings.accent))}</small></div>
            <div class="setting-control">
              <div class="accent-options">
                ${accents.map((accent) => `<button class="accent-swatch ${settings.accent === accent ? "active" : ""}" type="button" style="--swatch:${accentColors[accent]}" data-action="set-accent" data-accent="${accent}" aria-label="${esc(t("settings.accent." + accent))}"></button>`).join("")}
              </div>
            </div>
          </div>
          <div class="setting-row">
            <div class="setting-copy"><strong>${esc(t("settings.language"))}</strong></div>
            <div class="setting-control">
              <select class="select" data-action="set-locale">
                ${window.I18N.locales.map((locale) => `<option value="${locale.id}" ${settings.locale === locale.id ? "selected" : ""}>${esc(locale.label)}</option>`).join("")}
              </select>
            </div>
          </div>
          <div class="setting-row">
            <div class="setting-copy"><strong>${esc(t("settings.sound"))}</strong><small>${esc(t("settings.soundHint"))}</small></div>
            <div class="setting-control">
              <label class="switch">
                <input type="checkbox" data-action="toggle-sound" ${settings.sound !== false ? "checked" : ""}>
                <span class="switch-track" aria-hidden="true"></span>
              </label>
            </div>
          </div>
          <div class="setting-row">
            <div class="setting-copy"><strong>${esc(t("settings.soundVolume"))}</strong></div>
            <div class="setting-control">
              <input class="sound-volume" type="range" min="0" max="100" step="5"
                value="${Math.round((Number(settings.soundVolume ?? 0.5)) * 100)}"
                data-action="set-sound-volume" aria-label="${esc(t("settings.soundVolume"))}">
            </div>
          </div>
        </section>

        <section class="settings-section">
          <h3><span class="section-num">03</span> ${icon("i-settings")} ${esc(t("settings.preferences"))}</h3>
          <div class="setting-row">
            <div class="setting-copy"><strong>${esc(t("settings.preferredRegion"))}</strong><small>${esc(t("settings.preferredRegionHint"))}</small></div>
            <div class="setting-control">
              <select class="select" data-action="set-region">
                ${REGIONS.map((region) => `<option value="${esc(region)}" ${settings.preferredRegion === region ? "selected" : ""}>${esc(regionLabel(region))}</option>`).join("")}
              </select>
            </div>
          </div>
          <div class="setting-row">
            <div class="setting-copy"><strong>${esc(t("settings.sizeUnit"))}</strong></div>
            <div class="setting-control">
              <select class="select" data-action="set-size-unit">
                ${[["auto", t("settings.sizeUnit.auto")], ["mb", "MB"], ["gb", "GB"]].map(([unit, label]) => `<option value="${unit}" ${settings.sizeUnit === unit ? "selected" : ""}>${esc(label)}</option>`).join("")}
              </select>
            </div>
          </div>
          <div class="setting-row">
            <div class="setting-copy"><strong>${esc(t("library.includeArchives"))}</strong><small>${esc(t("settings.includeArchivesHint"))}</small></div>
            <div class="setting-control"><label class="switch" title="${esc(t("library.includeArchives"))}"><input type="checkbox" data-setting="includeArchives" aria-label="${esc(t("library.includeArchives"))}" ${settings.includeArchives ? "checked" : ""}><span class="switch-track" aria-hidden="true"></span></label></div>
          </div>
          <div class="setting-row">
            <div class="setting-copy"><strong>${esc(t("settings.includeBios"))}</strong><small>${esc(t("settings.includeBiosHint"))}</small></div>
            <div class="setting-control"><label class="switch" title="${esc(t("settings.includeBios"))}"><input type="checkbox" data-setting="includeBios" aria-label="${esc(t("settings.includeBios"))}" ${settings.includeBios ? "checked" : ""}><span class="switch-track" aria-hidden="true"></span></label></div>
          </div>
          <div class="setting-row">
            <div class="setting-copy"><strong>${esc(t("library.grid"))} / ${esc(t("library.list"))}</strong></div>
            <div class="setting-control">
              <div class="segmented">
                <button type="button" class="${settings.layout === "grid" ? "active" : ""}" data-action="set-layout" data-layout="grid">${icon("i-grid")} ${esc(t("library.grid"))}</button>
                <button type="button" class="${settings.layout === "list" ? "active" : ""}" data-action="set-layout" data-layout="list">${icon("i-list")} ${esc(t("library.list"))}</button>
              </div>
            </div>
          </div>
          <div class="setting-row">
            <div class="setting-copy"><strong>${esc(t("settings.dataSource"))}</strong><small>${esc(t("settings.dataSourceHint"))}</small></div>
            <div class="setting-control">
              <select class="select" data-action="set-data-source">
                ${[1, 2, 3, 4].map((mode) => `<option value="${mode}"${(Number(settings.dataSource) || 1) === mode ? " selected" : ""}>${esc(t("settings.dataSource." + mode))}</option>`).join("")}
              </select>
            </div>
          </div>
          <div class="setting-row auto-source-row">
            <div class="setting-copy"><strong>${esc(t("settings.autoData"))}</strong><small>${esc(t("settings.autoDataHint"))}</small></div>
            <div class="setting-control"><span class="badge accent">${icon("i-shield")} ${esc(t("settings.noLogin"))}</span></div>
          </div>
          <div class="setting-row">
            <div class="setting-copy"><strong>${esc(t("settings.artProvider"))}</strong><small>${esc(t("settings.artProviderHint"))}</small></div>
            <div class="setting-control">
              <select class="select" data-action="set-art-provider">
                ${["auto", "libretro", "steamgriddb"].map((mode) => `<option value="${mode}" ${(settings.artProvider || "auto") === mode ? " selected" : ""}>${esc(t("settings.artProvider." + mode))}</option>`).join("")}
              </select>
            </div>
          </div>
          <div class="setting-row">
            <div class="setting-copy"><strong>${esc(t("settings.sgdbKey"))}</strong><small>${esc(t("settings.sgdbHint"))}</small></div>
            <div class="setting-control"><input class="input" type="password" autocomplete="off" data-setting="sgdbKey" value="${esc(settings.sgdbKey || "")}" placeholder="${esc(t("settings.sgdbKey"))}"></div>
          </div>
          <div class="setting-row">
            <div class="setting-copy"><strong>${esc(t("settings.raUser"))}</strong><small>${esc(t("settings.raHint"))}</small></div>
            <div class="setting-control"><input class="input" type="text" autocomplete="off" data-setting="raUser" value="${esc(settings.raUser || "")}" placeholder="${esc(t("settings.raUser"))}"></div>
          </div>
          <div class="setting-row">
            <div class="setting-copy"><strong>${esc(t("settings.raToken"))}</strong></div>
            <div class="setting-control"><input class="input" type="password" autocomplete="off" data-setting="raToken" value="${esc(settings.raToken || "")}" placeholder="${esc(t("settings.raToken"))}"></div>
          </div>
          ${renderMothdexSettings()}
        </section>

        <section class="settings-section wide">
          <h3><span class="section-num">04</span> ${icon("i-logo")} ${esc(t("settings.about"))}</h3>
          <div class="about-box">
            <div class="about-mark">
              <span class="brand-mark">${icon("i-logo")}</span>
              <span>
                <strong>${esc(t("app.name"))}</strong>
                <small>${esc(t("app.tagline"))}</small>
              </span>
            </div>
            <p>${esc(t("settings.aboutText"))}</p>
            <p>${esc(t("settings.legalText"))}</p>
            <div class="settings-actions">
              <button class="btn btn-sm" type="button" data-action="install">${icon("i-install")} ${esc(t("settings.install"))}</button>
              <button class="btn btn-sm" type="button" data-action="check-update">${icon("i-refresh")} ${esc(t("settings.checkUpdate"))}</button>
              <span class="badge">${esc(t("settings.version"))} ${VERSION}</span>
            </div>
          </div>
        </section>
      </div>`;
  }

  async function updateStorageUI() {
    const fill = $("#storageFill");
    if (!fill) return;
    const estimate = await window.DB.estimate();
    const usage = estimate && estimate.usage ? estimate.usage : 0;
    const quota = estimate && estimate.quota ? estimate.quota : 0;
    fill.style.width = quota ? Math.min(100, (usage / quota) * 100) + "%" : "0%";
    const usageLabel = $("#storageUsage");
    const quotaLabel = $("#storageQuota");
    if (usageLabel) usageLabel.textContent = fmtBytes(usage);
    if (quotaLabel) quotaLabel.textContent = quota ? fmtBytes(quota) : "—";
  }

  async function saveSettings(patch, options) {
    const opts = options || {};
    state.settings = Object.assign({}, state.settings, patch);
    if (Object.prototype.hasOwnProperty.call(patch, "raUser") || Object.prototype.hasOwnProperty.call(patch, "raToken")) raClearCache();
    state.filters.includeArchives = state.settings.includeArchives;
    state.filters.includeBios = state.settings.includeBios;
    applySettings();
    if (!state.demo) {
      try {
        await window.DB.setSetting("settings", state.settings);
      } catch (_) {
        /* ignore */
      }
    }
    renderShell();
    if (opts.render !== false) renderView();
    if (!opts.silent) toast("success", t("toast.settingsSaved"));
  }

  /* ------------------------------------------------------------------------
     Item drawer
     ------------------------------------------------------------------------ */

  function openItem(id) {
    const item = state.items.find((entry) => entry.id === id);
    if (!item) return;
    state.selectedId = id;
    renderDrawer(item);
    if (item.isArchive) hydrateArchive(item);
  }

  function renderDrawer(item) {
    const palette = paletteFor(item.title + item.id);
    const related = state.items.filter((entry) =>
      entry.id !== item.id &&
      (item.titleId && entry.titleId ? item.titleId === entry.titleId : baseKey(entry) === baseKey(item))
    );
    const rows = [
      ["i-hard-drive", t("detail.size"), fmtBytes(item.size)],
      ["i-library", t("detail.system"), systemName(item.system)],
      ["i-globe", t("detail.region"), regionLabel(item.region)],
      ["i-tag", t("detail.type"), typeLabel(item.type)],
      ["i-clock", t("detail.added"), fmtDate(item.addedAt)],
      ["i-clock", t("detail.modified"), fmtDate(item.lastModified)],
      ["i-file", t("detail.extension"), item.ext || "—"],
      ["i-key", t("detail.titleId"), item.titleId || "—"],
      ["i-disc", t("detail.disc"), item.disc || "—"],
      ["i-wrench", t("detail.revision"), item.revision || "—"]
    ];
    const root = state.roots.find((entry) => entry.id === item.rootId);
    const sourceLabel = item.source === "download" ? t("detail.sourceDownload") : root && root.pseudo ? t("detail.sourceUpload") : t("detail.sourceScan");
    const drawer = `
      <div class="drawer" role="dialog" aria-modal="true" aria-label="${esc(item.title)}">
        <div class="drawer-head">
          <strong>${esc(t("common.details"))}</strong>
          <div class="drawer-head-actions">
            <button class="icon-btn sm" type="button" data-action="toggle-favorite" data-id="${esc(item.id)}" title="${esc(item.favorite ? t("detail.unfavorite") : t("detail.favorite"))}">${icon(item.favorite ? "i-heart-fill" : "i-heart")}</button>
            <button class="icon-btn sm" type="button" data-action="close-drawer" aria-label="${esc(t("common.close"))}">${icon("i-x")}</button>
          </div>
        </div>
        <div class="drawer-hero">
          <div class="drawer-cover" style="--c1:${palette[0]};--c2:${palette[1]}">
            <div class="cover-bg" aria-hidden="true"></div>
            ${coverImgMarkup(coverMetaFor(item))}
            ${icon(systemIcon(item.system))}
            <span>${esc(systemShort(item.system))}</span>
          </div>
          <div class="drawer-title-wrap">
            <div class="drawer-title">${esc(item.title)}</div>
            <div class="drawer-sub">
              <span class="badge accent">${esc(systemName(item.system))}</span>
              <span class="badge">${esc(regionLabel(item.region))}</span>
              <span class="badge ${TYPE_TONE[item.type] || ""}">${esc(typeLabel(item.type))}</span>
              ${item.favorite ? `<span class="badge rose">${icon("i-heart-fill")}${esc(t("tag.favorite"))}</span>` : ""}
            </div>
            <div class="drawer-path" title="${esc(item.path)}">${icon("i-folder")}${esc(item.path)}</div>
          </div>
        </div>
        <div class="drawer-body">
          <div class="detail-section">
            <h4>${esc(t("detail.overview"))}</h4>
            <div class="detail-grid">
              ${rows.map(([rowIcon, label, value]) => `
                <div class="detail-row">
                  <div class="detail-label">${icon(rowIcon)}${esc(label)}</div>
                  <div class="detail-value ${String(value).length > 22 ? "mono" : ""}">${esc(value)}</div>
                </div>`).join("")}
            </div>
          </div>
          ${item.languages && item.languages.length ? `<div class="detail-section">
            <h4>${esc(t("detail.languages"))}</h4>
            <div class="tag-row">${item.languages.map((language) => `<span class="tag">${esc(language.toUpperCase())}</span>`).join("")}</div>
          </div>` : ""}
          ${(() => {
            const base = (item.titleId && item.titleId) ? item.titleId : baseKey(item);
            const siblings = state.items.filter((entry) => entry.id !== item.id && ((item.titleId && entry.titleId) ? item.titleId === entry.titleId : baseKey(entry) === baseKey(item)));
            const cheats = siblings.filter((entry) => entry.ext === "cht" || (entry.tags || []).includes("cheat"));
            const saves = siblings.filter((entry) => entry.ext === "sav" || entry.ext === "srm" || entry.ext === "state");
            return (cheats.length ? `<div class="detail-section">
              <h4>${esc(t("detail.cheats"))}</h4>
              <div class="related-list">${cheats.map((entry) => `
                <button class="related-row" type="button" data-action="open-item" data-id="${esc(entry.id)}">
                  ${icon("i-wrench")}
                  <span class="related-title">${esc(entry.title)}</span>
                  <span class="badge">${esc(entry.filename)}</span>
                </button>`).join("")}</div>
            </div>` : "") + (saves.length ? `<div class="detail-section">
              <h4>${esc(t("detail.saves"))}</h4>
              <div class="related-list">${saves.map((entry) => `
                <button class="related-row" type="button" data-action="open-item" data-id="${esc(entry.id)}">
                  ${icon("i-hard-drive")}
                  <span class="related-title">${esc(entry.title)}</span>
                  <span class="badge">${esc(entry.filename)}</span>
                </button>`).join("")}</div>
            </div>` : "");
          })()}
          ${item.tags && item.tags.length ? `<div class="detail-section">
            <h4>${esc(t("detail.tags"))}</h4>
            <div class="tag-row">${item.tags.map((tag) => `<span class="tag ${tag}">${esc(tagLabel(tag))}</span>`).join("")}</div>
          </div>` : ""}
          ${item.isArchive ? `<div class="detail-section" id="archiveSection">
            <h4>${esc(t("detail.archive"))}</h4>
            <div id="archiveBody" class="note">${icon("i-clock")}<span>${esc(t("common.loading"))}</span></div>
          </div>` : ""}
          <div class="detail-section">
            <h4>${esc(t("detail.related"))}</h4>
            ${related.length ? `<div class="related-list">${related.map((entry) => `
              <button class="related-row" type="button" data-action="open-item" data-id="${esc(entry.id)}">
                ${icon(entry.type === "update" ? "i-layers" : "i-archive")}
                <span class="related-title">${esc(entry.title)}</span>
                <span class="badge ${entry.type === "update" ? "blue" : "amber"}">${esc(typeLabel(entry.type))}</span>
              </button>`).join("")}</div>` : `<p class="muted" style="font-size:10px">${esc(t("detail.relatedEmpty"))}</p>`}
          </div>
          <div class="detail-section">
            <h4>${esc(t("detail.source"))}</h4>
            <div class="note">${icon("i-folder")}<span>${esc(sourceLabel)}${root ? " — " + esc(root.name) : ""}</span></div>
          </div>
          ${!state.fileCache.has(item.id) && !(root && root.handle) ? `<div class="note warn">${icon("i-alert")}<span>${esc(t("detail.fileMissing"))} ${esc(t("detail.reimport"))}</span></div>` : ""}
          <div class="drawer-actions">
            <button class="btn btn-primary" type="button" data-action="open-game" data-id="${esc(item.id)}">${icon("i-layers")} ${esc(t("game.title"))}</button>
            ${item.isArchive && ZipKit.supported(item.filename) ? `<button class="btn btn-primary" type="button" data-action="extract-archive" data-id="${esc(item.id)}">${icon("i-archive")} ${esc(t("detail.extract"))}</button>` : ""}
            <button class="btn" type="button" data-action="save-copy" data-id="${esc(item.id)}">${icon("i-download")} ${esc(t("detail.saveCopy"))}</button>
            <button class="btn" type="button" data-action="copy-path" data-id="${esc(item.id)}">${icon("i-copy")} ${esc(t("detail.copyPath"))}</button>
            <button class="btn btn-danger" type="button" data-action="remove-item" data-id="${esc(item.id)}">${icon("i-trash")} ${esc(t("detail.remove"))}</button>
          </div>
        </div>
      </div>`;
    const rootElement = $("#drawerRoot");
    rootElement.innerHTML = `<div class="drawer-overlay" data-drawer-overlay>${drawer}</div>`;
    document.body.classList.add("drawer-open");
    hydrateCovers(rootElement);
    window.requestAnimationFrame(() => {
      const close = $(".drawer-head .icon-btn", rootElement);
      if (close) close.focus();
    });
  }

  function closeDrawer() {
    const rootElement = $("#drawerRoot");
    if (rootElement) rootElement.innerHTML = "";
    document.body.classList.remove("drawer-open");
    state.selectedId = null;
  }

  async function hydrateArchive(item) {
    const target = $("#archiveBody");
    if (!target) return;
    const file = await getFileForItem(item);
    if (!file) {
      target.className = "note warn";
      target.innerHTML = icon("i-alert") + "<span>" + esc(t("detail.fileMissing") + " " + t("detail.reimport")) + "</span>";
      return;
    }
    const ext = window.Systems.extensionOf(item.filename);
    if (ext === ".7z" || ext === ".rar") {
      target.className = "note warn";
      target.innerHTML = icon("i-alert") + "<span>" + esc(t("detail.unsupportedArchive")) + "</span>";
      return;
    }
    if (ext === ".gz") {
      const name = item.filename.replace(/\.gz$/i, "");
      target.className = "";
      target.innerHTML = `<div class="archive-list">
        <div class="archive-row">${icon("i-file")}<span class="archive-name">${esc(name)}</span><span class="archive-size">${esc(fmtBytes(item.size))}</span></div>
      </div>
      <p class="muted" style="margin-top:6px;font-size:9px">${esc(t("detail.archiveHint"))}</p>`;
      return;
    }
    if (ext !== ".zip") {
      target.className = "note warn";
      target.innerHTML = icon("i-alert") + "<span>" + esc(t("detail.unsupportedArchive")) + "</span>";
      return;
    }
    try {
      const entries = await window.ZipKit.list(file);
      state.archiveEntries.set(item.id, entries);
      const files = entries.filter((entry) => !entry.isDirectory);
      const detected = window.ZipKit.detectSystem(entries);
      target.className = "";
      target.innerHTML = `
        <div class="archive-list">
          ${files.slice(0, 80).map((entry) => `
            <div class="archive-row">
              ${icon("i-file")}
              <span class="archive-name" title="${esc(entry.name)}">${esc(entry.name)}</span>
              <span class="archive-size">${esc(fmtBytes(entry.uncompressedSize))}</span>
            </div>`).join("")}
        </div>
        ${files.length > 80 ? `<p class="muted" style="margin-top:5px;font-size:9px">+${fmtNum(files.length - 80)}</p>` : ""}
        <p class="muted" style="margin-top:6px;font-size:9px">${esc(t("detail.contents"))}: ${fmtNum(files.length)}${detected ? " • " + esc(t("detail.detectedSystem")) + ": " + esc(systemName(detected)) : ""}</p>`;
    } catch (error) {
      target.className = "note warn";
      target.innerHTML = icon("i-alert") + "<span>" + esc(t("detail.extractError") + " " + (error.message || "")) + "</span>";
    }
  }

  async function getFileForItem(item) {
    if (!item) return null;
    if (state.fileCache.has(item.id)) return state.fileCache.get(item.id);
    const root = state.roots.find((entry) => entry.id === item.rootId);
    if (!root || !root.handle) return null;
    try {
      if (root.handle.queryPermission) {
        let permission = await root.handle.queryPermission({ mode: "read" });
        if (permission !== "granted") permission = await root.handle.requestPermission({ mode: "read" });
        if (permission !== "granted") return null;
      }
      const parts = String(item.path || item.filename).split("/").filter(Boolean);
      const filename = parts.pop();
      let directory = root.handle;
      for (const part of parts) {
        directory = await directory.getDirectoryHandle(part);
      }
      const handle = await directory.getFileHandle(filename);
      const file = await handle.getFile();
      state.fileCache.set(item.id, file);
      return file;
    } catch (_) {
      return null;
    }
  }

  async function ensureDirectory(rootHandle, parts) {
    let directory = rootHandle;
    for (const part of parts.filter(Boolean)) {
      directory = await directory.getDirectoryHandle(part, { create: true });
    }
    return directory;
  }

  /* ------------------------------------------------------------------------
     Modals, confirmations, toasts
     ------------------------------------------------------------------------ */

  function openModal(options) {
    const opts = options || {};
    const rootElement = $("#modalRoot");
    if (!rootElement) return;
    closeDrawer();
    rootElement.innerHTML = `
      <div class="modal-overlay" data-modal-overlay>
        <div class="modal ${esc(opts.size || "")}" role="dialog" aria-modal="true" aria-label="${esc(opts.title || t("confirm.title"))}">
          <div class="modal-head">
            <div>
              <h3>${esc(opts.title || "")}</h3>
              ${opts.subtitleHtml ? `<p>${opts.subtitleHtml}</p>` : opts.subtitle ? `<p>${esc(opts.subtitle)}</p>` : ""}
            </div>
            <button class="icon-btn sm" type="button" data-action="close-modal" aria-label="${esc(t("common.close"))}">${icon("i-x")}</button>
          </div>
          <div class="modal-body">${opts.body || ""}</div>
          ${opts.footer ? `<div class="modal-foot">${opts.footer}</div>` : ""}
        </div>
      </div>`;
    document.body.classList.add("modal-open");
    state.modalOnClose = opts.onClose || null;
    if (opts.onMount) opts.onMount(rootElement);
    window.requestAnimationFrame(() => {
      const focusable = rootElement.querySelector("input:not([type=hidden]), select, textarea, button.btn-primary");
      if (focusable) focusable.focus();
    });
  }

  function closeModal() {
    const rootElement = $("#modalRoot");
    if (rootElement) rootElement.innerHTML = "";
    document.body.classList.remove("modal-open");
    if (state.modalOnClose) {
      const callback = state.modalOnClose;
      state.modalOnClose = null;
      callback();
    }
  }

  let lightboxState = null;

  function renderLightbox() {
    const element = document.getElementById("imageLightbox");
    if (!element || !lightboxState) return;
    const list = lightboxState.list;
    const image = element.querySelector(".lightbox-image");
    if (image) image.src = list[lightboxState.index];
    const previous = element.querySelector('[data-action="lightbox-prev"]');
    const next = element.querySelector('[data-action="lightbox-next"]');
    if (previous) previous.hidden = lightboxState.index <= 0;
    if (next) next.hidden = lightboxState.index >= list.length - 1;
    const counter = element.querySelector(".lightbox-counter");
    if (counter) counter.textContent = (lightboxState.index + 1) + " / " + list.length;
  }

  function stepLightbox(delta) {
    if (!lightboxState) return;
    const index = lightboxState.index + delta;
    if (index < 0 || index >= lightboxState.list.length) return;
    lightboxState.index = index;
    renderLightbox();
  }

  function openImageLightbox(list, index) {
    const images = (Array.isArray(list) ? list : [list]).filter(Boolean);
    if (!images.length) return;
    lightboxState = {
      list: images,
      index: Math.max(0, Math.min(Number(index) || 0, images.length - 1))
    };
    let element = document.getElementById("imageLightbox");
    if (element) element.remove();
    element = document.createElement("div");
    element.className = "image-lightbox";
    element.id = "imageLightbox";
    element.innerHTML = `
      <button class="lightbox-nav lightbox-prev" type="button" data-action="lightbox-prev" aria-label="${esc(t("classics.previousImage"))}">${icon("i-chevron-right")}</button>
      <button class="lightbox-nav lightbox-next" type="button" data-action="lightbox-next" aria-label="${esc(t("classics.nextImage"))}">${icon("i-chevron-left")}</button>
      <button class="lightbox-close" type="button" data-action="lightbox-close" aria-label="${esc(t("common.close"))}">${icon("i-x")}</button>
      <img class="lightbox-image" src="" alt="">
      <span class="lightbox-counter"></span>
      <span class="lightbox-hint">${esc(t("classics.imageHint"))}</span>`;
    element.addEventListener("click", (event) => {
      if (event.target === element) closeImageLightbox();
    });
    document.body.appendChild(element);
    document.body.classList.add("lightbox-open");
    renderLightbox();
  }

  function closeImageLightbox() {
    const element = document.getElementById("imageLightbox");
    if (element) element.remove();
    document.body.classList.remove("lightbox-open");
    lightboxState = null;
  }

  function confirmDialog(options) {
    const opts = options || {};
    openModal({
      title: opts.title || t("confirm.title"),
      subtitle: opts.message || "",
      size: "sm",
      body: "",
      footer: `
        <button class="btn" type="button" data-action="close-modal">${esc(t("confirm.cancel"))}</button>
        <button class="btn ${opts.danger === false ? "btn-primary" : "btn-danger"}" type="button" data-action="confirm-yes">${esc(opts.confirmLabel || t("confirm.confirm"))}</button>`,
      onMount: (rootElement) => {
        const button = $('[data-action="confirm-yes"]', rootElement);
        if (button) {
          button.addEventListener("click", () => {
            closeModal();
            if (opts.onConfirm) opts.onConfirm();
          });
        }
      }
    });
  }

  function toast(kind, message, detail, options) {
    const opts = options || {};
    const rootElement = $("#toastRoot");
    if (!rootElement) return;
    const iconName = kind === "success" ? "i-check" : kind === "error" ? "i-alert" : kind === "warn" ? "i-alert" : "i-info";
    const element = document.createElement("div");
    element.className = "toast " + (kind || "info");
    element.innerHTML = `
      <span class="toast-icon">${icon(iconName)}</span>
      <span class="toast-copy"><strong>${esc(message || "")}</strong>${detail ? `<small>${esc(detail)}</small>` : ""}</span>
      ${opts.action ? `<button class="toast-action" type="button" data-action="${esc(opts.action)}">${esc(opts.actionLabel || t("common.open"))}</button>` : ""}
      <button class="toast-close" type="button" aria-label="${esc(t("common.close"))}">${icon("i-x")}</button>`;
    const remove = () => {
      element.classList.add("leaving");
      window.setTimeout(() => element.remove(), 200);
    };
    element.querySelector(".toast-close").addEventListener("click", remove);
    rootElement.appendChild(element);
    window.setTimeout(remove, opts.duration || 4600);
  }

  /* ------------------------------------------------------------------------
     Archive extraction and item actions
     ------------------------------------------------------------------------ */

  function isGameFile(name) {
    if (/\.p8\.png$/i.test(name)) return true;
    const ext = window.Systems.extensionOf(name);
    return window.Systems.isKnownExtension(ext) || window.Systems.isArchive(name) ||
      SAVE_EXTENSIONS.has(ext) || CHEAT_EXTENSIONS.has(ext);
  }

  async function openExtractModal(item) {
    const file = await getFileForItem(item);
    if (!file) {
      toast("warn", t("detail.fileMissing"), t("detail.reimport"));
      return;
    }
    const root = state.roots.find((entry) => entry.id === item.rootId && entry.handle);
    const canRoot = Boolean(root);
    const detected = state.archiveEntries.get(item.id)
      ? window.ZipKit.detectSystem(state.archiveEntries.get(item.id))
      : null;
    const targetSystem = item.system && item.system !== "unknown" ? item.system : (detected || "unknown");
    openModal({
      title: t("modal.extractTitle"),
      subtitle: t("modal.extractDesc"),
      body: `
        <form id="extractForm">
          <div class="radio-cards">
            ${canRoot ? `<label class="radio-card"><input type="radio" name="destination" value="same" checked><span>${esc(t("modal.extractSame"))}</span></label>` : ""}
            ${canRoot ? `<label class="radio-card"><input type="radio" name="destination" value="system" ${canRoot ? "" : "checked"}><span>${esc(t("modal.extractSystem"))} — ${esc(systemName(targetSystem))}</span></label>` : ""}
            <label class="radio-card"><input type="radio" name="destination" value="choose" ${canRoot ? "" : "checked"}><span>${esc(t("modal.extractChoose"))}</span></label>
          </div>
          <label class="check-row" style="margin-top:12px"><input type="checkbox" name="overwrite"><span>${esc(t("modal.extractOverwrite"))}</span></label>
          <div id="extractProgress" class="field-hint" style="margin-top:10px"></div>
        </form>`,
      footer: `
        <button class="btn" type="button" data-action="close-modal">${esc(t("common.cancel"))}</button>
        <button class="btn btn-primary" type="submit" form="extractForm">${icon("i-archive")} ${esc(t("modal.extractStart"))}</button>`,
      onMount: (rootElement) => {
        const form = $("#extractForm", rootElement);
        if (!form) return;
        form.addEventListener("submit", async (event) => {
          event.preventDefault();
          const values = new FormData(form);
          const choice = String(values.get("destination") || "same");
          const overwrite = Boolean(values.get("overwrite"));
          const progress = $("#extractProgress", rootElement);
          const button = rootElement.querySelector('[type="submit"][form="extractForm"]');
          if (button) button.disabled = true;
          if (progress) progress.textContent = t("detail.extracting");

          let destination = null;
          let relativeBase = null;
          try {
            if (choice === "same" && root) {
              relativeBase = item.dir || "";
              destination = await ensureDirectory(root.handle, relativeBase.split("/").filter(Boolean));
            } else if (choice === "system" && root) {
              relativeBase = root.scope === "system" && root.system === targetSystem ? "" : window.Systems.folderFor(targetSystem);
              destination = await ensureDirectory(root.handle, relativeBase.split("/").filter(Boolean));
            } else {
              if (!window.showDirectoryPicker) throw new Error(t("toast.unsupported"));
              destination = await window.showDirectoryPicker({ mode: "readwrite" });
            }
          } catch (error) {
            if (button) button.disabled = false;
            if (error && error.name !== "AbortError") toast("error", t("toast.extractError"), error.message || String(error));
            return;
          }

          try {
            const ext = window.Systems.extensionOf(item.filename);
            let result;
            if (ext === ".gz") {
              result = await window.ZipKit.extractGzip(file, destination, item.filename.replace(/\.gz$/i, ""), overwrite);
            } else {
              result = await window.ZipKit.extract(file, destination, {
                overwrite,
                onProgress: (done, total, name) => {
                  if (progress) progress.textContent = t("detail.extracting") + " " + done + "/" + total + " — " + name;
                }
              });
            }
            if (result.errors && result.errors.length) {
              toast("warn", t("detail.extractError"), result.errors[0].message);
            }
            const entries = ext === ".gz"
              ? [{ name: item.filename.replace(/\.gz$/i, ""), isDirectory: false }]
              : (state.archiveEntries.get(item.id) || []);
            if (relativeBase !== null) {
              const added = [];
              entries.filter((entry) => !entry.isDirectory && isGameFile(entry.name)).forEach((entry) => {
                const path = [relativeBase, entry.name].filter(Boolean).join("/");
                const id = (root.id || "local") + "|" + path;
                const system = item.system && item.system !== "unknown"
                  ? item.system
                  : (detected || window.Systems.detectPath(path.split("/").slice(0, -1), null) || "unknown");
                const built = buildItem({
                  id,
                  rootId: root.id,
                  source: "scan",
                  filename: entry.name.split("/").pop(),
                  path,
                  system,
                  size: entry.uncompressedSize || 0,
                  isArchive: window.Systems.isArchive(entry.name)
                });
                const existing = state.items.find((candidate) => candidate.id === id);
                if (existing) {
                  built.favorite = existing.favorite;
                  built.addedAt = existing.addedAt;
                }
                added.push(built);
              });
              if (added.length) {
                state.items = state.items.filter((candidate) => !added.some((entry) => entry.id === candidate.id)).concat(added);
                if (!state.demo) await window.DB.putItems(added);
              }
            }
            closeModal();
            const message = t("detail.extractDone", { count: fmtNum(result.extracted || 0) });
            toast("success", message, result.skipped ? t("detail.extractSkipped", { count: fmtNum(result.skipped) }) : "");
            renderShell();
            renderView();
            if (state.selectedId === item.id) openItem(item.id);
          } catch (error) {
            if (button) button.disabled = false;
            if (progress) progress.textContent = "";
            toast("error", t("toast.extractError"), error.message || String(error));
          }
        });
      }
    });
  }

  async function saveCopyOf(item) {
    const file = await getFileForItem(item);
    if (!file) {
      toast("warn", t("detail.fileMissing"), t("detail.reimport"));
      return;
    }
    const url = URL.createObjectURL(file);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = item.filename || "game";
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 30000);
    toast("success", t("toast.saved"), item.filename);
  }

  async function copyPath(item) {
    try {
      await navigator.clipboard.writeText(item.path);
      toast("success", t("toast.copied"));
    } catch (_) {
      const area = document.createElement("textarea");
      area.value = item.path;
      document.body.appendChild(area);
      area.select();
      try {
        document.execCommand("copy");
        toast("success", t("toast.copied"));
      } catch (error) {
        toast("error", t("toast.unsupported"));
      }
      area.remove();
    }
  }

  async function toggleFavorite(id) {
    const item = state.items.find((entry) => entry.id === id);
    if (!item) return;
    item.favorite = !item.favorite;
    if (!state.demo) {
      try {
        await window.DB.putItems([item]);
      } catch (_) {
        /* ignore */
      }
    }
    toast("success", item.favorite ? t("toast.favoriteAdded") : t("toast.favoriteRemoved"));
    if (state.selectedId === id) renderDrawer(item);
    renderShell();
    if (state.view === "library" || state.view === "dashboard" || state.view === "extras") renderView();
  }

  function removeItem(id) {
    const item = state.items.find((entry) => entry.id === id);
    if (!item) return;
    confirmDialog({
      title: t("detail.removeConfirmTitle"),
      message: t("detail.removeConfirmMessage"),
      confirmLabel: t("detail.remove"),
      onConfirm: async () => {
        state.items = state.items.filter((entry) => entry.id !== id);
        state.fileCache.delete(id);
        if (!state.demo) {
          try {
            await window.DB.deleteItems([id]);
          } catch (_) {
            /* ignore */
          }
        }
        closeDrawer();
        toast("success", t("toast.itemRemoved"));
        renderShell();
        renderView();
      }
    });
  }

  /* ------------------------------------------------------------------------
     Roots, scanning and imports
     ------------------------------------------------------------------------ */

  async function persistRoot(root) {
    if (state.demo) return;
    try {
      await window.DB.putRoot(root);
    } catch (_) {
      if (root.handle) {
        const copy = Object.assign({}, root);
        delete copy.handle;
        try {
          await window.DB.putRoot(copy);
        } catch (error) {
          /* ignore */
        }
      }
    }
  }

  // Folders-only mode: read immediate child directory names, never game files.
  async function listRootFolderNames(handle) {
    const names = [];
    if (!handle || typeof handle.values !== "function") return names;
    for await (const entry of handle.values()) {
      if (entry.kind === "directory" && !String(entry.name || "").startsWith(".")) {
        names.push(entry.name);
      }
    }
    return names.sort((a, b) => String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: "base" }));
  }

  async function showRootFolders(rootId, cached, justAdded) {
    const root = state.roots.find((entry) => entry.id === rootId);
    if (!root) return;
    let names = cached || root.folders || [];
    if (root.handle && !state.demo) {
      try {
        names = await listRootFolderNames(root.handle);
        root.folders = names;
        await persistRoot(root);
      } catch (_) {
        /* Keep the cached names when the handle can no longer be read. */
      }
    }
    const rows = names.length
      ? `<div class="folder-list">${names.map((name, index) => `
          <div class="folder-list-item">
            <span class="folder-list-icon">${icon("i-folder")}</span>
            <span class="folder-list-name">${esc(name)}</span>
            <span class="folder-list-index">${fmtNum(index + 1)}</span>
          </div>`).join("")}</div>`
      : `<div class="empty-inline">${esc(t("roots.foldersEmpty"))}</div>`;
    openModal({
      title: t("roots.foldersTitle", { name: root.name }),
      subtitle: t("roots.foldersHint"),
      body: rows,
      footer: `<button class="btn" type="button" data-action="close-modal">${esc(t("common.close"))}</button>`
    });
    if (justAdded) toast("info", t("toast.foldersLoaded", { count: fmtNum(names.length) }));
  }

  // Fallback for browsers without showDirectoryPicker: derive the immediate
  // folder names from the webkitdirectory picker without importing any files.
  async function addFoldersFromPicker(files) {
    const names = new Set();
    for (const file of Array.from(files || [])) {
      const relative = String(file.webkitRelativePath || "");
      if (!relative) continue;
      // webkitRelativePath starts with the picked root: ROMS/SNES/game.zip.
      const parts = relative.split("/");
      const folder = parts.length > 2 ? parts[1] : "";
      if (folder && !folder.startsWith(".")) names.add(folder);
    }
    const folders = [...names].sort((a, b) => String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: "base" }));
    const root = {
      id: uid(),
      name: t("roots.browserFolders"),
      handle: null,
      scope: "roms",
      system: "",
      addedAt: Date.now(),
      lastScanAt: 0,
      permission: "granted",
      itemCount: 0,
      totalSize: 0,
      folders,
      folderMode: true
    };
    state.roots.push(root);
    await persistRoot(root);
    renderShell();
    renderView();
    toast("success", t("toast.rootAdded"), root.name);
    await showRootFolders(root.id, folders, true);
  }

  async function addRoot() {
    closeModal();
    if (state.demo) {
      toast("info", t("demo.title"), t("settings.demoExit"));
      return;
    }
    if (!window.showDirectoryPicker) {
      toast("info", t("roots.pathHint"));
      const picker = $("#folderPicker");
      if (picker) picker.click();
      return;
    }
    let handle;
    try {
      handle = await window.showDirectoryPicker({ id: "rom-shelf", mode: "readwrite" });
    } catch (error) {
      if (error && error.name !== "AbortError") toast("error", t("toast.permission"), error.message || String(error));
      return;
    }
    let permission = "granted";
    try {
      if (handle.requestPermission) permission = await handle.requestPermission({ mode: "readwrite" });
    } catch (_) {
      permission = "granted";
    }
    if (permission !== "granted") {
      toast("error", t("toast.permission"));
      return;
    }
    // Folders-only mode: list the names directly inside the ROMs folder and
    // do not discover or import any game files.
    const folders = await listRootFolderNames(handle);
    const root = {
      id: uid(),
      name: handle.name,
      handle,
      scope: "roms",
      system: "",
      addedAt: Date.now(),
      lastScanAt: 0,
      permission,
      itemCount: 0,
      totalSize: 0,
      folders,
      folderMode: true
    };
    state.roots.push(root);
    await persistRoot(root);
    renderShell();
    renderView();
    toast("success", t("toast.rootAdded"), handle.name);
    await showRootFolders(root.id, folders, true);
  }

  async function reconnectRoot(rootId) {
    const root = state.roots.find((entry) => entry.id === rootId);
    if (!root || !root.handle) {
      toast("warn", t("roots.permission"), t("roots.permissionHint"));
      return;
    }
    try {
      const permission = await root.handle.requestPermission({ mode: "readwrite" });
      root.permission = permission;
      await persistRoot(root);
      if (permission === "granted") {
        toast("success", t("toast.rootAdded"));
        if (root.folderMode) await showRootFolders(rootId);
        else await scanRoot(rootId);
      } else {
        toast("error", t("toast.permission"));
      }
    } catch (error) {
      toast("error", t("toast.permission"), error.message || String(error));
    }
  }

  function removeRoot(rootId) {
    const root = state.roots.find((entry) => entry.id === rootId);
    if (!root) return;
    confirmDialog({
      title: t("confirm.removeRoot"),
      message: t("detail.removeConfirmMessage"),
      confirmLabel: t("confirm.remove"),
      onConfirm: async () => {
        state.roots = state.roots.filter((entry) => entry.id !== rootId);
        state.items = state.items.filter((entry) => entry.rootId !== rootId);
        if (!state.demo) {
          try {
            await window.DB.deleteItemsByRoot(rootId);
            await window.DB.removeRoot(rootId);
          } catch (_) {
            /* ignore */
          }
        }
        toast("success", t("toast.rootRemoved"));
        renderShell();
        renderView();
      }
    });
  }

  function shouldSkipDirectory(name, depth) {
    if (depth > 8) return true;
    const lower = String(name || "").toLowerCase();
    if (!lower || lower.startsWith(".")) return true;
    if (SAVE_DIRS.has(lower)) return false;
    return MEDIA_DIRS.has(lower);
  }

  function updateScanBar() {
    const bar = $("#scanBar");
    if (!bar) return;
    bar.hidden = !state.scan.active;
    if (!state.scan.active) return;
    const title = $("#scanTitle");
    const current = $("#scanCurrent");
    const count = $("#scanCount");
    if (title) title.textContent = t("scan.scanning", { name: state.scan.name || "" });
    if (current) current.textContent = state.scan.current ? t("scan.current", { path: state.scan.current }) : "";
    if (count) count.textContent = fmtNum(state.scan.found);
  }

  async function scanRoot(rootId) {
    closeModal();
    const root = state.roots.find((entry) => entry.id === rootId);
    if (!root) return;
    if (root.demo || state.demo) {
      toast("info", t("demo.title"), t("demo.banner"));
      return;
    }
    if (!root.handle) {
      reconnectRoot(rootId);
      return;
    }
    if (state.scan.active) {
      toast("info", t("scan.scanning", { name: state.scan.name }));
      return;
    }
    try {
      if (root.handle.queryPermission) {
        let permission = await root.handle.queryPermission({ mode: "read" });
        if (permission !== "granted") permission = await root.handle.requestPermission({ mode: "read" });
        if (permission !== "granted") {
          toast("error", t("scan.permission"));
          return;
        }
      }
    } catch (_) {
      /* continue and let the iteration surface the error */
    }

    state.scan = { active: true, rootId: root.id, name: root.name, found: 0, current: "", cancelled: false, totalSize: 0 };
    updateScanBar();
    const existing = new Map(state.items.filter((entry) => entry.rootId === root.id).map((entry) => [entry.id, entry]));
    const seen = new Set();
    const collected = [];
    let lastTick = 0;

    const visit = async (directory, prefix, depth) => {
      if (state.scan.cancelled) return;
      for await (const entry of directory.values()) {
        if (state.scan.cancelled) return;
        const path = prefix ? prefix + "/" + entry.name : entry.name;
        if (entry.kind === "directory") {
          if (shouldSkipDirectory(entry.name, depth)) continue;
          await visit(entry, path, depth + 1);
          continue;
        }
        if (!isGameFile(entry.name)) continue;
        let file;
        try {
          file = await entry.getFile();
        } catch (_) {
          continue;
        }
        const ext = window.Systems.extensionOf(entry.name);
        const isSaveFile = SAVE_EXTENSIONS.has(ext);
        const isCheatFile = CHEAT_EXTENSIONS.has(ext);
        // Include the selected root name so a folder named "psx", "switch", etc.
        // is recognised even when ROMs sit directly inside it.
        const folders = [root.name].concat(path.split("/").slice(0, -1));
        let system = window.Systems.detectPath(folders, null) || window.Systems.detectFolder(root.name);
        if (!system) system = window.Systems.detectExtension(ext) || "unknown";
        const parentName = folders[folders.length - 1] || "";
        const folderTitle = (isSaveFile || isCheatFile) && parentName &&
          !window.Systems.detectFolder(parentName) && !SAVE_DIRS.has(parentName.toLowerCase())
          ? parentName.replace(/_/g, " ") : "";
        const id = root.id + "|" + path;
        const item = buildItem({
          id,
          rootId: root.id,
          source: "scan",
          filename: entry.name,
          path,
          system,
          baseTitle: folderTitle || undefined,
          type: isSaveFile ? "save" : isCheatFile ? "cheat" : undefined,
          size: file.size,
          lastModified: file.lastModified,
          isArchive: window.Systems.isArchive(entry.name)
        });
        const previous = existing.get(id);
        if (previous) {
          item.favorite = previous.favorite;
          item.addedAt = previous.addedAt;
        }
        state.fileCache.set(id, file);
        collected.push(item);
        seen.add(id);
        state.scan.found = collected.length;
        state.scan.totalSize += file.size;
        state.scan.current = path;
        if (Date.now() - lastTick > 120) {
          lastTick = Date.now();
          updateScanBar();
        }
      }
    };

    try {
      await visit(root.handle, "", 0);
    } catch (error) {
      state.scan.active = false;
      updateScanBar();
      toast("error", t("scan.error"), error.message || String(error));
      return;
    }

    if (state.scan.cancelled) {
      state.scan.active = false;
      updateScanBar();
      toast("warn", t("scan.cancelled"));
      return;
    }

    const stale = Array.from(existing.keys()).filter((id) => !seen.has(id));
    try {
      await window.DB.putItems(collected);
      if (stale.length) await window.DB.deleteItems(stale);
      root.lastScanAt = Date.now();
      root.itemCount = collected.length;
      root.totalSize = state.scan.totalSize;
      root.permission = "granted";
      await persistRoot(root);
    } catch (error) {
      toast("error", t("scan.error"), error.message || String(error));
    }

    state.items = state.items.filter((entry) => entry.rootId !== root.id).concat(collected);
    state.scan.active = false;
    updateScanBar();
    toast(collected.length ? "success" : "warn", collected.length ? t("scan.done", { count: fmtNum(collected.length) }) : t("scan.noFiles"));
    renderShell();
    renderView();
  }

  function normalizeImport(input) {
    if (input && input.file) return { file: input.file, path: input.path || input.file.name };
    const file = input;
    return { file, path: file.webkitRelativePath || file.name };
  }

  async function importFiles(inputs) {
    const list = Array.from(inputs || []).map(normalizeImport).filter((entry) => entry.file && isGameFile(entry.file.name));
    if (!list.length) {
      toast("warn", t("toast.noFiles"));
      return;
    }
    let root = state.roots.find((entry) => entry.pseudo && entry.id === "imports");
    if (!root) {
      root = {
        id: "imports",
        name: t("roots.imported"),
        pseudo: true,
        addedAt: Date.now(),
        lastScanAt: Date.now(),
        permission: "granted",
        itemCount: 0,
        totalSize: 0
      };
      state.roots.push(root);
      await persistRoot(root);
    }
    const byId = new Map(state.items.map((entry) => [entry.id, entry]));
    const imported = [];
    list.forEach((entry) => {
      const file = entry.file;
      const path = entry.path.replace(/\\/g, "/");
      const filename = path.split("/").pop();
      const id = root.id + "|" + path;
      const ext = window.Systems.extensionOf(filename);
      let system = window.Systems.detectPath(path.split("/").slice(0, -1), null);
      if (!system) system = window.Systems.detectExtension(ext) || "unknown";
      const item = buildItem({
        id,
        rootId: root.id,
        source: "upload",
        filename,
        path,
        system,
        size: file.size,
        lastModified: file.lastModified,
        isArchive: window.Systems.isArchive(filename)
      });
      const previous = byId.get(id);
      if (previous) {
        item.favorite = previous.favorite;
        item.addedAt = previous.addedAt;
      }
      state.fileCache.set(id, file);
      byId.set(id, item);
      imported.push(item);
    });
    state.items = Array.from(byId.values());
    root.lastScanAt = Date.now();
    root.itemCount = state.items.filter((entry) => entry.rootId === root.id).length;
    root.totalSize = sumSize(state.items.filter((entry) => entry.rootId === root.id));
    if (!state.demo) {
      try {
        await window.DB.putItems(imported);
        await persistRoot(root);
      } catch (error) {
        toast("error", t("toast.scanError"), error.message || String(error));
      }
    }
    toast("success", t("toast.imported"), t("common.files") + ": " + fmtNum(imported.length));
    renderShell();
    renderView();
  }

  function readDropEntry(entry, prefix, files) {
    return new Promise((resolve) => {
      if (!entry) return resolve();
      if (entry.isFile) {
        entry.file((file) => {
          files.push({ file, path: prefix + entry.name });
          resolve();
        }, () => resolve());
        return;
      }
      if (entry.isDirectory) {
        const reader = entry.createReader();
        const readBatch = () => {
          reader.readEntries(async (batch) => {
            if (!batch.length) {
              resolve();
              return;
            }
            await Promise.all(batch.map((child) => readDropEntry(child, prefix + entry.name + "/", files)));
            readBatch();
          }, () => resolve());
        };
        readBatch();
        return;
      }
      resolve();
    });
  }

  /* ------------------------------------------------------------------------
     Settings actions, demo mode and PWA
     ------------------------------------------------------------------------ */

  function exportIndex() {
    const roots = state.roots.map((root) => {
      const copy = Object.assign({}, root);
      delete copy.handle;
      return copy;
    });
    const payload = {
      app: "rom-shelf",
      version: 1,
      exportedAt: new Date().toISOString(),
      settings: state.settings,
      roots,
      catalogs: state.catalogs,
      downloads: state.downloads,
      items: state.items
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "rom-shelf-index-" + new Date().toISOString().slice(0, 10) + ".json";
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 30000);
    toast("success", t("settings.exportDone"));
  }

  async function importIndexFile(file) {
    try {
      const data = JSON.parse(await file.text());
      const rawItems = Array.isArray(data) ? data : Array.isArray(data.items) ? data.items : [];
      if (!rawItems.length) throw new Error(t("toast.noFiles"));
      const rebuilt = rawItems.map((raw) => {
        const filename = raw.filename || String(raw.path || "").split("/").pop() || "unknown";
        const item = buildItem({
          id: raw.id,
          rootId: raw.rootId || "imports",
          source: raw.source || "upload",
          filename,
          path: raw.path || filename,
          title: raw.title,
          system: raw.system,
          region: raw.region,
          regions: raw.regions,
          type: raw.type,
          tags: raw.tags,
          languages: raw.languages,
          size: raw.size,
          lastModified: raw.lastModified,
          addedAt: raw.addedAt,
          favorite: raw.favorite,
          titleId: raw.titleId,
          version: raw.version,
          disc: raw.disc,
          revision: raw.revision,
          isArchive: raw.isArchive
        });
        if (raw.baseTitle) item.baseTitle = raw.baseTitle;
        return item;
      }).filter((item) => item.id && item.title);
      const byId = new Map(state.items.map((entry) => [entry.id, entry]));
      rebuilt.forEach((item) => byId.set(item.id, item));
      state.items = Array.from(byId.values());
      const rawRoots = Array.isArray(data.roots) ? data.roots : [];
      rawRoots.forEach((raw) => {
        if (!raw || !raw.id || raw.demo) return;
        if (state.roots.some((entry) => entry.id === raw.id)) return;
        const root = Object.assign({}, raw);
        delete root.handle;
        state.roots.push(root);
        if (!state.demo) window.DB.putRoot(root).catch(() => {});
      });
      const rawCatalogs = Array.isArray(data.catalogs) ? data.catalogs : [];
      rawCatalogs.forEach((raw) => {
        if (!raw || !raw.id || !raw.url) return;
        if (state.catalogs.some((entry) => entry.id === raw.id)) return;
        const catalog = {
          id: String(raw.id),
          name: String(raw.name || t("sources.custom")).slice(0, 120),
          url: safeUrl(raw.url),
          addedAt: Number(raw.addedAt) || Date.now(),
          itemCount: Number(raw.itemCount) || 0
        };
        if (!catalog.url) return;
        state.catalogs.push(catalog);
        if (!state.demo) window.DB.putCatalog(catalog).catch(() => {});
      });
      if (!state.demo) await window.DB.putItems(rebuilt);

      // Restore every saved preference (including the RetroAchievements
      // account and view modes) and the download history from the export.
      if (data.settings && typeof data.settings === "object") {
        state.settings = Object.assign(defaultSettings(), data.settings);
        applySettings();
        if (!state.demo) await window.DB.setSetting("settings", state.settings);
      }
      const rawDownloads = Array.isArray(data.downloads) ? data.downloads : [];
      rawDownloads.forEach((raw) => {
        if (!raw || !raw.id) return;
        const job = Object.assign({}, raw);
        if (!state.downloads.some((entry) => entry.id === job.id)) state.downloads.push(job);
        if (!state.demo) window.DB.putDownload(job).catch(() => {});
      });

      toast("success", t("settings.importDone"), fmtNum(rebuilt.length));
      renderShell();
      renderView();
    } catch (error) {
      toast("error", t("settings.import"), error.message || String(error));
    }
  }

  async function clearLibrary() {
    confirmDialog({
      title: t("settings.clearConfirmTitle"),
      message: t("settings.clearConfirmMessage"),
      confirmLabel: t("confirm.clear"),
      onConfirm: async () => {
        if (!state.demo) await window.DB.clearLibrary();
        state.items = [];
        state.fileCache.clear();
        closeDrawer();
        toast("success", t("toast.cleared"));
        renderShell();
        renderView();
      }
    });
  }

  async function clearEverything() {
    confirmDialog({
      title: t("settings.clearAllConfirmTitle"),
      message: t("settings.clearAllConfirmMessage"),
      confirmLabel: t("confirm.clearAll"),
      onConfirm: async () => {
        if (!state.demo) await window.DB.clearEverything();
        state.items = [];
        state.roots = [];
        state.catalogs = [];
        state.downloads = [];
        state.fileCache.clear();
        state.catalogCache.clear();
        state.realSnapshot = null;
        state.settings = defaultSettings();
        state.filters = createFilters();
        state.demo = false;
        state.ready = true;
        applySettings();
        closeDrawer();
        navigate("dashboard");
        toast("success", t("toast.cleared"));
        renderView();
      }
    });
  }

  async function enterDemo() {
    if (!state.realSnapshot) {
      state.realSnapshot = { items: state.items, roots: state.roots, catalogs: state.catalogs, downloads: state.downloads };
    }
    const demo = demoData();
    state.items = demo.items;
    state.roots = demo.roots;
    state.catalogs = [];
    state.downloads = [];
    state.fileCache.clear();
    state.demo = true;
    toast("info", t("toast.demo"));
    renderShell();
    renderView();
  }

  async function exitDemo() {
    if (IS_DEMO) {
      const base = location.pathname + location.hash;
      location.href = base;
      return;
    }
    state.demo = false;
    const snapshot = state.realSnapshot;
    state.realSnapshot = null;
    if (snapshot) {
      state.items = snapshot.items;
      state.roots = snapshot.roots;
      state.catalogs = snapshot.catalogs;
      state.downloads = snapshot.downloads;
    } else {
      try {
        const [items, roots, catalogs, downloads] = await Promise.all([
          window.DB.getItems(), window.DB.getRoots(), window.DB.getCatalogs(), window.DB.getDownloads()
        ]);
        state.items = items;
        state.roots = roots;
        state.catalogs = catalogs;
        state.downloads = downloads;
      } catch (_) {
        /* ignore */
      }
    }
    state.fileCache.clear();
    toast("success", t("toast.cleared"));
    renderShell();
    renderView();
  }

  function cycleLanguage() {
    const locales = window.I18N.locales;
    const index = locales.findIndex((locale) => locale.id === state.settings.locale);
    const next = locales[(index + 1) % locales.length];
    saveSettings({ locale: next.id }, { silent: true });
  }

  function openSidebar() {
    document.body.classList.add("sidebar-open");
  }

  function closeSidebar() {
    document.body.classList.remove("sidebar-open");
  }

  function openAddModal() {
    openModal({
      title: t("modal.addTitle"),
      subtitle: t("modal.addSubtitle"),
      body: `<div class="modal-options">
        <button class="modal-option" type="button" data-action="add-root">
          <span class="modal-option-icon">${icon("i-folder-plus")}</span>
          <span><strong>${esc(t("modal.scanTitle"))}</strong><small>${esc(t("modal.scanDesc"))}</small></span>
        </button>
        <button class="modal-option" type="button" data-action="import-files">
          <span class="modal-option-icon">${icon("i-upload")}</span>
          <span><strong>${esc(t("modal.importTitle"))}</strong><small>${esc(t("modal.importDesc"))}</small></span>
        </button>
        <button class="modal-option" type="button" data-action="open-download">
          <span class="modal-option-icon">${icon("i-download")}</span>
          <span><strong>${esc(t("modal.downloadTitle"))}</strong><small>${esc(t("modal.downloadDesc"))}</small></span>
        </button>
        <button class="modal-option" type="button" data-action="add-catalog">
          <span class="modal-option-icon">${icon("i-database")}</span>
          <span><strong>${esc(t("modal.sourceTitle"))}</strong><small>${esc(t("modal.sourceDesc"))}</small></span>
        </button>
      </div>`,
      footer: `<button class="btn" type="button" data-action="close-modal">${esc(t("common.cancel"))}</button>`
    });
  }

  async function installApp() {
    if (state.deferredPrompt) {
      state.deferredPrompt.prompt();
      try {
        await state.deferredPrompt.userChoice;
      } catch (_) {
        /* ignore */
      }
      state.deferredPrompt = null;
      return;
    }
    const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
    toast("info", ios ? t("install.ios") : t("settings.installHint"));
  }

  function applyUpdate() {
    if (state.waitingWorker) {
      state.waitingWorker.postMessage({ type: "SKIP_WAITING" });
      state.waitingWorker = null;
      return;
    }
    if (navigator.serviceWorker) {
      navigator.serviceWorker.getRegistration().then((registration) => {
        if (registration) registration.update();
      }).catch(() => {});
    }
    toast("info", t("settings.checkUpdate"));
  }

  function registerServiceWorker() {
    if (!("serviceWorker" in navigator) || !/^https?:$/.test(location.protocol)) return;
    navigator.serviceWorker.register("sw.js").then((registration) => {
      registration.addEventListener("updatefound", () => {
        const worker = registration.installing;
        if (!worker) return;
        worker.addEventListener("statechange", () => {
          if (worker.state === "installed" && navigator.serviceWorker.controller) {
            state.waitingWorker = worker;
            toast("info", t("toast.updateReady"), "", {
              action: "apply-update",
              actionLabel: t("settings.updateNow"),
              duration: 12000
            });
          }
        });
      });
    }).catch(() => {
      /* Offline caching is optional. */
    });
    navigator.serviceWorker.addEventListener("controllerchange", () => {
      if (state.reloading) return;
      state.reloading = true;
      location.reload();
    });
  }

  /* ------------------------------------------------------------------------
     Events
     ------------------------------------------------------------------------ */

  function quickFilter(key) {
    const filters = createFilters();
    filters.q = state.filters.q;
    filters.includeArchives = state.settings.includeArchives;
    filters.includeBios = state.settings.includeBios;
    if (key === "hacks") filters.tags.add("hack");
    else if (key === "updates") filters.types.add("update");
    else if (key === "archives") filters.tags.add("archive");
    else if (key === "favorites") filters.favorites = true;
    else if (key === "bios") filters.types.add("bios");
    state.filters = filters;
    state.visible = 60;
    navigate("settings", { focus: "library" });
  }

  function applySizeFilter() {
    const minInput = $("#filterMinSize");
    const maxInput = $("#filterMaxSize");
    state.filters.minSize = Math.max(0, Number(minInput && minInput.value) || 0);
    state.filters.maxSize = Math.max(0, Number(maxInput && maxInput.value) || 0);
    state.visible = 60;
    renderView();
  }

  function removeFilterValue(filter, value) {
    if (filter === "favorites") state.filters.favorites = false;
    else if (filter === "minSize") state.filters.minSize = 0;
    else if (filter === "maxSize") state.filters.maxSize = 0;
    else if (state.filters[filter] && state.filters[filter].delete) state.filters[filter].delete(value);
    state.visible = 60;
    renderView();
  }

  function resetFilters() {
    const search = $("#globalSearch");
    if (search) search.value = "";
    state.filters = createFilters();
    state.filters.includeArchives = state.settings.includeArchives;
    state.filters.includeBios = state.settings.includeBios;
    state.visible = 60;
    renderView();
  }

  async function handleClick(event) {
    const drawerOverlay = event.target.closest("[data-drawer-overlay]");
    if (drawerOverlay && event.target === drawerOverlay) {
      closeDrawer();
      return;
    }
    const modalOverlay = event.target.closest("[data-modal-overlay]");
    if (modalOverlay && event.target === modalOverlay) {
      closeModal();
      return;
    }
    if (event.target.id === "sidebarScrim") {
      closeSidebar();
      return;
    }
    const navLink = event.target.closest('a[href^="#/"]');
    if (navLink) {
      if (navLink.dataset.focus) state.settingsFocus = navLink.dataset.focus;
      closeSidebar();
      return;
    }
    const trigger = event.target.closest("[data-action]");
    if (!trigger) {
      closeClassicSortMenu();
      return;
    }
    const action = trigger.dataset.action;
    if (!trigger.closest(".classic-sort-wrap")) closeClassicSortMenu();
    const id = trigger.dataset.id;
    const item = id ? state.items.find((entry) => entry.id === id) : null;

    switch (action) {
      case "add-root":
        addRoot();
        break;
      case "scan-all-roots":
        scanAllRoots();
        break;
      case "scan-root":
        if (id) scanRoot(id);
        else addRoot();
        break;
      case "view-root-folders":
        if (id) showRootFolders(id);
        break;
      case "reconnect-root":
        if (id) reconnectRoot(id);
        break;
      case "remove-root":
        if (id) removeRoot(id);
        break;
      case "import-files":
        closeModal();
        {
          const picker = $("#filePicker");
          if (picker) picker.click();
        }
        break;
      case "open-add":
        openAddModal();
        break;
      case "navigate":
        if (trigger.dataset.view) {
          const options = trigger.dataset.focus ? { focus: trigger.dataset.focus } : undefined;
          navigate(trigger.dataset.view, options);
        }
        break;
      case "open-item":
        if (id) openItem(id);
        break;
      case "toggle-favorite":
        if (id) toggleFavorite(id);
        break;
      case "quick-filter":
        if (trigger.dataset.quick) quickFilter(trigger.dataset.quick);
        break;
      case "filter-system":
        if (trigger.dataset.system) {
          state.filters.systems = new Set([trigger.dataset.system]);
          state.visible = 60;
          navigate("settings", { focus: "library" });
        }
        break;
      case "show-all-systems":
        state.filters.systems = new Set();
        state.visible = 60;
        navigate("settings", { focus: "library" });
        break;
      case "set-layout":
        if (trigger.dataset.layout) saveSettings({ layout: trigger.dataset.layout }, { silent: true });
        break;
      case "load-more":
        state.visible += 60;
        renderView();
        break;
      case "clear-filters":
        resetFilters();
        break;
      case "remove-filter":
        removeFilterValue(trigger.dataset.filter, trigger.dataset.value);
        break;
      case "apply-size":
        applySizeFilter();
        break;
      case "open-filters":
        {
          const panel = $("#filterPanel");
          if (panel) {
            panel.classList.toggle("mobile");
            if (panel.classList.contains("mobile")) panel.scrollIntoView({ behavior: "smooth", block: "start" });
          }
        }
        break;
      case "open-sidebar":
        openSidebar();
        break;
      case "close-sidebar":
        closeSidebar();
        break;
      case "cancel-scan":
        state.scan.cancelled = true;
        break;
      case "install":
        installApp();
        break;
      case "cycle-language":
        cycleLanguage();
        break;
      case "enter-demo":
        enterDemo();
        break;
      case "exit-demo":
        exitDemo();
        break;
      case "open-downloads":
        navigate("downloads");
        break;
      case "open-download":
        closeModal();
        openDownloadModal();
        break;
      case "open-download-url":
        {
          const job = state.downloads.find((entry) => entry.id === id);
          if (job && job.url) openUrlInBrowser(job.url);
        }
        break;
      case "cancel-download":
        {
          const controller = state.abortControllers.get(id);
          if (controller) controller.abort();
          else {
            const job = state.downloads.find((entry) => entry.id === id);
            if (job) {
              job.status = "cancelled";
              job.finishedAt = Date.now();
              saveDownloadJob(job);
              refreshDownloadsView();
            }
          }
        }
        break;
      case "retry-download":
        {
          const job = state.downloads.find((entry) => entry.id === id);
          if (job) {
            job.status = "queued";
            job.error = "";
            job.received = 0;
            job.speed = 0;
            job.finishedAt = 0;
            startDownload(job);
          }
        }
        break;
      case "remove-download":
        state.downloads = state.downloads.filter((entry) => entry.id !== id);
        if (!state.demo) window.DB.removeDownload(id).catch(() => {});
        refreshDownloadsView();
        break;
      case "clear-downloads":
        confirmDialog({
          title: t("downloads.clearHistory"),
          message: t("downloads.emptyHint"),
          confirmLabel: t("confirm.clear"),
          onConfirm: async () => {
            if (!state.demo) await window.DB.clearDownloads();
            state.downloads = [];
            refreshDownloadsView();
          }
        });
        break;
      case "cover-upload":
        {
          const input = document.getElementById("coverUploadInput");
          if (input) input.click();
        }
        break;
      case "cover-auto":
        hydrateGameCover({ force: true });
        break;
      case "cover-remove":
        removeGameCover();
        break;
      case "dl-open-group":
        {
          const group = indexedGroups().find((entry) => entry.key === trigger.dataset.group);
          if (!group) break;
          const newest = Engine.Matcher.sortResults(group.base.length ? group.base : group.extras)[0] || {};
          openGamePage({
            title: newest.title || group.baseGameKey,
            system: group.platform === "any" ? "" : group.platform,
            region: newest.region || "",
            alternativeNames: [],
            baseGameKey: group.baseGameKey,
            downloadGroup: group.key
          });
        }
        break;
      case "dl-open-options":
        {
          const game = state.game;
          if (!game) break;
          const base = game.downloadOptions || downloadOptionsForGame(game);
          game.downloadOptions = base;
          // Open with what is already indexed, then fill in the live sources.
          openDownloadOptionsModal({
            title: game.title,
            items: (base.versions || []).concat(base.extras || []),
            sources: game.liveSources || []
          });
          Promise.resolve().then(async () => {
            try { await refreshGameMothdex(game, game.region); } catch (_) {}
            try { await refreshGameLiveSources(game); } catch (_) {}
            if (!state.downloadModal || !document.getElementById("dlOptionsList")) return;
            const options = game.downloadOptions || base;
            state.downloadModal.items = (options.versions || []).concat(options.extras || []);
            state.downloadModal.sourceStatus = game.liveSources || [];
            const strip = document.getElementById("dlOptionsSources");
            if (strip) strip.innerHTML = renderDownloadSourceStrip(state.downloadModal.sourceStatus);
            const select = document.getElementById("dlOptionsSource");
            if (select) {
              const known = unique(state.downloadModal.items.map((item) => item.sourceId));
              const current = select.value;
              select.innerHTML = `<option value="">${esc(t("download.allSources"))}</option>`
                + known.map((id) => {
                  const match = state.downloadModal.items.find((item) => item.sourceId === id);
                  return `<option value="${esc(id)}">${esc((match && match.sourceName) || downloadSourceName(id))}</option>`;
                }).join("");
              if (known.indexOf(current) >= 0) select.value = current;
            }
            if (state.downloadModal.refresh) state.downloadModal.refresh();
          }).catch(() => {});
        }
        break;
      case "dl-live-search":
        {
          const game = state.game;
          if (!game) break;
          const only = trigger.dataset.source ? [trigger.dataset.source] : [];
          toast("info", t("common.loading"), t("classics.downloadSources"));
          refreshGameLiveSources(game, only).then((count) => {
            if (state.downloadModal && document.getElementById("dlOptionsList")) {
              const options = game.downloadOptions || { versions: [], extras: [] };
              state.downloadModal.items = (options.versions || []).concat(options.extras || []);
              state.downloadModal.sourceStatus = game.liveSources || [];
              const strip = document.getElementById("dlOptionsSources");
              if (strip) strip.innerHTML = renderDownloadSourceStrip(state.downloadModal.sourceStatus);
              if (state.downloadModal.refresh) state.downloadModal.refresh();
            }
            toast("success", t("download.refreshed"), String(count));
          }).catch((error) => toast("error", t("classics.searchError"), error && error.message));
        }
        break;
      case "dl-option-copy":
        {
          const entry = state.downloadModal && state.downloadModal.items[Number(trigger.dataset.index)];
          if (!entry) break;
          copyToClipboard(downloadUri((entry.uris || [])[Number(trigger.dataset.uri)]));
        }
        break;
      case "dl-option-download":
        {
          const entry = state.downloadModal && state.downloadModal.items[Number(trigger.dataset.index)];
          if (entry) startIndexedDownload(entry, (entry.uris || [])[Number(trigger.dataset.uri)]);
        }
        break;
      case "dl-refresh-source":
        {
          const manager = state.downloadCatalog;
          if (!manager) break;
          manager.refreshSource(trigger.dataset.id).then((result) => {
            toast("success", t("download.refreshed"), String(result.count));
            renderView();
          }).catch((error) => toast("error", t("download.refreshFailed"), error.message || String(error)));
        }
        break;
      case "dl-refresh-all":
        {
          const manager = state.downloadCatalog;
          if (!manager) break;
          manager.refreshAll().then((results) => {
            const count = results.reduce((sum, result) => sum + (result.count || 0), 0);
            const failed = results.filter((result) => result.error).length;
            toast(failed && !count ? "error" : "success", t("download.refreshed"), String(count) + (failed ? " · " + failed : ""));
            renderView();
          }).catch((error) => toast("error", t("download.refreshFailed"), error.message || String(error)));
        }
        break;
      case "dl-toggle-source":
        {
          const manager = state.downloadCatalog;
          if (!manager) break;
          manager.toggleSource(trigger.dataset.id).then(() => renderView()).catch(() => {});
        }
        break;
      case "remove-mothdex-source":
        {
          const manager = state.downloadCatalog;
          if (!manager) break;
          manager.removeSource(trigger.dataset.id).then(() => renderView()).catch(() => {});
        }
        break;
      case "add-mothdex-source":
        {
          const manager = state.downloadCatalog;
          const form = trigger.closest("form");
          if (!manager || !form) break;
          const val = (name) => String((form.elements[name] || {}).value || "").trim();
          const name = val("mothdexName") || "Mothdex";
          const url = (val("mothdexUrl") || "https://api.mothdex.net/v1").replace(/\/+$/, "");
          const filters = {};
          if (val("mothdexKey")) filters.search_key = val("mothdexKey");
          if (val("mothdexPlatforms")) filters.platforms = val("mothdexPlatforms").split(",").map((x) => x.trim()).filter(Boolean);
          if (val("mothdexRegions")) filters.regions = val("mothdexRegions").split(",").map((x) => x.trim()).filter(Boolean);
          const id = "mothdex:" + (url + "|" + name).toLowerCase();
          manager.addSource({ id, name, url, type: "mothdex", isEnabled: true, filters })
            .then(() => renderView())
            .catch((error) => toast("error", t("download.refreshFailed"), (error && error.message) || String(error)));
        }
        break;
      case "dl-import-source":
        openSourceImportModal();
        break;
      case "dl-import-into":
        state.downloadImportSourceId = trigger.dataset.id;
        closeModal();
        {
          const picker = $("#downloadSourceFile");
          if (picker) picker.click();
        }
        break;
      case "add-catalog":
        closeModal();
        openCatalogModal();
        break;
      case "add-builtin-catalog":
        {
          const name = trigger.dataset.name || "Catalog";
          const url = safeUrl(trigger.dataset.url || "");
          if (!url) break;
          if (state.catalogs.some((entry) => entry.url === url)) {
            toast("info", t("toast.catalogAdded"));
            break;
          }
          const catalog = {
            id: uid(),
            name,
            url,
            addedAt: Date.now(),
            itemCount: 0
          };
          state.catalogs.unshift(catalog);
          if (!state.demo) window.DB.putCatalog(catalog);
          toast("success", t("toast.catalogAdded"), name);
          renderView();
          // Seed the download index too, so its games appear in Classics
          // downloads without a second manual refresh.
          if (state.downloadCatalog && !state.demo) {
            const sourceId = "builtin:" + url;
            const manager = state.downloadCatalog;
            const task = manager.listSources().some((entry) => entry.id === sourceId)
              ? manager.refreshSource(sourceId)
              : manager.addSource({ id: sourceId, name, url, isEnabled: true, type: url.includes("mothdex") ? "mothdex" : "json" });
            task.then(() => { renderView(); })
              .catch((error) => toast("error", t("download.refreshFailed"), error.message || String(error)));
          }
        }
        break;
      case "catalog-import-file":
        {
          const picker = $("#catalogFile");
          if (picker) picker.click();
        }
        break;
      case "browse-catalog":
        if (id) browseCatalog(id);
        break;
      case "refresh-catalog":
        {
          const catalog = state.catalogs.find((entry) => entry.id === id);
          if (!catalog) break;
          loadCatalog(catalog, { force: true }).then((items) => {
            toast("success", t("toast.catalogAdded"), t("sources.items", { count: fmtNum(items.length) }));
            renderView();
          }).catch((error) => toast("error", t("sources.loadError"), catalogError(error)));
        }
        break;
      case "remove-catalog":
        {
          const catalog = state.catalogs.find((entry) => entry.id === id);
          if (!catalog) break;
          confirmDialog({
            title: t("sources.remove"),
            message: catalog.name,
            confirmLabel: t("confirm.remove"),
            onConfirm: async () => {
              state.catalogs = state.catalogs.filter((entry) => entry.id !== id);
              state.catalogCache.delete(id);
              if (!state.demo) await window.DB.removeCatalog(id);
              renderView();
            }
          });
        }
        break;
      case "catalog-download":
        openDownloadModal({
          url: trigger.dataset.url || "",
          title: trigger.dataset.title || "",
          filename: trigger.dataset.filename || "",
          system: trigger.dataset.system || ""
        });
        break;
      case "open-game":
        {
          const item = state.items.find((entry) => entry.id === (trigger.dataset.id || id));
          if (item) openGamePage({ title: item.baseTitle || item.title, baseTitle: item.baseTitle, system: item.system, titleId: item.titleId, region: item.region });
        }
        break;
      case "game-region":
        if (state.game) {
          state.game.region = trigger.dataset.region || "";
          const versions = document.getElementById("gameVersions");
          if (versions) versions.innerHTML = renderGameVersions();
          const flags = trigger.parentElement ? trigger.parentElement.querySelectorAll(".region-flag") : [];
          flags.forEach((f) => f.classList.toggle("active", f === trigger));
        }
        break;
      case "game-import-saves":
        {
          const input = document.getElementById("gameSaveInput");
          if (input) input.click();
        }
        break;
      case "game-read-cheat":
        readGameCheat(trigger.dataset.id || id);
        break;
      case "catalog-quick-download":
        {
          const url = safeUrl(trigger.dataset.url || "");
          if (!url) break;
          const rawSystem = trigger.dataset.system || "";
          let systemId = window.Systems.byId(rawSystem) ? rawSystem : (downloadSystemId(rawSystem) || "");
          if (!systemId) systemId = "nes";
          const rawKind = String(trigger.dataset.kind || "").toLowerCase();
          const jobKind = rawKind === "update" || rawKind === "dlc" ? rawKind : "game";
          const options = state.roots.filter((root) => root.handle && !root.demo);
          const job = {
            id: uid(),
            url,
            title: trigger.dataset.title || "",
            filename: safeFilename(trigger.dataset.filename || filenameFromResponse(new Response(), url)),
            system: systemId,
            kind: jobKind,
            rootId: options.length ? options[0].id : "",
            overwrite: false,
            status: "queued",
            received: 0,
            total: 0,
            speed: 0,
            error: "",
            addedAt: Date.now(),
            finishedAt: 0,
            savedPath: ""
          };
          state.downloads.unshift(job);
          closeModal();
          if (state.view !== "downloads") navigate("downloads");
          startDownload(job);
        }
        break;
      case "set-theme":
        if (trigger.dataset.theme) saveSettings({ theme: trigger.dataset.theme }, { silent: true });
        break;
      case "set-design":
        if (trigger.dataset.design) saveSettings({ design: trigger.dataset.design }, { silent: true });
        break;
      case "toggle-theme": {
        const dark = document.documentElement.dataset.theme !== "light";
        saveSettings({ theme: dark ? "light" : "dark" }, { silent: true });
        break;
      }
      case "set-accent":
        if (trigger.dataset.accent) saveSettings({ accent: trigger.dataset.accent }, { silent: true });
        break;
      case "toggle-sound": {
        const enabled = !(state.settings.sound !== false);
        saveSettings({ sound: enabled }, { silent: true });
        if (window.UISound) {
          window.UISound.setEnabled(enabled);
          window.UISound.play(enabled ? "toggle" : "tap");
        }
        break;
      }
      case "export-index":
        exportIndex();
        break;
      case "import-index":
        {
          const picker = $("#indexPicker");
          if (picker) picker.click();
        }
        break;
      case "clear-library":
        clearLibrary();
        break;
      case "clear-all":
        clearEverything();
        break;
      case "check-update":
        applyUpdate();
        break;
      case "apply-update":
        applyUpdate();
        break;
      case "close-drawer":
        closeDrawer();
        break;
      case "close-modal":
        closeModal();
        break;
      case "view-image":
        if (trigger.tagName === "IMG") {
          const src = trigger.getAttribute("src");
          const images = [...document.querySelectorAll('.modal img[data-action="view-image"]')]
            .map((node) => node.getAttribute("src")).filter(Boolean);
          openImageLightbox(images, images.indexOf(src));
        }
        break;
      case "show-more-images": {
        const target = document.getElementById(trigger.dataset.target || "");
        const chunk = Number(trigger.dataset.chunk) || 5;
        let rest = [];
        try { rest = JSON.parse(trigger.dataset.rest || "[]"); } catch (_) { rest = []; }
        if (target) {
          const next = rest.slice(0, chunk);
          next.forEach((url) => {
            const img = document.createElement("img");
            img.src = url; img.alt = ""; img.loading = "lazy"; img.decoding = "async";
            img.setAttribute("data-action", "view-image");
            target.appendChild(img);
          });
        }
        const remaining = rest.slice(chunk);
        if (remaining.length) {
          trigger.dataset.rest = JSON.stringify(remaining);
        } else {
          trigger.remove();
        }
        break;
      }
      case "lightbox-prev":
        stepLightbox(-1);
        break;
      case "lightbox-next":
        stepLightbox(1);
        break;
      case "lightbox-close":
        closeImageLightbox();
        break;
      case "copy-path":
        if (item) copyPath(item);
        break;
      case "copy-code": {
        const node = trigger.closest(".cheat-item");
        const code = node && node.querySelector(".cheat-code");
        if (code) copyToClipboard(code.textContent);
        break;
      }
      case "copy-all-codes": {
        const group = trigger.closest(".cheat-group");
        if (!group) break;
        const text = [...group.querySelectorAll(".cheat-item")].map((element) => {
          const desc = element.querySelector(".cheat-item-head strong");
          const code = element.querySelector(".cheat-code");
          return (desc ? desc.textContent.trim() : "") + "\n" + (code ? code.textContent.trim() : "");
        }).join("\n\n");
        if (text.trim()) copyToClipboard(text);
        break;
      }
      case "save-copy":
        if (item) saveCopyOf(item);
        break;
      case "extract-archive":
        if (item) openExtractModal(item);
        break;
      case "remove-item":
        if (id) removeItem(id);
        break;
      case "classic-open":
        openClassicGame(id, trigger.dataset.platform);
        break;
      case "classic-page":
        state.classics.page = Number(trigger.dataset.page) || 1;
        refreshClassicsGrid();
        {
          const results = $("#classicsResults");
          if (results) results.scrollIntoView({ behavior: "smooth", block: "start" });
        }
        break;
      case "classic-sort-toggle": {
        const menu = $("#classicSortMenu");
        if (menu) {
          menu.hidden = !menu.hidden;
          trigger.setAttribute("aria-expanded", menu.hidden ? "false" : "true");
        }
        break;
      }
      case "classic-sort-set":
        state.classics.sort = trigger.dataset.sort || "popularity";
        state.classics.page = 1;
        closeClassicSortMenu();
        refreshClassicsGrid();
        break;
      case "classic-layout":
        if (trigger.dataset.layout) {
          saveSettings({ classicsLayout: trigger.dataset.layout }, { silent: true, render: false });
          refreshClassicsGrid();
        }
        break;
      case "classic-search":
        {
          const cs = state.classics;
          const input = $("#classicsSearch");
          cs.query = input ? String(input.value || "").trim() : (cs.draft ? cs.draft.query || "" : cs.query);
          for (const kind of ["platforms", "genres", "developers", "publishers", "sources"]) {
            const draft = cs.draft && cs.draft[kind];
            if (draft && cs[kind]) {
              cs[kind].clear();
              for (const value of draft) cs[kind].add(value);
            }
          }
          if (cs.draft) cs.platformBrand = cs.draft.platformBrand || "all";
          cs.page = 1;
          refreshClassicsGrid();
        }
        break;
      case "classic-brand":
        state.classics.platformBrand = trigger.dataset.brand || "all";
        if (state.classics.draft) state.classics.draft.platformBrand = state.classics.platformBrand;
        $$('[data-action="classic-brand"]').forEach((button) => {
          button.classList.toggle("active", button.dataset.brand === state.classics.platformBrand);
        });
        break;
      case "classic-clear-filters":
        state.classics.query = "";
        for (const kind of ["platforms", "genres", "developers", "publishers", "sources"]) {
          state.classics[kind] = new Set();
          if (state.classics.draft) state.classics.draft[kind] = new Set();
        }
        state.classics.platformBrand = "all";
        if (state.classics.draft) {
          state.classics.draft.platformBrand = "all";
          state.classics.draft.query = "";
        }
        state.classics.page = 1;
        renderView();
        break;
      case "classic-download":
      case "classic-copy":
        {
          const detail = state.classics.detail;
          const item = detail && detail.flat[Number(trigger.dataset.index)];
          const uri = item && (item.uris || [])[Number(trigger.dataset.uri)];
          if (!item || !uri) break;
          if (action === "classic-download") startIndexedDownload(item, uri);
          else copyToClipboard(downloadUri(uri));
        }
        break;
      case "confirm-yes":
        break;
      default:
        break;
    }
  }

  function handleSoundInput(event) {
    const target = event.target;
    if (!target || !target.matches || !target.matches('[data-action="set-sound-volume"]')) return;
    const volume = Math.max(0, Math.min(100, Number(target.value) || 0)) / 100;
    state.settings.soundVolume = volume;
    if (window.UISound) window.UISound.setVolume(volume);
  }

  function handleChange(event) {
    const target = event.target;
    if (target && target.matches('[data-action="set-sound-volume"]')) {
      const volume = Math.max(0, Math.min(100, Number(target.value) || 0)) / 100;
      state.settings.soundVolume = volume;
      if (window.UISound) window.UISound.setVolume(volume);
      saveSettings({ soundVolume: volume }, { silent: true, render: false });
      return;
    }
    if (target && target.id === "downloadSourceFile") {
      const file = target.files && target.files[0];
      const sourceId = state.downloadImportSourceId;
      target.value = "";
      if (file && sourceId && state.downloadCatalog) {
        file.text().then((text) => state.downloadCatalog.ingestSource(sourceId, JSON.parse(text)))
          .then((result) => {
            toast("success", t("download.imported"), String(result.count));
            renderView();
          })
          .catch((error) => toast("error", t("download.importFailed"), error.message || String(error)));
      }
      return;
    }
    if (target && target.id === "gameSaveInput") {
      importGameSaves(target.files);
      target.value = "";
      return;
    }
    const classicSelect = target.closest("[data-classic-select]");
    if (classicSelect) {
      const kind = classicSelect.dataset.classicSelect;
      const draft = state.classics.draft;
      if (draft && draft[kind] && typeof draft[kind].clear === "function") {
        draft[kind].clear();
        if (classicSelect.value) draft[kind].add(classicSelect.value);
      }
      return;
    }
    const classicSortSelect = target.closest("[data-classic-sort]");
    if (classicSortSelect) {
      state.classics.sort = classicSortSelect.value;
      state.classics.page = 1;
      refreshClassicsGrid();
      return;
    }
    const classicFilter = target.closest("[data-classic-filter]");
    if (classicFilter) {
      const kind = classicFilter.dataset.classicFilter;
      const value = classicFilter.dataset.value;
      const set = state.classics[kind];
      if (set && typeof set.add === "function") {
        if (classicFilter.checked) set.add(value);
        else set.delete(value);
        state.classics.page = 1;
        refreshClassicsGrid();
      }
      return;
    }
    const filter = target.closest("[data-filter]");
    if (filter) {
      const name = filter.dataset.filter;
      const value = filter.dataset.value;
      const panel = $("#filterPanel");
      const scroll = panel ? panel.scrollTop : 0;
      if (name === "favorites") state.filters.favorites = filter.checked;
      else if (name === "includeArchives") state.filters.includeArchives = filter.checked;
      else if (name === "includeBios") state.filters.includeBios = filter.checked;
      else if (state.filters[name] && state.filters[name].add) {
        if (filter.checked) state.filters[name].add(value);
        else state.filters[name].delete(value);
      }
      state.visible = 60;
      renderView();
      const nextPanel = $("#filterPanel");
      if (nextPanel) nextPanel.scrollTop = scroll;
      return;
    }

    const setting = target.closest("[data-setting]");
    if (setting) {
      const patch = {};
      if (setting.tagName === "INPUT" && setting.type !== "checkbox" && setting.type !== "radio") {
        patch[setting.dataset.setting] = setting.value;
      } else {
        patch[setting.dataset.setting] = setting.checked;
      }
      saveSettings(patch, { silent: true });
      return;
    }

    const mothdexToggle = target.closest("[data-action='toggle-mothdex']");
    if (mothdexToggle) {
      const manager = state.downloadCatalog;
      if (manager) {
        const sources = manager.listSources();
        const mothdex = sources.find((s) => s.type === "mothdex" || s.id === "builtin:https://api.mothdex.net/v1");
        if (mothdex) manager.toggleSource(mothdex.id).then(() => renderView()).catch(() => {});
      }
      return;
    }

    const select = target.closest("select[data-action]");
    if (select) {
      const action = select.dataset.action;
      if (action === "sort") {
        state.sort = select.value;
        state.visible = 60;
        renderView();
      } else if (action === "extras-system") {
        state.extrasSystem = select.value;
        renderView();
      } else if (action === "set-locale") {
        saveSettings({ locale: select.value }, { silent: true });
      } else if (action === "set-region") {
        saveSettings({ preferredRegion: select.value }, { silent: true });
      } else if (action === "set-size-unit") {
        saveSettings({ sizeUnit: select.value }, { silent: true });
      } else if (action === "set-data-source") {
        saveSettings({ dataSource: Number(select.value) || 1 }, { silent: true });
      } else if (action === "set-art-provider") {
        saveSettings({ artProvider: select.value || "auto" }, { silent: true });
      } else if (action === "game-region") {
        if (state.game) {
          state.game.region = select.value;
          refreshGameDownloads();
          refreshGameMothdex(state.game, select.value).catch(() => {});
        }
      } else if (action === "classic-region") {
        state.classics.detailRegion = select.value;
        refreshClassicDownloads();
        scheduleMothdexLinks();
      }
    }
  }

  function handleKeydown(event) {
    if (event.key === "Escape") {
      if (document.body.classList.contains("lightbox-open")) {
        closeImageLightbox();
        return;
      }
      if ($("#modalRoot") && $("#modalRoot").children.length) {
        closeModal();
        return;
      }
      if ($("#drawerRoot") && $("#drawerRoot").children.length) {
        closeDrawer();
        return;
      }
      if (document.body.classList.contains("sidebar-open")) {
        closeSidebar();
        return;
      }
    }
    if (event.key === "/" && !/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName) && !document.activeElement.isContentEditable) {
      event.preventDefault();
      const search = $("#globalSearch");
      if (search) search.focus();
      return;
    }
    if ((event.key === "Enter" || event.key === " ") && event.target.matches('[data-action="open-item"][tabindex]')) {
      event.preventDefault();
      const id = event.target.dataset.id;
      if (id) openItem(id);
    }
  }

  function bindEvents() {
    document.addEventListener("click", handleClick);
    document.addEventListener("change", handleChange);
    document.addEventListener("input", handleSoundInput);
    document.addEventListener("keydown", handleKeydown);

    // Final safety net: everything currently on screen is written to the local
    // database when the app is hidden or closed, including download artwork.
    const flushData = () => {
      if (state.demo || !window.DB) return;
      try {
        if (state.settings) window.DB.setSetting("settings", state.settings).catch(() => {});
        state.downloads.forEach((job) => window.DB.putDownload(job).catch(() => {}));
        state.roots.forEach((root) => persistRoot(root).catch(() => {}));
        state.catalogs.forEach((catalog) => window.DB.putCatalog(catalog).catch(() => {}));
      } catch (_) { /* local storage may be unavailable in private mode */ }
    };
    window.addEventListener("pagehide", flushData);
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "hidden") flushData();
    });

    const search = $("#globalSearch");
    if (search) {
      const run = debounce((value) => {
        // The library panel is gone: global search now looks through Classics.
        state.classics.query = String(value || "").trim();
        state.classics.page = 1;
        if (state.view !== "classics") navigate("classics");
        else renderView();
        const classicInput = $("#classicsSearch");
        if (classicInput) classicInput.value = value;
      }, 220);
      search.addEventListener("input", (event) => run(event.target.value));
    }

    const filePicker = $("#filePicker");
    if (filePicker) {
      filePicker.addEventListener("change", () => {
        importFiles(filePicker.files);
        filePicker.value = "";
      });
    }
    const folderPicker = $("#folderPicker");
    if (folderPicker) {
      folderPicker.addEventListener("change", () => {
        addFoldersFromPicker(folderPicker.files);
        folderPicker.value = "";
      });
    }
    const indexPicker = $("#indexPicker");
    if (indexPicker) {
      indexPicker.addEventListener("change", () => {
        const file = indexPicker.files && indexPicker.files[0];
        if (file) importIndexFile(file);
        indexPicker.value = "";
      });
    }

    window.addEventListener("hashchange", () => {
      const view = parseHash();
      if (view !== state.view) setView(view);
      else closeSidebar();
    });

    let dragDepth = 0;
    const overlay = $("#dropOverlay");
    document.addEventListener("dragenter", (event) => {
      if (!event.dataTransfer || !Array.from(event.dataTransfer.types || []).includes("Files")) return;
      dragDepth += 1;
      if (overlay) overlay.hidden = false;
    });
    document.addEventListener("dragleave", () => {
      dragDepth = Math.max(0, dragDepth - 1);
      if (!dragDepth && overlay) overlay.hidden = true;
    });
    document.addEventListener("dragover", (event) => {
      if (event.dataTransfer) event.preventDefault();
    });
    document.addEventListener("drop", async (event) => {
      if (!event.dataTransfer) return;
      event.preventDefault();
      dragDepth = 0;
      if (overlay) overlay.hidden = true;
      const items = Array.from(event.dataTransfer.items || []);
      if (items.length && items[0].webkitGetAsEntry) {
        const entries = items.map((entry) => entry.webkitGetAsEntry()).filter(Boolean);
        const files = [];
        await Promise.all(entries.map((entry) => readDropEntry(entry, "", files)));
        importFiles(files);
      } else {
        importFiles(event.dataTransfer.files);
      }
    });

    window.addEventListener("beforeinstallprompt", (event) => {
      event.preventDefault();
      state.deferredPrompt = event;
      updateInstallButton();
    });
    window.addEventListener("appinstalled", () => {
      state.deferredPrompt = null;
      toast("success", t("toast.installed"));
      updateInstallButton();
    });
    if (window.matchMedia) {
      const media = window.matchMedia("(prefers-color-scheme: dark)");
      const onChange = () => {
        if (state.settings && state.settings.theme === "system") applySettings();
      };
      if (media.addEventListener) media.addEventListener("change", onChange);
      else if (media.addListener) media.addListener(onChange);
    }
  }

  /* ------------------------------------------------------------------------
     Boot
     ------------------------------------------------------------------------ */

  /* Catalog warm-up runs after the first paint and only touches sources that
     have no stored index yet or an index older than a day. Refreshing all ten
     built-ins on every launch was the single biggest startup cost. */
  function scheduleCatalogWarmup(manager) {
    if (!manager || state.demo) return;
    const FRESH = 24 * 60 * 60 * 1000;
    const queue = manager.listSources().filter((source) => {
      if (source.isEnabled === false) return false;
      if (String(source.id || "").startsWith("local:")) return false;
      if (source.type === "mothdex" || String(source.url || "").includes("mothdex")) return false;
      if (Number(source.itemCount) > 0 && Date.now() - Number(source.lastUpdated || 0) < FRESH) return false;
      return true;
    }).slice(0, 4);
    if (!queue.length) return;

    let index = 0;
    const runNext = () => {
      const source = queue[index++];
      if (!source) return;
      manager.refreshSource(source.id)
        .then(() => { if (state.view === "downloads") renderView(); })
        .catch(() => undefined)
        .then(() => setTimeout(runNext, 2500));
    };
    const start = () => setTimeout(runNext, 1500);
    if (typeof requestIdleCallback === "function") requestIdleCallback(start, { timeout: 6000 });
    else start();
  }

  async function boot() {
    bindEvents();
    if (Engine.Covers) await Engine.Covers.init().catch(() => undefined);
    let stored = null;
    try {
      stored = await window.DB.getSetting("settings", null);
    } catch (_) {
      stored = null;
    }
    state.settings = Object.assign(defaultSettings(), stored || {});
    if (state.settings.accent === "lime") state.settings.accent = "blue";
    state.filters.includeArchives = state.settings.includeArchives;
    state.filters.includeBios = state.settings.includeBios;
    applySettings();

    if (state.demo) {
      const demo = demoData();
      state.items = demo.items;
      state.roots = demo.roots;
    } else {
      try {
        const results = await Promise.all([
          window.DB.getItems(),
          window.DB.getRoots(),
          window.DB.getCatalogs(),
          window.DB.getDownloads()
        ]);
        state.items = results[0] || [];
        state.roots = results[1] || [];
        state.catalogs = results[2] || [];
        state.downloads = results[3] || [];
        state.downloads.forEach((job) => {
          if (job.status === "downloading" || job.status === "queued") {
            job.status = "interrupted";
            job.speed = 0;
            job.finishedAt = Date.now();
            window.DB.putDownload(job).catch(() => {});
          }
        });
      } catch (_) {
        state.items = [];
        state.roots = [];
        state.catalogs = [];
        state.downloads = [];
      }
    }

    // Migrate older per-system roots to one generic ROMs root. Folder names are
    // detected from the path now, so a fixed system hint would mis-file games.
    if (!state.demo) {
      state.roots.forEach((root) => {
        if (root.scope !== "roms" || root.system) {
          root.scope = "roms";
          root.system = "";
          persistRoot(root).catch(() => {});
        }
      });
    }

    // Seed and hydrate the download catalog index from persisted sources/catalogs.
    if (Engine.SourceManager && Engine.Types && Engine.Matcher && Engine.Normalizer) {
      const manager = Engine.SourceManager.createSourceManager({ db: state.demo ? null : window.DB });
      state.downloadCatalog = manager;
      try {
        await manager.init();
        const known = new Set(manager.listSources().map((source) => source.id));
        const builtins = BUILTIN_CATALOGS.map((entry) => ({
          id: "builtin:" + entry.url,
          name: entry.name,
          url: entry.url,
          isEnabled: true,
          type: entry.type || (String(entry.url).includes("mothdex") ? "mothdex" : "json")
        }));
        const locals = state.catalogs.filter((catalog) => Array.isArray(catalog.items) && catalog.items.length)
          .map((catalog) => ({ id: "local:" + catalog.id, name: catalog.name, url: "", isEnabled: true, catalog }));
        const customs = state.catalogs.filter((catalog) => catalog.url && safeUrl(catalog.url) && !catalog.local)
          .map((catalog) => ({ id: "catalog:" + catalog.id, name: catalog.name, url: catalog.url, isEnabled: true }));
        for (const source of builtins.concat(customs, locals)) {
          const catalog = source.catalog;
          const seed = {
            id: source.id,
            name: source.name,
            url: source.url,
            isEnabled: true,
            type: source.type,
            filters: source.filters,
            kind: source.kind,
            provider: source.provider
          };
          try {
            if (!known.has(source.id)) await manager.addSource(seed, { skipFetch: true });
            if (catalog) await manager.ingestSource(source.id, { items: catalog.items });
          } catch (_) { /* keep the rest of the index usable */ }
        }
        // Pull the catalogs that have no stored index yet, or that went stale,
        // one at a time after the first paint. Refreshing all ten on every
        // launch made startup slow and hammered the archives for nothing.
        scheduleCatalogWarmup(manager);
      } catch (_) { /* the index is optional; the rest of the app still works */ }
    }

    state.ready = true;
    state.view = parseHash();
    renderView();
    registerServiceWorker();
    if (state.demo) toast("info", t("toast.demo"));
  }

  window.RomShelf = {
    state,
    version: VERSION,
    scanRoot,
    importFiles,
    openItem,
    renderView
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot, { once: true });
  } else {
    boot();
  }
})();