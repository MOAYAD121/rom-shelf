/* ROM Shelf — live per-source download lookup for one game.
 *
 * The built-in catalogs (Internet Archive, MiNERVA, NoPayStation, MarioCube)
 * are indexed catalogs: their stored index cannot answer "what is this exact
 * game?" for every title. This module queries each public source directly with
 * the game name when the download options for a game are opened, so the ready
 * sources always appear as real options instead of a generic archive dump.
 *
 * Only titles, remote URLs and sizes are produced. No bytes are stored here.
 */
(function (root, factory) {
  "use strict";
  const api = factory(root);
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.RomShelfLiveSources = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function (root) {
  "use strict";

  const TIMEOUT = 16000;
  const CACHE_TTL = 10 * 60 * 1000;
  const ROM_FILE = /\.(zip|7z|rar|iso|bin|cue|img|nes|unf|unif|fds|sfc|smc|fig|swc|bs|z64|n64|v64|gba|gbc|gb|nds|3ds|cia|gcm|rvz|wbfs|wad|pkg|vpk|nsp|xci|nsz|xcz|chd|cso|pbp|mcr|mcd|sav|srm|gen|md|smd|32x|sms|gg|pce|ngp|ngpc|ws|wsc|col|int|a26|a52|a78|lnx|jag|j64|dsk|tzx|crt|tap|adf|ipf|d64|t64|prg|cas|rom)$/i;
  const NPS_TSV = {
    ps1: "PSX_GAMES.tsv",
    psx: "PSX_GAMES.tsv",
    psp: "PSP_GAMES.tsv",
    psvita: "PSV_GAMES.tsv",
    vita: "PSV_GAMES.tsv",
    ps3: "PS3_GAMES.tsv",
    ps4: "PS4_GAMES.tsv"
  };
  const MARIOCUBE_FOLDER = {
    wii: "Wii",
    gamecube: "GameCube",
    gc: "GameCube",
    "3ds": "Other Consoles/3DS",
    nds: "Other Consoles/DS",
    ds: "Other Consoles/DS",
    gba: "Other Consoles/GBA",
    ps1: "Other Consoles/PlayStation",
    psx: "Other Consoles/PlayStation",
    psp: "Other Consoles/PlayStation",
    wiiu: "Other Consoles/Wii U"
  };
  const MINERVA_PATH_HINT = {
    nes: /nintendo entertainment system/i,
    snes: /super nintendo/i,
    n64: /nintendo 64/i,
    gamecube: /gamecube/i,
    gc: /gamecube/i,
    wii: /\/wii\//i,
    wiiu: /wii u/i,
    gb: /game boy\//i,
    gbc: /game boy color/i,
    gba: /game boy advance/i,
    nds: /nintendo ds/i,
    "3ds": /nintendo 3ds/i,
    ps1: /playstation/i,
    psx: /playstation/i,
    ps2: /playstation 2/i,
    psp: /playstation portable/i,
    psvita: /playstation vita/i,
    sega: /mega drive|genesis/i,
    saturn: /saturn/i,
    dreamcast: /dreamcast/i
  };

  const cache = new Map();

  function memo(key, task) {
    const hit = cache.get(key);
    if (hit && Date.now() - hit.at < CACHE_TTL) return hit.promise;
    const promise = Promise.resolve().then(task).catch((error) => {
      cache.delete(key);
      throw error;
    });
    cache.set(key, { at: Date.now(), promise });
    return promise;
  }

  function fetchText(url, timeout) {
    const controller = typeof AbortController === "function" ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), timeout || TIMEOUT) : 0;
    return fetch(url, {
      mode: "cors",
      credentials: "omit",
      signal: controller ? controller.signal : undefined,
      headers: { Accept: "application/json, text/plain, */*" }
    }).then((response) => {
      if (!response || response.ok === false) throw new Error("HTTP " + (response && response.status));
      return response.text();
    }).finally(() => {
      if (timer) clearTimeout(timer);
    });
  }

  function fetchJson(url, timeout) {
    return fetchText(url, timeout).then((text) => JSON.parse(text));
  }

  function normalize(value) {
    return String(value == null ? "" : value)
      .replace(/\.[a-z0-9]{2,5}$/i, "")
      .replace(/[\(\[][^\)\]]*[\)\]]/g, " ")
      .replace(/[™®©]/g, " ")
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9]+/g, " ")
      .trim();
  }

  function gameTitle(game) {
    return String((game && (game.baseTitle || game.title)) || "").trim();
  }

  function platformKey(game) {
    return String((game && (game.platform || game.system || game.platformName)) || "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "");
  }

  const RELEASE_GROUP_WORDS = new Set([
    "rev", "revision", "ver", "version", "v", "alt", "alternate", "beta", "proto", "prototype",
    "demo", "sample", "trial", "hack", "mod", "nodrm", "free", "nondrm", "repack", "patch", "fix", "hotfix",
    "usa", "us", "eur", "eu", "europe", "japan", "jpn", "jp", "korea", "kr", "australia", "au",
    "brazil", "br", "china", "cn", "taiwan", "tw", "germany", "de", "france", "fr", "spain", "es",
    "italy", "it", "canada", "ca", "russia", "ru", "asia", "ntsc", "pal", "world", "worldwide",
    "en", "fr", "de", "es", "it", "ja", "ko", "zh", "pt", "nl", "sv", "fi", "da", "no", "pl", "ru", "tr", "ar",
    "disc", "disk", "cd", "dvd", "side", "track", "a", "b", "c", "d", "e", "f", "!"
  ]);

  function normalizeExact(value) {
    return String(value || "")
      .replace(/\.[a-z0-9]{2,5}$/i, "")
      .replace(/[\u2122\u00ae\u00a9]/g, " ")
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9]+/g, " ")
      .trim();
  }

  function isReleaseGroup(inner) {
    const raw = String(inner || "").trim();
    if (!raw) return true;
    if (/^(?:v\s*)?\d+(?:\.\d+)*$/i.test(raw)) return true;
    if (/^\d{4}[-.\s]\d{1,2}[-.\s]\d{1,2}$/.test(raw)) return true;
    const words = normalizeExact(raw).split(" ").filter(Boolean);
    return words.length > 0 && words.every((word) => RELEASE_GROUP_WORDS.has(word) || /^\d+$/.test(word));
  }

  function stripReleaseGroups(value) {
    return String(value || "").replace(/\(([^()]*)\)|\[([^\[\]]*)\]|\{([^{}]*)\}/g, (match, paren, bracket, brace) => {
      const inner = paren !== undefined ? paren : (bracket !== undefined ? bracket : brace);
      return isReleaseGroup(inner) ? " " : match;
    });
  }

  function releaseBase(value) {
    return normalizeExact(stripReleaseGroups(String(value || "")))
      .replace(/\b(?:rev(?:ision)?|ver(?:sion)?|v)\s*(?:\d+(?:\.\d+)*|[a-z])\b/g, " ")
      .replace(/\b(?:alt|alternate|beta|proto(?:type)?|demo|sample|trial|hack|mod|nodrm|no drm|free|nondrm|repack|patch|fix|hotfix)\b/g, " ")
      .replace(/\b(?:usa|us|eur|eu|europe|japan|jpn|jp|korea|kr|australia|au|brazil|br|china|cn|taiwan|tw|germany|de|france|fr|spain|es|italy|it|canada|ca|russia|ru|asia|ntsc|pal)\b/g, " ")
      .replace(/\b(?:disc|disk|cd|dvd|side|track)\s*\d+\b/g, " ")
      .replace(/\b(?:disc|disk|cd|dvd|side|track)\b/g, " ")
      .replace(/\s+/g, " ").trim();
  }

  /** True when a remote file name is this game and not a sequel or a hack. */
  function titleMatches(candidate, wanted) {
    const a = releaseBase(candidate);
    const b = releaseBase(wanted);
    if (!a || !b) return false;
    // No `startsWith`: "Super Mario World - Super Mario Bros. 4" is not
    // "Super Mario World"; no fuzzy token matching either.
    return a === b;
  }

  function baseName(path) {
    const parts = String(path || "").split(/[\\/]/);
    return parts[parts.length - 1] || String(path || "");
  }

  function sizeOf(value) {
    const text = String(value == null ? "" : value).trim();
    if (!text) return 0;
    const match = text.match(/^([\d.,]+)\s*([KMGT]?)i?B?$/i);
    if (!match) {
      const digits = Number(text.replace(/[^\d]/g, ""));
      return digits || 0;
    }
    const base = Number(match[1].replace(/,/g, ".")) || 0;
    const unit = (match[2] || "").toUpperCase();
    const factor = unit === "T" ? 1e12 : unit === "G" ? 1e9 : unit === "M" ? 1e6 : unit === "K" ? 1e3 : 1;
    return Math.round(base * factor);
  }

  function item(entry) {
    return {
      title: String(entry.title || entry.filename || "").trim(),
      filename: String(entry.filename || "").trim(),
      uris: (entry.uris || []).filter(Boolean),
      sizeBytes: Number(entry.sizeBytes) || 0,
      sizeStr: String(entry.sizeStr || ""),
      regions: Array.isArray(entry.regions) ? entry.regions : (entry.region ? [entry.region] : []),
      region: entry.region || "",
      platform: entry.platform || "",
      sourceId: entry.sourceId,
      sourceName: entry.sourceName,
      itemKind: "base",
      liveSource: true,
      sourceUrl: entry.sourceUrl || (entry.uris || [])[0] || ""
    };
  }

  function status(entry) {
    return {
      id: entry.id,
      name: entry.name,
      url: entry.url || "",
      searchUrl: entry.searchUrl || "",
      count: Number(entry.count) || 0,
      error: entry.error ? String(entry.error) : ""
    };
  }

  /* ---------------------------------------------------------------- Internet
     Archive: exact title search, then the file list of each matching item. */
  function archiveSearchUrl(title) {
    return "https://archive.org/search?query=" + encodeURIComponent('title:"' + title + '"');
  }

  async function internetArchive(game) {
    const title = gameTitle(game);
    const id = "internet-archive-live";
    const name = "Internet Archive";
    const searchUrl = archiveSearchUrl(title);
    if (!title) return { items: [], status: status({ id, name, searchUrl }) };
    const query = 'title:"' + title.replace(/"/g, "") + '" AND mediatype:software';
    const url = "https://archive.org/advancedsearch.php?q=" + encodeURIComponent(query)
      + "&fl%5B%5D=identifier&fl%5B%5D=title&fl%5B%5D=year&rows=6&output=json";
    let docs = [];
    try {
      const payload = await fetchJson(url, 14000);
      docs = (payload && payload.response && payload.response.docs) || [];
    } catch (error) {
      return { items: [], status: status({ id, name, searchUrl, error: error.message }) };
    }
    const found = [];
    const seen = new Set();
    await Promise.all(docs.slice(0, 4).map(async (doc) => {
      if (!doc || !doc.identifier) return;
      let meta;
      try {
        meta = await fetchJson("https://archive.org/metadata/" + encodeURIComponent(doc.identifier), 14000);
      } catch (_) {
        return;
      }
      const files = (meta && meta.files) || [];
      const roms = files
        .filter((file) => {
          const fileName = String((file && file.name) || "");
          return ROM_FILE.test(fileName) && Number(file.size) > 32768;
        })
        .sort((left, right) => Number(right.size) - Number(left.size));
      // Only files that are actually this game: an archive item often bundles
      // dozens of unrelated ROMs, so returning "the biggest files" was noise.
      const relevant = roms.filter((file) => titleMatches(baseName(file.name), title));
      const picked = relevant.length
        ? relevant
        : (titleMatches(String(doc.title || ""), title) ? roms : []);
      for (const file of picked.slice(0, 3)) {
        const fileName = baseName(file.name);
        const target = "https://archive.org/download/" + encodeURIComponent(doc.identifier)
          + "/" + String(file.name).split("/").map(encodeURIComponent).join("/");
        if (seen.has(target)) continue;
        seen.add(target);
        found.push(item({
          title: String(doc.title || fileName).replace(/\.[^.]+$/, ""),
          filename: fileName,
          uris: [target],
          sizeBytes: Number(file.size) || 0,
          platform: platformKey(game),
          sourceId: id,
          sourceName: name
        }));
      }
    }));
    return { items: found.slice(0, 6), status: status({ id, name, searchUrl, count: found.length }) };
  }

  /* ---------------------------------------------------------------- MiNERVA
     Archive: JSON search by name, filtered by platform path and exact title. */
  function minervaSearchUrl(title) {
    return "https://minerva-archive.org/search/?query=" + encodeURIComponent(title);
  }

  async function minerva(game) {
    const title = gameTitle(game);
    const id = "minerva-live";
    const name = "MiNERVA Archive";
    const searchUrl = minervaSearchUrl(title);
    if (!title) return { items: [], status: status({ id, name, searchUrl }) };
    const url = "https://minerva-archive.org/v1/api/rom/search?query=" + encodeURIComponent(title) + "&offset=0";
    let rows;
    try {
      const payload = await fetchJson(url, 15000);
      rows = Array.isArray(payload) ? payload : (payload && payload.data) || [];
    } catch (error) {
      return { items: [], status: status({ id, name, searchUrl, error: error.message }) };
    }
    const hint = MINERVA_PATH_HINT[platformKey(game)] || null;
    const found = [];
    const seen = new Set();
    for (const row of rows) {
      const path = String((row && row.full_path) || "");
      if (!path) continue;
      const fileName = baseName(path);
      if (!titleMatches(fileName, title)) continue;
      if (hint && !hint.test(path)) continue;
      const key = String(row.id || path);
      if (seen.has(key)) continue;
      seen.add(key);
      const page = "https://minerva-archive.org/rom?id=" + encodeURIComponent(String(row.id || ""));
      const uris = [page];
      if (row.magnet) uris.push(String(row.magnet));
      found.push(item({
        title: fileName.replace(/\.[^.]+$/, ""),
        filename: fileName,
        uris,
        platform: platformKey(game),
        sourceId: id,
        sourceName: name
      }));
      if (found.length >= 8) break;
    }
    return { items: found, status: status({ id, name, searchUrl, count: found.length }) };
  }

  /* ----------------------------------------------------------- NoPayStation
     TSV databases. One file per Sony platform, parsed with the catalog adapter. */
  function npsSearchUrl() {
    return "https://nopaystation.com/browse";
  }

  async function npsRows(file) {
    return memo("nps-" + file, async () => {
      const url = "https://nopaystation.com/tsv/" + file;
      const text = await fetchText(url, 30000);
      const providers = root && root.SourceProviders;
      const rows = providers && providers.parseTsv ? providers.parseTsv(text, url) : [];
      return rows.map((row) => ({
        title: row.title,
        url: (row.uris || [])[0] || "",
        size: Number(row.fileSize) || 0,
        region: row.region || ""
      })).filter((row) => row.url);
    });
  }

  async function noPayStation(game) {
    const key = platformKey(game);
    const file = NPS_TSV[key];
    const id = "nopaystation-live";
    const name = "NoPayStation";
    const searchUrl = npsSearchUrl();
    if (!file) return { items: [], status: status({ id, name, searchUrl }) };
    const title = gameTitle(game);
    let rows;
    try {
      rows = await npsRows(file);
    } catch (error) {
      return { items: [], status: status({ id, name, searchUrl, error: error.message }) };
    }
    const wanted = normalize(title);
    const found = [];
    for (const row of rows) {
      const candidate = normalize(row.title);
      if (!candidate) continue;
      if (!titleMatches(row.title, title)) continue;
      const fileName = baseName(row.url).replace(/[?#].*$/, "");
      const region = String(row.region || "").toUpperCase();
      found.push(item({
        title: row.title,
        filename: fileName,
        uris: [row.url],
        sizeBytes: row.size,
        region,
        regions: region ? [region] : [],
        platform: platformKey(game),
        sourceId: id,
        sourceName: name
      }));
      if (found.length >= 10) break;
    }
    return { items: found, status: status({ id, name, searchUrl, count: found.length }) };
  }

  /* --------------------------------------------------------------- MarioCube
     Plain-text FTP-style listing (ANSI colours, no anchors). Folder names carry
     the game; a direct file in the listing is used when present. */
  function marioCubeBase(system) {
    const folder = MARIOCUBE_FOLDER[system] || "";
    return folder
      ? "https://repo.mariocube.com/" + folder.split("/").map(encodeURIComponent).join("/") + "/"
      : "";
  }

  /* Listing rows look like "20230115190007 3.04M Super Mario Galaxy/" once the
     ANSI colour codes are removed. */
  function parseListing(text) {
    const rows = [];
    const clean = String(text || "").replace(/\u001b\[[0-9;]*m/g, "");
    for (const line of clean.split(/\r?\n/)) {
      const match = line.match(/^\s*\d{14}\s+([\d.,]+\s*[KMGT])\s+(.+?)\s*$/);
      if (!match) continue;
      const name = match[2].trim();
      if (!name || name === "." || name === "..") continue;
      rows.push({ name, size: sizeOf(match[1]), folder: /\/$/.test(name) });
    }
    return rows;
  }

  function joinListingUrl(base, name) {
    return base + String(name).split("/").map(encodeURIComponent).join("/");
  }

  async function marioCube(game) {
    const system = platformKey(game);
    const base = marioCubeBase(system);
    const id = "mariocube-live";
    const name = "MarioCube";
    if (!base) return { items: [], status: status({ id, name, url: "https://repo.mariocube.com/" }) };
    const title = gameTitle(game);
    if (!title) return { items: [], status: status({ id, name, url: base }) };
    const found = [];
    const seen = new Set();
    const push = (label, url, size) => {
      if (!label || seen.has(url)) return;
      seen.add(url);
      found.push(item({
        title: label.replace(/\.[^.]+$/, ""),
        filename: label,
        uris: [url],
        sizeBytes: size || 0,
        platform: system,
        sourceId: id,
        sourceName: name
      }));
    };

    let rootRows = [];
    try {
      rootRows = parseListing(await fetchText(base, 16000));
    } catch (error) {
      return { items: [], status: status({ id, name, url: base, error: error.message }) };
    }

    // Direct files at the root, then matching folders one level deep.
    for (const row of rootRows) {
      if (!row.folder && titleMatches(row.name, title)) push(row.name, joinListingUrl(base, row.name), row.size);
    }
    const folders = rootRows.filter((row) => row.folder && titleMatches(row.name.replace(/\/$/, ""), title));
    // Games usually live in a shared content folder rather than a per-game one.
    if (!folders.length) {
      for (const known of ["Discs", "Games", "ROMs", "ISOs"]) {
        const hit = rootRows.find((row) => row.folder && row.name.replace(/\/$/, "").toLowerCase() === known.toLowerCase());
        if (hit) folders.push(hit);
      }
    }
    for (const folder of folders.slice(0, 2)) {
      const folderUrl = joinListingUrl(base, folder.name);
      try {
        const rows = parseListing(await fetchText(folderUrl, 18000)).filter((row) => !row.folder && titleMatches(row.name, title));
        for (const row of rows.slice(0, 6)) push(row.name, joinListingUrl(folderUrl, row.name), row.size);
      } catch (_) { /* keep the folder link below */ }
      if (!found.length) push(folder.name.replace(/\/$/, ""), folderUrl, folder.size);
      if (found.length >= 8) break;
    }
    return { items: found.slice(0, 8), status: status({ id, name, url: base, count: found.length }) };
  }

  const PROVIDERS = {
    "internet-archive-live": internetArchive,
    "minerva-live": minerva,
    "nopaystation-live": noPayStation,
    "mariocube-live": marioCube
  };

  async function runOne(provider) {
    try {
      return await provider();
    } catch (error) {
      return { items: [], status: { id: "", name: "", count: 0, error: String((error && error.message) || error) } };
    }
  }

  /**
   * Look the game up in every live source at once.
   * @returns {{items: Array, status: Array<{id,name,url,count,error}>}}
   */
  async function search(game, options) {
    const opts = options || {};
    const wanted = Array.isArray(opts.sources) && opts.sources.length ? opts.sources : Object.keys(PROVIDERS);
    const results = await Promise.all(wanted.map((id) => (PROVIDERS[id] ? runOne(() => PROVIDERS[id](game)) : null)));
    const items = [];
    const seen = new Set();
    const statuses = [];
    for (const result of results) {
      if (!result) continue;
      if (result.status && result.status.name) statuses.push(result.status);
      for (const entry of result.items || []) {
        const key = (entry.uris || [])[0] || entry.title;
        if (!key || seen.has(key)) continue;
        seen.add(key);
        items.push(entry);
      }
    }
    return { items, status: statuses };
  }

  function searchUrlFor(id, game) {
    const title = gameTitle(game);
    if (id === "internet-archive-live") return archiveSearchUrl(title);
    if (id === "minerva-live") return minervaSearchUrl(title);
    if (id === "nopaystation-live") return npsSearchUrl();
    if (id === "mariocube-live") return marioCubeBase(platformKey(game)) || "https://repo.mariocube.com/";
    return "";
  }

  return {
    PROVIDERS,
    search,
    searchUrlFor,
    parseListing,
    titleMatches,
    normalize,
    sizeOf,
    clearCache: () => cache.clear()
  };
});
