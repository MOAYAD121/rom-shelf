/* ROM Shelf — application logic.
   Vanilla JS, no build step. The app works from a static server (recommended)
   and keeps all library metadata in IndexedDB on the device. */
(function () {
  "use strict";

  const $ = (selector, root) => (root || document).querySelector(selector);
  const $$ = (selector, root) => Array.from((root || document).querySelectorAll(selector));
  const VERSION = "2.2.0";
  // Present only in the merged desktop edition (Rust core + this web UI).
  const NATIVE = (window.RomShelfNative && window.RomShelfNative.available) ? window.RomShelfNative : null;
  let HLTB = window.HLTB_DATA || null;
  const ART = window.RomShelfArt || null;
  // Provider artwork is intentionally not cached on the device. A per-session
  // nonce makes every remote image URL unique; the Service Worker additionally
  // fetches every image with cache:"no-store". Closing and reopening the app
  // therefore revalidates remote art instead of reusing stored image bytes.
  const IMAGE_NONCE = Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  function freshImageUrl(value) {
    const raw = String(value || "");
    if (!/^https?:\/\//i.test(raw)) return raw;
    try {
      const url = new URL(raw);
      url.searchParams.set("rs_nc", IMAGE_NONCE);
      return url.toString();
    } catch (_) {
      return raw + (raw.includes("?") ? "&" : "?") + "rs_nc=" + IMAGE_NONCE;
    }
  }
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
  const RUTRACKER_SOURCE_URL = "https://hydralinks.cloud/sources/roms-portugues.json";
  const BUILTIN_CATALOGS = [
    { name: "Redump", url: "https://wkeynhk.online/redump.json" },
    { name: "No-Intro", url: "https://wkeynhk.online/no-intro.json" },
    // Rutracker Consoles (the "ROMs Português" file). The live URL is behind a
    // Cloudflare challenge, so a bundled snapshot is used when it fails.
    { name: "Rutracker Consoles", url: RUTRACKER_SOURCE_URL, fallbackUrl: "assets/data/roms-portugues.json" },
    // Sakura Shop: one JSON file with 32k Switch files; matched per game by title.
    // Cloudflare sends no CORS header, so a bundled snapshot is used when the
    // live fetch is blocked (same approach as Rutracker Consoles).
    { name: "Sakura Shop", url: "https://sakurashop.st/shop.json", fallbackUrl: "assets/data/sakura-shop.json" },
    { name: "Redump PS", url: "https://wkeynhk.online/rt_ps.json" },
    { name: "MiNERVA Archive", url: "https://minerva-archive.org/api/dashboard/latest" },
    { name: "Internet Archive", url: "https://archive.org/advancedsearch.php?q=mediatype%3Asoftware%20AND%20games&fl%5B%5D=identifier&fl%5B%5D=title&rows=40&page=1&output=json" },
    { name: "NoPayStation", url: "https://nopaystation.com/tsv/PSX_GAMES.tsv" },
    { name: "MarioCube", url: "https://repo.mariocube.com/Wii/" },
    { name: "Mothdex", url: "https://api.mothdex.net/v1", type: "mothdex" },
    { name: "tinfoil-shops", url: "https://github.com/melogabriel/tinfoil-shops" }
  ];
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
    },
    {
      id: "archive",
      name: "Archive.org",
      host: "archive.org",
      url: (title, platform) => "https://archive.org/search?query=" + encodeURIComponent(`No-Intro ${title} ${platform}`) + "&sort=-week",
      icon: "i-database"
    },
    {
      id: "nopaystation",
      name: "NoPayStation",
      host: "nopaystation.com",
      url: (title) => "https://nopaystation.com/browse?query=" + encodeURIComponent(title),
      icon: "i-disc"
    },
    {
      id: "hshop",
      name: "hShop",
      host: "hshop.erista.me",
      url: (title) => "https://hshop.erista.me/search/results?q=" + encodeURIComponent(title),
      icon: "i-globe"
    },
    {
      id: "hhgb",
      name: "hh.gbdev.io",
      host: "hh.gbdev.io",
      url: (title) => "https://www.google.com/search?q=" + encodeURIComponent(`site:hh.gbdev.io ${title}`),
      icon: "i-database"
    },
    {
      id: "mariocube",
      name: "MarioCube",
      host: "mariocube.com",
      url: (title) => "https://www.google.com/search?q=" + encodeURIComponent(`site:mariocube.com ${title}`),
      icon: "i-disc"
    },
    {
      id: "blueroms",
      name: "BlueRoms",
      host: "blueroms.ws",
      url: (title) => "https://www.blueroms.ws/search?q=" + encodeURIComponent(title),
      icon: "i-globe"
    },
    {
      id: "rutracker",
      name: "RuTracker",
      host: "rutracker.org",
      url: (title) => "https://rutracker.org/forum/tracker.php?nm=" + encodeURIComponent(title) + "&f=548",
      icon: "i-search"
    },
    {
      id: "wiiu",
      name: "WiiUDownloader",
      host: "github.com/wiiu-env",
      url: () => "https://github.com/wiiu-env/WiiUDownloader/releases",
      icon: "i-download"
    },
    {
      id: "jnustool",
      name: "JNUSTool",
      host: "github.com/Maschell",
      url: () => "https://github.com/Maschell/JNUSTool",
      icon: "i-download"
    },
    {
      id: "fmhy",
      name: "FMHYB64 Guide",
      host: "rentry.co",
      url: () => "https://rentry.co/FMHYB64#picowesome",
      icon: "i-globe"
    },
    {
      id: "nswgf",
      name: "NSWGameROMs",
      host: "nswgf.com",
      url: (title) => "https://nswgf.com/?s=" + encodeURIComponent(title),
      icon: "i-globe"
    },
    {
      id: "romslab",
      name: "ROMSLAB",
      host: "romslab.com",
      url: (title) => "https://romslab.com/?s=" + encodeURIComponent(title),
      icon: "i-globe"
    },
    {
      id: "switchmore",
      name: "Switch · more sites",
      host: "NXBrew · Tensearch · NSWPUREROMs · RomSim · nswvault",
      url: (title, platform) => /switch/i.test(String(platform || ""))
        ? "https://www.google.com/search?q=" + encodeURIComponent(`${title} ${platform} NXBrew Tensearch NSWPUREROMs RomSim nswvault`)
        : "",
      icon: "i-globe"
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
    hiddenDownloads: new Set(),
    settings: null,
    adminStatus: "",
    systemId: null,
    systemTab: "info",
    nativeTasks: new Map(),
    nativeTorrents: new Map(),
    nativePollTimer: 0,
    nativeTorrentTimer: 0,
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
      shards: new Map(),
      recentSearches: [],
      presortedPopularity: false,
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

  function nativeEngine() {
    return NATIVE && window.RomShelfNative && window.RomShelfNative.available ? window.RomShelfNative : null;
  }

  function isNativeRoot(root) {
    return Boolean(root && root.nativePath && nativeEngine());
  }

  function nativeFullPath(root, relative) {
    const engine = nativeEngine();
    if (!root || !root.nativePath) return relative || "";
    return engine ? engine.joinPath(root.nativePath, relative || "") : root.nativePath + "/" + (relative || "");
  }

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
      design: "romshelf",
      accent: "blue",
      preferredRegion: "USA",
      includeBios: true,
      includeArchives: true,
      sizeUnit: "auto",
      dataSource: 3,
      artProvider: "auto",
      layout: "grid",
      classicsLayout: "grid",
      animations: true,
      sound: true,
      soundVolume: 0.5,
      adminTelemetry: false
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

  function versionedAsset(url) {
    const value = String(url || "");
    if (!value || /^(?:https?:|data:|blob:)/i.test(value)) return value;
    return value + (value.includes("?") ? "&" : "?") + "v=" + encodeURIComponent(VERSION);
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

  /* ------------------------------------------------------------------------
     System specifications and platform badges
     SYSTEM_SPECS comes from assets/data/systems-specs.js (Emulation General
     Wiki + LaunchBox GamesDB). The fallbacks keep the UI usable when a niche
     system has no catalogue page yet.
     ------------------------------------------------------------------------ */
  const SYSTEM_SPECS = window.SYSTEMS_SPECS || {};
  const PLATFORM_BADGE_OVERRIDES = {
    gc: "GC", gamecube: "GC", wii: "WII", wiiu: "WII U", switch: "SWITCH",
    "3ds": "3DS", nds: "NDS", ds: "NDS", psx: "PS1", ps1: "PS1", ps2: "PS2",
    ps3: "PS3", ps4: "PS4", ps5: "PS5", psp: "PSP", vita: "VITA", psvita: "VITA",
    megadrive: "MD", genesis: "MD", mastersystem: "SMS", gamegear: "GG",
    pce: "PCE", pcecd: "PCE-CD", tgcd: "PCE-CD", "32x": "32X", segacd: "SCD",
    xbox: "XB", xbox360: "X360", xboxone: "XB1", "3do": "3DO", cdi: "CD-i",
    neogeo: "NEOGEO", neogeocd: "NGCD", ngp: "NGP", ngpc: "NGPC",
    atari2600: "2600", atari5200: "5200", atari7800: "7800", atarixe: "XE",
    lynx: "LYNX", jaguar: "JAG", vb: "VB", dos: "DOS", msx: "MSX", c64: "C64",
    zxspectrum: "ZX", amiga: "AMIGA", amstradcpc: "CPC", saturn: "SAT",
    dreamcast: "DC", arcade: "ARCADE"
  };
  const LAUNCHBOX_SYSTEM_MAP = {
    ps1: "psx", psvita: "vita", ds: "nds", gamecube: "gc", sms: "mastersystem",
    sega: "megadrive", tg16: "pce", tgcd: "pcecd", "32x": "sega32x", neogeo: "neogeo",
    pc: "windows", msx2: "msx", msx2plus: "msx", psp: "psp", ps2: "ps2", ps3: "ps3",
    ps4: "ps4", ps5: "ps5", xbox: "xbox", xbox360: "xbox360", xbox360: "xbox360",
    xboxone: "xboxone", gameboy: "gb", gameboyadvance: "gba", gameboycolor: "gbc"
  };
  const SYSTEMS_LAUNCHBOX = window.SYSTEMS_LAUNCHBOX || { logos: {}, icons: {}, folders: {} };

  function launchboxMediaEntry(kind, id) {
    const key = kind === "logo" ? "logos" : kind === "icon" ? "icons" : kind;
    const map = SYSTEMS_LAUNCHBOX[key] || {};
    return (id && map[id]) || null;
  }

  function launchboxMediaUrl(kind, id) {
    const entry = launchboxMediaEntry(kind, id);
    if (!entry) return "";
    const engine = nativeEngine();
    if (engine && entry.file && typeof engine.mediaUrl === "function") {
      return engine.mediaUrl(kind, entry.file);
    }
    return entry.src || "";
  }

  function launchboxMediaFallback(kind, id) {
    const entry = launchboxMediaEntry(kind, id);
    return (entry && entry.src) || "";
  }

  function launchboxMediaImg(kind, id, fallbackUrl, className, alt) {
    const primary = launchboxMediaUrl(kind, id) || fallbackUrl || "";
    if (!primary) return "";
    const bundled = launchboxMediaFallback(kind, id);
    const fallback = bundled && bundled !== primary ? bundled : "";
    return `<img${className ? ` class="${esc(className)}"` : ""} src="${esc(primary)}" alt="${esc(alt || "")}" loading="lazy" decoding="async"${fallback ? ` data-fallback="${esc(fallback)}"` : ""}>`;
  }

  function systemLogoMarkup(id, fallbackUrl, className, alt) {
    return launchboxMediaImg("logo", id, fallbackUrl, className, alt);
  }

  function platformIconMarkup(id, className, alt) {
    return launchboxMediaImg("icon", id, "", className, alt || "");
  }

  function downloadFolderForSystem(id) {
    const mapped = SYSTEMS_LAUNCHBOX.folders && SYSTEMS_LAUNCHBOX.folders[id];
    if (mapped) return mapped;
    const spec = systemSpecsFor(id);
    const launchboxName = spec && spec.launchbox && spec.launchbox.name;
    const info = systemInfo(id);
    const raw = launchboxName || (info && info.name) ||
      (window.Systems && window.Systems.folderFor ? window.Systems.folderFor(id) : "") || "Games";
    return String(raw).replace(/[\\/:*?"<>|]+/g, "_").replace(/\s+/g, " ").trim() || "Games";
  }

  // If the local LaunchBox file is missing (or the folder was moved), icons
  // and logos fall back to the bundled copy from the same source.
  document.addEventListener("error", (event) => {
    const img = event.target;
    if (!img || img.tagName !== "IMG") return;
    const fallback = img.getAttribute("data-fallback");
    if (fallback && img.getAttribute("data-fallback-applied") !== "1") {
      img.setAttribute("data-fallback-applied", "1");
      img.src = fallback;
    }
  }, true);


  function systemSpecsFor(id) {
    return (id && SYSTEM_SPECS[id]) || {};
  }

  function platformBadgeLabel(id) {
    const key = String(id || "").toLowerCase();
    if (!key || key === "unknown") return "";
    if (PLATFORM_BADGE_OVERRIDES[key]) return PLATFORM_BADGE_OVERRIDES[key];
    return systemShort(id) || "";
  }

  function resolveSystemIdForPlatform(source) {
    const raw = String(source || "").trim();
    if (!raw || !window.Systems) return "";
    if (window.Systems.byId && window.Systems.byId(raw)) return raw;
    const LB = Engine.LaunchBox;
    const normalized = LB && LB.normalizePlatform ? LB.normalizePlatform(raw) : raw.toLowerCase();
    const candidate = LAUNCHBOX_SYSTEM_MAP[normalized] || LAUNCHBOX_SYSTEM_MAP[normalized.replace(/[^a-z0-9]+/g, "")] || normalized;
    if (window.Systems.byId && window.Systems.byId(candidate)) return candidate;
    if (window.Systems.detectFolder) {
      const detected = window.Systems.detectFolder(raw);
      if (detected && window.Systems.byId && window.Systems.byId(detected)) return detected;
    }
    return "";
  }

  function classicSystemId(game) {
    const platform = game && (game.platformName || (typeof game.platform === "string" ? game.platform : ""));
    return resolveSystemIdForPlatform(platform);
  }

  function classicPlatformBadgeLabel(game) {
    const id = classicSystemId(game);
    if (id) return platformBadgeLabel(id);
    const label = classicPlatformLabel(game) || String((game && (game.platformName || game.platform)) || "");
    return label ? label.toUpperCase() : "";
  }

  function classicPlatformBadgeMarkup(game) {
    // 2.1: online catalog games have no reliable platform badge — never show
    // the old "unknown device" square with a miniature device icon.
    if (!game || game._sgdb || !game.platform) return "";
    const label = classicPlatformBadgeLabel(game);
    if (!label) return "";
    const id = classicSystemId(game);
    const mark = (id && platformIconMarkup(id, "platform-badge-icon", "")) ||
      icon(id ? systemIcon(id) : "i-cart");
    return `<span class="cover-badge platform-badge">${mark}<span>${esc(label)}</span></span>`;
  }

  function classicDeviceIcon(game) {
    const id = classicSystemId(game);
    return id ? systemIcon(id) : "i-monitor";
  }

  function systemTypeLabel(value) {
    const raw = String(value || "").trim();
    if (!raw) return "";
    const lower = raw.toLowerCase();
    if (/handheld|portable/.test(lower)) return t("system.hardwareType.portable");
    if (/home video game console|video game console|console/.test(lower)) return t("system.hardwareType.console");
    if (/arcade/.test(lower)) return t("system.hardwareType.arcade");
    if (/computer|personal|\bpc\b/.test(lower)) return t("system.hardwareType.computer");
    const key = "system.hardwareType." + lower;
    const localized = t(key);
    return localized === key ? raw : localized;
  }

  function systemBooleanLabel(value) {
    const text = String(value || "").trim();
    if (!text) return "";
    if (/^yes$/i.test(text)) return t("system.emulatedYes");
    if (/^no$/i.test(text)) return t("system.emulatedNo");
    if (/^partial$/i.test(text)) return t("system.emulatedPartial");
    return text;
  }

  function metaListText(value) {
    if (Array.isArray(value)) {
      return value.map((entry) => {
        if (typeof entry === "string") return entry;
        if (entry && typeof entry === "object") return entry.name || entry.title || entry.label || "";
        return "";
      }).filter(Boolean).join(", ");
    }
    if (value && typeof value === "object") {
      return Object.values(value).map((entry) => {
        if (typeof entry === "string") return entry;
        if (entry && typeof entry === "object") return entry.name || entry.title || entry.label || "";
        return "";
      }).filter(Boolean).join(", ");
    }
    return value == null ? "" : String(value).trim();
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

  // JSON catalogs often wrap the game name in their own branding, e.g.
  // "Super Mario World (PTBR) - Download - ROMs Português". Strip that wrapper
  // before matching so the card still lands on the right game page.
  function stripCatalogTitle(title) {
    return String(title || "")
      .replace(/\s*[-–—|:]\s*(?:download|downloads|baixar)\s*[-–—|:]\s*.*$/i, " ")
      .replace(/\s*[-–—|]\s*roms?\s*portugu[eê]s.*$/i, " ")
      .replace(/\((?:pt[- ]?br|ptbr|br|brasil|portugu[eê]s)[^)]*\)/gi, " ")
      .replace(/\b(?:pt[- ]?br|ptbr)\b/gi, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  function catalogEntryMatchesGame(entry, game) {
    if (!entry || !game) return false;
    const platform = entry.system || "";
    if (platform && game.system) {
      const left = downloadSystemId(platform) || "";
      const right = downloadSystemId(game.system) || "";
      if (left && right && left !== right) return false;
    }
    const target = game.baseTitle || game.title;
    return sameGame(entry.title, target) || sameGame(stripCatalogTitle(entry.title), target);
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

  const SESSION_KEY = "rom-shelf-session-v1";

  /* Only the identity needed to rebuild the game page is saved. The full
     state.game carries catalogs and download arrays that are rehydrated on
     demand, so persisting it would bloat localStorage and go stale. */
  function gameSessionSnapshot(source) {
    if (!source || !source.title) return null;
    return {
      title: source.title,
      baseTitle: source.baseTitle || "",
      system: source.system || "",
      titleId: source.titleId || "",
      region: source.region || "",
      alternativeNames: Array.isArray(source.alternativeNames) ? source.alternativeNames.slice() : [],
      baseGameKey: source.baseGameKey || "",
      downloadGroup: source.downloadGroup || ""
    };
  }

  function loadSession() {
    // Start each app launch like a fresh visit to the website: the home
    // dashboard is shown and the previous game/catalogue is not auto-opened.
    try {
      localStorage.removeItem(SESSION_KEY);
    } catch (_) { /* private mode */ }
    return { view: "dashboard", scroll: {} };
  }

  function persistSession() {
    if (!state.session) return;
    try {
      localStorage.setItem(SESSION_KEY, JSON.stringify(state.session));
    } catch (_) {
      /* private mode or a full quota must not break navigation */
    }
  }

  function saveScrollPosition() {
    if (!state.session || !state.ready) return;
    state.session.scroll[state.view] = Math.max(0, Math.round(window.scrollY || 0));
    persistSession();
  }

  function restoreScrollPosition(view) {
    if (!state.session) return;
    const y = Number(state.session.scroll[view] || 0);
    window.requestAnimationFrame(() => {
      window.scrollTo({ top: y, behavior: "auto" });
      // The view may render its content shortly after the first frame.
      window.setTimeout(() => window.scrollTo({ top: y, behavior: "auto" }), 260);
    });
  }

  function parseHash() {
    const value = location.hash.replace(/^#\/?/, "").trim();
    return normalizeView(value);
  }

  function applySettings() {
    if (!state.settings) return;
    const settings = state.settings;
    const previousLocale = state._appliedLocale || "";
    const localeChanged = Boolean(previousLocale && previousLocale !== settings.locale);
    state._appliedLocale = settings.locale;
    const prefersDark = window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches;
    const theme = settings.theme === "system" ? (prefersDark ? "dark" : "light") : settings.theme;
    const design = ["romshelf", "m3", "win11", "glass"].includes(settings.design) ? settings.design : "romshelf";
    document.documentElement.dataset.theme = theme;
    document.documentElement.dataset.design = design;
    document.documentElement.dataset.accent = settings.accent || "blue";
    document.documentElement.dataset.motion = settings.animations === false ? "off" : "on";
    document.documentElement.lang = settings.locale;
    document.documentElement.dir = settings.locale === "ar" ? "rtl" : "ltr";
    window.I18N.setLocale(settings.locale);
    if (window.UISound) window.UISound.configure(settings);
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) {
      const themeColors = {
        romshelf: { dark: "#0a0e14", light: "#f1f4fa" },
        m3: { dark: "#111318", light: "#f8f9ff" },
        win11: { dark: "#1c1c1c", light: "#f3f3f3" },
        glass: { dark: "#060a13", light: "#e8f0fb" }
      };
      meta.setAttribute("content", (themeColors[design] || themeColors.romshelf)[theme] || "#0e1117");
    }
    if (window.RomShelfAdmin) {
      if (window.RomShelfAdmin.setTelemetryEnabled) {
        window.RomShelfAdmin.setTelemetryEnabled(settings.adminTelemetry === true);
      }
      if (window.RomShelfAdmin.setContext) {
        window.RomShelfAdmin.setContext({ version: VERSION, locale: settings.locale });
      }
    }
    if (localeChanged) retranslateOpenClassicStory();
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
    if (state.ready && state.view && state.view !== target) saveScrollPosition();
    state.view = target;
    state.visible = 60;
    if (state.session) {
      state.session.view = target;
      persistSession();
    }
    closeDrawer();
    const modalRoot = $("#modalRoot");
    if (modalRoot && modalRoot.children.length) closeModal();
    renderView();
    if (target === "downloads" && !state._catalogWarmupStarted && state.downloadCatalog) {
      state._catalogWarmupStarted = true;
      scheduleCatalogWarmup(state.downloadCatalog);
    }
    if (opts.syncSearch !== false) {
      const search = $("#globalSearch");
      if (search) search.value = state.filters.q;
    }
    if (opts.scroll !== false) restoreScrollPosition(target);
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
    if (state.view === "settings") {
      updateStorageUI();
      refreshCacheStatusUI();
    }
    const sort = $("#sortSelect");
    if (sort) sort.value = state.sort;
    hydrateCovers(main);
    if (state.view === "classics") {
      bindClassicsEvents(main);
      ensureClassics();
      scheduleCatalogArtEnhancement(main);
      if (typeof ensureYouTubeApi === "function") ensureYouTubeApi().catch(() => undefined);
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
    if (state.systemId && systemInfo(state.systemId)) return renderSystemPage(state.systemId);
    return [
      renderHero(),
      renderSystemsHome(),
      !state.items.length ? renderOnboarding() : "",
      renderRootsPanel(),
      renderLegalStrip()
    ].join("");
  }

  function systemInfo(id) {
    return (window.SYSTEMS_INFO && window.SYSTEMS_INFO[id]) || null;
  }

  function systemColor(value, fallback = "#7aa2ff") {
    if (!value) return fallback;
    const text = String(value).trim();
    return /^#|^rgb|^hsl|^var\(/i.test(text) ? text : `#${text}`;
  }

  function systemDescription(info) {
    const locale = (state.settings && state.settings.locale) || "ar";
    const descriptions = info && info.descriptions;
    if (descriptions) {
      return descriptions[locale] || descriptions.en || info.description || "";
    }
    return (info && info.description) || "";
  }

  function systemHardwareLabel(value) {
    const raw = String(value || "").trim();
    if (!raw) return "";
    const key = "system.hardwareType." + raw.toLowerCase();
    const localized = t(key);
    return localized === key ? raw : localized;
  }

  const SYSTEM_BRAND_ORDER = ["nintendo", "sony", "sega", "xbox", "atari", "arcade", "other"];

  function systemBrandGroup(system, info) {
    const source = system || {};
    const meta = info || {};
    const text = [source.id, meta.name, meta.manufacturer, meta.hardware, meta.family].filter(Boolean).join(" ").toLowerCase();
    if (meta.hardware === "Arcade" || meta.family === "arcade" || source.id === "arcade") return "arcade";
    if (/nintendo|famicom|game & watch|pok[eé]mon|satellaview|64dd/.test(text)) return "nintendo";
    if (/sony|playstation|psp|ps vita/.test(text)) return "sony";
    if (/sega|genesis|mega drive|master system|game gear|saturn|dreamcast|32x|sg-1000/.test(text)) return "sega";
    if (/xbox/.test(text)) return "xbox";
    if (/atari|lynx|jaguar/.test(text)) return "atari";
    return "other";
  }

  function systemDateValue(system, info) {
    const source = system || {};
    const meta = info || {};
    if (source.id === "arcade") return 0;
    const raw = Date.parse(String(meta.date || ""));
    if (!Number.isNaN(raw)) return raw;
    const year = parseInt(meta.year, 10);
    if (year) return Date.UTC(year, 0, 1);
    return Number.MAX_SAFE_INTEGER;
  }

  function renderSystemsHome() {
    const catalog = window.SYSTEMS_INFO || {};
    const counts = countMap(state.items, (item) => item.system);
    const arabic = (state.settings && state.settings.locale === "ar") || !state.settings;
    const allSystems = window.Systems.list.filter((system) => catalog[system.id]);
    if (!allSystems.length) return "";
    const sortedSystems = allSystems.slice().sort((a, b) => {
      const infoA = catalog[a.id] || {};
      const infoB = catalog[b.id] || {};
      const groupA = SYSTEM_BRAND_ORDER.indexOf(systemBrandGroup(a, infoA));
      const groupB = SYSTEM_BRAND_ORDER.indexOf(systemBrandGroup(b, infoB));
      if (groupA !== groupB) return groupA - groupB;
      const dateA = systemDateValue(a, infoA);
      const dateB = systemDateValue(b, infoB);
      if (dateA !== dateB) return dateA - dateB;
      return String((arabic && infoA.ar) || infoA.name || a.id).localeCompare(String((arabic && infoB.ar) || infoB.name || b.id), "ar");
    });
    const groups = [];
    const groupMap = new Map();
    for (const system of sortedSystems) {
      const info = catalog[system.id] || {};
      const groupId = systemBrandGroup(system, info);
      if (!groupMap.has(groupId)) {
        const bucket = { id: groupId, items: [] };
        groupMap.set(groupId, bucket);
        groups.push(bucket);
      }
      groupMap.get(groupId).items.push(system);
    }
    const cardFor = (system) => {
      const info = catalog[system.id];
      const spec = systemSpecsFor(system.id);
      const owned = counts.get(system.id) || 0;
      const catalogue = Number(info.catalog) || 0;
      const gameCount = catalogue || owned;
      // Prefer the catalogue total so a card is never "empty" just because
      // the user has not added that system's ROMs yet.
      const countLabel = gameCount ? t("home.gamesCount", { count: fmtNum(gameCount) }) : "—";
      const price = spec.priceShort || spec.price || "";
      const label = arabic && info.ar ? info.ar : info.name;
      const maker = spec.manufacturer || info.manufacturer || system.family;
      const logo = systemLogoMarkup(system.id, versionedAsset(info.logo), "shc-logo", info.name);
      return `<button class="system-home-card" type="button" data-action="open-system" data-id="${esc(system.id)}" style="--sys:${esc(systemColor(info.color || system.color))}" aria-label="${esc(label)}">
        ${info.background ? `<img class="shc-bg" src="${esc(versionedAsset(info.background))}" alt="" loading="lazy" decoding="async" aria-hidden="true">` : ""}
        <span class="shc-shade" aria-hidden="true"></span>
        ${info.image ? `<span class="shc-image" aria-hidden="true"><img src="${esc(versionedAsset(info.image))}" alt="" loading="lazy" decoding="async"></span>` : ""}
        <span class="shc-body">
          <span class="shc-brand-row">
            ${price ? `<span class="shc-price" title="${esc(t("system.price"))}">${esc(price)}</span>` : ""}
            ${logo || `<strong class="shc-wordmark">${esc(info.short || system.short)}</strong>`}
          </span>
          <span class="shc-meta">${esc(maker)}${info.year ? " · " + esc(info.year) : ""}</span>
        </span>
        <span class="shc-count" title="${esc(t("system.catalogGames"))}">${esc(countLabel)}</span>
      </button>`;
    };
    return `
      <section class="systems-home">
        <div class="systems-home-head">
          <div>
            <div class="panel-title"><span class="section-num">02</span> ${icon("i-monitor")} ${esc(t("home.systemsTitle"))}</div>
            <div class="panel-sub">${esc(t("home.systemsSubtitle"))}</div>
          </div>
          <span class="badge accent">${fmtNum(allSystems.length)} ${esc(t("home.systemsUnit"))}</span>
        </div>
        <div class="systems-home-groups">
          ${groups.map((group) => `<div class="systems-group" data-group="${esc(group.id)}">
            <div class="systems-group-head">
              <h3>${esc(t("home.brandGroup." + group.id))}</h3>
              <span class="badge">${fmtNum(group.items.length)}</span>
            </div>
            <div class="systems-home-grid">${group.items.map(cardFor).join("")}</div>
          </div>`).join("")}
        </div>
      </section>`;
  }

  function renderSystemPage(id) {
    const info = systemInfo(id);
    const specs = systemSpecsFor(id);
    const system = window.Systems.byId(id);
    const items = state.items.filter((item) => item.system === id);
    const arabic = (state.settings && state.settings.locale === "ar") || !state.settings;
    const label = arabic && info.ar ? info.ar : info.name;
    const tab = state.systemTab || "info";
    const tabs = [
      ["info", "system.info", "i-info"],
      ["games", "system.games", "i-grid"],
      ["hacks", "system.hacks", "i-sparkles"]
    ].map(([key, labelKey, iconName]) => `<button class="system-tab${tab === key ? " active" : ""}" type="button" data-action="system-tab" data-tab="${key}" role="tab" aria-selected="${tab === key}">${icon(iconName)} ${esc(t(labelKey))}${key === "hacks" ? ` <span class="badge experimental">${esc(t("system.hacksBadge"))}</span>` : ""}</button>`).join("");

    let body = "";
    if (tab === "games") {
      body = `<div class="system-panel">
        <div class="system-panel-head">
          <h3>${esc(t("system.allGames"))}</h3>
          <span class="badge">${fmtNum(items.length)} ${esc(t("system.gameUnit"))}</span>
        </div>
        ${items.length
          ? `<div class="rom-grid">${items.map(renderRomCard).join("")}</div>`
          : `<div class="empty-inline"><span>${esc(t("system.noGames"))}</span></div>`}
        ${info.catalog ? `<p class="system-catalog-line">${icon("i-library")} ${fmtNum(info.catalog)} ${esc(t("system.catalogUnit"))} ${esc(t("system.inCatalog"))}</p>` : ""}
        <div class="system-panel-actions">
          <button class="btn btn-sm" type="button" data-action="system-library" data-id="${esc(id)}">${icon("i-library")} ${esc(t("system.openLibrary"))}</button>
          ${info.catalog ? `<button class="btn btn-sm" type="button" data-action="system-catalog" data-id="${esc(id)}">${icon("i-search")} ${esc(t("system.catalogButton"))}</button>` : ""}
        </div>
      </div>`;
    } else if (tab === "hacks") {
      body = `<div class="system-panel system-hacks">
        <div class="hacks-art" aria-hidden="true">${icon("i-sparkles")}</div>
        <span class="badge experimental">${esc(t("system.hacksBadge"))}</span>
        <h3>${esc(t("system.hacksTitle"))}</h3>
        <p>${esc(t("system.hacksText"))}</p>
        <div class="system-panel-actions">
          <button class="btn btn-sm" type="button" disabled>${esc(t("system.hacksSoon"))}</button>
          <a class="btn btn-sm btn-ghost" href="https://www.romhacking.net/hacks/" target="_blank" rel="noopener noreferrer">${icon("i-external")} ROMhacking.net</a>
        </div>
      </div>`;
    } else {
      const specFacts = [
        ["i-users", t("system.developer"), specs.developer],
        ["i-tag", t("system.manufacturer"), specs.manufacturer || info.manufacturer],
        ["i-monitor", t("system.type"), systemTypeLabel(specs.type) || systemHardwareLabel(info.hardware)],
        ["i-layers", t("system.generation"), specs.generation],
        ["i-clock", t("system.releaseDate"), specs.releaseDate || info.date],
        ["i-clock", t("system.discontinued"), systemBooleanLabel(specs.discontinued)],
        ["i-chevron-left", t("system.predecessor"), specs.predecessor],
        ["i-chevron-right", t("system.successor"), specs.successor],
        ["i-shield", t("system.emulated"), systemBooleanLabel(specs.emulated)],
        ["i-tag", t("system.price"), specs.price],
        ["i-library", t("system.catalogGames"), info.catalog ? fmtNum(info.catalog) : ""],
        ["i-hard-drive", t("system.owned"), `${fmtNum(items.length)} ${t("system.gameUnit")}`]
      ];
      const emulatorGroups = [
        ["i-computer", t("system.emulatorsComputer"), specs.emulators && specs.emulators.computer],
        ["i-monitor", t("system.emulatorsLinux"), specs.emulators && specs.emulators.linux],
        ["i-handheld", t("system.emulatorsMobile"), specs.emulators && specs.emulators.mobile]
      ];
      const hasEmulators = emulatorGroups.some(([, , list]) => list && list.length);
      const emulatorMarkup = hasEmulators
        ? `<div class="system-emulators">${emulatorGroups.map(([iconName, label, list]) => `<div class="system-emulator-group">
            <div class="system-emulator-head">${icon(iconName)} <span>${esc(label)}</span></div>
            ${list && list.length
              ? `<div class="system-emulator-list">${list.map((name) => `<span class="system-emulator-chip">${esc(name)}</span>`).join("")}</div>`
              : `<span class="muted">—</span>`}
          </div>`).join("")}</div>`
        : `<p class="muted system-no-emulators">${esc(t("system.noEmulators"))}</p>`;
      const sourceLinks = [];
      if (specs.wikiUrl || info.wiki) sourceLinks.push({ url: specs.wikiUrl || info.wiki, label: "Emulation General Wiki" });
      if (specs.launchbox && specs.launchbox.url) sourceLinks.push({ url: specs.launchbox.url, label: "LaunchBox GamesDB" });
      body = `<div class="system-panel">
        <p class="system-description" dir="auto" lang="${esc((state.settings && state.settings.locale) || "ar")}">${esc(systemDescription(info) || t("system.noDescription"))}</p>
        <div class="system-spec-title">${icon("i-info")} ${esc(t("system.specifications"))}</div>
        <div class="system-spec-table">
          ${specFacts.map(([iconName, key, value]) => `<div class="system-fact">
            <span class="system-fact-key">${icon(iconName)} ${esc(key)}</span>
            <strong class="system-fact-value">${esc(value || t("system.notAvailable"))}</strong>
          </div>`).join("")}
        </div>
        <div class="system-spec-title">${icon("i-sparkles")} ${esc(t("system.emulators"))}</div>
        ${emulatorMarkup}
        <div class="system-panel-actions">
          ${sourceLinks.map((link) => `<a class="btn btn-sm" href="${esc(link.url)}" target="_blank" rel="noopener noreferrer">${icon("i-external")} ${esc(link.label)}</a>`).join("")}
          <span class="system-credit">${esc(t("system.sourceNote"))}</span>
        </div>
      </div>`;
    }

    return `<section class="system-page" style="--sys:${esc(systemColor(info.color))}">
      <div class="system-hero">
        <span class="system-hero-bg" style="background-image:url('${esc(versionedAsset(info.background))}')" aria-hidden="true"></span>
        <span class="system-hero-shade" aria-hidden="true"></span>
        <div class="system-hero-inner">
          <button class="system-back" type="button" data-action="close-system">${icon("i-chevron-right")} ${esc(t("system.back"))}</button>
          <div class="system-hero-brand">
            ${systemLogoMarkup(id, versionedAsset(info.logo), "", info.name) || `<strong>${esc(info.short || system.short)}</strong>`}
          </div>
          <h1>${esc(label)}</h1>
          <p>${esc(info.manufacturer || "")}${info.year ? " · " + esc(info.year) : ""}${info.hardware ? " · " + esc(systemHardwareLabel(info.hardware)) : ""}</p>
        </div>
      </div>
      <div class="system-tabs" role="tablist">${tabs}</div>
      ${body}
    </section>`;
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
            <span class="cover-badge platform-badge">${icon(systemIcon(item.system))}<span>${esc(platformBadgeLabel(item.system))}</span></span>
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
    if (!job.system) {
      const matchedPlatform = resolveKnownPlatformId(best.platformName || best.platform || "");
      if (matchedPlatform) job.system = matchedPlatform;
    }
    const LB = Engine.LaunchBox;
    const detailBest = LB.withExtraMedia ? LB.withExtraMedia(best) : best;
    // The compact listing index only carries the single `cover` file name;
    // full boxFront/screenshot arrays live in the detail shard.
    const cover = (LB.coverUrl ? LB.coverUrl(detailBest) : "") || (best.cover && LB.imageUrl ? LB.imageUrl(best.cover) : "");
    const fanart = (LB.getFanartBackground ? LB.getFanartBackground(detailBest) : [])[0] || cover;
    const banner = (LB.getBanner ? LB.getBanner(detailBest) : [])[0] || fanart;
    job.cover = cover;
    job.fanart = fanart;
    job.banner = banner;
    job.gameId = best.id || "";
    // Torrent rows live in the download engine's own store; writing the adapted
    // view object back would duplicate them as plain HTTP jobs after a restart.
    if (!state.demo && !job.torrent) window.DB.putDownload(job).catch(() => undefined);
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

  /* Torrents are ordinary rows in the Downloads view: the engine keeps their
     transfer state, and this adapter hands the view the same job shape an HTTP
     download has, with kind "torrent" so the list can print the type. */
  const TORRENT_ACTIVE_STATUSES = ["queued", "preparing", "downloading", "paused", "seeding", "saving"];

  function isTorrentUrl(value) {
    const url = String(value || "").trim();
    return /^magnet:\?/i.test(url) || /\.torrent(?:[?#]|$)/i.test(url);
  }

  function torrentStatusToJob(status) {
    const item = status || {};
    const savedFiles = Array.isArray(item.savedFiles) ? item.savedFiles : [];
    return {
      id: item.id,
      torrent: true,
      kind: "torrent",
      title: item.name || item.url || "",
      url: item.url || "",
      filename: item.name || "",
      system: item.system || "",
      sourceName: item.sourceName || "",
      status: item.status || "queued",
      received: Number(item.downloaded) || 0,
      total: Number(item.total) || 0,
      speed: Number(item.speed) || 0,
      uploaded: Number(item.uploaded) || 0,
      peers: Number(item.peers ?? item.numPeers) || 0,
      seeds: Number(item.seeds ?? item.numSeeds) || 0,
      error: item.error || "",
      files: Array.isArray(item.files) ? item.files : [],
      savedFiles,
      savedPath: (savedFiles[0] && savedFiles[0].path) || "",
      addedAt: Number(item.createdAt) || Date.now(),
      finishedAt: Number(item.finishedAt) || 0
    };
  }

  function torrentJobs() {
    const engine = window.DownloadEngine;
    if (!engine || typeof engine.list !== "function") return [];
    const seen = new Set();
    const jobs = [];
    for (const status of engine.list()) {
      const url = String(status.url || "");
      const match = /[?&]xt=urn:btih:([a-z0-9]+)/i.exec(url);
      // One row per torrent: the same magnet must never appear twice.
      const key = match ? match[1].toLowerCase() : url.toLowerCase();
      if (!key || seen.has(key)) continue;
      seen.add(key);
      jobs.push(torrentStatusToJob(status));
    }
    return jobs;
  }

  function isActiveDownloadJob(job) {
    if (!job) return false;
    if (job.torrent) return TORRENT_ACTIVE_STATUSES.includes(job.status);
    return job.status === "downloading" || job.status === "queued";
  }

  function allDownloadJobs() {
    return state.downloads.concat(torrentJobs())
      .filter((job) => !state.hiddenDownloads.has(job.id));
  }

  function findDownloadJob(id) {
    return allDownloadJobs().find((job) => job.id === id) || null;
  }

  function downloadJobKind(job) {
    if (job && (job.torrent || job.kind === "torrent")) return "torrent";
    return (job && job.kind) || "game";
  }

  function downloadKindBadge(job) {
    const kind = downloadJobKind(job);
    const glyph = kind === "torrent" ? "i-link"
      : kind === "update" ? "i-upload"
        : kind === "dlc" ? "i-layers"
          : "i-file";
    return `<span class="badge${kind === "torrent" ? " accent" : ""}" data-kind="${esc(kind)}">${icon(glyph)} ${esc(typeLabel(kind))}</span>`;
  }

  function renderDownloads() {
    const jobs = allDownloadJobs();
    // Only fetch the 23 MB media supplement when there are download cards that
    // actually decorate themselves with its artwork.
    if (jobs.length && !window.CLASSICS_MEDIA && !classicsMediaPromise) {
      loadClassicsMedia().then(() => { if (state.view === "downloads") renderView(); });
    }
    const active = jobs.filter(isActiveDownloadJob);
    const history = jobs.filter((job) => !isActiveDownloadJob(job))
      .sort((a, b) => (b.finishedAt || b.addedAt || 0) - (a.finishedAt || a.addedAt || 0));
    return `
      <div class="downloads-page">
        <div class="page-head">
          <div>
            <span class="kicker"><span class="dot"></span>${esc(t("nav.downloads"))}</span>
            <h1>${esc(t("downloads.title"))} <span class="badge accent" aria-label="${esc(t("downloads.count"))}">${jobs.length}</span></h1>
            <p>${esc(t("downloads.subtitle"))} • ${jobs.length} ${esc(t("downloads.count"))}</p>
          </div>
          <div class="hero-actions" style="margin-top:0">
            <button class="btn btn-primary" type="button" data-action="open-download">${icon("i-download")} ${esc(t("downloads.add"))}</button>
            <button class="btn" type="button" data-action="toggle-fullscreen">${esc(t("common.fullscreen"))}</button>
          </div>
        </div>
        ${!state.roots.some((root) => root.handle || isNativeRoot(root)) ? `<div class="legal-strip" style="margin:0 0 16px">
          ${icon("i-info")}
          <span>${esc(t("downloads.noRoot"))} <button class="text-btn" type="button" data-action="add-root">${esc(t("downloads.chooseRoot"))}</button></span>
        </div>` : ""}
        ${active.length ? `<section class="detail-section dl-active-section">
          <h4 class="dl-section-title">${esc(t("downloads.downloading"))} (${active.length})</h4>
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
        ${renderBuiltinCatalogs()}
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

  function downloadPlatformLabel(job) {
    const id = job && job.system;
    if (!id || id === "unknown") return "";
    const short = window.Systems && window.Systems.short ? window.Systems.short(id) : "";
    return short && short !== "?" ? short : systemName(id);
  }

  function downloadSourceLabel(job) {
    const explicit = String((job && job.sourceName) || "").trim();
    if (explicit) return explicit;
    const url = String((job && job.url) || "").trim();
    if (!url) return "";
    if (/^magnet:/i.test(url)) {
      try {
        const params = new URLSearchParams(url.split("?")[1] || "");
        for (const tracker of params.getAll("tr")) {
          try {
            const host = new URL(tracker).hostname;
            if (host) return host;
          } catch (_) { /* skip malformed tracker */ }
        }
      } catch (_) { /* ignore malformed magnet */ }
      return "";
    }
    const host = downloadHostInfo(url);
    return host && host.name && host.name !== t("common.unknown") ? host.name : "";
  }

  function downloadTypeLabel(job) {
    const kind = downloadJobKind(job);
    if (kind === "torrent") return t("type.torrent");
    if (kind === "update") return t("download.kindUpdate");
    if (kind === "dlc") return t("download.kindDlc");
    return typeLabel(kind);
  }

  function downloadStatusLabel(job) {
    const status = t("downloads.status." + ((job && job.status) || "queued"));
    const type = downloadTypeLabel(job);
    return type ? status + " (" + type + ")" : status;
  }

  function activeDownloadToggleMarkup(job) {
    if (downloadJobKind(job) !== "torrent") return "";
    const paused = job.status === "paused";
    const label = t(paused ? "downloads.resume" : "downloads.pause");
    return paused
      ? `<button class="dl-pause-btn" type="button" data-action="torrent-resume" data-id="${esc(job.id)}" title="${esc(label)}" aria-label="${esc(label)}">${icon("i-play")}</button>`
      : `<button class="dl-pause-btn" type="button" data-action="torrent-pause" data-id="${esc(job.id)}" title="${esc(label)}" aria-label="${esc(label)}">${icon("i-pause")}</button>`;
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
    const isTorrent = downloadJobKind(job) === "torrent";
    const platform = downloadPlatformLabel(job);
    const source = downloadSourceLabel(job);
    const meta = [platform, source].filter(Boolean);
    const peers = Math.max(0, Number(job.peers) || 0);
    const seeds = Math.max(0, Number(job.seeds) || 0);
    const sep = '<span class="dl-meta-sep" aria-hidden="true">•</span>';
    const metaParts = meta.map((part) => `<span>${esc(part)}</span>`);
    metaParts.push(`<span class="dl-hero-status">${esc(downloadStatusLabel(job))}</span>`);
    const metaMarkup = metaParts.join(sep);
    const toggle = activeDownloadToggleMarkup(job);
    const toggleMode = isTorrent ? (job.status === "paused" ? "resume" : "pause") : "";
    return `
      <div class="dl-hero" data-download-id="${esc(job.id)}" data-status="${esc(job.status || "queued")}" style="--c1:${palette[0]};--c2:${palette[1]}">
        <div class="dl-card-head">
          ${downloadArtMarkup(job, "dl-hero-poster", art)}
          <div class="dl-hero-main">
            <div class="dl-hero-title">${esc(job.title || job.filename || job.url)}</div>
            <div class="dl-hero-sub">${metaMarkup}</div>
          </div>
          <div class="dl-hero-head-actions">
            <span class="dl-pause-slot" data-mode="${esc(toggleMode)}">${toggle}</span>
            ${isTorrent
              ? `<button class="dl-mini-btn" type="button" data-action="torrent-cancel" data-id="${esc(job.id)}" title="${esc(t("downloads.cancel"))}" aria-label="${esc(t("downloads.cancel"))}">${icon("i-x")}</button>`
              : (job.status === "downloading" || job.status === "queued")
                ? `<button class="dl-mini-btn" type="button" data-action="cancel-download" data-id="${esc(job.id)}" title="${esc(t("downloads.cancel"))}" aria-label="${esc(t("downloads.cancel"))}">${icon("i-x")}</button>`
                : ""}
            <button class="dl-mini-btn" type="button" data-action="hide-download" data-id="${esc(job.id)}" title="${esc(t("downloads.hide"))}" aria-label="${esc(t("downloads.hide"))}">${icon("i-chevron-down")}</button>
          </div>
        </div>
        <div class="download-progress${indeterminate ? " is-indeterminate" : ""}" role="progressbar" aria-valuemin="0" aria-valuemax="100"${total ? ` aria-valuenow="${Math.round(percent)}"` : ""}><span style="width:${indeterminate ? "36%" : percent.toFixed(2) + "%"}"></span></div>
        <div class="dl-hero-meta">
          <span class="dl-hero-bytes"><bdi dir="ltr">${esc(fmtBytes(received))}${total ? " / " + esc(fmtBytes(total)) : ""}</bdi></span>
          <span class="dl-hero-meta-right">
            <span class="dl-hero-eta"${eta ? "" : " hidden"}>${icon("i-clock")} ${esc(fmtDuration(eta))}</span>
            <span class="dl-hero-speed" dir="ltr">${esc(speed ? fmtSpeed(speed) : "—")}</span>
            <span class="dl-hero-percent" dir="ltr">${esc(percentLabel)}</span>
          </span>
        </div>
        <div class="dl-hero-peers"${isTorrent ? "" : " hidden"}>
          <span class="dl-peers-count">${esc(fmtNum(peers))} ${esc(t("downloads.peers"))}</span>
          ${sep}
          <span class="dl-seeds-count">${esc(fmtNum(seeds))} ${esc(t("downloads.seeds"))}</span>
        </div>
        ${job.error ? `<div class="note warn dl-hero-error">${icon("i-alert")}<span>${esc(job.error)}</span></div>` : ""}
      </div>`;
  }

  function renderHistoryRow(job) {
    const art = downloadArtFor(job);
    const savedItem = job.savedPath ? state.items.find((entry) => entry.path === job.savedPath) : null;
    const retryable = job.torrent
      ? ["paused", "failed", "error"].includes(job.status)
      : job.status === "error" || job.status === "cancelled" || job.status === "interrupted";
    const platform = downloadPlatformLabel(job);
    const source = downloadSourceLabel(job);
    return `
      <div class="dl-done-row" data-history-id="${esc(job.id)}">
        ${downloadArtMarkup(job, "dl-done-cover", art)}
        <div class="dl-done-info">
          <div class="dl-done-title">${esc(job.title || job.filename || job.url)}</div>
          <div class="dl-done-meta">${downloadKindBadge(job)}${platform ? ` • ${esc(platform)}` : ""}${source ? ` • ${esc(source)}` : ""} • ${esc(fmtBytes(job.received || job.total || 0))} • <span class="${job.status === "done" || job.status === "browser" || job.status === "completed" ? "accent" : job.status === "error" || job.status === "failed" ? "danger" : ""}">${esc(t("downloads.status." + (job.status || "queued")))}</span>${job.viaBrowser ? ` <span class="badge accent">${icon("i-globe")} ${esc(t("downloads.status.browser"))}</span>` : ""}</div>
        </div>
        <span class="download-actions">
          ${savedItem ? `<button class="btn btn-sm btn-play" type="button" data-action="open-item" data-id="${esc(savedItem.id)}">${icon("i-play")} ${esc(t("downloads.play"))}</button>` : ""}
          ${job.url && !job.torrent ? `<button class="icon-btn" type="button" data-action="open-download-url" data-id="${esc(job.id)}" title="${esc(t("downloads.openBrowser"))}" aria-label="${esc(t("downloads.openBrowser"))}">${icon("i-external")}</button>` : ""}
          ${retryable ? `<button class="icon-btn" type="button" data-action="${job.torrent ? "torrent-resume" : "retry-download"}" data-id="${esc(job.id)}" title="${esc(t("downloads.retry"))}" aria-label="${esc(t("downloads.retry"))}">${icon("i-refresh")}</button>` : ""}
          <button class="icon-btn" type="button" data-action="remove-download" data-id="${esc(job.id)}" title="${esc(t("downloads.removeHistory"))}" aria-label="${esc(t("downloads.removeHistory"))}">${icon("i-trash")}</button>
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

  function isNativeShell() {
    return Boolean(window.Capacitor && typeof window.Capacitor.isNativePlatform === "function" && window.Capacitor.isNativePlatform());
  }

  function openUrlInBrowser(url) {
    const target = safeUrl(url);
    if (!target) return false;
    let host = "";
    try { host = new URL(target, location.href).host; } catch (_) { host = ""; }
    // The Android WebView drops target=_blank windows, but Capacitor turns a
    // main-frame navigation to an outside host into a system-browser intent.
    if (isNativeShell() && host && host !== location.host) {
      try {
        location.href = target;
        return true;
      } catch (_) {
        return false;
      }
    }
    try {
      const anchor = document.createElement("a");
      anchor.href = target;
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
    // Prefer a visible page: hosts like gofile/mediafire need the person to
    // press their own download button, which a hidden frame can never show.
    const launched = openUrlInBrowser(job.url) || launchBrowserDownload(job.url);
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

  function relativeToRoot(rootPath, fullPath) {
    const clean = (value) => String(value || "").replace(/\\/g, "/").replace(/\/+$/, "");
    const base = clean(rootPath);
    const full = clean(fullPath);
    if (base && full.toLowerCase().startsWith(base.toLowerCase() + "/")) {
      return full.slice(base.length + 1);
    }
    return full.split("/").filter(Boolean).pop() || full;
  }

  async function finishNativeDownload(job, native) {
    const root = state.roots.find((entry) => entry.id === job.rootId && isNativeRoot(entry));
    const finished = String((native && native.finished_path) || "");
    const filename = job.filename || (finished.split(/[\\/]/).pop() || "download");
    const savedPath = root && finished ? relativeToRoot(root.nativePath, finished) : filename;
    job.status = "done";
    job.finishedAt = Date.now();
    job.speed = 0;
    job.error = "";
    job.mode = "native";
    job.received = job.total || Number(native && native.total) || job.received || 0;
    job.savedPath = savedPath;
    state.downloading.delete(job.id);
    state.nativeTasks.delete(job.id);
    if (root) {
      try {
        const item = buildItem({
          id: root.id + "|" + savedPath,
          rootId: root.id,
          source: "download",
          filename: savedPath.split("/").pop() || filename,
          path: savedPath,
          title: job.title || undefined,
          system: job.system,
          type: job.kind || undefined,
          size: Number(job.received) || 0,
          isArchive: window.Systems.isArchive(filename)
        });
        const existing = state.items.findIndex((entry) => entry.id === item.id);
        if (existing >= 0) {
          state.items[existing] = Object.assign({}, state.items[existing], item, {
            addedAt: state.items[existing].addedAt,
            favorite: state.items[existing].favorite
          });
        } else {
          state.items.push(item);
        }
        if (!state.demo) await window.DB.putItems([item]);
      } catch (_) { /* item registration is best-effort */ }
    }
    try { await saveDownloadJob(job); } catch (_) { /* ignore */ }
    toast("success", t("toast.downloadDone"), savedPath);
    renderShell();
    if (state.view === "library" || state.view === "dashboard") renderView();
    refreshDownloadsView();
  }

  function ensureNativeDownloadPolling() {
    if (state.nativePollTimer) return;
    const tick = async () => {
      state.nativePollTimer = 0;
      const engine = nativeEngine();
      if (!engine) return;
      let list = null;
      try {
        list = await engine.listDownloads();
      } catch (_) {
        list = null; // Server temporarily unreachable; try again shortly.
      }
      const fetched = Array.isArray(list);
      const byId = new Map((list || []).map((entry) => [entry.id, entry]));
      let active = false;
      let changed = false;
      for (const job of state.downloads.slice()) {
        if (!job || !job.nativeTaskId) continue;
        if (job.status !== "downloading" && job.status !== "queued") continue;
        const native = byId.get(job.nativeTaskId);
        if (!native) {
          if (fetched) {
            // The native session is gone (app restarted); stop showing it as active.
            job.status = "error";
            job.error = job.error || t("downloads.sessionLost");
            job.finishedAt = Date.now();
            state.downloading.delete(job.id);
            state.nativeTasks.delete(job.id);
            await saveDownloadJob(job).catch(() => undefined);
            changed = true;
          } else {
            active = true;
          }
          continue;
        }
        job.received = Number(native.downloaded) || job.received || 0;
        if (Number(native.total)) job.total = Number(native.total);
        job.speed = Number(native.speed_bps) || 0;
        const status = String(native.status || "");
        if (status === "running" || status === "queued") {
          job.status = "downloading";
          active = true;
          changed = true;
        } else if (status === "done") {
          await finishNativeDownload(job, native);
          changed = true;
        } else if (status === "failed" || status === "cancelled") {
          job.status = status === "failed" ? "error" : "cancelled";
          job.error = status === "failed" ? (native.error || t("toast.downloadError")) : "";
          job.speed = 0;
          job.finishedAt = Date.now();
          state.downloading.delete(job.id);
          state.nativeTasks.delete(job.id);
          await saveDownloadJob(job).catch(() => undefined);
          if (status === "failed") toast("error", t("toast.downloadError"), job.error);
          changed = true;
        }
      }
      if (changed) {
        refreshDownloadsView();
        renderShell();
      }
      if (active) state.nativePollTimer = window.setTimeout(tick, 500);
    };
    state.nativePollTimer = window.setTimeout(tick, 350);
  }

  function pathKey(value) {
    return String(value || "").replace(/\\/g, "/").replace(/\/+/g, "/").replace(/\/+$/g, "").toLowerCase();
  }

  function defaultGamesDirectory() {
    const engine = nativeEngine();
    return (engine && engine.gamesDir) || (window.ROM_SHELF_NATIVE && window.ROM_SHELF_NATIVE.gamesDir) || "";
  }

  async function ensureDefaultGamesRoot() {
    const directory = defaultGamesDirectory();
    if (!directory) return null;
    const existing = state.roots.find((entry) => entry.nativePath && pathKey(entry.nativePath) === pathKey(directory));
    if (existing) return existing;
    const root = {
      id: uid(),
      name: t("roots.defaultGames"),
      nativePath: directory,
      scope: "roms",
      system: "",
      addedAt: Date.now(),
      lastScanAt: 0,
      permission: "granted",
      itemCount: 0,
      totalSize: 0,
      folders: [],
      folderMode: false,
      isDefaultGames: true
    };
    state.roots.push(root);
    try { await persistRoot(root); } catch (_) { /* best effort */ }
    return root;
  }

  async function findRootSystemFolder(root, systemId) {
    if (!root) return "";
    if (root.scope === "system" && root.system === systemId) return "";
    const wanted = [
      downloadFolderForSystem(systemId),
      window.Systems && window.Systems.folderFor ? window.Systems.folderFor(systemId) : "",
      systemId
    ].filter(Boolean);
    const wantedKeys = wanted.map((name) => String(name).toLowerCase());
    if (Array.isArray(root.folders) && root.folders.length) {
      const found = root.folders.find((name) => wantedKeys.includes(String(name).toLowerCase()));
      if (found) return found;
    }
    if (root.nativePath && nativeEngine()) {
      try {
        const folders = await nativeEngine().listFolders(root.nativePath);
        const found = folders.find((name) => wantedKeys.includes(String(name).toLowerCase()));
        if (found) return found;
      } catch (_) { /* fall through */ }
    }
    if (root.handle && root.handle.getDirectoryHandle) {
      for (const name of wanted) {
        try {
          await root.handle.getDirectoryHandle(name, { create: false });
          return name;
        } catch (_) { /* try next candidate */ }
      }
    }
    return "";
  }

  function rootIsSystemFolder(root, systemId) {
    if (!root) return false;
    if (root.scope === "system" && root.system === systemId) return true;
    const wanted = [
      downloadFolderForSystem(systemId),
      window.Systems && window.Systems.folderFor ? window.Systems.folderFor(systemId) : "",
      systemId
    ].filter(Boolean).map((name) => String(name).toLowerCase());
    const base = String(root.nativePath || root.name || "").replace(/[\\/]+$/, "").split(/[\\/]/).pop();
    return Boolean(base) && wanted.includes(String(base).toLowerCase());
  }

  async function startNativeDownload(job, root) {
    const engine = nativeEngine();
    if (!engine) return false;
    if (state.downloading.has(job.id)) return true;
    state.downloading.add(job.id);
    job.status = "downloading";
    job.received = 0;
    job.speed = 0;
    job.error = "";
    job.startedAt = Date.now();
    job.finishedAt = 0;
    job.nativeTaskId = "";
    await saveDownloadJob(job);
    refreshDownloadsView();

    // User-selected location wins only when that location actually contains
    // the system folder. Otherwise downloads go to <program>/games/<Platform>
    // with LaunchBox-style folder names.
    const folderName = downloadFolderForSystem(job.system || "unknown");
    let directory = "";
    let activeRoot = null;
    if (root && root.nativePath) {
      if (rootIsSystemFolder(root, job.system)) {
        directory = root.nativePath;
        activeRoot = root;
      } else {
        const existingFolder = await findRootSystemFolder(root, job.system || "unknown");
        if (existingFolder) {
          directory = engine.joinPath(root.nativePath, existingFolder);
          activeRoot = root;
        }
      }
    }
    if (!directory) {
      activeRoot = await ensureDefaultGamesRoot();
      if (!activeRoot || !activeRoot.nativePath) {
        job.status = "error";
        job.error = t("downloads.noRoot");
        job.finishedAt = Date.now();
        state.downloading.delete(job.id);
        await saveDownloadJob(job);
        toast("error", t("toast.downloadError"), job.error);
        refreshDownloadsView();
        return true;
      }
      directory = engine.joinPath(activeRoot.nativePath, folderName);
    }
    job.rootId = activeRoot.id;
    try {
      const nativeId = await engine.startDownload(job.url, directory, job.filename || "");
      if (!nativeId) throw new Error("native core returned no download id");
      job.nativeTaskId = nativeId;
      state.nativeTasks.set(job.id, nativeId);
      await saveDownloadJob(job);
      ensureNativeDownloadPolling();
      return true;
    } catch (error) {
      job.status = "error";
      job.error = (error && error.message) || String(error);
      job.finishedAt = Date.now();
      job.speed = 0;
      state.downloading.delete(job.id);
      await saveDownloadJob(job);
      toast("error", t("toast.downloadError"), job.error);
      refreshDownloadsView();
      return true;
    }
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

    // Merged edition: stream directly to disk through the Rust core. If no
    // destination was selected (or the selected native root lacks this
    // system), startNativeDownload falls back to <program>/games.
    const selectedRoot = state.roots.find((entry) => entry.id === job.rootId);
    if (nativeEngine() && (!selectedRoot || isNativeRoot(selectedRoot))) {
      await startNativeDownload(job, selectedRoot || null);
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
        // The URL is a host landing page, not a file. Hand it to the browser
        // so the person can reach the site's download button.
        await fallbackToBrowser(job);
        return;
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
      let root = state.roots.find((candidate) => candidate.id === job.rootId && candidate.handle);
      let saved = false;

      if (root && root.handle) {
        try {
          if (root.permission !== "granted" && root.handle.requestPermission) {
            const permission = await root.handle.requestPermission({ mode: "readwrite" });
            if (permission !== "granted") throw new Error(t("scan.permission"));
          }
          const parts = [];
          if (!rootIsSystemFolder(root, job.system)) {
            const existingFolder = await findRootSystemFolder(root, job.system || "unknown");
            if (!existingFolder) {
              root = null;
            } else {
              parts.push(existingFolder);
            }
          }
          if (!root) {
            // The chosen location does not contain this system; fall through
            // to the browser download instead of creating a new folder there.
          } else {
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
          }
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
    return state.downloads
      .filter((job) => job.status === "downloading" || job.status === "queued")
      .concat(torrentJobs().filter((job) => ["queued", "preparing", "downloading", "paused", "seeding", "saving"].includes(job.status)));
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
    const kind = job.torrent ? "torrent" : String(job.kind || "game").toLowerCase();
    const kindLabel = kind === "torrent" ? t("type.torrent")
      : kind === "update" ? t("download.kindUpdate")
        : kind === "dlc" ? t("download.kindDlc") : "";
    const kindIcon = kind === "torrent" ? "i-link" : kind === "update" ? "i-upload" : kind === "dlc" ? "i-layers" : "i-download";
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

  /* Torrent progress arrives in bursts; one paint per frame keeps the list and
     the dock smooth instead of re-rendering for every tracker tick. */
  let downloadsRefreshQueued = false;
  function scheduleDownloadsRefresh() {
    if (downloadsRefreshQueued) return;
    downloadsRefreshQueued = true;
    const run = () => {
      downloadsRefreshQueued = false;
      refreshDownloadsView();
    };
    if (window.requestAnimationFrame) window.requestAnimationFrame(run);
    else window.setTimeout(run, 80);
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
    const jobs = allDownloadJobs();
    const cards = main.querySelectorAll(".dl-hero[data-download-id]");
    if (!cards.length || cards.length !== jobs.filter(isActiveDownloadJob).length) {
      main.innerHTML = renderDownloads();
      return;
    }
    const byId = new Map(jobs.map((job) => [job.id, job]));
    let rerender = false;
    cards.forEach((card) => {
      const job = byId.get(card.dataset.downloadId);
      if (!job || !isActiveDownloadJob(job)) { rerender = true; return; }
      const total = effectiveDownloadTotal(job);
      const received = Number(job.received) || 0;
      const percent = downloadPercent(job);
      const percentLabel = downloadPercentLabel(job);
      const indeterminate = !total && (job.status === "downloading" || job.status === "queued");
      const speed = Number(job.speed) || 0;
      const eta = speed && total > received ? Math.max(0, Math.round((total - received) / speed)) : 0;
      const percentEl = card.querySelector(".dl-hero-percent");
      const bytesEl = card.querySelector(".dl-hero-bytes");
      const etaEl = card.querySelector(".dl-hero-eta");
      const speedEl = card.querySelector(".dl-hero-speed");
      const statusEl = card.querySelector(".dl-hero-status");
      const peersEl = card.querySelector(".dl-peers-count");
      const seedsEl = card.querySelector(".dl-seeds-count");
      const pauseSlot = card.querySelector(".dl-pause-slot");
      const bar = card.querySelector(".download-progress");
      const fill = card.querySelector(".download-progress > span");
      if (percentEl) percentEl.textContent = percentLabel;
      if (bytesEl) bytesEl.innerHTML = '<bdi dir="ltr">' + esc(fmtBytes(received)) + (total ? " / " + esc(fmtBytes(total)) : "") + "</bdi>";
      if (etaEl) {
        etaEl.hidden = !eta;
        if (eta) etaEl.innerHTML = icon("i-clock") + " " + esc(fmtDuration(eta));
      }
      if (speedEl) speedEl.textContent = speed ? fmtSpeed(speed) : "—";
      if (statusEl) statusEl.textContent = downloadStatusLabel(job);
      if (peersEl) peersEl.textContent = fmtNum(job.peers || 0) + " " + t("downloads.peers");
      if (seedsEl) seedsEl.textContent = fmtNum(job.seeds || 0) + " " + t("downloads.seeds");
      if (pauseSlot) {
        const mode = downloadJobKind(job) === "torrent" ? (job.status === "paused" ? "resume" : "pause") : "";
        if (pauseSlot.dataset.mode !== mode) {
          pauseSlot.dataset.mode = mode;
          pauseSlot.innerHTML = activeDownloadToggleMarkup(job);
        }
      }
      card.dataset.status = job.status || "queued";
      if (bar) {
        bar.classList.toggle("is-indeterminate", indeterminate);
        if (total) bar.setAttribute("aria-valuenow", String(Math.round(percent)));
        else bar.removeAttribute("aria-valuenow");
      }
      if (fill) fill.style.width = indeterminate ? "36%" : percent.toFixed(2) + "%";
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
    const options = state.roots.filter((root) => (root.handle || isNativeRoot(root)) && !root.demo);
    const data = prefill || {};
    const defaultDestination = nativeEngine() ? t("downloads.defaultGames") : t("downloads.defaultBrowser");
    const selectedRootId = String(data.rootId || "");
    const initialSystem = data.system || (data.filename ? window.Systems.detectExtension(window.Systems.extensionOf(data.filename)) : null) || window.Systems.detectPath(String(data.url || "").split("/").slice(0, -1), null) || "nes";
    openModal({
      title: t("downloads.add"),
      subtitle: data.hint ? esc(data.hint) : t("downloads.urlHint"),
      size: "lg",
      body: `
        <form id="downloadForm" class="form-grid">
          <div class="field full">
            <label for="dlUrl">${esc(t("downloads.url"))} <span class="req">*</span></label>
            <input class="input" id="dlUrl" name="url" type="text" dir="ltr" autocomplete="off" spellcheck="false" required placeholder="https://example.com/game.zip  ·  magnet:?xt=urn:btih:…" value="${esc(data.url || "")}">
            <span class="field-hint">${esc(t("downloads.urlHint"))} ${esc(t("downloads.magnetHint"))}</span>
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
              ${["game", "update", "dlc", "hack", "homebrew", "bios", "patch", "torrent"].map((type) => `<option value="${type}" ${type === "torrent" && isTorrentUrl(data.url) ? "selected" : ""}>${esc(typeLabel(type))}</option>`).join("")}
            </select>
          </div>
          <div class="field full">
            <label for="dlRoot">${esc(t("downloads.destination"))}</label>
            <select class="select" id="dlRoot" name="rootId">
              <option value="" ${!selectedRootId ? "selected" : ""}>${esc(defaultDestination)}</option>
              ${options.map((root) => `<option value="${esc(root.id)}" ${root.id === selectedRootId ? "selected" : ""}>${esc(root.name)}</option>`).join("")}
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
          const rawUrl = String(values.get("url") || "").trim();
          // A magnet link or a .torrent file is a normal download with the
          // "torrent" type: it lands in this same list instead of another page.
          if (isTorrentUrl(rawUrl)) {
            const title = String(values.get("title") || "").trim();
            const rootId = String(values.get("rootId") || "");
            closeModal();
            startTorrentDownload(rawUrl, title, rootId, { system: String(values.get("system") || "") });
            return;
          }
          const url = safeUrl(rawUrl);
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

  function catalogSize(value) {
    if (typeof value === "number") return value;
    const text = String(value || "").trim();
    const match = text.match(/([\d.]+)\s*(GB|GiB|MB|MiB|KB|KiB|B)/i);
    if (!match) return Number(text) || 0;
    const amount = Number(match[1]) || 0;
    const unit = match[2].toLowerCase();
    if (unit === "gb" || unit === "gib") return Math.round(amount * 1024 * 1024 * 1024);
    if (unit === "mb" || unit === "mib") return Math.round(amount * 1024 * 1024);
    if (unit === "kb" || unit === "kib") return Math.round(amount * 1024);
    return Math.round(amount);
  }

  function normalizeCatalog(raw, fallbackName) {
    if (!raw || typeof raw !== "object") throw new Error("Invalid catalog.");
    const items = Array.isArray(raw.items)
      ? raw.items
      : Array.isArray(raw.roms)
        ? raw.roms
        : Array.isArray(raw.downloads)
          ? raw.downloads
          : Array.isArray(raw.entries)
            ? raw.entries
            : [];
    const clean = items.map((item) => {
      if (!item || typeof item !== "object") return null;
      const uris = item.uris || item.urls || item.links;
      const firstUri = Array.isArray(uris) ? uris.find((value) => typeof value === "string") : "";
      const url = safeUrl(item.url || item.download || item.href || firstUri || "");
      if (!url || !item.title) return null;
      let filename = item.filename ? String(item.filename) : "";
      if (!filename) {
        try {
          filename = decodeURIComponent(new URL(url).pathname.split("/").pop() || "");
        } catch (_) {
          filename = "";
        }
      }
      const title = String(item.title);
      const regionMatch = title.match(/\((USA|Europe|Japan|World|Asia|Korea|Taiwan|Germany|France|Spain|Italy|Australia|Brazil|China)\)/i);
      return {
        title: title.slice(0, 240),
        url,
        filename,
        system: String(item.system || item.platform || ""),
        size: catalogSize(item.size || item.fileSize || item.filesize || 0),
        region: item.region ? String(item.region) : (regionMatch ? regionMatch[1] : "Unknown"),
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
    const desktopProxy = location.port === "17890" && /Electron/i.test(navigator.userAgent || "");
    const requestUrl = desktopProxy && /^https?:\/\//i.test(catalog.url)
      ? "/catalog-proxy?url=" + encodeURIComponent(catalog.url)
      : catalog.url;
    const response = await fetch(requestUrl, { mode: "cors", credentials: "omit" });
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
    if (state.session) {
      state.session.game = gameSessionSnapshot(source);
      persistSession();
    }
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
    const root = state.roots.find((candidate) => isNativeRoot(candidate) && !candidate.demo) ||
      state.roots.find((candidate) => candidate.handle && !candidate.demo);
    if (!root) {
      toast("error", t("downloads.noRoot"));
      return;
    }
    const parts = ["saves", window.Systems.folderFor(g.system || "unknown"), safeFilename(g.title).replace(/[\\/]/g, "_")];
    if (isNativeRoot(root) && nativeEngine()) {
      try {
        const added = [];
        for (const file of Array.from(files)) {
          if (!SAVE_EXTENSIONS.has(window.Systems.extensionOf(file.name))) continue;
          const target = nativeFullPath(root, parts.concat(safeFilename(file.name)).join("/"));
          const result = await nativeEngine().writeFile(target, file, false);
          const path = result && result.path
            ? relativeToRoot(root.nativePath, result.path)
            : parts.concat(safeFilename(file.name)).join("/");
          const filename = path.split("/").pop() || safeFilename(file.name);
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
            size: Number(result && result.size) || file.size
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
        return;
      } catch (error) {
        toast("error", t("game.importError"), (error && error.message) || String(error));
        return;
      }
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

  let classicsMediaPromise = null;

  // Supplemental GamesDB artwork (all gameplay screenshots, banners and cart
  // fanart) is loaded only when a game detail or the downloads page needs it.
  function loadClassicsMedia() {
    if (state.classics && state.classics.source === "sgdb") return Promise.resolve(null);
    if (window.CLASSICS_MEDIA) return Promise.resolve(window.CLASSICS_MEDIA);
    if (classicsMediaPromise) return classicsMediaPromise;
    classicsMediaPromise = new Promise((resolve) => {
      let settled = false;
      let script = null;
      const finish = () => {
        if (settled) return;
        settled = true;
        // Drop the <script> source after parsing so the 23 MB text can be GC'd.
        try { if (script) script.remove(); } catch (_) {}
        resolve(window.CLASSICS_MEDIA || null);
      };
      // The supplement is ~23 MB. On a slow device it must never hold a game
      // detail hostage, so the promise always settles.
      const timer = window.setTimeout(finish, 30000);
      script = document.createElement("script");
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
  async function ensureClassics() {
    const cs = state.classics;
    if (cs.ready) return;
    // 2.0: games come from live SteamGridDB search (/api/sgdb-search); no
    // LaunchBox GamesDB snapshot (55 MB) is downloaded or bundled anymore.
    cs.ready = true;
    cs.source = "sgdb";
    window.setTimeout(() => { if (state.view === "classics") renderView(); }, 0);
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
    if (cs.source === "sgdb" && (!cs.sort || cs.sort === "popularity")) {
      classicFilterCache = (cs.games || []).slice();
      return classicFilterCache;
    }
    classicFilterCache = Engine.LaunchBox.queryGames(cs.games, {
      q: cs.query,
      platforms: cs.platforms,
      genres: cs.genres,
      developers: cs.developers,
      publishers: cs.publishers,
      sources: cs.sources,
      sort: cs.sort,
      presorted: cs.presortedPopularity === true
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

  let hltbDataPromise = null;

  function loadHltbData() {
    if (HLTB) return Promise.resolve(HLTB);
    if (hltbDataPromise) return hltbDataPromise;
    hltbDataPromise = new Promise((resolve) => {
      const script = document.createElement("script");
      script.src = versionedAsset("./assets/hltb-data.js");
      script.async = true;
      script.onload = () => {
        HLTB = window.HLTB_DATA || null;
        try { script.remove(); } catch (_) {}
        resolve(HLTB);
      };
      script.onerror = () => {
        hltbDataPromise = null;
        resolve(null);
      };
      document.head.appendChild(script);
    });
    return hltbDataPromise;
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
    const cells = [
      cell(t("classics.mainStory"), entry.m, entry.mp),
      cell(t("classics.mainExtras"), entry.s, entry.sp),
      cell(t("classics.completionist"), entry.c, entry.cp)
    ].filter(Boolean).join("");
    if (!cells) return "";
    return `<section class="classic-section hltb-section">
      <div class="classic-section-head"><h3>${icon("i-clock")} ${esc(t("classics.hltb"))}</h3><span class="badge accent">${esc(t("classics.poweredByHltb"))}</span></div>
      <div class="hltb-grid">
        ${cells}
      </div>
    </section>`;
  }

  const CLASSIC_ART_MEMORY = new Map();  // game id -> an artwork URL that loaded
  const CLASSIC_ART_MISSING = new Set(); // artwork URLs that already failed here
  const CATALOG_ART_CACHE = new Map();   // art id -> { cover, covers, source } from provider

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
    if (!raw || /^(data|blob):/i.test(raw)) return raw;
    // Use the source CDN directly. A third-party image proxy (wsrv.nl) was
    // timing out in browsers and made the first image request look "missing";
    // direct URLs also keep the original dimensions (never resized/cropped).
    return raw;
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
    const providerArt = game && game.__source !== "providers" ? CATALOG_ART_CACHE.get(classicArtId(game)) : null;
    if (providerArt && providerArt.cover) add(providerArt.cover, true);
    const memUrl = game && game.__source === "providers" ? "" : CLASSIC_ART_MEMORY.get(classicArtId(game));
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

  function classicArtDataAttrs(game) {
    if (!game) return "";
    return ` data-art-title="${esc(game.title || "")}" data-art-platform="${esc(game.platform || "")}" data-art-platform-name="${esc(game.platformName || "")}" data-art-year="${esc(game.year || "")}"${Number(game.sgdbId) > 0 ? ` data-art-sgdb-id="${esc(game.sgdbId)}"` : ""}`;
  }

  function classicCoverMarkup(game) {
    const candidates = classicArtCandidates(game, { small: true }).slice(0, 6);
    const url = candidates[0] || "";
    const rest = candidates.slice(1);
    const platform = classicPlatformLabel(game);
    return `<div class="classic-cover${url ? " has-art" : ""}" data-art-id="${esc(classicArtId(game))}"${classicArtDataAttrs(game)}>
      ${classicPlatformBadgeMarkup(game)}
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
    const list = Engine.LaunchBox && Engine.LaunchBox.sourceNames
      ? Engine.LaunchBox.sourceNames(game)
      : ((game && game.downloads) || []).map((entry) => entry && entry.sourceName);
    for (const rawName of list) {
      const name = String(rawName || "").trim();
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

  /* Catalog artwork enhancement: start from the local LaunchBox image already
     in the card, then replace visible cards with the protected provider cover
     (SteamGridDB -> TheGamesDB). Only cards near the viewport are requested,
     with a small concurrency queue, so a 189k-game catalog never floods APIs.
     Image bytes are still never cached by the service worker. */
  const CATALOG_ART_QUEUE = [];
  const CATALOG_ART_PENDING = new Set();
  let CATALOG_ART_ACTIVE = 0;
  let catalogArtObserver = null;

  function catalogArtAttributes(node) {
    return {
      title: node.dataset.artTitle || "",
      platform: node.dataset.artPlatform || "",
      platformName: node.dataset.artPlatformName || "",
      year: Number(node.dataset.artYear) || 0,
      sgdbId: Number(node.dataset.artSgdbId) || 0
    };
  }

  function catalogArtCandidatesFor(entry, localSrc, width) {
    const out = [];
    const add = (url) => {
      const value = String(url || "");
      if (value && out.indexOf(value) === -1) out.push(value);
    };
    if (entry && entry.cover) {
      add(coverThumbUrl(entry.cover, width || 420) || entry.cover);
      add(entry.cover);
    }
    for (const url of (entry && entry.covers) || []) {
      if (!url) continue;
      add(coverThumbUrl(url, width || 420) || url);
      add(url);
    }
    if (localSrc) add(localSrc);
    return out;
  }

  function applyCatalogArt(node, entry) {
    if (!node || !entry || !entry.cover) return;
    const localImg = node.querySelector(".classic-cover-img");
    const localSrc = localImg ? (localImg.getAttribute("src") || "") : "";
    const candidates = catalogArtCandidatesFor(entry, localSrc, 420);
    if (!candidates.length) return;
    const first = candidates[0];
    const rest = candidates.slice(1);
    node.classList.add("has-art", "has-provider-art");
    node.classList.remove("has-pending-art");
    if (entry.source) node.dataset.artSource = entry.source;
    const backdrop = node.querySelector(".cover-bg");
    if (backdrop) backdrop.style.backgroundImage = "url('" + first.replace(/'/g, "%27") + "')";
    let img = localImg;
    if (!img) {
      img = document.createElement("img");
      img.className = "classic-cover-img";
      img.alt = "";
      img.loading = "lazy";
      img.decoding = "async";
      img.hidden = false;
      node.appendChild(img);
    }
    img.dataset.artNext = rest.join("\n");
    img.hidden = false;
    img.src = first;
    bindClassicImages(node);
  }

  function pumpCatalogArtQueue() {
    while (CATALOG_ART_ACTIVE < 5 && CATALOG_ART_QUEUE.length) {
      const node = CATALOG_ART_QUEUE.shift();
      const id = node && node.dataset ? node.dataset.artId : "";
      if (!id) continue;
      const cached = CATALOG_ART_CACHE.get(id);
      if (cached) {
        if (cached.cover) applyCatalogArt(node, cached);
        else node.classList.remove("has-pending-art");
        continue;
      }
      if (CATALOG_ART_PENDING.has(id)) continue;
      const provider = window.RomShelfGameProviders;
      if (!provider || typeof provider.fetchArt !== "function") continue;
      CATALOG_ART_PENDING.add(id);
      CATALOG_ART_ACTIVE += 1;
      provider.fetchArt(catalogArtAttributes(node)).then((result) => {
        const entry = result && result.cover
          ? { cover: freshImageUrl(result.cover), covers: (result.covers || []).map(freshImageUrl), source: result.source || "" }
          : { cover: "", covers: [], source: "" };
        CATALOG_ART_CACHE.set(id, entry);
        for (const el of document.querySelectorAll("[data-art-id]")) {
          if (el.dataset.artId !== id) continue;
          if (entry.cover) applyCatalogArt(el, entry);
          else el.classList.remove("has-pending-art", "has-art", "is-loading");
        }
      }).catch(() => {
        // A failed lookup falls back to the local LaunchBox cover instead of
        // leaving the card in a permanent loading state.
        CATALOG_ART_CACHE.set(id, { cover: "", covers: [], source: "" });
        for (const el of document.querySelectorAll("[data-art-id]")) {
          if (el.dataset.artId === id) el.classList.remove("has-pending-art", "has-art", "is-loading");
        }
      }).finally(() => {
        CATALOG_ART_PENDING.delete(id);
        CATALOG_ART_ACTIVE = Math.max(0, CATALOG_ART_ACTIVE - 1);
        pumpCatalogArtQueue();
      });
    }
  }

  function scheduleCatalogArtEnhancement(scope) {
    const root = scope || document;
    const provider = window.RomShelfGameProviders;
    if (!provider || typeof provider.fetchArt !== "function" || typeof IntersectionObserver !== "function") return;
    if (catalogArtObserver) catalogArtObserver.disconnect();
    const nodes = [...root.querySelectorAll(".classic-cover[data-art-title], .classic-list-thumb[data-art-title], .classic-poster-cover[data-art-title]")];
    if (!nodes.length) return;
    catalogArtObserver = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        const node = entry.target;
        if (catalogArtObserver) catalogArtObserver.unobserve(node);
        const id = node.dataset.artId || "";
        const cached = CATALOG_ART_CACHE.get(id);
        if (cached) {
          if (cached.cover) applyCatalogArt(node, cached);
          else node.classList.remove("has-pending-art");
          continue;
        }
        if (!CATALOG_ART_PENDING.has(id)) CATALOG_ART_QUEUE.push(node);
      }
      pumpCatalogArtQueue();
    }, { root: null, rootMargin: "700px 0px", threshold: 0.01 });
    for (const node of nodes) {
      const id = node.dataset.artId || "";
      const cached = CATALOG_ART_CACHE.get(id);
      if (cached) {
        if (cached.cover) applyCatalogArt(node, cached);
        else node.classList.remove("has-pending-art");
        continue;
      }
      // Until the provider answers, do not show the old LaunchBox cover as if
      // it were the requested provider artwork. Initials + platform remain
      // visible as the intentional loading state; local art returns only when
      // the provider finds nothing or is unreachable.
      node.classList.add("has-pending-art");
      catalogArtObserver.observe(node);
    }
  }

  const overviewTranslationCache = new Map();

  function autoTranslateOverview(root, overview, currentLang) {
    const translatedEl = root.querySelector("#classicOverviewTranslated");
    const originalEl = root.querySelector("#classicOverviewText");
    if (!translatedEl || !originalEl || !overview) return;
    const targetLang = String(currentLang || "en").split("-")[0].toLowerCase();
    const sourceLang = guessOverviewLanguage(overview);
    if (targetLang === sourceLang) return;
    const key = targetLang + "|" + overview.slice(0, 2000);
    const apply = (text) => {
      if (!translatedEl.isConnected) return;
      translatedEl.textContent = text;
      translatedEl.lang = targetLang;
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

  function retranslateOpenClassicStory() {
    const root = document.querySelector("#modalRoot .classic-detail");
    const detail = state.classics && state.classics.detail;
    if (!root || !detail || !detail.game) return;
    const info = classicStoryInfoForGame(detail.game);
    const old = root.querySelector(".acd-story-box");
    if (!info.markup || !old) return;
    old.outerHTML = info.markup;
    if (info.needsAutoTranslation) autoTranslateOverview(root, info.overview, info.currentLang);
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
    return value === "list" || value === "cards" || value === "shelf" ? value : "grid";
  }

  function classicThumbUrl(game) {
    const LB = Engine.LaunchBox;
    if (!LB) return "";
    return LB.displayCover ? LB.displayCover(game) : LB.coverUrl(game);
  }

  function classicThumbMarkup(game, className, url, withBadge) {
    const candidates = url !== undefined
      ? (url ? [url] : [])
      : classicArtCandidates(game, { small: true, legacy: true }).slice(0, 6);
    const art = candidates[0] || "";
    const rest = candidates.slice(1);
    return `<span class="${className}${art ? " has-art" : ""}" data-art-id="${esc(classicArtId(game))}"${classicArtDataAttrs(game)}>
      ${withBadge ? classicPlatformBadgeMarkup(game) : ""}
      <span class="cover-bg"${art ? ` style="background-image:url('${esc(art)}')"` : ""}></span>
      <span class="cover-fallback">${esc(initials(game && game.title))}</span>
      ${art ? `<img class="classic-cover-img" src="${esc(art)}" alt="" loading="lazy" decoding="async"${rest.length ? ` data-art-next="${esc(rest.join("\n"))}"` : ""}>` : ""}
    </span>`;
  }

  function classicPlatformIcon(game) {
    const resolved = classicSystemId(game);
    const source = (game && (game.platformName || game.platform)) || "";
    const id = resolved || (Engine.LaunchBox && Engine.LaunchBox.normalizePlatform
      ? Engine.LaunchBox.normalizePlatform(source) || String((game && game.platform) || "").toLowerCase()
      : String((game && game.platform) || "").toLowerCase());
    const color = (window.Systems && window.Systems.color && window.Systems.color(id)) || "var(--muted-2)";
    const mark = (resolved && platformIconMarkup(resolved, "platform-badge-icon", "")) || icon(systemIcon(id));
    return `<span class="platform-logo" style="--sys-color:${esc(color)}">${mark}</span>`;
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
    const LB = Engine.LaunchBox;
    const year = LB && LB.getReleaseYear ? LB.getReleaseYear(game) : (Number(game.year) || 0);
    const metaLine = [year ? String(year) : "", genres].filter(Boolean).join(" · ");
    return `<button class="classic-list-row" type="button" data-action="classic-open" data-id="${esc(game.id)}" data-platform="${esc(game.platform || "")}">
      ${classicThumbMarkup(game, "classic-list-thumb", undefined, true)}
      <span class="classic-list-main">
        <span class="classic-list-title">${esc(game.title)}</span>
        ${metaLine ? `<span class="classic-list-genres">${esc(metaLine)}</span>` : ""}
        ${sources ? `<span class="classic-list-sources">${esc(sources)}</span>` : ""}
      </span>
      <span class="classic-list-side">
        ${platform ? `<span class="classic-list-platform">${classicPlatformIcon(game)}<span>${esc(platform)}</span></span>` : ""}
        ${rating ? `<span class="classic-list-rating">★ ${esc(rating.toFixed(1))}</span>` : ""}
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
      ${classicThumbMarkup(game, "classic-poster-cover", undefined, true)}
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
    // The default grid is a uniform matrix of equal cards (rows and columns).
    // The optional shelf view keeps the horizontal scrolling rows.
    const shelfRows = [];
    for (let index = 0; index < page.items.length; index += 10) {
      shelfRows.push(page.items.slice(index, index + 10));
    }
    const body = layout === "list"
      ? `<div class="classic-list">${page.items.map(classicListRow).join("")}</div>`
      : layout === "cards"
        ? `<div class="classic-poster-grid">${page.items.map(classicPosterCard).join("")}</div>`
        : layout === "shelf"
          ? `<div class="classic-shelf">${shelfRows.map((row) => `<div class="classic-shelf-row">${row.map(classicCard).join("")}</div>`).join("")}</div>`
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
    scheduleCatalogArtEnhancement(results);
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
    const nameOf = (game) => (Engine.LaunchBox && Engine.LaunchBox.sourceNames
      ? Engine.LaunchBox.sourceNames(game)
      : ((game && game.downloads) || []).map((entry) => entry && entry.sourceName));
    for (const game of games || []) {
      const seen = new Set();
      for (const rawName of nameOf(game)) {
        const name = String(rawName || "").trim();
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
      ${button("shelf", "i-layers", "classics.viewShelf")}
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

  const CLASSIC_RECENT_KEY = "rom-shelf-classic-recent";

  function loadRecentClassicSearches() {
    try {
      const raw = JSON.parse(localStorage.getItem(CLASSIC_RECENT_KEY) || "[]");
      state.classics.recentSearches = Array.isArray(raw)
        ? raw.map((value) => String(value || "").trim()).filter(Boolean).slice(0, 8)
        : [];
    } catch (_) {
      state.classics.recentSearches = [];
    }
  }

  function rememberClassicSearch(value) {
    const query = String(value || "").trim();
    if (!query) return;
    const list = (state.classics.recentSearches || [])
      .filter((entry) => entry.toLocaleLowerCase() !== query.toLocaleLowerCase());
    list.unshift(query);
    state.classics.recentSearches = list.slice(0, 8);
    try { localStorage.setItem(CLASSIC_RECENT_KEY, JSON.stringify(state.classics.recentSearches)); } catch (_) { /* private mode */ }
  }

  // Titles from the user's own library that match the current Classics query —
  // the page doubles as a unified search over local ROMs + the catalog.
  function localLibraryMatches(query) {
    const items = Array.isArray(state.items) ? state.items : [];
    if (!items.length || !query || !Engine.LaunchBox || !Engine.LaunchBox.normalizeTitle) return [];
    const wanted = Engine.LaunchBox.normalizeTitle(query);
    const tokens = wanted.split(" ").filter(Boolean);
    if (!tokens.length) return [];
    const matches = [];
    for (const item of items) {
      const haystack = Engine.LaunchBox.normalizeTitle(item.title || item.filename || "");
      if (!haystack) continue;
      if (tokens.every((token) => haystack.includes(token))) {
        matches.push(item);
        if (matches.length >= 8) break;
      }
    }
    return matches;
  }

  const CLASSIC_SUGGESTIONS = [
    "Super Mario World", "The Legend of Zelda: Ocarina of Time", "Sonic the Hedgehog",
    "Final Fantasy VII", "Chrono Trigger", "Super Metroid",
    "Castlevania: Symphony of the Night", "Minecraft", "Grand Theft Auto V",
    "Elden Ring", "Hades", "Hollow Knight"
  ];

  const BROWSE_GAMES = [
    ["Super Mario World", "snes", 1990, ["Platform"]], ["Super Mario 64", "n64", 1996, ["Platform"]],
    ["The Legend of Zelda: Ocarina of Time", "n64", 1998, ["Action", "Adventure"]],
    ["The Legend of Zelda: A Link to the Past", "snes", 1991, ["Action", "Adventure"]],
    ["Super Metroid", "snes", 1994, ["Action", "Platform"]], ["Chrono Trigger", "snes", 1995, ["Role-Playing"]],
    ["Final Fantasy VII", "ps1", 1997, ["Role-Playing"]], ["Sonic the Hedgehog", "sega", 1991, ["Platform"]],
    ["Sonic the Hedgehog 2", "sega", 1992, ["Platform"]], ["Castlevania: Symphony of the Night", "ps1", 1997, ["Action", "Platform"]],
    ["Super Mario Bros. 3", "nes", 1988, ["Platform"]], ["The Legend of Zelda", "nes", 1986, ["Action", "Adventure"]],
    ["Mega Man 2", "nes", 1988, ["Action", "Platform"]], ["Metroid", "nes", 1986, ["Action", "Platform"]],
    ["Donkey Kong Country", "snes", 1994, ["Platform"]], ["Super Mario Kart", "snes", 1992, ["Racing"]],
    ["Street Fighter II", "snes", 1991, ["Fighting"]], ["Mortal Kombat", "snes", 1992, ["Fighting"]],
    ["Crash Bandicoot", "ps1", 1996, ["Platform"]], ["Metal Gear Solid", "ps1", 1998, ["Action", "Adventure"]],
    ["Resident Evil 2", "ps1", 1998, ["Action", "Adventure"]], ["Final Fantasy X", "ps2", 2001, ["Role-Playing"]],
    ["Grand Theft Auto: San Andreas", "ps2", 2004, ["Action", "Adventure"]], ["God of War", "ps2", 2005, ["Action"]],
    ["Shadow of the Colossus", "ps2", 2005, ["Action", "Adventure"]], ["Halo: Combat Evolved", "xbox", 2001, ["Action", "Shooter"]],
    ["Halo 2", "xbox", 2004, ["Action", "Shooter"]], ["Super Mario Galaxy", "wii", 2007, ["Platform"]],
    ["Mario Kart Wii", "wii", 2008, ["Racing"]], ["Pokemon Red", "gb", 1996, ["Role-Playing"]],
    ["Pokemon Emerald", "gba", 2004, ["Role-Playing"]], ["The Legend of Zelda: The Minish Cap", "gba", 2004, ["Action", "Adventure"]],
    ["Sonic Adventure", "dreamcast", 1998, ["Platform"]], ["Shenmue", "dreamcast", 1999, ["Action", "Adventure"]],
    ["Minecraft", "pc", 2011, ["Sandbox"]], ["Grand Theft Auto V", "pc", 2013, ["Action", "Adventure"]],
    ["The Witcher 3: Wild Hunt", "pc", 2015, ["Role-Playing"]], ["Hollow Knight", "pc", 2017, ["Platform"]],
    ["Hades", "pc", 2020, ["Action", "Role-Playing"]], ["Elden Ring", "pc", 2022, ["Action", "Role-Playing"]]
  ];

  function browseCatalogGames() {
    const LB = Engine.LaunchBox;
    return BROWSE_GAMES.map(([title, platform, year, genres]) => ({
      id: "browse:" + (LB && LB.normalizeTitle ? LB.normalizeTitle(title).replace(/\s+/g, "-") : title),
      title,
      name: title,
      platform,
      platformName: LB && LB.normalizePlatform ? LB.normalizePlatform(platform) : platform,
      year,
      genres,
      rating: 0,
      votes: 0,
      sources: [],
      _sgdb: true,
      _detailLoaded: true
    }));
  }

  function buildFilterOptions(games) {
    const LB = Engine.LaunchBox;
    if (!LB || !games || !games.length) return null;
    const platforms = LB.platformOptions(games).filter((entry) => entry.id);
    const genres = LB.optionSet(games, "genres");
    const developers = LB.optionSet(games, "developer").slice(0, 250);
    const publishers = LB.optionSet(games, "publisher").slice(0, 250);
    const options = { platforms, genres, developers, publishers, sources: [] };
    if (!platforms.length && !genres.length && !developers.length && !publishers.length) return null;
    return options;
  }

  function sgdbSearchGameToClassic(raw) {
    const name = String((raw && raw.name) || "").trim();
    const LB = Engine.LaunchBox;
    const isTgdb = raw && raw.source === "thegamesdb";
    const platformName = String((raw && raw.platformName) || "").trim();
    const platformCode = platformName && LB && LB.normalizePlatform ? LB.normalizePlatform(platformName) : "";
    return {
      id: isTgdb ? String(raw.id || ("tgdb:" + name)) : "sgdb:" + String(raw && raw.id),
      sgdbId: isTgdb ? 0 : (Number(raw && raw.id) || 0),
      tgdbId: isTgdb ? String(raw.id || "").replace(/^tgdb:/, "") : "",
      title: name,
      name,
      platform: platformCode || "",
      platformName: platformName || "",
      year: Number(raw && raw.year) || 0,
      genres: Array.isArray(raw && raw.genres) ? raw.genres : [],
      developer: Array.isArray(raw && raw.developers) ? raw.developers.join(", ") : "",
      publisher: Array.isArray(raw && raw.publishers) ? raw.publishers.join(", ") : "",
      overview: String((raw && raw.overview) || ""),
      rating: Number(raw && raw.rating) || 0,
      votes: 0,
      sources: [],
      _sgdb: true,
      _detailLoaded: true
    };
  }

  let classicsSearchToken = 0;
  const classicsSearchCache = new Map();

  function sgdbEndpointCandidates() {
    const provider = window.RomShelfGameProviders;
    return provider && typeof provider.endpointCandidates === "function"
      ? provider.endpointCandidates("sgdb-search")
      : ["/api/sgdb-search", "https://rom-shelf.vercel.app/api/sgdb-search"];
  }

  async function fetchSearchPage(query, page) {
    const candidates = sgdbEndpointCandidates();
    let lastError = null;
    for (const base of candidates) {
      try {
        const response = await fetch(base + (base.includes("?") ? "&" : "?") + "q=" + encodeURIComponent(query) + "&page=" + page, {
          headers: { Accept: "application/json" },
          cache: "no-store"
        });
        const payload = await response.json().catch(() => null);
        if (response.ok && payload && payload.ok) return payload;
        lastError = new Error((payload && payload.error) || ("HTTP " + response.status));
      } catch (error) { lastError = error; }
    }
    throw lastError || new Error("failed");
  }

  async function searchClassics(rawQuery) {
    const cs = state.classics;
    const query = String(rawQuery || "").trim().slice(0, 120);
    cs.query = query;
    if (cs.draft) cs.draft.query = query;
    cs.page = 1;
    cs.nextPage = 2;
    cs.hasMore = false;
    cs.allLoaded = false;
    cs.loadingMore = false;
    rememberClassicSearch(query);
    if (!query) {
      cs.games = browseCatalogGames();
      cs.filterOptions = buildFilterOptions(cs.games);
      cs.loading = false;
      cs.searchError = "";
      cs.searched = false;
      if (state.view === "classics") renderView();
      return;
    }
    const token = ++classicsSearchToken;
    cs.searched = true;
    const cached = classicsSearchCache.get(query.toLocaleLowerCase());
    if (cached) {
      cs.games = cached.games.slice();
      cs.hasMore = cached.hasMore;
      cs.filterOptions = buildFilterOptions(cs.games);
      cs.loading = false;
      cs.searchError = "";
      if (state.view === "classics") renderView();
      return;
    }
    cs.games = [];
    cs.filterOptions = null;
    cs.loading = true;
    cs.searchError = "";
    if (state.view === "classics") renderView();
    try {
      const data = await fetchSearchPage(query, 1);
      if (token !== classicsSearchToken) return;
      const games = (data.games || []).map(sgdbSearchGameToClassic).filter((game) => game.title);
      classicsSearchCache.set(query.toLocaleLowerCase(), { games: games.slice(), hasMore: Boolean(data.hasMore) });
      cs.games = games;
      cs.hasMore = Boolean(data.hasMore);
      cs.filterOptions = buildFilterOptions(games);
    } catch (_) {
      if (token !== classicsSearchToken) return;
      cs.games = [];
      cs.searchError = "failed";
    }
    cs.loading = false;
    if (state.view === "classics") renderView();
  }

  async function loadMoreClassics() {
    const cs = state.classics;
    if (!cs.query || cs.loadingMore || cs.allLoaded || !cs.hasMore) return;
    cs.loadingMore = true;
    const button = document.querySelector('[data-action="classic-load-more"]');
    if (button) { button.disabled = true; button.textContent = t("common.loading"); }
    try {
      const data = await fetchSearchPage(cs.query, cs.nextPage || 2);
      const incoming = (data.games || []).map(sgdbSearchGameToClassic).filter((game) => game.title);
      const seen = new Set((cs.games || []).map((game) => String(game.id)));
      const fresh = incoming.filter((game) => !seen.has(String(game.id)));
      cs.games = (cs.games || []).concat(fresh);
      cs.nextPage = (cs.nextPage || 2) + 1;
      cs.hasMore = Boolean(data.hasMore) && fresh.length > 0;
      if (!cs.hasMore) cs.allLoaded = true;
      cs.filterOptions = buildFilterOptions(cs.games);
      const cachedKey = cs.query.toLocaleLowerCase();
      classicsSearchCache.set(cachedKey, { games: cs.games.slice(), hasMore: cs.hasMore });
    } catch (_) {
      cs.hasMore = false;
    }
    cs.loadingMore = false;
    if (state.view === "classics") renderView();
  }

  function classicsSuggestionsMarkup() {
    return `<div class="panel classics-suggest">
      <div class="panel-title">${icon("i-sparkles")} ${esc(t("classics.suggestions"))}</div>
      <div class="classics-suggest-list">${CLASSIC_SUGGESTIONS.map((name) => `<button class="btn btn-sm btn-soft" type="button" data-action="classic-recent-search" data-query="${esc(name)}">${esc(name)}</button>`).join("")}</div>
      <p class="muted classics-sgdb-note">${esc(t("classics.sgdbNote"))}</p>
    </div>`;
  }

  function renderClassics() {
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
      ${(cs.recentSearches && cs.recentSearches.length) ? `<div class="classics-recent" role="group" aria-label="${esc(t("classics.recentSearches"))}">
        <span class="classics-recent-label">${icon("i-clock")} ${esc(t("classics.recentSearches"))}</span>
        ${cs.recentSearches.map((term) => `<button class="btn btn-sm btn-soft classic-recent-chip" type="button" data-action="classic-recent-search" data-query="${esc(term)}">${esc(term)}</button>`).join("")}
        <button class="text-btn classic-recent-clear" type="button" data-action="classic-recent-clear">${esc(t("classics.clearRecent"))}</button>
      </div>` : ""}
    </section>
    ${ART && ART.shelfDivider ? `<div class="classics-divider">${ART.shelfDivider()}</div>` : ""}`;
    if (!cs.ready) {
      return head + classicsLoadingMarkup();
    }
    const localMatches = cs.query ? localLibraryMatches(cs.query) : [];
    const localHtml = localMatches.length ? `<div class="panel classics-local-matches">
      <div class="panel-title">${icon("i-library")} ${esc(t("classics.inYourLibrary", { count: fmtNum(localMatches.length) }))}</div>
      <div class="classics-local-list">${localMatches.map((item) => `<button class="btn btn-sm btn-soft" type="button" data-action="open-item" data-id="${esc(item.id)}">${esc(item.title || item.filename || "")}${item.system ? ` <small dir="ltr">${esc(item.system)}</small>` : ""}</button>`).join("")}</div>
    </div>` : "";
    if (cs.loading) return head + localHtml + classicsLoadingMarkup();
    if (cs.searchError) {
      return head + localHtml + `<div class="empty-state">
        ${ART && ART.emptySearch ? ART.emptySearch() : ""}
        <h3>${esc(t("classics.searchError"))}</h3>
        <p>${esc(t("classics.searchErrorHint"))}</p>
      </div>`;
    }
    // No query: show the built-in browse catalog immediately (no search needed).
    if (!cs.games.length) {
      if (!cs.query) cs.games = browseCatalogGames();
      if (!cs.filterOptions) cs.filterOptions = buildFilterOptions(cs.games);
    }
    if (!cs.games.length) {
      return head + `<div class="empty-state">
        ${ART && ART.emptySearch ? ART.emptySearch() : ""}
        <h3>${esc(t("classics.emptyTitle"))}</h3>
        <p>${esc(t("classics.emptyHint"))}</p>
      </div>`;
    }
    const opts = cs.filterOptions || {};
    const filterBar = `<div class="classics-filterbar panel">
      ${(opts.platforms && opts.platforms.length) ? classicSelectMarkup("platforms", "classics.platform", opts.platforms, cs) : ""}
      ${(opts.genres && opts.genres.length) ? classicSelectMarkup("genres", "classics.genres", opts.genres, cs) : ""}
      ${(opts.developers && opts.developers.length) ? classicSelectMarkup("developers", "classics.developers", opts.developers, cs) : ""}
      ${(opts.publishers && opts.publishers.length) ? classicSelectMarkup("publishers", "classics.publishers", opts.publishers, cs) : ""}
      <label class="cf-select">
        <span>${esc(t("classics.sortBy"))}</span>
        <select class="select" data-classic-sort>
          ${CLASSIC_SORTS.map((option) => `<option value="${esc(option.value)}"${option.value === cs.sort ? " selected" : ""}>${esc(t(option.label))}</option>`).join("")}
        </select>
      </label>
      <button class="text-btn cf-clear" type="button" data-action="classic-clear-filters">${esc(t("common.clearAll"))}</button>
    </div>`;
    const filtered = classicFiltered();
    const total = filtered.length;
    const resultsHtml = classicsResultsMarkup(filtered);
    const moreHtml = (cs.hasMore && cs.query) ? `<div class="classics-load-more"><button class="btn btn-tonal" type="button" data-action="classic-load-more">${icon("i-arrow-down")} ${esc(t("common.loadMore") || "تحميل المزيد")}</button></div>` : "";
    return `${head}
      ${localHtml}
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
          ${moreHtml}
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
      search.addEventListener("keydown", (event) => {
        if (event.key !== "Enter") return;
        event.preventDefault();
        const button = document.querySelector('[data-action="classic-search"]');
        if (button) button.click();
      });
    }
    bindClassicImages(root);
  }

  function classicDownloadsFor(game, region) {
    const manager = state.downloadCatalog;
    const indexed = manager ? manager.getIndex() : [];
    const bundled = Array.isArray(game && game.downloads) ? game.downloads : [];
    const items = indexed.concat(bundled);
    const groups = Engine.LaunchBox.groupDiscs(Engine.LaunchBox.downloadsForGame(game, items, { region }));
    // Rutracker Consoles keeps release tags inside brackets, which the exact
    // LaunchBox matcher rejects. Retry only those rows with the token matcher
    // so they appear as per-game download cards beside the other catalogs.
    const matcher = Engine.Matcher;
    if (matcher && game && (game.baseTitle || game.title)) {
      const seen = new Set(groups.reduce((ids, group) => ids.concat((group.items || []).map((item) => item.id)), []));
      const extra = matcher.findMatches({
        officialTitle: game.baseTitle || game.title,
        alternativeNames: (game.alternates || game.alternativeNames || []).map((alt) => typeof alt === "string" ? alt : alt.name),
        platform: game.system || game.platform || game.platformName || "",
        items: indexed.filter((item) => item.sourceId === "builtin:" + RUTRACKER_SOURCE_URL && !seen.has(item.id))
      }).filter((item) => {
        if (item.itemKind === "dlc" || item.itemKind === "update") return false;
        if (seen.has(item.id)) return false;
        seen.add(item.id);
        return true;
      });
      if (extra.length) groups.push({ label: "", disc: 0, items: extra });
    }
    return groups;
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

  function gameWebSourcesMarkup(game, options) {
    const opts = options || {};
    const title = gameSearchTitle(game);
    const platform = String(opts.platform ?? ((game && (game.platformName || game.platform)) || ""));
    const titleKey = opts.titleKey || "classics.gameSources";
    const hintKey = opts.hintKey || "classics.gameSourcesHint";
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
      <h4>${icon("i-globe")} ${esc(t(titleKey))}</h4>
      <p class="pane-note">${esc(t(hintKey))}</p>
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
      + mothdex;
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

  function classicRatingInfoForGame(game) {
    const LB = Engine.LaunchBox;
    const rating = Number(game && game.rating) || 0;
    const apiRating = LB && LB.getRating ? LB.getRating(game) : rating;
    const ratingOutOf10 = apiRating ? (apiRating <= 5 ? apiRating * 2 : apiRating) : 0;
    return { rating, apiRating, ratingOutOf10 };
  }

  function classicReleaseInfoForGame(game) {
    const LB = Engine.LaunchBox;
    const releaseYear = LB && LB.getReleaseYear ? LB.getReleaseYear(game) : (Number(game && game.year) || 0);
    const releaseRaw = String((game && (game.releaseDate || game.release_date)) || "").trim();
    const locale = (state.settings && state.settings.locale) || "en";
    let dateLabel = "";
    const iso = releaseRaw.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
    if (iso) {
      const date = new Date(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3]));
      if (!Number.isNaN(date.getTime())) {
        try {
          dateLabel = new Intl.DateTimeFormat(locale, { year: "numeric", month: "numeric", day: "numeric" }).format(date);
        } catch (_) { /* keep fallback below */ }
      }
    }
    if (!dateLabel) {
      dateLabel = /\d{4}/.test(releaseRaw) && /[A-Za-z]/.test(releaseRaw)
        ? releaseRaw
        : (releaseYear ? String(releaseYear) : "—");
    }
    let releaseLabel = dateLabel;
    const years = releaseYear ? new Date().getFullYear() - releaseYear : 0;
    if (years > 0 && dateLabel !== "—") {
      try {
        const relative = new Intl.RelativeTimeFormat(locale, { numeric: "auto" }).format(-years, "year");
        releaseLabel = dateLabel + " • " + relative;
      } catch (_) { /* no relative time support */ }
    }
    return { releaseYear, releaseRaw, releaseLabel };
  }

  function classicSourceLabelForGame(game) {
    return game && game.__source === "providers" ? t("classics.sourceProviders")
      : game && game.__source === "igdb" ? t("classics.sourceIgdb")
        : game && game.__source === "auto" ? t("classics.sourceAuto") : t("classics.sourceLaunchbox");
  }

  function classicMetaMarkupForGame(game) {
    const LB = Engine.LaunchBox;
    const ratingInfo = classicRatingInfoForGame(game);
    const votes = Number(game && game.votes) || 0;
    const totalVotes = LB && LB.getTotalVotes ? LB.getTotalVotes(game) : votes;
    const esrb = LB && LB.getESRB ? LB.getESRB(game) : null;
    const pegi = LB && LB.getPEGI ? LB.getPEGI(game) : null;
    const ageRating = esrb || pegi;
    const ageRatingLabel = esrb ? "ESRB" : pegi ? "PEGI" : "";
    const sourceLabel = classicSourceLabelForGame(game);
    return [
      `<span class="badge accent" title="${esc(t("classics.sourceHint"))}">${icon("i-sparkles")} ${esc(sourceLabel)}</span>`,
      ageRating ? `<span class="badge accent">${icon("i-shield")} ${esc(ageRatingLabel)} ${esc(ageRating)}</span>` : "",
      totalVotes ? `<span class="badge">${icon("i-users")} ${esc(t("classics.votes", { count: fmtNum(totalVotes) }))}</span>` : ""
    ].filter(Boolean).join("");
  }

  function classicSummaryMarkupForGame(game) {
    const LB = Engine.LaunchBox;
    const genres = LB && LB.getGenres ? LB.getGenres(game) : (Array.isArray(game && game.genres) ? game.genres : []);
    const releaseInfo = classicReleaseInfoForGame(game);
    const platformName = LB && LB.getPlatformName ? LB.getPlatformName(game) : ((game && game.platformName) || "");
    const summaryLead = [
      (Array.isArray(genres) ? genres.slice(0, 2) : []).join(" / "),
      releaseInfo.releaseYear ? String(releaseInfo.releaseYear) : ""
    ].filter(Boolean).join(" • ");
    return [
      summaryLead ? `<span>${esc(summaryLead)}</span>` : "",
      platformName ? `<span class="acd-summary-platform">${icon(classicDeviceIcon(game))} ${esc(platformName)}</span>` : ""
    ].filter(Boolean).join(`<span class="acd-summary-sep">/</span>`);
  }

  function classicExternalModeFlags(game) {
    const parts = [];
    for (const key of ["gameModes", "game_modes", "modes"]) {
      const value = game && game[key];
      if (Array.isArray(value)) {
        value.forEach((entry) => {
          if (typeof entry === "string") parts.push(entry);
          else if (entry && typeof entry === "object") parts.push(entry.name || entry.title || entry.label || "");
        });
      } else if (typeof value === "string") {
        parts.push(value);
      }
    }
    const text = parts.filter(Boolean).join(", ").toLocaleLowerCase("en-US");
    return {
      single: /single|solo|one[- ]player|فرد/.test(text),
      multi: /multi|two[- ]player|2[- ]player|hotseat|co-?op|cooperat|متعدد|تعاون/.test(text),
      coop: /co-?op|cooperat|تعاون/.test(text),
      mmo: /mmo|massively|ضخم/.test(text)
    };
  }

  function classicCoopFlag(game, flags) {
    if (flags && flags.coop) return true;
    const source = game.cooperative !== undefined ? game.cooperative
      : game.cooperativePlay !== undefined ? game.cooperativePlay
        : game.coopPlay !== undefined ? game.coopPlay : game.coop;
    if (source === true || /^(yes|true|1)$/i.test(String(source ?? ""))) return true;
    if (source === false || /^(no|false|0)$/i.test(String(source ?? ""))) return false;
    const hint = [metaListText(game.gameModes || game.game_modes || game.modes),
      metaListText(game.features || game.tags)].filter(Boolean).join(", ");
    return /\b(co-?op|cooperat)/i.test(hint);
  }

  function classicMaxPlayersForGame(game, flags) {
    const LB = Engine.LaunchBox;
    const raw = (LB && LB.getMaxPlayers ? LB.getMaxPlayers(game) : null) ?? game.maxPlayers ?? game.players;
    const players = Number(raw);
    if (Number.isFinite(players) && players > 1) return players;
    if (classicCoopFlag(game, flags) || (flags && flags.multi)) return 2;
    return Number.isFinite(players) && players > 0 ? players : 1;
  }

  function classicGameModesTextForGame(game, maxPlayers, flags) {
    const parts = [];
    const add = (value) => { if (value && !parts.includes(value)) parts.push(value); };
    const hasMulti = maxPlayers > 1 || Boolean(flags && flags.multi);
    if (hasMulti) {
      add("Single-player");
      add("Multiplayer");
    } else {
      add("Single-player");
    }
    if (classicCoopFlag(game, flags)) add("Co-op");
    if (flags && flags.mmo) add("MMO");
    return parts.join(", ");
  }

  function classicPerspectiveTextForGame(game) {
    const external = metaListText(game.perspectives || game.playerPerspectives || game.player_perspectives);
    if (external) return external;
    const genres = metaListText(game.genres);
    const overview = String(game.overview || "").toLocaleLowerCase("en-US");
    const title = String(game.title || "").toLocaleLowerCase("en-US");
    const haystack = [genres, overview, title].join(" ");
    const g = genres.toLocaleLowerCase("en-US");
    const platform = String(game.platform || "").toLocaleLowerCase("en-US");
    const year = Number(game.year) || 0;
    const threeDPlatforms = new Set([
      "ps1", "ps2", "ps3", "ps4", "ps5", "psp", "vita", "n64", "gc", "wii", "wiiu",
      "switch", "switch2", "xbox", "xbox360", "xboxone", "xboxseries", "dreamcast",
      "saturn", "3ds", "pc", "windows", "dos", "macintosh", "ios", "android", "amiga",
      "amiga1200", "amiga600", "amigacd32", "x68000", "pc98", "fmtowns", "arcade"
    ]);
    const threeD = threeDPlatforms.has(platform) && year >= 1995;
    if (/first[- ]person/.test(haystack)) return "First-person";
    if (/third[- ]person/.test(haystack)) return "Third-person";
    if (/isometric/.test(haystack)) return "Isometric";
    if (/top[- ]down|overhead/.test(haystack)) return "Top-down";
    if (/side[- ](?:view|scrolling)|2d|two[- ]dimensional/.test(haystack)) return "Side view";
    if (/fighting|beat '?em up/.test(g)) return "Side view";
    if (/platform/.test(g)) return threeD ? "Third-person" : "Side view";
    if (/racing|sports/.test(g)) return "Third-person";
    if (/pinball/.test(g)) return "Top-down";
    if (/shooter/.test(g)) {
      if (threeD && year >= 1998) return "First-person";
      if (/shoot '?em up|scrolling/.test(haystack)) return "Side view";
      return threeD ? "Third-person" : "Top-down";
    }
    if (/strategy|board game|card|puzzle|quiz/.test(g)) return "Top-down";
    if (/role-playing|adventure|action/.test(g)) return threeD ? "Third-person" : "Top-down";
    if (/visual novel|education|music|casino/.test(g)) return "Text";
    return threeD ? "Third-person" : "Side view";
  }

  function classicSpecsMarkupForGame(game) {
    const LB = Engine.LaunchBox;
    const genres = LB && LB.getGenres ? LB.getGenres(game) : (Array.isArray(game && game.genres) ? game.genres : []);
    const releaseInfo = classicReleaseInfoForGame(game);
    const modeFlags = classicExternalModeFlags(game);
    const maxPlayers = classicMaxPlayersForGame(game, modeFlags);
    const cooperative = classicCoopFlag(game, modeFlags);
    const gameModesText = classicGameModesTextForGame(game, maxPlayers, modeFlags);
    const perspectivesText = classicPerspectiveTextForGame(game);
    const publishersText = metaListText(game.publishers || game.publisher);
    const developersText = metaListText(game.developers || game.developer);
    const genreText = (Array.isArray(genres) ? genres : String(genres || "").split(/\s*,\s*/)).filter(Boolean).join(", ");
    const cooperativeText = cooperative ? t("common.yes") : t("common.no");
    // Online catalogue games often lack metadata (hacks, fangames). Only show
    // real values — never guessed mode/perspective/player rows or bare "?".
    const sparse = Boolean(game && (game._sgdb || game.__source === "providers") && !game.gamesDbId);
    const rowsAll = [
      ["i-clock", t("classics.released"), releaseInfo.releaseYear ? releaseInfo.releaseLabel : ""],
      ["i-layers", t("classics.genres"), genreText],
      ["i-play", t("classics.gameModes"), sparse ? "" : gameModesText],
      ["i-handheld", t("classics.perspectives"), sparse ? "" : perspectivesText],
      ["i-users", t("classics.developers"), developersText],
      ["i-tag", t("classics.publisher"), publishersText],
      ["i-users", t("classics.maxPlayers"), maxPlayers != null && maxPlayers > 0 ? String(maxPlayers) : ""],
      ["i-users", t("classics.cooperative"), (sparse && !game.maxPlayers && !game.cooperative) ? "" : cooperativeText]
    ];
    const specRows = sparse ? rowsAll.filter(([, , value]) => value && value !== "—") : rowsAll;
    if (!specRows.length) return "";
    return `<section class="acd-specs-card" aria-label="${esc(t("system.specifications"))}">
      <dl class="acd-specs">
        ${specRows.map(([iconName, label, value]) => `<div class="acd-spec-row">
          <dt>${icon(iconName)}<span>${esc(label)}</span></dt>
          <dd>${esc(value || "—")}</dd>
        </div>`).join("")}
      </dl>
    </section>`;
  }

  function classicOverviewForGame(game) {
    const LB = Engine.LaunchBox;
    return LB && LB.getOverview ? LB.getOverview(game) : ((game && game.overview) || "");
  }

  function guessOverviewLanguage(text) {
    const value = String(text || "");
    if (/[\u0600-\u06FF]/.test(value)) return "ar";
    if (/[\u0400-\u04FF]/.test(value)) return "ru";
    if (/[\u3040-\u30FF]/.test(value)) return "ja";
    if (/[\uAC00-\uD7AF]/.test(value)) return "ko";
    if (/[\u4E00-\u9FFF]/.test(value)) return "zh";
    return "en";
  }

  function classicStoryInfoForGame(game) {
    const overview = classicOverviewForGame(game);
    const currentLang = String((state.settings && state.settings.locale) || state.lang || "en").split("-")[0].toLowerCase();
    const sourceLang = guessOverviewLanguage(overview);
    const needsAutoTranslation = Boolean(overview && sourceLang !== currentLang);
    const markup = overview ? `<section class="acd-story-box">
      <div class="acd-story-head">${icon("i-sparkles")} <span>${esc(t("classics.overview"))}</span></div>
      <p class="classic-overview" id="classicOverviewText" lang="${esc(sourceLang)}" dir="auto" ${needsAutoTranslation ? "hidden" : ""}>${esc(overview)}</p>
      ${needsAutoTranslation ? `<p class="classic-overview classic-overview-translated" id="classicOverviewTranslated" lang="${esc(currentLang)}" dir="auto" aria-live="polite">${esc(t("classics.translating"))}...</p>` : ""}
    </section>` : "";
    return { overview, currentLang, sourceLang, needsAutoTranslation, markup };
  }

  function videoInfoForUrl(value) {
    const raw = String(value || "").trim();
    if (!raw) return null;
    let id = "";
    const watch = raw.match(/(?:youtube\.com\/(?:watch\?[^#]*v=|shorts\/|embed\/)|youtu\.be\/)([A-Za-z0-9_-]{6,})/i);
    if (watch) id = watch[1];
    else if (/^[A-Za-z0-9_-]{6,}$/.test(raw)) id = raw;
    if (id) {
      return {
        kind: "iframe",
        src: "https://www.youtube.com/embed/" + id + "?rel=0&modestbranding=1&playsinline=1",
        original: raw,
        youtubeId: id
      };
    }
    if (/^https?:\/\//i.test(raw) && /\.(mp4|webm|ogv|ogg|mov)(?:[?#]|$)/i.test(raw)) {
      return { kind: "video", src: raw, original: raw };
    }
    return null;
  }

  function videoFrameMarkup(info) {
    if (!info || !info.src) return "";
    if (info.kind === "video") {
      return `<div class="acd-video-frame" data-video-kind="video" data-video-src="${esc(info.src)}"><video class="acd-video-player" controls preload="metadata" playsinline${info.autoplay ? " autoplay" : ""} src="${esc(info.src)}"></video></div>`;
    }
    let src = info.src;
    if (info.autoplay) {
      try {
        const url = new URL(src);
        url.searchParams.set("autoplay", "1");
        src = url.toString();
      } catch (_) { /* keep src */ }
    }
    return `<div class="acd-video-frame" data-video-kind="iframe" data-video-src="${esc(info.src)}"><iframe class="acd-video-iframe" src="${esc(src)}" title="${esc(t("classics.video"))}" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" allowfullscreen></iframe></div>`;
  }

  function videoPosterMarkup(poster) {
    if (!poster) return "";
    return `<img class="acd-video-poster" src="${esc(poster)}" alt="" loading="lazy" decoding="async">`;
  }

  /* The gallery never mounts a YouTube iframe inline. It shows a themed
     cinematic poster; the actual player only opens after the user chooses to
     watch. This keeps the gallery visually consistent with the app. */
  function videoHeroMarkup(info, title) {
    if (!info || !info.src) return "";
    return `<button class="acd-video-hero" type="button" data-action="open-video" data-video-kind="${esc(info.kind || "iframe")}" data-video-src="${esc(info.src)}" data-video-original="${esc(info.original || "")}" data-video-title="${esc(title || "")}" aria-label="${esc(t("classics.watchVideo"))}">
      ${videoPosterMarkup(info.poster || "")}
      <span class="acd-video-shade" aria-hidden="true"></span>
      <span class="acd-video-play" aria-hidden="true">${icon("i-play")}</span>
      <span class="acd-video-copy"><strong>${esc(t("classics.watchVideo"))}</strong><small>${esc(t("classics.videoHint"))}</small></span>
    </button>`;
  }

  function currentClassicTitle() {
    const game = state.classics && state.classics.detail && state.classics.detail.game;
    if (game && game.title) return String(game.title);
    const title = document.querySelector(".acd-title");
    return title ? title.textContent.trim() : "";
  }

  let videoLightboxState = null;
  let youtubeApiPromise = null;

  function ensureYouTubeApi() {
    if (window.YT && window.YT.Player) return Promise.resolve(window.YT);
    if (youtubeApiPromise) return youtubeApiPromise;
    youtubeApiPromise = new Promise((resolve, reject) => {
      let settled = false;
      const finish = () => {
        if (settled) return;
        settled = true;
        if (window.YT && window.YT.Player) resolve(window.YT);
        else reject(new Error("YouTube player API unavailable"));
      };
      const previous = window.onYouTubeIframeAPIReady;
      window.onYouTubeIframeAPIReady = function onReady() {
        if (typeof previous === "function") { try { previous(); } catch (_) { /* noop */ } }
        finish();
      };
      if (!document.querySelector('script[data-youtube-api="1"]')) {
        const script = document.createElement("script");
        script.src = "https://www.youtube.com/iframe_api";
        script.async = true;
        script.dataset.youtubeApi = "1";
        script.onerror = () => { youtubeApiPromise = null; finish(); };
        document.head.appendChild(script);
      }
      window.setTimeout(finish, 25000);
    }).catch((error) => {
      youtubeApiPromise = null;
      throw error;
    });
    return youtubeApiPromise;
  }

  function videoFormatTime(seconds) {
    const total = Math.max(0, Math.floor(Number(seconds) || 0));
    const hours = Math.floor(total / 3600);
    const minutes = Math.floor((total % 3600) / 60);
    const secs = total % 60;
    return hours
      ? `${hours}:${String(minutes).padStart(2, "0")}:${String(secs).padStart(2, "0")}`
      : `${minutes}:${String(secs).padStart(2, "0")}`;
  }

  function youtubeQualityLabel(value) {
    const map = {
      highres: "2160p", hd2160: "2160p", hd1440: "1440p", hd1080: "1080p",
      hd720: "720p", large: "480p", medium: "360p", small: "240p", tiny: "144p"
    };
    return map[value] || String(value || "");
  }

  function closeVideoLightbox(restoreFocus) {
    const element = document.getElementById("videoLightbox");
    const state = videoLightboxState;
    videoLightboxState = null;
    if (state && typeof state.cleanup === "function") {
      try { state.cleanup(); } catch (_) { /* player may already be gone */ }
    }
    if (element) element.remove();
    document.body.classList.remove("video-open");
    if (restoreFocus !== false && state && state.previousFocus && state.previousFocus.focus) {
      try { state.previousFocus.focus(); } catch (_) { /* element may be gone */ }
    }
  }

  async function mountVideoLightboxPlayer(info, element, state) {
    if (info && info.kind !== "video" && !info.youtubeId) {
      const parsed = videoInfoForUrl(info.original || info.src);
      if (parsed && parsed.youtubeId) info.youtubeId = parsed.youtubeId;
    }
    if (element && info) element.dataset.videoYoutubeId = info.youtubeId || "";
    const host = element.querySelector(".video-lightbox-host");
    const stage = element.querySelector(".video-lightbox-stage");
    const shell = element.querySelector(".video-lightbox-shell");
    const controls = element.querySelector(".video-controls");
    const seek = element.querySelector('[data-video-seek]');
    const timeLabel = element.querySelector('[data-video-time]');
    const toggleBtn = element.querySelector('[data-video-action="toggle"]');
    const muteBtn = element.querySelector('[data-video-action="mute"]');
    const fullscreenBtn = element.querySelector('[data-video-action="fullscreen"]');
    const speedSelect = element.querySelector("[data-video-speed]");
    const qualitySelect = element.querySelector("[data-video-quality]");
    if (!host || !stage || !controls) return;
    const player = {
      info,
      yt: null,
      native: null,
      timer: 0,
      fallback: false,
      ready: false,
      update: null,
      toggle: null,
      seekTo: null,
      setSpeed: null,
      setQuality: null,
      mute: null
    };
    state.player = player;
    const active = () => videoLightboxState === state && document.body.contains(element);

    const setIcon = (button, name) => {
      if (!button) return;
      const use = button.querySelector("use");
      if (use) use.setAttribute("href", "#" + name);
    };
    const update = () => {
      if (!active()) return;
      let current = 0;
      let duration = 0;
      let playing = false;
      let muted = false;
      if (player.native) {
        const video = player.native;
        current = Number(video.currentTime) || 0;
        duration = Number.isFinite(video.duration) ? video.duration : 0;
        playing = !video.paused && !video.ended;
        muted = !!video.muted;
      } else if (player.yt && typeof player.yt.getPlayerState === "function") {
        try {
          current = Number(player.yt.getCurrentTime()) || 0;
          duration = Number(player.yt.getDuration()) || 0;
          playing = player.yt.getPlayerState() === 1;
          muted = typeof player.yt.isMuted === "function" ? !!player.yt.isMuted() : false;
        } catch (_) { /* player still warming up */ }
      }
      if (timeLabel) timeLabel.textContent = `${videoFormatTime(current)} / ${videoFormatTime(duration)}`;
      if (seek && duration > 0 && document.activeElement !== seek) {
        seek.value = String(Math.round((current / duration) * 1000));
      }
      if (toggleBtn) {
        setIcon(toggleBtn, playing ? "i-pause" : "i-play");
        toggleBtn.setAttribute("aria-label", playing ? t("classics.videoPause") : t("classics.videoPlay"));
      }
      if (muteBtn) {
        setIcon(muteBtn, muted ? "i-mute" : "i-volume");
        muteBtn.setAttribute("aria-label", muted ? t("classics.videoUnmute") : t("classics.videoMute"));
      }
      if (player.yt && typeof player.yt.getPlayerState === "function") {
        try {
          if (player.yt.getPlayerState() === 1) refreshQualityOptions(player.yt.getAvailableQualityLevels ? player.yt.getAvailableQualityLevels() : []);
        } catch (_) { /* ignore */ }
      }
    };
    const refreshQualityOptions = (levels) => {
      if (!qualitySelect || player.fallback) return;
      if (player.native) {
        qualitySelect.innerHTML = `<option value="original">${esc(t("classics.videoOriginal"))}</option>`;
        qualitySelect.disabled = true;
        return;
      }
      let list = Array.isArray(levels) ? levels.filter(Boolean) : [];
      if (!list.length) list = ["hd1080", "hd720", "large", "medium", "small"];
      const signature = list.join(",");
      if (qualitySelect.dataset.signature === signature) {
        qualitySelect.disabled = false;
        return;
      }
      const selected = qualitySelect.value || "auto";
      qualitySelect.innerHTML = `<option value="auto">${esc(t("classics.videoQualityAuto"))}</option>` +
        list.map((value) => `<option value="${esc(value)}">${esc(youtubeQualityLabel(value))}</option>`).join("");
      qualitySelect.dataset.signature = signature;
      qualitySelect.disabled = false;
      if ([...qualitySelect.options].some((option) => option.value === selected)) qualitySelect.value = selected;
    };
    const startTimer = () => {
      if (player.timer) window.clearInterval(player.timer);
      player.timer = window.setInterval(update, 300);
    };
    const stopTimer = () => {
      if (player.timer) window.clearInterval(player.timer);
      player.timer = 0;
    };
    const toggle = () => {
      if (player.native) {
        if (player.native.paused || player.native.ended) player.native.play().catch(() => undefined);
        else player.native.pause();
      } else if (player.yt && typeof player.yt.getPlayerState === "function") {
        try {
          if (player.yt.getPlayerState() === 1) player.yt.pauseVideo();
          else player.yt.playVideo();
        } catch (_) { /* ignore */ }
      }
    };
    const seekTo = (ratio) => {
      const duration = player.native
        ? (Number.isFinite(player.native.duration) ? player.native.duration : 0)
        : (player.yt && player.yt.getDuration ? Number(player.yt.getDuration()) || 0 : 0);
      if (!duration) return;
      const seconds = Math.max(0, Math.min(duration, ratio * duration));
      if (player.native) player.native.currentTime = seconds;
      else if (player.yt && player.yt.seekTo) {
        try { player.yt.seekTo(seconds, true); } catch (_) { /* ignore */ }
      }
      update();
    };
    const setSpeed = (rate) => {
      const value = Number(rate) || 1;
      if (player.native) player.native.playbackRate = value;
      else if (player.yt && player.ready) {
        try { player.yt.setPlaybackRate(value); } catch (_) { /* ignore */ }
      } else {
        player.pendingSpeed = value;
      }
      update();
    };
    const setQuality = (value) => {
      if (!value) return;
      if (!player.yt || !player.ready) {
        player.pendingQuality = value;
        return;
      }
      if (!player.yt.setPlaybackQuality) return;
      try {
        player.yt.setPlaybackQuality(value === "auto" ? "default" : value);
        if (player.yt.playVideo) player.yt.playVideo();
      } catch (_) { /* YouTube may ignore quality changes */ }
    };
    const mute = () => {
      if (player.native) player.native.muted = !player.native.muted;
      else if (player.yt) {
        try {
          if (player.yt.isMuted && player.yt.isMuted()) player.yt.unMute();
          else player.yt.mute();
        } catch (_) { /* ignore */ }
      }
      update();
    };
    const toggleFullscreen = () => {
      if (!shell) return;
      if (document.fullscreenElement) {
        document.exitFullscreen().catch(() => undefined);
      } else if (shell.requestFullscreen) {
        shell.requestFullscreen().catch(() => undefined);
      }
    };
    player.update = update;
    player.toggle = toggle;
    player.seekTo = seekTo;
    player.setSpeed = setSpeed;
    player.setQuality = setQuality;
    player.mute = mute;
    if (toggleBtn) toggleBtn.addEventListener("click", toggle);
    if (seek) {
      seek.addEventListener("input", () => {
        const ratio = Number(seek.value) / 1000;
        const duration = player.native
          ? (Number.isFinite(player.native.duration) ? player.native.duration : 0)
          : (player.yt && player.yt.getDuration ? Number(player.yt.getDuration()) || 0 : 0);
        if (timeLabel && duration) timeLabel.textContent = `${videoFormatTime(ratio * duration)} / ${videoFormatTime(duration)}`;
      });
      seek.addEventListener("change", () => seekTo(Number(seek.value) / 1000));
    }
    if (speedSelect) speedSelect.addEventListener("change", () => setSpeed(speedSelect.value));
    if (qualitySelect) qualitySelect.addEventListener("change", () => setQuality(qualitySelect.value));
    if (muteBtn) muteBtn.addEventListener("click", mute);
    if (fullscreenBtn) fullscreenBtn.addEventListener("click", toggleFullscreen);

    const fallbackIframe = () => {
      if (!active()) return;
      player.fallback = true;
      player.ready = false;
      stopTimer();
      const src = String(info.src || "").replace(/([?&])autoplay=\d+/, "$1autoplay=1");
      const withAutoplay = /[?&]autoplay=/.test(src) ? src : src + (src.includes("?") ? "&" : "?") + "autoplay=1";
      stage.innerHTML = `<iframe class="video-player-yt" src="${esc(withAutoplay)}" title="${esc(t("classics.video"))}" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" allowfullscreen></iframe>`;
      controls.classList.add("is-disabled");
      if (qualitySelect) qualitySelect.disabled = true;
      if (speedSelect) speedSelect.disabled = true;
      if (seek) seek.disabled = true;
      if (toggleBtn) toggleBtn.disabled = true;
      if (muteBtn) muteBtn.disabled = true;
      if (timeLabel) timeLabel.textContent = t("classics.videoNativeControls");
    };

    state.cleanup = () => {
      stopTimer();
      if (player.yt && typeof player.yt.destroy === "function") {
        try { player.yt.destroy(); } catch (_) { /* ignore */ }
      }
      if (player.native) {
        try { player.native.pause(); player.native.removeAttribute("src"); player.native.load(); } catch (_) { /* ignore */ }
      }
      player.yt = null;
      player.native = null;
    };

    if (info.kind === "video") {
      const video = document.createElement("video");
      video.className = "video-player";
      video.playsInline = true;
      video.preload = "auto";
      video.src = info.src;
      host.replaceChildren(video);
      player.native = video;
      if (qualitySelect) {
        qualitySelect.innerHTML = `<option value="original">${esc(t("classics.videoOriginal"))}</option>`;
        qualitySelect.disabled = true;
      }
      video.addEventListener("loadedmetadata", update);
      video.addEventListener("timeupdate", update);
      video.addEventListener("play", update);
      video.addEventListener("pause", update);
      video.addEventListener("ended", update);
      video.addEventListener("volumechange", update);
      startTimer();
      update();
      video.play().catch(() => update());
      return;
    }

    if (!info.youtubeId) {
      fallbackIframe();
      return;
    }
    refreshQualityOptions([]);
    try {
      const YT = await ensureYouTubeApi();
      if (!active()) return;
      player.yt = new YT.Player(host, {
        width: "100%",
        height: "100%",
        videoId: info.youtubeId,
        playerVars: {
          autoplay: 1, controls: 0, rel: 0, modestbranding: 1, playsinline: 1,
          iv_load_policy: 3, fs: 0, disablekb: 1, enablejsapi: 1
        },
        events: {
          onReady: (event) => {
            if (!active()) return;
            player.yt = event.target;
            player.ready = true;
            refreshQualityOptions(event.target.getAvailableQualityLevels ? event.target.getAvailableQualityLevels() : []);
            if (player.pendingSpeed) { try { event.target.setPlaybackRate(player.pendingSpeed); } catch (_) { /* ignore */ } }
            if (player.pendingQuality) { try { event.target.setPlaybackQuality(player.pendingQuality === "auto" ? "default" : player.pendingQuality); } catch (_) { /* ignore */ } }
            startTimer();
            update();
            try { event.target.playVideo(); } catch (_) { /* autoplay may be blocked */ }
          },
          onStateChange: (event) => {
            if (!active()) return;
            if (event.data === 1) refreshQualityOptions(player.yt && player.yt.getAvailableQualityLevels ? player.yt.getAvailableQualityLevels() : []);
            update();
          },
          onError: () => fallbackIframe()
        }
      });
    } catch (_) {
      fallbackIframe();
    }
  }

  function openVideoLightbox(info, title) {
    if (!info || !info.src) return;
    closeVideoLightbox(false);
    const previousFocus = document.activeElement;
    const element = document.createElement("div");
    element.className = "video-lightbox";
    element.id = "videoLightbox";
    element.setAttribute("role", "dialog");
    element.setAttribute("aria-modal", "true");
    element.setAttribute("aria-label", t("classics.watchVideo"));
    const heading = title || t("classics.video");
    const speeds = [0.5, 0.75, 1, 1.25, 1.5, 2];
    element.innerHTML = `
      <div class="video-lightbox-backdrop" data-action="video-close" aria-hidden="true"></div>
      <section class="video-lightbox-shell">
        <header class="video-lightbox-head">
          <span class="video-lightbox-kicker">${icon("i-play")} ${esc(t("classics.video"))}</span>
          <strong class="video-lightbox-title" dir="auto">${esc(heading)}</strong>
          <button class="video-lightbox-close" type="button" data-action="video-close" aria-label="${esc(t("common.close"))}">${icon("i-x")}</button>
        </header>
        <div class="video-lightbox-stage">
          <div class="video-lightbox-host"></div>
        </div>
        <div class="video-controls" aria-label="${esc(t("classics.videoControls"))}">
          <button class="video-ctrl-btn" type="button" data-video-action="toggle" aria-label="${esc(t("classics.videoPlay"))}">${icon("i-play")}</button>
          <span class="video-time" data-video-time dir="ltr">0:00 / 0:00</span>
          <input class="video-seek" data-video-seek type="range" min="0" max="1000" step="1" value="0" aria-label="${esc(t("classics.videoSeek"))}">
          <label class="video-ctrl-field">
            <span>${esc(t("classics.videoSpeed"))}</span>
            <select class="video-select" data-video-speed aria-label="${esc(t("classics.videoSpeed"))}">
              ${speeds.map((rate) => `<option value="${rate}"${rate === 1 ? " selected" : ""}>${rate}×</option>`).join("")}
            </select>
          </label>
          <label class="video-ctrl-field">
            <span>${esc(t("classics.videoQuality"))}</span>
            <select class="video-select" data-video-quality aria-label="${esc(t("classics.videoQuality"))}" disabled>
              <option value="auto">${esc(t("classics.videoQualityAuto"))}</option>
            </select>
          </label>
          <button class="video-ctrl-btn" type="button" data-video-action="mute" aria-label="${esc(t("classics.videoMute"))}">${icon("i-volume")}</button>
          <button class="video-ctrl-btn" type="button" data-video-action="fullscreen" aria-label="${esc(t("classics.videoFullscreen"))}">${icon("i-fullscreen")}</button>
        </div>
        <footer class="video-lightbox-foot">
          <span>${icon("i-play")} ${esc(t("classics.videoHint"))}</span>
          <button class="btn btn-sm btn-ghost" type="button" data-action="video-close">${esc(t("common.close"))}</button>
        </footer>
      </section>`;
    document.body.appendChild(element);
    document.body.classList.add("video-open");
    const state = { previousFocus, cleanup: null, player: null };
    videoLightboxState = state;
    const close = element.querySelector(".video-lightbox-close");
    if (close) close.focus();
    mountVideoLightboxPlayer(info, element, state).catch(() => undefined);
  }

  function classicArtBundleForGame(game) {
    const LB = Engine.LaunchBox;
    const detailGame = LB && LB.withExtraMedia ? LB.withExtraMedia(game) : game;
    const boxFronts = LB && LB.getBoxFront ? LB.getBoxFront(detailGame) : [];
    const screenshotTitles = LB && LB.getScreenshotTitle ? LB.getScreenshotTitle(detailGame) : [];
    const screenshotGameplay = LB && LB.getScreenshotGameplay ? LB.getScreenshotGameplay(detailGame) : [];
    const fanartBackgrounds = LB && LB.getFanartBackground ? LB.getFanartBackground(detailGame) : [];
    const banners = LB && LB.getBanner ? LB.getBanner(detailGame) : [];
    const cartFronts = LB && LB.getCartFront ? LB.getCartFront(detailGame) : [];
    const cartArts = LB && LB.getFanartCartFront ? LB.getFanartCartFront(detailGame) : [];
    const discArts = LB && LB.getDisc ? LB.getDisc(detailGame) : [];
    const clearLogos = LB && LB.getClearLogo ? LB.getClearLogo(detailGame) : [];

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

    const sideArtRaw = [...new Set([...cartFronts, ...cartArts, ...discArts])];
    const sideArt = expandArt(sideArtRaw, 560)[0] || "";
    const providerMode = !!(game && (game.__source === "providers" || (Array.isArray(game.__providers) && game.__providers.length)));
    const baseLogoValue = game && game.clearLogo;
    const baseLogoList = (Array.isArray(baseLogoValue) ? baseLogoValue : [baseLogoValue])
      .map((entry) => {
        const name = entry && typeof entry === "object" ? (entry.fileName || entry.name || "") : entry;
        return name && LB && LB.imageUrl ? LB.imageUrl(name) : name;
      })
      .filter(Boolean);
    const baseLogo = expandArt(baseLogoList, 480)[0] || "";
    // Only use the id-keyed GamesDB supplement when the record has a real
    // GamesDB id; otherwise the local catalogue id can point at another game.
    const extraLogo = game && game.gamesDbId != null ? (expandArt(clearLogos, 480)[0] || "") : "";
    const logo = baseLogo || extraLogo;
    const mainCoverCandidates = classicArtCandidates(detailGame).slice(0, 6);
    const mainCover = mainCoverCandidates[0] || "";
    const mainCoverRest = mainCoverCandidates.slice(1);
    const screenshotList = [...new Set([...screenshotGameplay, ...screenshotTitles].filter(Boolean))];
    const mediaImages = screenshotList.length
      ? screenshotList
      : [...new Set([mainCover, ...boxFronts, ...fanartBackgrounds].filter(Boolean))];
    const videoInfo = videoInfoForUrl(game.videoUrl || (LB && LB.getVideoUrl ? LB.getVideoUrl(game) : ""));
    // Warm the YouTube IFrame API while the game page is open so speed/quality
    // controls are ready by the time the user presses play.
    if (videoInfo && videoInfo.kind === "iframe" && typeof ensureYouTubeApi === "function") {
      ensureYouTubeApi().catch(() => undefined);
    }
    const videoPosterRaw = fanartBackgrounds[0] || mediaImages[0] || mainCover || banners[0] || "";
    const videoPoster = videoPosterRaw ? (coverThumbUrl(videoPosterRaw, 1100) || videoPosterRaw) : "";
    const galleryItems = [];
    if (videoInfo) galleryItems.push({ type: "video", src: videoInfo.src, original: videoInfo.original, videoKind: videoInfo.kind, poster: videoPoster });
    mediaImages.forEach((url) => galleryItems.push({ type: "image", src: url }));
    const totalItems = galleryItems.length;
    const firstItem = galleryItems[0] || null;
    let heroMarkup = "";
    if (firstItem && firstItem.type === "video") {
      heroMarkup = videoHeroMarkup(firstItem, game.title);
    } else if (firstItem) {
      heroMarkup = `<img class="classic-gallery-hero acd-gameplay-hero" src="${esc(firstItem.src)}" alt="" loading="lazy" decoding="async" data-action="view-image">`;
    }
    const badgeMarkup = classicPlatformBadgeMarkup(game);
    const shotThumbs = galleryItems.map((item, index) => {
      if (item.type === "video") {
        return `<button class="classic-gallery-thumb acd-shot-thumb acd-video-thumb${index === 0 ? " is-active" : ""}" type="button" role="tab" aria-selected="${index === 0 ? "true" : "false"}" data-action="gallery-pick" data-kind="video" data-video-kind="${esc(item.videoKind || "iframe")}" data-video-poster="${esc(item.poster || "")}" data-src="${esc(item.src)}" data-original="${esc(item.original || "")}" aria-label="${esc(t("classics.video"))}" title="${esc(t("classics.video"))}">${item.poster ? `<img class="acd-video-thumb-img" src="${esc(coverThumbUrl(item.poster, 260) || item.poster)}" alt="" loading="lazy" decoding="async">` : ""}<span class="acd-video-thumb-play">${icon("i-play")}</span><span class="acd-video-thumb-label">${esc(t("classics.video"))}</span></button>`;
      }
      return `<button class="classic-gallery-thumb acd-shot-thumb${index === 0 ? " is-active" : ""}" type="button" role="tab" aria-selected="${index === 0 ? "true" : "false"}" data-action="gallery-pick" data-kind="image" data-src="${esc(item.src)}" aria-label="${esc(t("classics.shotLabel", { n: fmtNum(index + 1) }))}" title="${esc(t("classics.shotLabel", { n: fmtNum(index + 1) }))}">
      <img src="${esc(coverThumbUrl(item.src, 240) || item.src)}" alt="" loading="lazy" decoding="async">
    </button>`;
    }).join("");
    const shotDots = totalItems > 1
      ? galleryItems.map((item, index) => `<button class="classic-gallery-thumb acd-dot${index === 0 ? " is-active" : ""}" type="button" role="tab" aria-selected="${index === 0 ? "true" : "false"}" data-action="gallery-pick" data-kind="${esc(item.type)}"${item.type === "video" ? ` data-video-kind="${esc(item.videoKind || "iframe")}" data-video-poster="${esc(item.poster || "")}" data-original="${esc(item.original || "")}"` : ""} data-src="${esc(item.src)}" aria-label="${esc(item.type === "video" ? t("classics.video") : t("classics.shotLabel", { n: fmtNum(index + 1) }))}"></button>`).join("")
      : "";
    const mediaMarkup = `<section class="acd-media-split" data-gallery="classicPlay" aria-label="${esc(t("classics.screenshots"))}">
      <figure class="acd-cover-panel">
        ${mainCover
          ? `<div class="classic-cover-wrapper acd-cover-wrapper" data-art-id="${esc(classicArtId(game))}"><img class="classic-main-cover acd-cover-img" src="${esc(mainCover)}" alt="" loading="lazy" decoding="async" data-action="view-image"${mainCoverRest.length ? ` data-art-next="${esc(mainCoverRest.join("\n"))}"` : ""}></div>${badgeMarkup}`
          : classicCoverMarkup(game)}
      </figure>
      <div class="acd-media-main">
        <figure class="acd-gameplay-panel">
          ${heroMarkup || `<span class="acd-media-empty">${icon("i-eye")} ${esc(t("classics.noScreenshots"))}</span>`}
          ${sideArt && !videoInfo && !providerMode ? `<img class="acd-physical-media" src="${esc(sideArt)}" alt="" loading="lazy" decoding="async" data-action="view-image">` : ""}
          <span class="classic-gallery-count acd-gallery-count" dir="ltr">${fmtNum(1)} / ${fmtNum(totalItems || 1)}</span>
        </figure>
        ${shotDots ? `<div class="acd-dots" role="tablist" aria-label="${esc(t("classics.screenshots"))}">${shotDots}</div>` : ""}
        ${shotThumbs ? `<div class="classic-gallery-rail acd-shot-rail" role="tablist" aria-label="${esc(t("classics.screenshots"))}">${shotThumbs}</div>` : ""}
      </div>
    </section>`;
    return { backdrop: fanartBackgrounds[0] || banners[0] || "", mediaMarkup, logo };
  }

  function nonceProviderMedia(data) {
    if (!data) return {};
    const out = Object.assign({}, data);
    const fields = ["cover", "boxFront", "boxBack", "clearLogo", "fanartBackground", "banner", "screenshotGameplay", "screenshotTitle", "icons"];
    for (const field of fields) {
      const value = out[field];
      if (Array.isArray(value)) out[field] = value.map(freshImageUrl);
      else if (typeof value === "string" && value) out[field] = freshImageUrl(value);
    }
    return out;
  }

  async function applyDataSource(found) {
    if (!found) return found;

    // The protected provider chain is the single source of truth for classic
    // data and artwork, regardless of any legacy data-source preference:
    // SteamGridDB -> TheGamesDB -> LaunchBox fallback. Local identity and
    // download mapping always come from the catalogue snapshot.
    const provider = window.RomShelfGameProviders;
    let result = null;
    if (provider && typeof provider.fetch === "function") {
      try {
        result = await withTimeout(provider.fetch({
          title: found.title,
          platform: found.platform,
          platformName: found.platformName || (Engine.LaunchBox && Engine.LaunchBox.getPlatformName ? Engine.LaunchBox.getPlatformName(found) : ""),
          year: found.year || (Engine.LaunchBox && Engine.LaunchBox.getReleaseYear ? Engine.LaunchBox.getReleaseYear(found) : 0),
          sgdbId: Number(found.sgdbId) || 0
        }), 16000, null);
      } catch (_) {
        result = null;
      }
    }
    if (!result || !result.data) return Object.assign({}, found, { __source: "launchbox" });

    const merged = mergeGameData(nonceProviderMedia(result.data), found);
    merged.id = found.id;
    merged.title = found.title;
    merged.platform = found.platform;
    merged.downloads = found.downloads;
    merged.platformName = found.platformName || merged.platformName;
    merged.__source = "providers";
    merged.__providers = result.providers || [];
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

  const classicEnrichmentCache = new Map();
  const classicEnrichmentPromises = new Map();
  let classicOpenToken = 0;

  async function openClassicGame(id, platform) {
    const wantedPlatform = String(platform || "");
    const baseGame = state.classics.games.find((entry) =>
      String(entry.id) === String(id) &&
      (!wantedPlatform || String(entry.platform || "") === wantedPlatform)
    ) || state.classics.games.find((entry) => String(entry.id) === String(id));
    if (!baseGame || !Engine.LaunchBox) return;

    // 2.1: online catalogue games (SteamGridDB/TheGamesDB/browse) have no
    // local artwork or story — prefetch the provider payload first behind a
    // clean loading sheet, then render the complete game page in one go
    // (previously the modal opened empty, then jumped/re-rendered a second later).
    const prefetchKey = String(baseGame.id) + "|" + String(baseGame.platform || "") + "|" + String((state.settings && state.settings.locale) || state.lang || "en");
    const prefetchMode = Number((state.settings || {}).dataSource) || 1;
    if (!classicEnrichmentCache.has(prefetchKey) && prefetchMode !== 1 && (baseGame._sgdb || baseGame.sgdbId || !baseGame.overview)) {
      const loadingToken = ++classicOpenToken;
      openModal({
        title: t("classics.details"),
        size: "game",
        body: `<div class="classic-detail acd"><div class="m3-loading-block" style="padding:72px 24px;min-height:360px"><div class="m3-loading-status"><span class="md-circular-progress" aria-hidden="true"></span><span>${esc(t("classics.loading"))}</span></div></div></div>`,
        onMount: () => {}
      });
      let enriched = baseGame;
      try {
        enriched = (await withTimeout(applyDataSource(baseGame), 14000, baseGame)) || baseGame;
      } catch (_) { enriched = baseGame; }
      if (loadingToken !== classicOpenToken) return;
      classicEnrichmentCache.set(prefetchKey, enriched);
      return openClassicGame(id, platform);
    }

    // Do not make the reader wait for the 18 MB media supplement or remote
    // metadata. The page opens immediately with the local snapshot and fills
    // in the remaining data while it stays open.
    if (!window.CLASSICS_MEDIA) loadClassicsMedia();

    const cacheKey = String(baseGame.id) + "|" + String(baseGame.platform || "") + "|" + String((state.settings && state.settings.locale) || state.lang || "en");
    const cached = classicEnrichmentCache.get(cacheKey);
    const game = cached || baseGame;
    const openToken = ++classicOpenToken;
    const cs = state.classics;
    cs.detail = {
      game,
      groups: classicDownloadsFor(game, cs.detailRegion),
      flat: [],
      mothdex: [],
      mothdexBusy: true
    };
    const LB = Engine.LaunchBox;
    const art = classicArtBundleForGame(game);
    const summaryMarkup = classicSummaryMarkupForGame(game);
    const meta = classicMetaMarkupForGame(game);
    const specsMarkup = classicSpecsMarkupForGame(game);
    const storyInfo = classicStoryInfoForGame(game);
    const storyMarkup = storyInfo.markup;
    const overview = storyInfo.overview;
    const currentLang = storyInfo.currentLang;
    const needsAutoTranslation = storyInfo.needsAutoTranslation;
    const videoUrl = LB.getVideoUrl ? LB.getVideoUrl(game) : "";
    const videoInfo = videoInfoForUrl(videoUrl);
    const verifiedDb = !!game.gamesDbId;
    const links = verifiedDb && LB.gameUrl ? LB.gameUrl(game)
      : (LB.gameSearchUrl ? LB.gameSearchUrl(game.title) : "");
    const linksLabel = verifiedDb ? t("classics.openGamesDb") : t("classics.searchGamesDb");
    const downloadPlan = planClassicDownloads();
    const hltbHtml = hltbMarkup(game);
    const hasStory = Boolean(storyMarkup);
    const storyRowMarkup = hasStory || hltbHtml
      ? `<div class="acd-story-row${hasStory && hltbHtml ? "" : " is-single"}">${storyMarkup}${hltbHtml}</div>`
      : "";
    const backdropAttr = art.backdrop ? ` style="--acd-backdrop:url('${esc(art.backdrop)}')"` : "";
    openModal({
      title: t("classics.details"),
      size: "game",
      body: `<div class="classic-detail acd"${backdropAttr}>
        <span class="acd-page-backdrop" aria-hidden="true"></span>
        <header class="acd-title-card">
          ${art.logo ? `<img class="acd-title-logo" src="${esc(art.logo)}" alt="${esc(game.title)}" loading="lazy" decoding="async">` : `<h1 class="acd-title">${esc(game.title)}</h1>`}
          <p class="acd-summary" dir="ltr">${summaryMarkup}</p>
        </header>
        <div class="acd-title-toolbar">
          <div class="acd-title-meta">${meta}</div>
          <div class="acd-title-actions">
            <button class="btn btn-primary" type="button" data-scroll="classicDownloadsSection">${icon("i-download")} ${esc(t("classics.gameDownloads"))}</button>
            ${videoInfo ? `<button class="btn acd-watch-btn" type="button" data-action="open-video" data-video-kind="${esc(videoInfo.kind)}" data-video-src="${esc(videoInfo.src)}" data-video-original="${esc(videoInfo.original)}" data-video-title="${esc(game.title || "")}">${icon("i-play")} ${esc(t("classics.watchVideo"))}</button>` : ""}
            ${links ? `<a class="btn btn-soft" href="${esc(links)}" target="_blank" rel="noopener noreferrer">${icon("i-external")} ${esc(linksLabel)}</a>` : ""}
          </div>
        </div>
        ${art.mediaMarkup}
        ${specsMarkup}
        ${storyRowMarkup}
        ${achievementsMarkup(game)}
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

    if (window.RomShelfAdmin && window.RomShelfAdmin.track) {
      window.RomShelfAdmin.track("game_view", { gameId: String(baseGame.id || ""), platform: String(baseGame.platform || "") });
    }

    if (!HLTB) {
      loadHltbData().then((data) => {
        if (!data || openToken !== classicOpenToken) return;
        refreshOpenClassicHltb(baseGame, openToken);
      });
    }

    const externalMode = Number((state.settings || {}).dataSource) || 1;
    // The listing index carries only browsing fields; overview, downloads and
    // media ids arrive from the game's detail shard (~0.4 MB) on first open.
    const localDetail = Promise.resolve(baseGame);
    if (!cached) {
      localDetail.then((fullGame) => {
        if (openToken !== classicOpenToken || !fullGame) return;
        const detail = state.classics.detail;
        if (!detail || !detail.game || String(detail.game.id) !== String(baseGame.id)) return;
        if (detail.game.__source === "providers") { refreshClassicDownloads(); return; }
        refreshOpenClassicDetail(fullGame, baseGame, openToken);
        refreshClassicDownloads();
      });
    }
    if (externalMode !== 1 && !cached) {
      let pending = classicEnrichmentPromises.get(cacheKey);
      if (!pending) {
        pending = localDetail.then((fullGame) => applyDataSource(fullGame || baseGame)).then((enriched) => {
          const value = enriched || baseGame;
          classicEnrichmentCache.set(cacheKey, value);
          classicEnrichmentPromises.delete(cacheKey);
          return value;
        }).catch(() => {
          classicEnrichmentPromises.delete(cacheKey);
          return baseGame;
        });
        classicEnrichmentPromises.set(cacheKey, pending);
      }
      pending.then((enriched) => {
        if (openToken !== classicOpenToken) return;
        if (!enriched || enriched === baseGame) return;
        refreshOpenClassicDetail(enriched, baseGame, openToken);
        refreshClassicDownloads();
      });
    }
    if (!window.CLASSICS_MEDIA) {
      loadClassicsMedia().then(() => {
        if (openToken !== classicOpenToken) return;
        const detail = state.classics.detail;
        if (!detail || !detail.game || String(detail.game.id) !== String(baseGame.id)) return;
        refreshOpenClassicArt(detail.game, openToken);
      });
    }
  }

  function refreshOpenClassicArt(game, token) {
    if (token !== classicOpenToken) return;
    const root = document.querySelector("#modalRoot .classic-detail");
    if (!root) return;
    const art = classicArtBundleForGame(game);
    const current = root.querySelector(".acd-media-split");
    if (current) current.outerHTML = art.mediaMarkup;
    const titleCard = root.querySelector(".acd-title-card");
    if (titleCard) {
      const existingLogo = titleCard.querySelector(".acd-title-logo");
      if (art.logo) {
        if (existingLogo) existingLogo.src = art.logo;
        else {
          const logoMarkup = `<img class="acd-title-logo" src="${esc(art.logo)}" alt="${esc(game.title)}" loading="lazy" decoding="async">`;
          const title = titleCard.querySelector(".acd-title");
          if (title) title.outerHTML = logoMarkup;
          else titleCard.insertAdjacentHTML("afterbegin", logoMarkup);
        }
      } else if (existingLogo) {
        existingLogo.outerHTML = `<h1 class="acd-title">${esc(game.title)}</h1>`;
      }
    }
    if (art.backdrop) root.style.setProperty("--acd-backdrop", "url('" + String(art.backdrop).replace(/'/g, "\\'") + "')");
    else root.style.removeProperty("--acd-backdrop");
    bindClassicImages(root);
  }

  function refreshOpenClassicDetail(enriched, baseGame, token) {
    if (token !== classicOpenToken) return;
    const detail = state.classics.detail;
    if (!detail || !detail.game || String(detail.game.id) !== String(baseGame.id)) return;
    const root = document.querySelector("#modalRoot .classic-detail");
    if (!root) return;
    const previousOverview = classicOverviewForGame(detail.game);
    detail.game = enriched;

    const summary = root.querySelector(".acd-title-card .acd-summary");
    if (summary) summary.innerHTML = classicSummaryMarkupForGame(enriched);
    const meta = root.querySelector(".acd-title-meta");
    if (meta) meta.innerHTML = classicMetaMarkupForGame(enriched);
    // The provider may replace the video after the page is already open; keep
    // the toolbar "watch" button in sync with the gallery facade.
    const actions = root.querySelector(".acd-title-actions");
    if (actions) {
      const oldWatch = actions.querySelector(".acd-watch-btn");
      const nextVideo = videoInfoForUrl(Engine.LaunchBox && Engine.LaunchBox.getVideoUrl ? Engine.LaunchBox.getVideoUrl(enriched) : enriched.videoUrl);
      if (nextVideo) {
        const markup = `<button class="btn acd-watch-btn" type="button" data-action="open-video" data-video-kind="${esc(nextVideo.kind)}" data-video-src="${esc(nextVideo.src)}" data-video-original="${esc(nextVideo.original)}" data-video-title="${esc(enriched.title || "")}">${icon("i-play")} ${esc(t("classics.watchVideo"))}</button>`;
        if (oldWatch) oldWatch.outerHTML = markup;
        else {
          const downloadButton = actions.querySelector('[data-scroll="classicDownloadsSection"]');
          if (downloadButton) downloadButton.insertAdjacentHTML("afterend", markup);
        }
      } else if (oldWatch) {
        oldWatch.remove();
      }
    }
    const specs = root.querySelector(".acd-specs-card");
    if (specs) specs.outerHTML = classicSpecsMarkupForGame(enriched);

    const storyInfo = classicStoryInfoForGame(enriched);
    if (storyInfo.markup && (storyInfo.overview !== previousOverview || !root.querySelector(".acd-story-box"))) {
      const oldStory = root.querySelector(".acd-story-box");
      const storyRow = root.querySelector(".acd-story-row");
      if (oldStory) oldStory.outerHTML = storyInfo.markup;
      else if (storyRow) storyRow.insertAdjacentHTML("afterbegin", storyInfo.markup);
      else {
        const specsCard = root.querySelector(".acd-specs-card");
        if (specsCard) specsCard.insertAdjacentHTML("afterend", `<div class="acd-story-row is-single">${storyInfo.markup}</div>`);
      }
      if (storyInfo.needsAutoTranslation) autoTranslateOverview(root, storyInfo.overview, storyInfo.currentLang);
    }
    const row = root.querySelector(".acd-story-row");
    if (row) row.classList.toggle("is-single", !(root.querySelector(".acd-story-box") && row.querySelector(".hltb-section")));
    refreshOpenClassicArt(enriched, token);
  }

  function refreshOpenClassicHltb(game, token) {
    if (token !== classicOpenToken || !HLTB) return;
    const root = document.querySelector("#modalRoot .classic-detail");
    if (!root) return;
    if (root.querySelector(".acd-story-row .hltb-section")) return;
    const html = hltbMarkup(game);
    if (!html) return;
    const row = root.querySelector(".acd-story-row");
    if (row) {
      row.insertAdjacentHTML("beforeend", html);
      row.classList.toggle("is-single", !(row.querySelector(".acd-story-box") && row.querySelector(".hltb-section")));
      return;
    }
    const specs = root.querySelector(".acd-specs-card");
    if (!specs) return;
    specs.insertAdjacentHTML("afterend", `<div class="acd-story-row${root.querySelector(".acd-story-box") ? "" : " is-single"}">${html}</div>`);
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

  function resolveKnownPlatformId(platform) {
    const id = Engine.Matcher ? Engine.Matcher.normalizePlatform(String(platform || "")) : "";
    const candidates = [DOWNLOAD_SYSTEM_IDS[id], id, String(platform || "")];
    for (const candidate of candidates) {
      if (candidate && window.Systems && window.Systems.byId(candidate)) return candidate;
    }
    return "";
  }

  function downloadSystemId(platform) {
    return resolveKnownPlatformId(platform) || "nes";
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

  /* Hosts whose shared link is a landing page, not a file. The app tries to
     resolve the direct file first (MediaFire/Pixeldrain APIs), then opens the
     page so the person can reach the host's own download button. */
  const DOWNLOAD_HOST_RULES = [
    { id: "gofile", name: "GoFile", match: /(^|\.)gofile\.io$/i, landing: true },
    { id: "mediafire", name: "MediaFire", match: /(^|\.)mediafire\.com$/i, landing: true },
    { id: "pixeldrain", name: "Pixeldrain", match: /(^|\.)pixeldrain\.com$/i, landing: true },
    { id: "mega", name: "MEGA", match: /(^|\.)mega\.nz$/i, landing: true },
    { id: "1fichier", name: "1fichier", match: /(^|\.)1fichier\.com$/i, landing: true },
    { id: "drive", name: "Google Drive", match: /(^|\.)drive\.google\.com$/i, landing: true },
    { id: "dropbox", name: "Dropbox", match: /(^|\.)dropbox\.com$/i, landing: true },
    { id: "terabox", name: "TeraBox", match: /(^|\.)(terabox|1024tera|4funbox)\.(com|app)$/i, landing: true },
    { id: "akirabox", name: "Akirabox", match: /(^|\.)akirabox\.com$/i, landing: true },
    { id: "krakenfiles", name: "KrakenFiles", match: /(^|\.)krakenfiles\.com$/i, landing: true },
    { id: "workupload", name: "Workupload", match: /(^|\.)workupload\.com$/i, landing: true }
  ];

  function downloadHostInfo(url) {
    const text = String(url || "");
    let host = "";
    try { host = new URL(text).hostname.toLowerCase(); } catch (_) { host = ""; }
    const rule = DOWNLOAD_HOST_RULES.find((entry) => entry.match.test(host));
    if (!rule) return { id: "file", name: host || t("common.unknown"), landing: false };
    let landing = rule.landing;
    if (rule.id === "pixeldrain" && !/\/[ul]\//i.test(text)) landing = false;
    if (rule.id === "mediafire" && !/\/(file|folder)\//i.test(text)) landing = false;
    if (rule.id === "dropbox" && /[?&](dl|raw)=1\b/i.test(text)) landing = false;
    return { id: rule.id, name: rule.name, landing };
  }

  // MediaFire exposes its direct link through a CORS-enabled API. Many public
  // files reject the direct link ("Insufficient Permissions") and only offer
  // the normal page, so a blank result means "open the page instead".
  async function resolveMediaFire(url) {
    const match = String(url || "").match(/mediafire\.com\/(?:file|folder)\/([A-Za-z0-9]+)/i);
    if (!match) return "";
    const api = "https://www.mediafire.com/api/1.5/file/get_links.php?quick_key="
      + encodeURIComponent(match[1]) + "&link_type=direct_download&response_format=json";
    try {
      const response = await fetch(api, { mode: "cors", credentials: "omit" });
      if (!response.ok) return "";
      const data = await response.json();
      const link = data && data.response && Array.isArray(data.response.links) ? data.response.links[0] : null;
      return link && link.direct_download ? link.direct_download : "";
    } catch (_) {
      return "";
    }
  }

  async function openGameDownloadCard(card) {
    if (!card) return;
    if (!card.host || !card.host.landing) {
      startIndexedDownload(card.item, card.url);
      return;
    }
    if (card.host.id === "pixeldrain") {
      const id = (String(card.url).match(/pixeldrain\.com\/(?:u|l)\/([A-Za-z0-9_-]+)/i) || [])[1];
      if (id) {
        const direct = "https://pixeldrain.com/api/file/" + id + "?download";
        startIndexedDownload(Object.assign({}, card.item, { uris: [direct] }), direct);
        return;
      }
    }
    if (card.host.id === "mediafire") {
      toast("info", t("download.resolving"), card.host.name);
      const direct = await resolveMediaFire(card.url);
      if (direct) {
        startIndexedDownload(Object.assign({}, card.item, { uris: [direct] }), direct);
        return;
      }
    }
    const opened = openUrlInBrowser(card.url);
    toast(opened ? "info" : "warn", t("download.pageOpened"), card.host.name);
  }

  function gameDownloadCardList(kind) {
    const g = state.game;
    if (!g) return [];
    const cards = [];
    const seen = new Set();
    const push = (item, fallbackKind, fallbackSource) => {
      if (!item) return;
      const title = String(item.title || g.title || "");
      const uris = Array.isArray(item.uris) && item.uris.length
        ? item.uris
        : (item.url ? [item.url] : []);
      for (const raw of uris) {
        const url = downloadUri(raw);
        if (!url) continue;
        const key = title.toLocaleLowerCase("en-US") + "\n" + url;
        if (seen.has(key)) continue;
        seen.add(key);
        const size = indexedSizeLabel(item) || (Number(item.size) > 0 ? fmtBytes(item.size) : "");
        cards.push({
          title,
          url,
          host: downloadHostInfo(url),
          itemKind: item.itemKind || fallbackKind || "base",
          sourceName: item.sourceName || fallbackSource || downloadSourceName(item.sourceId) || "",
          size,
          date: uploadDateLabel(item),
          region: extractRegion(title),
          filename: item.filename || "",
          item: Object.assign({}, item, { uris: [raw] })
        });
      }
    };
    const options = g.downloadOptions || { versions: [], extras: [] };
    if (kind === "extras") {
      (options.extras || []).forEach((item) => push(item, item.itemKind || "dlc"));
    } else {
      (options.versions || []).forEach((item) => push(item, "base"));
      (g.catalogs || []).forEach((entry) => push({
        title: entry.title,
        url: entry.url,
        filename: entry.filename,
        system: entry.system,
        size: entry.size,
        sourceName: entry.source
      }, "base", entry.source));
    }
    return cards;
  }

  function gameDownloadCard(scope, index) {
    const list = scope === "extras" ? state.gameDlExtraCards : state.gameDlCards;
    return (list || [])[Number(index)] || null;
  }

  function fileNameFromUrl(url) {
    try {
      const parsed = new URL(url, location.href);
      const name = decodeURIComponent(parsed.pathname.split("/").filter(Boolean).pop() || "");
      return name ? safeFilename(name) : "";
    } catch (_) {
      return "";
    }
  }

  // Landing pages end in a share id or the word "file", so their URL tail is
  // never a filename — show the game title instead.
  function cardDisplayName(card) {
    const landing = Boolean(card.host && card.host.landing);
    if (!landing) {
      const file = card.filename || fileNameFromUrl(card.url);
      if (file && /\.[a-z0-9]{2,5}$/i.test(file)) return file;
    }
    return stripCatalogTitle(card.title) || card.title || card.filename
      || fileNameFromUrl(card.url) || "download";
  }

  function renderGameDownloadCard(card, index, scope) {
    const kind = card.itemKind === "update"
      ? t("download.kindUpdate")
      : card.itemKind === "dlc" ? t("download.kindDlc") : t("download.kindBase");
    const file = cardDisplayName(card);
    const hostBadge = card.host && card.host.name ? `<span class="badge">${esc(card.host.name)}</span>` : "";
    const source = card.sourceName && card.sourceName !== card.host.name
      ? `<span class="badge accent">${esc(card.sourceName)}</span>`
      : "";
    const landing = Boolean(card.host && card.host.landing);
    return `<article class="game-dl-card${landing ? " is-page" : ""}">
      <span class="game-dl-card-icon">${icon(landing ? "i-globe" : "i-download")}</span>
      <div class="game-dl-card-main">
        <div class="game-dl-card-title">${Engine.Bidi.title(file || card.title, "bidi-title")}</div>
        <div class="game-dl-card-meta">
          <span class="badge">${esc(kind)}</span>
          ${card.region ? Engine.Bidi.region(card.region, "badge bidi-region") : ""}
          ${card.size ? Engine.Bidi.size(card.size, "bidi-size") : ""}
          ${card.date ? `<span class="muted">${esc(card.date)}</span>` : ""}
          ${hostBadge}${source}
        </div>
      </div>
      <div class="game-dl-card-actions">
        <button class="btn btn-sm btn-primary" type="button" data-action="game-dl-card" data-scope="${esc(scope || "versions")}" data-index="${index}" title="${esc(landing ? t("download.openPage") : t("common.download"))}">${icon(landing ? "i-external" : "i-download")} ${esc(t("common.download"))}</button>
        <button class="icon-btn sm" type="button" data-action="game-dl-copy" data-scope="${esc(scope || "versions")}" data-index="${index}" title="${esc(t("download.copyLink"))}" aria-label="${esc(t("download.copyLink"))}">${icon("i-copy")}</button>
      </div>
    </article>`;
  }

  function renderGameDownloadCards(cards, scope) {
    if (!cards || !cards.length) return "";
    return `<div class="game-dl-grid">${cards.map((card, index) => renderGameDownloadCard(card, index, scope)).join("")}</div>`;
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
      // Show how many files this game got from each indexed JSON catalog, so
      // Redump / Rutracker Consoles read like real per-game sources.
      const count = live ? live.count : (catalog.type === "mothdex" ? mothdexCount
        : items.filter((entry) => entry.sourceId === "builtin:" + catalog.url).length);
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

  /* Writes a finished torrent file into the library folder, exactly like an
     HTTP download does, and registers it as a library item. Returning "" means
     "no folder" and the engine falls back to the browser download manager. */
  function torrentSaveHandler() {
    const root = state.roots.find((candidate) => candidate.handle && !candidate.demo);
    if (!root || !root.handle) return null;
    return async ({ name, size, blob }) => {
      if (root.permission !== "granted" && root.handle.requestPermission) {
        const permission = await root.handle.requestPermission({ mode: "readwrite" });
        if (permission !== "granted") throw new Error(t("scan.permission"));
      }
      const parts = String(name || "").split("/").filter(Boolean).map(safeFilename);
      const filename = parts.pop() || "download";
      const directory = await ensureDirectory(root.handle, parts);
      const finalName = await uniqueFilename(directory, filename);
      const fileHandle = await directory.getFileHandle(finalName, { create: true });
      const writable = await fileHandle.createWritable();
      await writable.write(blob);
      await writable.close();
      const path = parts.concat(finalName).join("/");
      registerDownloadedFile({ root, path, filename: finalName, size, title: "" });
      return path;
    };
  }

  function registerDownloadedFile({ root, path, filename, size, title, system }) {
    if (!root) return;
    const item = buildItem({
      id: (root.id || "local") + "|" + path,
      rootId: root.id,
      source: "download",
      filename,
      path,
      title: title || undefined,
      system: system || "",
      size: Number(size) || 0,
      isArchive: window.Systems.isArchive(filename)
    });
    if (!item.system || item.system === "unknown") item.system = system || item.system || "unknown";
    const existing = state.items.findIndex((entry) => entry.id === item.id);
    if (existing >= 0) {
      state.items[existing] = Object.assign({}, state.items[existing], item, {
        addedAt: state.items[existing].addedAt,
        favorite: state.items[existing].favorite
      });
    } else {
      state.items.push(item);
    }
    if (!state.demo) window.DB.putItems([item]).catch(() => undefined);
  }

  function wireTorrentEngine() {
    const engine = window.DownloadEngine;
    if (!engine || typeof engine.on !== "function" || state.torrentWired) return;
    state.torrentWired = true;
    const tick = () => scheduleDownloadsRefresh();
    engine.on("status", tick);
    engine.on("progress", tick);
    engine.on("complete", (status) => {
      const saved = status && Array.isArray(status.savedFiles) ? status.savedFiles : [];
      if (saved.length) {
        // The engine already wrote the bytes through torrentSaveHandler; the
        // library item is registered there, so only refresh what is on screen.
        renderShell();
        if (state.view === "library" || state.view === "dashboard") renderView();
      }
      tick();
    });
    engine.on("error", (payload) => {
      const error = payload && payload.error;
      if (error) toast("error", t("torrent.failed"), String(error.message || error));
      tick();
    });
  }

  /* Adds a magnet/.torrent entry to the ordinary Downloads list. */
  async function startTorrentDownload(url, title, rootId, meta) {
    if (nativeEngine()) return startNativeTorrent(url, title, rootId, meta);
    const engine = window.DownloadEngine;
    const magnet = isTorrentUrl(url) ? String(url).trim() : "";
    if (!magnet) {
      toast("error", t("torrent.failed"), t("downloads.urlHint"));
      return null;
    }
    if (!engine || typeof engine.create !== "function") {
      toast("error", t("torrent.missing"), t("torrent.missingHint"));
      return null;
    }
    if (typeof window.WebTorrent !== "function") {
      // Load the 213 KB WebTorrent bundle only when in-browser torrents are
      // actually used; the merged desktop app never needs it.
      try {
        const module = await import("./assets/webtorrent.bundle.js");
        window.WebTorrent = module.default || module;
      } catch (_) { /* reported below as missing */ }
    }
    if (typeof window.WebTorrent !== "function") {
      toast("error", t("torrent.missing"), t("torrent.missingHint"));
      return null;
    }
    wireTorrentEngine();
    try {
      const task = engine.create({
        url: magnet,
        name: title || "",
        kind: "torrent",
        sourceName: (meta && meta.sourceName) || "",
        system: (meta && meta.system) || "",
        saveFile: torrentSaveHandler() || undefined
      });
      if (typeof task.save === "function") await task.save();
      engine.start(task.id).catch((error) => {
        toast("error", t("torrent.failed"), String((error && error.message) || error));
      });
      toast("success", t("torrent.added"), title || "");
      if (state.view !== "downloads") navigate("downloads");
      else scheduleDownloadsRefresh();
      return task;
    } catch (error) {
      toast("error", t("torrent.failed"), String((error && error.message) || error));
      return null;
    }
  }

  function torrentDisplayTitle(url) {
    try {
      const params = new URLSearchParams(String(url || "").split("?")[1] || "");
      return params.get("dn") || "";
    } catch (_) {
      return "";
    }
  }

  async function finishNativeTorrent(job, native) {
    const engine = nativeEngine();
    const root = state.roots.find((entry) => entry.id === job.rootId && isNativeRoot(entry));
    job.status = "done";
    job.finishedAt = Date.now();
    job.speed = 0;
    job.error = "";
    if (native && native.name) {
      if (!job.title || job.title === job.url) job.title = native.name;
      job.filename = native.name;
    }
    job.received = job.total || Number(native && native.total) || job.received || 0;
    const name = String((native && native.name) || job.filename || "").replace(/\\/g, "/").replace(/^\/+|\/+$/g, "");
    const registered = [];
    if (root && engine) {
      try {
        const files = await engine.scan(root.nativePath);
        let matched = files.filter((file) => {
          const path = String(file.path || "").replace(/\\/g, "/");
          return path === name || (name && path.startsWith(name + "/")) || (file.filename && file.filename === name);
        });
        if (!matched.length) {
          const since = Number(job.addedAt) || 0;
          matched = files.filter((file) => Number(file.modified) >= since - 5000 &&
            !state.items.some((entry) => entry.rootId === root.id && entry.path === file.path));
        }
        for (const file of matched) {
          const path = String(file.path || "").replace(/\\/g, "/");
          const filename = String(file.filename || path.split("/").pop() || "");
          if (!path || !filename || !isGameFile(filename)) continue;
          let system = window.Systems.detectPath(path.split("/").slice(0, -1), null);
          if (!system) system = window.Systems.detectExtension(window.Systems.extensionOf(filename)) || "unknown";
          const item = buildItem({
            id: root.id + "|" + path,
            rootId: root.id,
            source: "download",
            filename,
            path,
            system,
            size: Number(file.size) || 0,
            lastModified: Number(file.modified) || 0,
            isArchive: window.Systems.isArchive(filename)
          });
          const existing = state.items.findIndex((entry) => entry.id === item.id);
          if (existing >= 0) {
            state.items[existing] = Object.assign({}, state.items[existing], item, {
              addedAt: state.items[existing].addedAt,
              favorite: state.items[existing].favorite
            });
          } else {
            state.items.push(item);
          }
          registered.push(item);
        }
        if (registered.length) {
          if (!state.demo) await window.DB.putItems(registered).catch(() => undefined);
          job.savedPath = registered[0].path;
        }
      } catch (_) { /* best-effort registration */ }
    }
    try { await saveDownloadJob(job); } catch (_) { /* ignore */ }
    toast("success", t("toast.downloadDone"), job.savedPath || job.title || job.filename || "");
    renderShell();
    if (state.view === "library" || state.view === "dashboard") renderView();
    refreshDownloadsView();
  }

  function ensureNativeTorrentPolling() {
    if (state.nativeTorrentTimer) return;
    const tick = async () => {
      state.nativeTorrentTimer = 0;
      const engine = nativeEngine();
      if (!engine) return;
      let list = [];
      try { list = await engine.listTorrents(); } catch (_) { list = []; }
      const byId = new Map((list || []).map((entry) => [entry.id, entry]));
      let active = false;
      let changed = false;
      for (const job of state.downloads.slice()) {
        if (!job || !job.torrent || !job.nativeTorrentId) continue;
        if (!["queued", "downloading", "paused"].includes(job.status)) continue;
        const native = byId.get(job.nativeTorrentId);
        if (!native) {
          job.status = "error";
          job.error = job.error || t("downloads.sessionLost");
          job.speed = 0;
          job.finishedAt = Date.now();
          await saveDownloadJob(job).catch(() => undefined);
          changed = true;
          continue;
        }
        job.received = Number(native.downloaded) || job.received || 0;
        if (Number(native.total)) job.total = Number(native.total);
        job.speed = Number(native.speed_bps) || 0;
        job.peers = Math.max(0, Number(native.peers) || 0);
        job.seeds = Math.max(0, Number(native.seeds) || 0);
        if (native.name) {
          if (!job.title || job.title === job.url) job.title = native.name;
          job.filename = native.name;
        }
        const status = String(native.status || "");
        if (status === "queued" || status === "downloading") {
          job.status = status;
          active = true;
          changed = true;
        } else if (status === "paused") {
          job.status = "paused";
          job.speed = 0;
          changed = true;
          await saveDownloadJob(job).catch(() => undefined);
        } else if (status === "done") {
          await finishNativeTorrent(job, native);
          changed = true;
        } else if (status === "error" || status === "cancelled") {
          job.status = status === "error" ? "error" : "cancelled";
          job.error = status === "error" ? (native.error || t("torrent.failed")) : "";
          job.speed = 0;
          job.finishedAt = Date.now();
          await saveDownloadJob(job).catch(() => undefined);
          if (status === "error") toast("error", t("torrent.failed"), job.error);
          changed = true;
        }
      }
      if (changed) {
        refreshDownloadsView();
        renderShell();
      }
      if (active) state.nativeTorrentTimer = window.setTimeout(tick, 600);
    };
    state.nativeTorrentTimer = window.setTimeout(tick, 500);
  }

  async function startNativeTorrent(url, title, rootId, meta) {
    const engine = nativeEngine();
    if (!engine) return null;
    let root = state.roots.find((entry) => entry.id === rootId && isNativeRoot(entry));
    if (!root || !root.nativePath) {
      root = await ensureDefaultGamesRoot();
    }
    if (!root || !root.nativePath) {
      toast("error", t("torrent.failed"), t("downloads.noRoot"));
      return null;
    }
    const payload = { directory: root.nativePath };
    if (/^magnet:\?/i.test(String(url || ""))) payload.magnet = String(url).trim();
    else payload.torrent_url = String(url).trim();
    try {
      const id = await engine.startTorrent(payload);
      if (!id) throw new Error("native core returned no torrent id");
      const job = {
        id: `native-${id}`,
        nativeTorrentId: id,
        torrent: true,
        kind: "torrent",
        title: title || torrentDisplayTitle(url) || url,
        url: String(url || ""),
        filename: "",
        system: (meta && meta.system) || "",
        sourceName: (meta && meta.sourceName) || "",
        rootId: root.id,
        status: "downloading",
        received: 0,
        total: 0,
        speed: 0,
        peers: 0,
        seeds: 0,
        error: "",
        addedAt: Date.now(),
        finishedAt: 0,
        savedPath: ""
      };
      state.downloads.unshift(job);
      await saveDownloadJob(job);
      ensureNativeTorrentPolling();
      toast("success", t("torrent.added"), job.title || "");
      if (state.view !== "downloads") navigate("downloads");
      else scheduleDownloadsRefresh();
      return job;
    } catch (error) {
      toast("error", t("torrent.failed"), (error && error.message) || String(error));
      return null;
    }
  }

  function startInAppTorrent(url, title, meta) {
    return startTorrentDownload(url, title, (meta && meta.rootId) || "", meta);
  }

  /* Restores torrent rows from IndexedDB so they show up in Downloads after a
     restart, and resumes the ones that were still transferring. */
  async function initTorrentDownloads() {
    const engine = window.DownloadEngine;
    if (!engine || typeof engine.restore !== "function") return;
    wireTorrentEngine();
    let rows = [];
    try { rows = await engine.restore(); } catch (_) { rows = []; }
    if (!Array.isArray(rows) || !rows.length) return;
    const handler = torrentSaveHandler();
    const resumeIds = [];
    for (const row of rows) {
      if (handler && typeof engine.setSaveHandler === "function") engine.setSaveHandler(row.id, handler);
      const task = typeof engine.get === "function" ? engine.get(row.id) : null;
      if (task && task.resumeOnBoot) resumeIds.push(row.id);
    }
    scheduleDownloadsRefresh();
    for (const taskId of resumeIds) {
      window.setTimeout(() => {
        const task = engine.get(taskId);
        if (!task) return;
        engine.start(taskId).catch(() => undefined);
      }, 600);
    }
  }

  function itemSourceName(item, link) {
    const direct = (link && link.source_name) || (item && item.sourceName) || "";
    if (direct) return String(direct);
    const id = item && item.sourceId;
    if (!id) return "";
    const name = downloadSourceName(id);
    return name && name !== id ? name : "";
  }

  function startIndexedDownload(item, uri) {
    const link = (item && item.link) || {};
    const url = downloadUri(uri || link.url || (item && item.uris || [])[0] || "");
    if (!url || !item) return;
    const platform = item.platform || item.detectedPlatform || "";
    const systemId = resolveKnownPlatformId(platform);
    const sourceName = itemSourceName(item, link);
    const kind = item.itemKind === "update" ? "update" : item.itemKind === "dlc" ? "dlc" : "game";
    // Torrent links stay inside ROM Shelf instead of opening the system's
    // "choose an app" dialog for magnet: links.
    if (/^magnet:/i.test(url) || /\.torrent($|\?)/i.test(url)) {
      startInAppTorrent(url, item.title || "", { sourceName, system: systemId, kind });
      return;
    }
    const options = state.roots.filter((root) => (root.handle || isNativeRoot(root)) && !root.demo);
    const job = {
      id: uid(),
      url,
      title: item.title || "",
      filename: safeFilename(link.filename || item.filename || filenameFromResponse(new Response(), url)),
      system: downloadSystemId(platform),
      kind,
      rootId: "",
      overwrite: false,
      status: "queued",
      received: 0,
      total: parseByteSize(link.size) || parseByteSize(item.sizeBytes) || parseByteSize(item.fileSize) || parseByteSize(link.size_str || item.sizeStr) || 0,
      estimatedTotal: parseByteSize(link.size) || parseByteSize(item.sizeBytes) || parseByteSize(item.fileSize) || parseByteSize(link.size_str || item.sizeStr) || 0,
      size_str: link.size_str || item.sizeStr || "",
      sourceName,
      sourceUrl: link.source_url || item.sourceUrl || "",
      speed: 0,
      error: "",
      addedAt: Date.now(),
      finishedAt: 0,
      savedPath: ""
    };
    state.downloads.unshift(job);
    // Tear down the options dialog when it is open. A card started from the
    // game page has no options dialog; the view switch below closes that modal.
    if (state.downloadModal) {
      state.downloadModal = null;
      closeModal();
    }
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
      <details class="game-more-sources">
        <summary>
          ${icon("i-globe")}
          <span>${esc(t("game.moreSources"))}</span>
          <span class="badge">${fmtNum(GAME_WEB_SOURCES.length + BUILTIN_CATALOGS.length)}</span>
          <span class="game-more-sources-toggle">${icon("i-chevron-down")}</span>
        </summary>
        <p class="pane-note">${esc(t("game.moreSourcesHint"))}</p>
        ${renderGameDownloadSources()}
        <section class="panel game-panel game-web-sources">
          <div class="panel-head"><div class="panel-title">${icon("i-search")} ${esc(t("game.webSearch"))}</div></div>
          ${gameWebSourcesMarkup(g, {
            titleKey: "game.webSearch",
            hintKey: "game.webSearchHint",
            platform: g.system ? (INDEX_PLATFORM_LABELS[g.system] || systemName(g.system)) : ""
          })}
        </section>
        ${renderGameCatalogStatus(g)}
      </details>`;
  }

  function renderGameCatalogStatus(game) {
    const statuses = (game && game.catalogStatus) || [];
    if (!statuses.length) return "";
    const failed = statuses.filter((entry) => !entry.ok);
    return `<section class="classic-disc game-catalog-status">
      <h4>${icon("i-database")} ${esc(t("game.catalogStatus"))} ${failed.length ? `<span class="badge danger">${fmtNum(failed.length)}</span>` : ""}</h4>
      <div class="game-source-list">${statuses.map((entry) => `
        <a class="game-source-row${entry.ok ? "" : " is-error"}" href="${esc(entry.url)}" target="_blank" rel="noopener noreferrer" title="${esc(entry.url)}">
          <span class="game-source-icon">${icon("i-database")}</span>
          <span class="game-source-body">
            <strong>${esc(entry.name)}</strong>
            <small>${esc(entry.ok ? t("game.catalogCount", { count: fmtNum(entry.count) }) : t("game.catalogBlocked"))}</small>
          </span>
          <span class="game-source-open">${icon(entry.ok ? "i-check" : "i-external")}</span>
        </a>`).join("")}</div>
      ${failed.length ? `<p class="pane-note">${esc(t("game.catalogBlockedHint"))}</p>
        <button class="btn btn-sm" type="button" data-action="game-catalog-retry">${icon("i-refresh")} ${esc(t("game.catalogRetry"))}</button>` : ""}
    </section>`;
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

  function saveSearchTitleVariants(game) {
    const raw = String((game && (game.baseTitle || game.title)) || "").trim();
    const list = [];
    const add = (value) => {
      const v = String(value || "").replace(/\s+/g, " ").trim();
      if (v && v.length >= 2 && !list.some((x) => x.toLowerCase() === v.toLowerCase())) list.push(v);
    };
    add(raw);
    add(raw.replace(/\s*[-–—:]\s*(randomizer|hack|rom hack|beta|demo|prototype).*$/i, ""));
    add(raw.replace(/\b(randomizer|rom\s*hack|hack|beta|demo|prototype|rev\s*\d+|v\d+(?:\.\d+)*)\b/gi, " ").replace(/\s+/g, " "));
    const colon = raw.split(/\s*[:–—]\s*/)[0];
    if (colon && colon !== raw) add(colon);
    return list.slice(0, 3);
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
      const variants = saveSearchTitleVariants(game);
      const searchVariants = async (kind) => {
        let items = [];
        let errors = [];
        for (const title of variants) {
          const variant = title === game.title ? game : Object.assign({}, game, { title, baseTitle: title });
          const result = kind === "saves"
            ? await SAVE_SEARCH.searchSaves(variant)
            : await SAVE_SEARCH.searchCheats(variant);
          items = items.concat((result && result.items) || []);
          errors = errors.concat((result && result.errors) || []);
          if (items.length) break;
        }
        const seen = new Set();
        items = items.filter((item) => {
          const id = String((item && (item.url || item.link || item.title || item.name)) || "");
          if (!id || seen.has(id)) return false;
          seen.add(id);
          return true;
        });
        return { items, errors };
      };
      entry = { saves: searchVariants("saves"), cheats: searchVariants("cheats") };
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
    const extraCards = gameDownloadCardList("extras");
    state.gameDlExtraCards = extraCards;
    if (!local.length && !remote.length && !extraCards.length) return `<p class="muted">${esc(t("game.noDlc"))}</p>`;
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
      ${extraCards.length ? renderGameDownloadCards(extraCards, "extras") : ""}`;
  }

  function renderGameVersions() {
    const g = state.game;
    if (!g) return "";
    const local = gameLocalVersions().filter((entry) => !g.region || regionCode(entry.region) === g.region);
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
    // Every online file becomes one card with one download button. Direct
    // files start the app download; host pages (gofile, mediafire, …) try a
    // direct resolve first and otherwise open for the person.
    const cards = gameDownloadCardList("versions").filter((card) => {
      if (!g.region) return true;
      if (card.item && (card.item.liveMothdex || card.item.sourceId === "mothdex-live")) return true;
      return !card.region || regionCode(card.region) === g.region;
    });
    state.gameDlCards = cards;
    if (cards.length) {
      html += `<h4>${esc(t("download.availableFiles"))} <span class="badge">${fmtNum(cards.length)}</span></h4>`
        + renderGameDownloadCards(cards, "versions");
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
    g.catalogStatus = [];
    const catalogSources = state.catalogs.concat(BUILTIN_CATALOGS.map((c) => ({ id: "builtin:" + c.url, name: c.name, url: c.url })));
    for (const catalog of catalogSources) {
      try {
        const items = await loadCatalog(catalog);
        const matched = items
          .filter((entry) => catalogEntryMatchesGame(entry, g))
          .map((entry) => Object.assign({}, entry, { source: catalog.name }));
        g.catalogs = g.catalogs.concat(matched);
        g.catalogStatus.push({ name: catalog.name, url: catalog.url, ok: true, count: matched.length });
      } catch (error) {
        g.catalogStatus.push({
          name: catalog.name,
          url: catalog.url,
          ok: false,
          error: String((error && error.message) || error || "")
        });
      }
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
    const root = state.roots.find((entry) => isNativeRoot(entry) && !entry.demo) ||
      state.roots.find((entry) => entry.handle && !entry.demo) ||
      state.roots.find((entry) => !entry.demo);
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
    const roots = state.roots.filter((root) => (root.handle || isNativeRoot(root)) && !root.demo && !root.folderMode);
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
    if (id === "romshelf") {
      return `<svg class="design-preview-svg" viewBox="0 0 280 164" fill="none" aria-hidden="true">
        <defs>
          <linearGradient id="dp-rs-bg" x1="0" y1="0" x2="280" y2="164" gradientUnits="userSpaceOnUse">
            <stop offset="0" stop-color="#10141c"/><stop offset="1" stop-color="#0b0e13"/>
          </linearGradient>
          <linearGradient id="dp-rs-accent" x1="0" y1="0" x2="120" y2="0" gradientUnits="userSpaceOnUse">
            <stop offset="0" stop-color="#6ea8ff"/><stop offset="1" stop-color="#4b86e0"/>
          </linearGradient>
        </defs>
        <rect width="280" height="164" rx="10" fill="url(#dp-rs-bg)"/>
        <rect x="0" y="0" width="280" height="160" rx="10" fill="none" stroke="rgba(255,255,255,0.06)"/>
        <rect x="8" y="8" width="58" height="148" rx="8" fill="#141821" stroke="#262d38"/>
        <rect x="14" y="14" width="46" height="8" rx="4" fill="#6ea8ff"/>
        <rect x="14" y="30" width="46" height="12" rx="5" fill="#1f2a3a"/>
        <rect x="18" y="34" width="26" height="4" rx="2" fill="#e8eaf0"/>
        <rect x="14" y="48" width="46" height="10" rx="5" fill="transparent"/>
        <rect x="18" y="51" width="30" height="4" rx="2" fill="#a8b0bd"/>
        <rect x="14" y="62" width="46" height="10" rx="5" fill="transparent"/>
        <rect x="18" y="65" width="22" height="4" rx="2" fill="#a8b0bd"/>
        <rect x="74" y="8" width="198" height="16" rx="6" fill="#101319" stroke="#262d38"/>
        <rect x="82" y="13" width="58" height="6" rx="3" fill="#a8b0bd" opacity="0.7"/>
        <rect x="222" y="11" width="42" height="10" rx="5" fill="#1f3a5c"/>
        <rect x="74" y="32" width="60" height="76" rx="10" fill="#1b2029" stroke="#262d38"/>
        <rect x="80" y="38" width="48" height="52" rx="6" fill="#223048"/>
        <rect x="80" y="95" width="38" height="5" rx="2.5" fill="#e8eaf0"/>
        <rect x="80" y="103" width="24" height="3" rx="1.5" fill="#a8b0bd"/>
        <rect x="142" y="32" width="60" height="76" rx="10" fill="#1b2029" stroke="#262d38"/>
        <rect x="148" y="38" width="48" height="52" rx="6" fill="#322744"/>
        <rect x="148" y="95" width="42" height="5" rx="2.5" fill="#e8eaf0"/>
        <rect x="148" y="103" width="28" height="3" rx="1.5" fill="#a8b0bd"/>
        <rect x="210" y="32" width="60" height="76" rx="10" fill="#1b2029" stroke="#262d38"/>
        <rect x="216" y="38" width="48" height="52" rx="6" fill="#243a33"/>
        <rect x="216" y="95" width="34" height="5" rx="2.5" fill="#e8eaf0"/>
        <rect x="216" y="103" width="20" height="3" rx="1.5" fill="#a8b0bd"/>
        <rect x="74" y="116" width="198" height="40" rx="10" fill="#1b2029" stroke="#262d38"/>
        <rect x="84" y="126" width="64" height="6" rx="3" fill="#e8eaf0"/>
        <rect x="84" y="138" width="112" height="4" rx="2" fill="#a8b0bd" opacity="0.7"/>
        <rect x="84" y="146" width="160" height="4" rx="2" fill="#262d38"/>
        <rect x="84" y="146" width="96" height="4" rx="2" fill="url(#dp-rs-accent)"/>
      </svg>`;
    }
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
    const activeDesign = ["romshelf", "m3", "win11", "glass"].includes(settings.design) ? settings.design : "romshelf";
    const designs = [
      { id: "romshelf", badge: "ROM Shelf" },
      { id: "m3", badge: "Material 3" },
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
            <div class="setting-copy"><strong>${esc(t("settings.animations"))}</strong><small>${esc(t("settings.animationsHint"))}</small></div>
            <div class="setting-control">
              <label class="switch">
                <input type="checkbox" data-setting="animations" ${settings.animations !== false ? "checked" : ""}>
                <span class="switch-track" aria-hidden="true"></span>
              </label>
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
          <div class="setting-row provider-row">
            <div class="setting-copy"><strong>${esc(t("settings.dataSource"))}</strong><small>${esc(t("settings.dataSourceHint"))}</small></div>
            <div class="setting-control"><span class="badge accent">${icon("i-shield")} ${esc(t("settings.noLogin"))}</span></div>
          </div>
          <div class="provider-chain" aria-label="${esc(t("settings.dataSource"))}">
            <span class="provider-pill">SteamGridDB</span>
            <span class="provider-arrow" aria-hidden="true">→</span>
            <span class="provider-pill">TheGamesDB</span>
            <span class="provider-arrow" aria-hidden="true">→</span>
            <span class="provider-pill">LaunchBox</span>
            <small>${esc(t("settings.autoDataHint"))}</small>
          </div>
          <div class="provider-chain cache-status-line" aria-live="polite">
            <small id="cacheStatusDetail">${esc(t("settings.cacheChecking"))}</small>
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

        ${adminConfigured() ? `<section class="settings-section wide">
          <h3><span class="section-num">04</span> ${icon("i-sparkles")} ${esc(t("settings.admin"))}</h3>
          <p class="setting-design-hint">${esc(t("settings.adminHint"))}</p>
          <div class="setting-row">
            <div class="setting-copy"><strong>${esc(t("settings.adminTelemetry"))}</strong><small>${esc(t("settings.adminTelemetryHint"))}</small></div>
            <div class="setting-control"><label class="switch" title="${esc(t("settings.adminTelemetry"))}"><input type="checkbox" data-setting="adminTelemetry" aria-label="${esc(t("settings.adminTelemetry"))}" ${settings.adminTelemetry !== false ? "checked" : ""}><span class="switch-track" aria-hidden="true"></span></label></div>
          </div>
          <div class="setting-row">
            <div class="setting-copy"><strong>${esc(t("settings.adminFeedback"))}</strong><small>${esc(t("settings.adminFeedbackHint"))}</small></div>
            <div class="setting-control">
              <select class="select" id="adminFeedbackCategory" aria-label="${esc(t("settings.adminCategory"))}">
                ${[["general", "settings.adminCategory.general"], ["bug", "settings.adminCategory.bug"], ["idea", "settings.adminCategory.idea"], ["content", "settings.adminCategory.content"], ["performance", "settings.adminCategory.performance"]].map(([value, key]) => `<option value="${value}">${esc(t(key))}</option>`).join("")}
              </select>
            </div>
          </div>
          <div class="admin-feedback-box">
            <textarea class="input admin-feedback-message" id="adminFeedbackMessage" rows="3" maxlength="4000" placeholder="${esc(t("settings.adminFeedbackPlaceholder"))}"></textarea>
            <div class="settings-actions">
              <button class="btn btn-sm btn-primary" type="button" data-action="admin-feedback-send">${icon("i-send")} ${esc(t("settings.adminFeedbackSend"))}</button>
              <span class="badge" id="adminStatus">${esc(state.adminStatus || "")}</span>
            </div>
          </div>
          <p class="setting-design-hint">${esc(t("settings.adminNote"))}</p>
        </section>` : ""}

        <section class="settings-section wide">
          <h3><span class="section-num">05</span> ${icon("i-logo")} ${esc(t("settings.about"))}</h3>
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
              ${nativeEngine() ? `<span class="badge accent">${esc(t("settings.nativeEngine"))}</span>` : ""}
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
     Optional admin backend (Supabase free plan) — anonymous diagnostics,
     feedback, and public remote configuration. No user library is uploaded.
     ------------------------------------------------------------------------ */

  function adminConfigured() {
    return Boolean(window.RomShelfAdmin && window.RomShelfAdmin.isConfigured
      && window.RomShelfAdmin.isConfigured());
  }

  function adminErrorText(error) {
    const code = error && error.code;
    if (code === "admin-config") return t("settings.adminNotConfigured");
    if (code === "admin-message") return t("settings.adminNeedMessage");
    if (code === "rate") return t("settings.adminRate");
    return (error && (error.message || String(error))) || t("settings.adminFailed");
  }

  async function refreshCacheStatusUI() {
    const node = $("#cacheStatusDetail");
    if (!node) return;
    const providers = window.RomShelfGameProviders;
    const stats = providers && typeof providers.stats === "function" ? providers.stats() : null;
    let backend = "";
    const providerApi = window.RomShelfGameProviders;
    const statusEndpoints = providerApi && typeof providerApi.endpointCandidates === "function"
      ? providerApi.endpointCandidates("cache-status")
      : ["/api/cache-status", "https://rom-shelf.vercel.app/api/cache-status"];
    for (const endpoint of statusEndpoints) {
      try {
        const response = await fetch(endpoint, { headers: { Accept: "application/json" }, cache: "no-store" });
        if (!response.ok) continue;
        const data = await response.json();
        backend = data && data.enabled ? String(data.backend || "") : "";
        break;
      } catch (_) { /* try next endpoint */ }
    }
    if (!node.isConnected) return;
    const labels = window.I18N && Array.isArray(window.I18N.locales) ? null : null;
    const backendLabel = backend === "blob" ? t("settings.cacheBackendBlob")
      : backend === "supabase" ? t("settings.cacheBackendSupabase")
        : t("settings.cacheBackendOff");
    const session = stats
      ? " • " + t("settings.cacheSession", { hits: fmtNum(stats.hits || 0), stored: fmtNum(stats.stored || 0) })
      : "";
    node.textContent = t("settings.cacheStatus", { backend: backendLabel }) + session;
  }

  function setAdminStatus(message) {
    state.adminStatus = message || "";
    const node = $("#adminStatus");
    if (node) node.textContent = state.adminStatus;
  }

  function showAdminAnnouncement(value) {
    const text = typeof value === "string" ? value : (value && typeof value.text === "string" ? value.text : "");
    if (!text) return;
    const banner = $("#adminBanner");
    if (!banner) return;
    const rawHref = value && typeof value === "object" && typeof value.url === "string" ? value.url : "";
    const href = /^https?:\/\//i.test(rawHref) ? rawHref : "";
    banner.innerHTML = `<span class="admin-banner-icon">${icon("i-sparkles")}</span><span class="admin-banner-text">${esc(text)}</span>${href ? `<a class="btn btn-sm" href="${esc(href)}" target="_blank" rel="noopener noreferrer">${esc(t("settings.adminBannerMore"))}</a>` : ""}<button class="btn btn-sm btn-ghost" type="button" data-action="admin-banner-close">${esc(t("settings.adminBannerClose"))}</button>`;
    banner.hidden = false;
  }

  function initAdminBackend() {
    const Admin = window.RomShelfAdmin;
    if (!Admin) return;
    Admin.setTelemetryEnabled(state.settings.adminTelemetry === true);
    Admin.setContext({ version: VERSION, locale: (state.settings && state.settings.locale) || "en" });
    Admin.track("app_open", { systems: Object.keys(SYSTEM_SPECS || {}).length, view: state.view });
    if (!Admin.isConfigured || !Admin.isConfigured() || !Admin.loadConfig) return;
    Admin.loadConfig().then((config) => {
      if (config && config.announcement) showAdminAnnouncement(config.announcement);
    }).catch(() => {});
  }

  async function adminSendFeedback() {
    const Admin = window.RomShelfAdmin;
    const messageField = $("#adminFeedbackMessage");
    const categoryField = $("#adminFeedbackCategory");
    const message = messageField ? messageField.value.trim() : "";
    if (!message) {
      const text = t("settings.adminNeedMessage");
      setAdminStatus(text);
      toast("info", t("settings.admin"), text);
      return;
    }
    if (!Admin || !Admin.isConfigured || !Admin.isConfigured()) {
      const text = t("settings.adminNotConfigured");
      setAdminStatus(text);
      toast("error", t("settings.adminFailed"), text);
      return;
    }
    try {
      setAdminStatus(t("settings.adminWorking"));
      await Admin.sendFeedback(categoryField ? categoryField.value : "general", message);
      if (messageField) messageField.value = "";
      setAdminStatus(t("settings.adminSent"));
      toast("success", t("settings.admin"), t("settings.adminSent"));
    } catch (error) {
      const text = adminErrorText(error);
      setAdminStatus(text);
      toast("error", t("settings.adminFailed"), text);
    }
  }

  /* ------------------------------------------------------------------------
     Item drawer  /* ------------------------------------------------------------------------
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
          ${!state.fileCache.has(item.id) && !(root && (root.handle || isNativeRoot(root))) ? `<div class="note warn">${icon("i-alert")}<span>${esc(t("detail.fileMissing"))} ${esc(t("detail.reimport"))}</span></div>` : ""}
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
    if (!root) return null;
    if (isNativeRoot(root)) {
      try {
        const blob = await nativeEngine().readFile(nativeFullPath(root, item.path || item.filename));
        const file = new File([blob], item.filename || "file", {
          type: blob.type || "application/octet-stream",
          lastModified: Number(item.lastModified) || Date.now()
        });
        state.fileCache.set(item.id, file);
        return file;
      } catch (_) {
        return null;
      }
    }
    if (!root.handle) return null;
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
    if (state.session && state.session.game) {
      delete state.session.game;
      persistSession();
    }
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
    const itemRoot = state.roots.find((entry) => entry.id === item.rootId);
    const nativeRoot = isNativeRoot(itemRoot) ? itemRoot : null;
    let file = null;
    if (!nativeRoot) {
      file = await getFileForItem(item);
      if (!file) {
        toast("warn", t("detail.fileMissing"), t("detail.reimport"));
        return;
      }
    }
    const root = nativeRoot || state.roots.find((entry) => entry.id === item.rootId && entry.handle);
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

          if (nativeRoot && nativeEngine()) {
            try {
              let relativeBase = null;
              let destination = "";
              if (choice === "same") {
                relativeBase = item.dir || "";
                destination = nativeFullPath(nativeRoot, relativeBase);
              } else if (choice === "system") {
                relativeBase = nativeRoot.scope === "system" && nativeRoot.system === targetSystem
                  ? ""
                  : window.Systems.folderFor(targetSystem);
                destination = nativeFullPath(nativeRoot, relativeBase);
              } else {
                const picked = await nativeEngine().pickFolder();
                if (!picked || !picked.path) {
                  if (button) button.disabled = false;
                  if (progress) progress.textContent = "";
                  return;
                }
                destination = picked.path;
              }
              if (progress) progress.textContent = t("detail.extracting");
              const result = await nativeEngine().extract(
                nativeFullPath(nativeRoot, item.path || item.filename),
                destination,
                overwrite
              );
              if (result.errors && result.errors.length) {
                toast("warn", t("detail.extractError"), result.errors[0]);
              }
              closeModal();
              const message = t("detail.extractDone", { count: fmtNum(result.extracted || 0) });
              toast("success", message, result.skipped ? t("detail.extractSkipped", { count: fmtNum(result.skipped) }) : "");
              if (relativeBase !== null) {
                await scanRoot(nativeRoot.id);
              } else {
                renderShell();
                renderView();
              }
              if (state.selectedId === item.id) openItem(item.id);
            } catch (error) {
              if (button) button.disabled = false;
              if (progress) progress.textContent = "";
              toast("error", t("toast.extractError"), (error && error.message) || String(error));
            }
            return;
          }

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
    const itemRoot = state.roots.find((entry) => entry.id === item.rootId);
    const text = isNativeRoot(itemRoot) ? nativeFullPath(itemRoot, item.path) : item.path;
    try {
      await navigator.clipboard.writeText(text);
      toast("success", t("toast.copied"));
    } catch (_) {
      const area = document.createElement("textarea");
      area.value = text;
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
    } else if (isNativeRoot(root)) {
      try {
        names = await nativeEngine().listFolders(root.nativePath);
        root.folders = names;
        await persistRoot(root);
      } catch (_) {
        /* Keep cached names if the folder is temporarily unavailable. */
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
    if (nativeEngine()) {
      let picked;
      try {
        picked = await nativeEngine().pickFolder();
      } catch (error) {
        toast("error", t("toast.permission"), (error && error.message) || String(error));
        return;
      }
      if (!picked || !picked.path) return;
      const nativePath = String(picked.path);
      const name = picked.name || nativePath.split(/[\\/]/).filter(Boolean).pop() || t("roots.local");
      const root = {
        id: uid(),
        name,
        nativePath,
        scope: "roms",
        system: "",
        addedAt: Date.now(),
        lastScanAt: 0,
        permission: "granted",
        itemCount: 0,
        totalSize: 0,
        folders: [],
        folderMode: false
      };
      state.roots.push(root);
      await persistRoot(root);
      renderShell();
      renderView();
      toast("success", t("toast.rootAdded"), name);
      await scanRoot(root.id);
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
    if (isNativeRoot(root)) {
      root.permission = "granted";
      await persistRoot(root);
      if (root.folderMode) await showRootFolders(rootId);
      else await scanRoot(rootId);
      return;
    }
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

  async function scanNativeRoot(root) {
    if (state.scan.active) {
      toast("info", t("scan.scanning", { name: state.scan.name }));
      return;
    }
    state.scan = { active: true, rootId: root.id, name: root.name, found: 0, current: root.nativePath || "", cancelled: false, totalSize: 0 };
    updateScanBar();
    let files;
    try {
      files = await nativeEngine().scan(root.nativePath);
    } catch (error) {
      state.scan.active = false;
      updateScanBar();
      toast("error", t("scan.error"), (error && error.message) || String(error));
      return;
    }
    if (state.scan.cancelled) {
      state.scan.active = false;
      updateScanBar();
      toast("warn", t("scan.cancelled"));
      return;
    }
    const existing = new Map(state.items.filter((entry) => entry.rootId === root.id).map((entry) => [entry.id, entry]));
    const seen = new Set();
    const collected = [];
    let lastTick = 0;
    for (const entry of files) {
      if (state.scan.cancelled) break;
      const path = String(entry.path || "").replace(/\\/g, "/");
      const filename = String(entry.filename || path.split("/").pop() || "");
      if (!path || !filename || !isGameFile(filename)) continue;
      const ext = window.Systems.extensionOf(filename);
      const isSaveFile = SAVE_EXTENSIONS.has(ext);
      const isCheatFile = CHEAT_EXTENSIONS.has(ext);
      const folders = [root.name].concat(path.split("/").slice(0, -1));
      let system = window.Systems.detectPath(folders, null) || window.Systems.detectFolder(root.name);
      if (!system) system = window.Systems.detectExtension(ext) || "unknown";
      const parentName = folders[folders.length - 1] || "";
      const folderTitle = (isSaveFile || isCheatFile) && parentName &&
        !window.Systems.detectFolder(parentName) && !SAVE_DIRS.has(parentName.toLowerCase())
        ? parentName.replace(/_/g, " ") : "";
      const id = root.id + "|" + path;
      const size = Number(entry.size) || 0;
      const item = buildItem({
        id,
        rootId: root.id,
        source: "scan",
        filename,
        path,
        system,
        baseTitle: folderTitle || undefined,
        type: isSaveFile ? "save" : isCheatFile ? "cheat" : undefined,
        size,
        lastModified: Number(entry.modified) || 0,
        isArchive: window.Systems.isArchive(filename)
      });
      const previous = existing.get(id);
      if (previous) {
        item.favorite = previous.favorite;
        item.addedAt = previous.addedAt;
      }
      collected.push(item);
      seen.add(id);
      state.scan.found = collected.length;
      state.scan.totalSize += size;
      state.scan.current = path;
      if (Date.now() - lastTick > 120) {
        lastTick = Date.now();
        updateScanBar();
      }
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
      toast("error", t("scan.error"), (error && error.message) || String(error));
    }
    state.items = state.items.filter((entry) => entry.rootId !== root.id).concat(collected);
    state.scan.active = false;
    updateScanBar();
    toast(collected.length ? "success" : "warn", collected.length ? t("scan.done", { count: fmtNum(collected.length) }) : t("scan.noFiles"));
    renderShell();
    renderView();
  }

  async function scanRoot(rootId) {
    closeModal();
    const root = state.roots.find((entry) => entry.id === rootId);
    if (!root) return;
    if (root.demo || state.demo) {
      toast("info", t("demo.title"), t("demo.banner"));
      return;
    }
    if (isNativeRoot(root)) {
      await scanNativeRoot(root);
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
      case "torrent-pause":
        {
          const job = state.downloads.find((entry) => entry.id === id && entry.nativeTorrentId);
          const engine = window.DownloadEngine;
          if (job && nativeEngine()) {
            try {
              await nativeEngine().pauseTorrent(job.nativeTorrentId);
              job.status = "paused";
              job.speed = 0;
              await saveDownloadJob(job);
            } catch (error) {
              toast("error", t("torrent.failed"), String((error && error.message) || error));
            }
          } else if (engine && id) {
            try { await engine.pause(id); } catch (error) {
              toast("error", t("torrent.failed"), String((error && error.message) || error));
            }
          }
          scheduleDownloadsRefresh();
        }
        break;
      case "torrent-resume":
        {
          const job = state.downloads.find((entry) => entry.id === id && entry.nativeTorrentId);
          const engine = window.DownloadEngine;
          if (job && nativeEngine()) {
            try {
              await nativeEngine().resumeTorrent(job.nativeTorrentId);
              job.status = "downloading";
              await saveDownloadJob(job);
              ensureNativeTorrentPolling();
            } catch (error) {
              toast("error", t("torrent.failed"), String((error && error.message) || error));
            }
          } else if (engine && id) {
            try { await engine.resume(id); } catch (error) {
              toast("error", t("torrent.failed"), String((error && error.message) || error));
            }
          }
          scheduleDownloadsRefresh();
        }
        break;
      case "torrent-cancel":
        {
          const job = state.downloads.find((entry) => entry.id === id && entry.nativeTorrentId);
          const engine = window.DownloadEngine;
          if (job && nativeEngine()) {
            try {
              await nativeEngine().cancelTorrent(job.nativeTorrentId);
              job.status = "cancelled";
              job.speed = 0;
              job.finishedAt = Date.now();
              await saveDownloadJob(job);
            } catch (error) {
              toast("error", t("torrent.failed"), String((error && error.message) || error));
            }
          } else if (engine && id) {
            try { await engine.cancel(id); } catch (error) {
              toast("error", t("torrent.failed"), String((error && error.message) || error));
            }
          }
          scheduleDownloadsRefresh();
        }
        break;
      case "hide-download":
        if (id) {
          state.hiddenDownloads.add(id);
          if (state.view === "downloads") renderView();
        }
        break;
      case "toggle-fullscreen":
        try {
          if (document.fullscreenElement) document.exitFullscreen().catch(() => undefined);
          else document.documentElement.requestFullscreen().catch(() => undefined);
        } catch (_) { /* fullscreen is optional in embedded shells */ }
        break;
      case "open-download-url":
        {
          const job = state.downloads.find((entry) => entry.id === id);
          if (job && job.url) openUrlInBrowser(job.url);
        }
        break;
      case "torrent-pause":
        if (window.DownloadEngine) window.DownloadEngine.pause(id).then(() => { if (state.view === "downloads") renderView(); });
        break;
      case "torrent-resume":
        if (window.DownloadEngine) window.DownloadEngine.resume(id).then(() => { if (state.view === "downloads") renderView(); });
        break;
      case "torrent-cancel":
        if (window.DownloadEngine) window.DownloadEngine.cancel(id).then(() => { if (state.view === "downloads") renderView(); });
        break;
      case "cancel-download":
        {
          const controller = state.abortControllers.get(id);
          const nativeJob = state.downloads.find((entry) => entry.id === id && entry.nativeTaskId);
          if (controller) controller.abort();
          else if (nativeJob && nativeEngine()) {
            try { await nativeEngine().cancelDownload(nativeJob.nativeTaskId); } catch (_) { /* already ended */ }
            nativeJob.status = "cancelled";
            nativeJob.speed = 0;
            nativeJob.finishedAt = Date.now();
            state.downloading.delete(nativeJob.id);
            state.nativeTasks.delete(nativeJob.id);
            await saveDownloadJob(nativeJob);
            refreshDownloadsView();
          } else {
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
          const job = findDownloadJob(id);
          if (job && job.nativeTorrentId) {
            const engine = nativeEngine();
            if (engine) {
              try { await engine.removeTorrent(job.nativeTorrentId); } catch (_) { /* ignore */ }
            }
            state.downloads = state.downloads.filter((entry) => entry.id !== job.id);
            if (!state.demo) window.DB.removeDownload(job.id).catch(() => {});
            await startNativeTorrent(job.url, job.title, job.rootId, {
              sourceName: job.sourceName || "",
              system: job.system || ""
            });
            break;
          }
          if (job && job.torrent) {
            const engine = window.DownloadEngine;
            if (engine) {
              try { await engine.resume(id); } catch (error) {
                toast("error", t("torrent.failed"), String((error && error.message) || error));
              }
            }
            scheduleDownloadsRefresh();
            break;
          }
          if (job) {
            job.status = "queued";
            job.error = "";
            job.received = 0;
            job.speed = 0;
            job.finishedAt = 0;
            job.nativeTaskId = "";
            state.nativeTasks.delete(job.id);
            startDownload(job);
          }
        }
        break;
      case "remove-download":
        {
          const engine = window.DownloadEngine;
          const nativeJob = state.downloads.find((entry) => entry.id === id && (entry.nativeTaskId || entry.nativeTorrentId));
          if (nativeJob && nativeEngine()) {
            if (nativeJob.nativeTorrentId && ["queued", "downloading", "paused"].includes(nativeJob.status)) {
              try { await nativeEngine().cancelTorrent(nativeJob.nativeTorrentId); } catch (_) { /* ignore */ }
            }
            if (nativeJob.nativeTorrentId) {
              try { await nativeEngine().removeTorrent(nativeJob.nativeTorrentId); } catch (_) { /* ignore */ }
            }
            if (nativeJob.nativeTaskId) {
              try { await nativeEngine().removeDownload(nativeJob.nativeTaskId); } catch (_) { /* ignore */ }
            }
            state.nativeTasks.delete(nativeJob.id);
            state.downloads = state.downloads.filter((entry) => entry.id !== nativeJob.id);
            if (!state.demo) window.DB.removeDownload(nativeJob.id).catch(() => {});
            refreshDownloadsView();
            break;
          }
          if (engine && typeof engine.get === "function" && engine.get(id)) {
            try { await engine.cancel(id); } catch (_) { /* already gone */ }
            scheduleDownloadsRefresh();
            break;
          }
          state.downloads = state.downloads.filter((entry) => entry.id !== id);
          if (!state.demo) window.DB.removeDownload(id).catch(() => {});
          refreshDownloadsView();
        }
        break;
      case "clear-downloads":
        confirmDialog({
          title: t("downloads.clearHistory"),
          message: t("downloads.emptyHint"),
          confirmLabel: t("confirm.clear"),
          onConfirm: async () => {
            if (!state.demo) await window.DB.clearDownloads();
            state.downloads = [];
            const engine = window.DownloadEngine;
            if (engine && typeof engine.list === "function") {
              const torrentIds = engine.list().map((entry) => entry.id);
              for (const taskId of torrentIds) {
                try { await engine.cancel(taskId); } catch (_) { /* already gone */ }
              }
            }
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
      case "game-dl-card":
        openGameDownloadCard(gameDownloadCard(trigger.dataset.scope, trigger.dataset.index));
        break;
      case "game-dl-copy":
        {
          const card = gameDownloadCard(trigger.dataset.scope, trigger.dataset.index);
          if (card) copyToClipboard(card.url);
        }
        break;
      case "game-catalog-retry":
        if (state.game) {
          toast("info", t("common.loading"), t("game.catalogStatus"));
          hydrateGame();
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
          const options = state.roots.filter((root) => (root.handle || isNativeRoot(root)) && !root.demo);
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
      case "open-system":
        if (trigger.dataset.id) {
          state.systemId = trigger.dataset.id;
          state.systemTab = "info";
          renderView();
          window.scrollTo({ top: 0, behavior: "smooth" });
        }
        break;
      case "close-system":
        state.systemId = null;
        renderView();
        window.scrollTo({ top: 0, behavior: "smooth" });
        break;
      case "system-tab":
        if (trigger.dataset.tab) {
          state.systemTab = trigger.dataset.tab;
          renderView();
        }
        break;
      case "system-library":
        if (trigger.dataset.id) {
          state.filters.systems = new Set([trigger.dataset.id]);
          state.visible = 60;
          state.systemId = null;
          navigate("settings", { focus: "library" });
        }
        break;
      case "system-catalog": {
        const id = trigger.dataset.id;
        const info = systemInfo(id);
        if (info) {
          await ensureClassics();
          const platforms = new Set(info.classicPlatforms || []);
          state.classics.platforms = platforms;
          state.classics.draft.platforms = new Set(platforms);
          state.classics.query = "";
          state.classics.page = 1;
          state.systemId = null;
          navigate("classics");
        }
        break;
      }
      case "admin-feedback-send":
        await adminSendFeedback();
        break;
      case "admin-banner-close": {
        const banner = $("#adminBanner");
        if (banner) banner.hidden = true;
        break;
      }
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
        if (trigger.tagName === "IMG") {          const src = trigger.getAttribute("src");
          // Inside a media gallery the lightbox follows that gallery only, so
          // arrows never wander into covers, spines or the other collection.
          const gallery = trigger.closest("[data-gallery]");
          const images = gallery
            ? [...gallery.querySelectorAll(".classic-gallery-thumb")]
              .filter((node) => (node.dataset.kind || "image") !== "video")
              .map((node) => node.dataset.src).filter(Boolean)
            : [...document.querySelectorAll('.modal img[data-action="view-image"]')]
              .map((node) => node.getAttribute("src")).filter(Boolean);
          openImageLightbox(images, images.indexOf(src));
        }
        break;
      case "open-video": {
        const src = trigger.dataset.videoSrc || trigger.dataset.src || "";
        if (src) {
          openVideoLightbox({
            kind: trigger.dataset.videoKind || "iframe",
            src,
            original: trigger.dataset.videoOriginal || src
          }, trigger.dataset.videoTitle || currentClassicTitle());
        }
        break;
      }
      case "video-close":
        closeVideoLightbox();
        break;
      case "gallery-pick": {
        const gallery = trigger.closest("[data-gallery]");
        const src = trigger.dataset.src || "";
        const kind = trigger.dataset.kind || "image";
        if (!gallery || !src) break;
        const panel = gallery.querySelector(".acd-gameplay-panel");
        const picks = [...gallery.querySelectorAll(".classic-gallery-thumb")];
        const thumbs = picks.filter((entry) => !entry.classList.contains("acd-dot"));
        const index = thumbs.findIndex((entry) => (entry.dataset.kind || "image") === kind && entry.dataset.src === src);
        if (panel) {
          const current = panel.querySelector(".classic-gallery-hero, .acd-video-frame, .acd-video-hero");
          if (kind === "video") {
            const markup = videoHeroMarkup({
              kind: trigger.dataset.videoKind || "iframe",
              src,
              original: trigger.dataset.original || src,
              poster: trigger.dataset.videoPoster || ""
            }, currentClassicTitle());
            if (current) current.outerHTML = markup;
            else panel.insertAdjacentHTML("afterbegin", markup);
          } else {
            const markup = `<img class="classic-gallery-hero acd-gameplay-hero" src="${esc(src)}" alt="" loading="lazy" decoding="async" data-action="view-image">`;
            if (current) current.outerHTML = markup;
            else panel.insertAdjacentHTML("afterbegin", markup);
          }
        }
        picks.forEach((entry) => {
          const active = (entry.dataset.kind || "image") === kind && entry.dataset.src === src;
          entry.classList.toggle("is-active", active);
          entry.setAttribute("aria-selected", active ? "true" : "false");
        });
        const counter = gallery.querySelector(".classic-gallery-count");
        if (counter && index >= 0) counter.textContent = fmtNum(index + 1) + " / " + fmtNum(thumbs.length);
        const activeThumb = thumbs[index];
        if (activeThumb) activeThumb.scrollIntoView({ behavior: "smooth", block: "nearest", inline: "center" });
        break;
      }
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
      case "classic-page": {
        const cs = state.classics;
        const wanted = Math.max(1, Number(trigger.dataset.page) || 1);
        const loadedPages = Math.max(1, Math.ceil((cs.games ? cs.games.length : 0) / (cs.pageSize || 40)));
        if (wanted > loadedPages && cs.hasMore && !cs.loadingMore) {
          cs.page = wanted;
          loadMoreClassics().then(() => { if (state.view === "classics") { const c = state.classics; c.page = wanted; refreshClassicsGrid(); } });
          break;
        }
        cs.page = wanted;
        refreshClassicsGrid();
        break;
      }
      case "classic-load-more":
        loadMoreClassics();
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
      case "classic-search": {
        const input = $("#classicsSearch");
        searchClassics(input ? input.value : (state.classics.draft ? state.classics.draft.query : state.classics.query));
        break;
      }
      case "classic-recent-search": {
        const query = trigger.dataset.query || "";
        const input = $("#classicsSearch");
        if (input) input.value = query;
        searchClassics(query);
        break;
      }
      case "classic-recent-clear":
        state.classics.recentSearches = [];
        try { localStorage.removeItem(CLASSIC_RECENT_KEY); } catch (_) { /* private mode */ }
        renderView();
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
        classicEnrichmentCache.clear();
        classicEnrichmentPromises.clear();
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
      if (document.body.classList.contains("video-open")) {
        closeVideoLightbox();
        return;
      }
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
        const query = String(value || "").trim();
        state.classics.query = query;
        state.classics.page = 1;
        const classicInput = $("#classicsSearch");
        if (classicInput) classicInput.value = value;
        if (state.view !== "classics") {
          navigate("classics");
          window.setTimeout(() => searchClassics(query), 0);
        } else {
          searchClassics(query);
        }
      }, 380);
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

    let scrollSaveTimer = 0;
    window.addEventListener("scroll", () => {
      if (scrollSaveTimer) window.clearTimeout(scrollSaveTimer);
      scrollSaveTimer = window.setTimeout(saveScrollPosition, 220);
    }, { passive: true });
    window.addEventListener("pagehide", saveScrollPosition);
    window.addEventListener("beforeunload", saveScrollPosition);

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
    // Never spend background mobile data or CPU on catalog refreshes when the
    // browser asks to save data or the connection is slow.
    const connection = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
    if (connection && (connection.saveData || /(^|-)2g$/.test(String(connection.effectiveType || "")))) return;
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
      if (document.hidden) {
        window.setTimeout(runNext, 3000);
        return;
      }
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
    if (window.DB && typeof window.DB.clearLegacyImageCaches === "function") {
      await window.DB.clearLegacyImageCaches().catch(() => undefined);
    }
    let stored = null;
    try {
      stored = await window.DB.getSetting("settings", null);
    } catch (_) {
      stored = null;
    }
    state.settings = Object.assign(defaultSettings(), stored || {});
    // Provider keys are server-side only now; remove a legacy client key if an
    // older build stored one, and fall back to the default artwork provider.
    if (state.settings.sgdbKey) {
      delete state.settings.sgdbKey;
      if (!state.demo) window.DB.setSetting("settings", state.settings).catch(() => undefined);
    }
    if (state.settings.artProvider === "steamgriddb") state.settings.artProvider = "auto";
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

    // Torrent rows live in the download engine's own store; bring them into the
    // Downloads view exactly like the HTTP rows kept in the app database.
    if (!state.demo) await initTorrentDownloads();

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
          fallbackUrl: entry.fallbackUrl || "",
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
            fallbackUrl: source.fallbackUrl || "",
            isEnabled: true,
            type: source.type,
            filters: source.filters,
            kind: source.kind,
            provider: source.provider
          };
          try {
            if (!known.has(source.id)) {
              await manager.addSource(seed, { skipFetch: true });
            } else if (source.fallbackUrl) {
              // Upgrades from 6.3.7 already have this source in IndexedDB without
              // a bundled fallback; fill it in so the catalog works offline.
              const existing = manager.listSources().find((entry) => entry.id === source.id);
              if (existing && (existing.fallbackUrl !== source.fallbackUrl || existing.name !== source.name)) {
                existing.fallbackUrl = source.fallbackUrl;
                existing.name = source.name;
                if (!state.demo) await window.DB.putDownloadSource(existing);
              }
            }
            if (catalog) await manager.ingestSource(source.id, { items: catalog.items });
          } catch (_) { /* keep the rest of the index usable */ }
        }
        // Catalogs are refreshed lazily when the Downloads view is opened
        // (see setView) instead of spending bandwidth right after launch.
      } catch (_) { /* the index is optional; the rest of the app still works */ }
    }

    state.ready = true;
    state.session = loadSession();
    loadRecentClassicSearches();
    if (window.history && "scrollRestoration" in window.history) {
      window.history.scrollRestoration = "manual";
    }
    state.view = parseHash();
    if (state.session) state.session.view = state.view;
    renderView();
    restoreScrollPosition(state.view);
    registerServiceWorker();
    initAdminBackend();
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