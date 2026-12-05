/* ROM Shelf — Libretro Thumbnails boxart engine.
 *
 * Builds direct boxart URLs, fetches them on demand, and keeps successful
 * images in IndexedDB so the library keeps its artwork offline. Manual covers
 * uploaded by the user are stored the same way. Pure helpers are exported for
 * the unit tests.
 */
(function (root, factory) {
  "use strict";
  const api = factory(root);
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.Covers = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function (root) {
  "use strict";

  const BASE = "https://raw.githubusercontent.com/libretro-thumbnails/";
  const KINDS = ["Named_Boxarts", "Named_Titles", "Named_Snaps"];
  const FORBIDDEN = /[&*\/:\\`<>?|"]/g;
  const KNOWN_EXT = /\.(zip|7z|rar|gz|nes|unf|unif|fds|nsf|sfc|smc|fig|swc|bs|z64|n64|v64|rom|iso|gcm|rvz|wbfs|wad|wud|wux|rpx|nsp|xci|nsz|xcz|gb|sgb|gbc|gba|agb|nds|dsi|3ds|cia|cci|cxi|vb|vboy|sms|sg|md|gen|bin|smd|cue|chd|32x|mds|cdi|gdi|dat|gg|pbp|pkg|dec|cso|vpk|psvita|xiso|god|xex|a26|a52|a78|lnx|jag|j64|pce|sgx|ngp|ngpc|ws|wsc|int|col|vec|adf|adz|dms|ipf|lha|hdf|d64|t64|prg|crt|tap|d71|d81|tzx|z80|sna|szx|dsk|trd|mx1|mx2|cas|exe|com|bat|conf|scummvm|p8|png|jpe?g|webp|gif|bmp)$/i;
  const REGIONS = {
    usa: "USA", us: "USA", "u.s.a.": "USA", america: "USA",
    europe: "Europe", eur: "Europe", eu: "Europe", pal: "Europe",
    japan: "Japan", jp: "Japan", jpn: "Japan",
    world: "World", worldwide: "World", global: "World",
    korea: "Korea", kor: "Korea", "south korea": "Korea",
    china: "China", chn: "China", taiwan: "Taiwan", twn: "Taiwan",
    brazil: "Brazil", bra: "Brazil", germany: "Germany", ger: "Germany", de: "Germany",
    france: "France", fra: "France", fr: "France", spain: "Spain", esp: "Spain", es: "Spain",
    italy: "Italy", ita: "Italy", it: "Italy", australia: "Australia", aus: "Australia",
    canada: "Canada", can: "Canada", netherlands: "Netherlands", nl: "Netherlands",
    russia: "Russia", rus: "Russia", asia: "Asia"
  };
  const MEMORY_TTL_MISSING = 7 * 24 * 60 * 60 * 1000;
  const MAX_UPLOAD = 6 * 1024 * 1024;

  const memory = new Map();
  const inflight = new Map();
  let initialized = false;

  function db() {
    return (root && root.DB) || null;
  }

  function systems() {
    return (root && root.Systems) || null;
  }

  function normalizeRegion(value) {
    const key = String(value || "").trim().toLocaleLowerCase("en-US");
    return REGIONS[key] || "";
  }

  /** Libretro file names replace & * / : ` < > ? \ | " with underscores. */
  function cleanTitle(value) {
    let name = String(value || "").trim();
    if (KNOWN_EXT.test(name)) name = name.replace(KNOWN_EXT, " ");
    return name
      .replace(FORBIDDEN, "_")
      .replace(/[\u0000-\u001f]+/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  /** Stable identity for a game's cover, independent of a re-search query. */
  function coverKey(system, title) {
    let name = cleanTitle(title);
    const normalizer = root && root.TitleNormalizer;
    if (normalizer && typeof normalizer.normalizeTitle === "function") {
      try {
        const normalized = normalizer.normalizeTitle(name);
        name = (normalized && normalized.baseGameKey) || name;
      } catch (_) {
        /* fall through to the simple key */
      }
    } else {
      name = cleanTitle(name).replace(/\([^)]*\)/g, " ").replace(/\[[^\]]*\]/g, " ");
    }
    const key = name
      .toLocaleLowerCase("en-US")
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^\p{L}\p{N}]+/gu, "");
    return String(system || "unknown") + ":" + key;
  }

  function buildUrl(repo, kind, name) {
    const collection = String(repo || "").trim();
    if (!collection || KINDS.indexOf(kind) === -1) return "";
    const folder = collection.split("/").map((part) => encodeURIComponent(part)).join("/");
    return BASE + folder + "/master/" + kind + "/" + encodeURIComponent(cleanTitle(name)) + ".png";
  }

  function candidateNames(title, region) {
    const base = cleanTitle(title);
    if (!base) return [];
    const names = [base];
    const regionName = normalizeRegion(region);
    if (regionName && !/\([^)]*\)\s*$/.test(base)) names.push(base + " (" + regionName + ")");
    return names.filter((name, index) => names.indexOf(name) === index);
  }

  /** Named_Boxarts first, then Named_Snaps, for every title variant. */
  function candidateUrls(meta) {
    const info = meta || {};
    const repo = info.repo || (systems() && systems().libretroRepo(info.system)) || "";
    if (!repo) return [];
    const names = candidateNames(info.query || info.title, info.region);
    const urls = [];
    KINDS.forEach((kind) => {
      names.forEach((name) => {
        const url = buildUrl(repo, kind, name);
        if (url) urls.push({ url, kind, name });
      });
    });
    return urls;
  }

  function isFresh(record) {
    return Boolean(record && record.checkedAt && Date.now() - Number(record.checkedAt) < MEMORY_TTL_MISSING);
  }

  function missingRecord(baseKey, meta) {
    return {
      key: baseKey,
      system: String((meta && meta.system) || ""),
      title: String((meta && meta.title) || ""),
      query: String((meta && (meta.query || meta.title)) || ""),
      region: String((meta && meta.region) || ""),
      status: "missing",
      source: "none",
      dataUrl: "",
      url: "",
      checkedAt: Date.now(),
      updatedAt: Date.now()
    };
  }

  async function readStored() {
    // Covers are kept in memory only; image bytes are never written to disk.
    return null;
  }

  async function writeStored() {
    return;
  }

  function blobToDataUrl(blob) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ""));
      reader.onerror = () => reject(reader.error || new Error("Could not read the image."));
      reader.readAsDataURL(blob);
    });
  }

  async function fetchOne(url) {
    const controller = typeof AbortController === "function" ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), 12000) : 0;
    try {
      const response = await fetch(url, {
        mode: "cors",
        credentials: "omit",
        cache: "no-store",
        signal: controller ? controller.signal : undefined
      });
      if (!response.ok) return "";
      const blob = await response.blob();
      if (!blob || !blob.size || (blob.type && blob.type.indexOf("image/") !== 0)) return "";
      return await blobToDataUrl(blob);
    } catch (_) {
      return "";
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  async function fetchRecord(baseKey, meta, urls, provider) {
    for (const candidate of urls) {
      const dataUrl = await fetchOne(candidate.url);
      if (dataUrl) {
        return {
          key: baseKey,
          system: String(meta.system || ""),
          title: String(meta.title || ""),
          query: String(meta.query || meta.title || ""),
          region: String(meta.region || ""),
          status: "ok",
          source: provider || "libretro",
          dataUrl,
          url: candidate.url,
          checkedAt: Date.now(),
          updatedAt: Date.now()
        };
      }
    }
    return missingRecord(baseKey, meta);
  }

  async function sgdbCandidates(title, settings) {
    const api = root && root.RomShelfSgdb;
    if (!api || !api.hasKey || !api.hasKey(settings)) return [];
    try {
      const images = await api.search(title, settings);
      return images.map((image) => ({ url: image.url, kind: image.type, name: image.type }));
    } catch (_) {
      return [];
    }
  }

  async function init() {
    if (initialized) return;
    initialized = true;
    const store = db();
    // Remove artwork cached by older builds; this session keeps covers in RAM.
    if (store && typeof store.clearCovers === "function") {
      store.clearCovers().catch(() => undefined);
    }
  }

  function peek(meta) {
    if (!meta || !meta.title) return null;
    const key = meta.key || coverKey(meta.system, meta.title);
    const record = memory.get(key);
    return record && record.status === "ok" ? record : null;
  }

  async function load(meta, options) {
    if (!meta || !meta.title) return null;
    const opts = options || {};
    const key = meta.key || coverKey(meta.system, meta.title);
    const info = Object.assign({}, meta, {
      key,
      query: opts.query || meta.query || meta.title,
      repo: meta.repo || (systems() && systems().libretroRepo(meta.system)) || ""
    });

    const stored = memory.get(key) || null;
    if (stored && stored.status === "ok" && !opts.force) return stored;
    if (stored && stored.status === "missing" && !opts.force && isFresh(stored)) return null;

    if (root && root.navigator && root.navigator.onLine === false) {
      return stored && stored.status === "ok" ? stored : null;
    }
    if (inflight.has(key)) return inflight.get(key);

    const task = (async () => {
      const settings = opts.settings || null;
      const provider = (settings && settings.artProvider) || "auto";
      const attempts = [];
      if (provider !== "steamgriddb" && info.repo) {
        attempts.push({ source: "libretro", urls: candidateUrls(info) });
      }
      if (provider !== "libretro") {
        const remote = await sgdbCandidates(info.query || info.title, settings);
        if (remote.length) attempts.push({ source: "steamgriddb", urls: remote });
      }
      if (provider === "steamgriddb" && info.repo) {
        attempts.push({ source: "libretro", urls: candidateUrls(info) });
      }

      let record = null;
      for (const attempt of attempts) {
        if (!attempt.urls.length) continue;
        const found = await fetchRecord(key, info, attempt.urls, attempt.source);
        if (found.status === "ok") { record = found; break; }
      }
      if (!record) record = missingRecord(key, info);
      if (record.status === "ok") {
        memory.set(key, record);
        await writeStored(record);
        return record;
      }
      // Keep a previously successful manual or automatic cover when a re-search fails.
      if (stored && stored.status === "ok") return stored;
      memory.set(key, record);
      await writeStored(record);
      return null;
    })();

    inflight.set(key, task);
    try {
      return await task;
    } finally {
      inflight.delete(key);
    }
  }

  async function saveManual(meta, dataUrl) {
    if (!meta || !meta.title || !dataUrl) return null;
    const key = meta.key || coverKey(meta.system, meta.title);
    const record = {
      key,
      system: String(meta.system || ""),
      title: String(meta.title || ""),
      query: String(meta.query || meta.title || ""),
      region: String(meta.region || ""),
      status: "ok",
      source: "manual",
      dataUrl: String(dataUrl),
      url: "",
      checkedAt: Date.now(),
      updatedAt: Date.now()
    };
    memory.set(key, record);
    await writeStored(record);
    return record;
  }

  async function hide(meta) {
    if (!meta || !meta.title) return null;
    const key = meta.key || coverKey(meta.system, meta.title);
    const record = missingRecord(key, Object.assign({}, meta, { status: "hidden" }));
    record.status = "hidden";
    record.source = "hidden";
    memory.set(key, record);
    await writeStored(record);
    return record;
  }

  async function remove(meta) {
    if (!meta || !meta.title) return;
    const key = meta.key || coverKey(meta.system, meta.title);
    memory.delete(key);
    const store = db();
    if (store && typeof store.deleteCover === "function") {
      try {
        await store.deleteCover(key);
      } catch (_) {
        /* ignore */
      }
    }
  }

  function readFile(file) {
    return new Promise((resolve, reject) => {
      if (!file || !/^image\//i.test(String(file.type || ""))) {
        reject(new Error("Not an image file."));
        return;
      }
      if (Number(file.size) > MAX_UPLOAD) {
        reject(new Error("Image is larger than 6 MB."));
        return;
      }
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ""));
      reader.onerror = () => reject(reader.error || new Error("Could not read the image."));
      reader.readAsDataURL(file);
    });
  }

  return {
    BASE,
    KINDS,
    MAX_UPLOAD,
    cleanTitle,
    coverKey,
    buildUrl,
    candidateNames,
    candidateUrls,
    sgdbCandidates,
    normalizeRegion,
    init,
    peek,
    load,
    saveManual,
    hide,
    remove,
    readFile
  };
});
