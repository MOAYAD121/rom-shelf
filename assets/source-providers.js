/* ROM Shelf — catalog adapters for public download sources.
 *
 * SourceManager only understands JSON catalogs. These adapters translate the
 * public formats offered by Internet Archive, NoPayStation, MiNERVA Archive
 * and MarioCube into the same simple { items: [...] } shape. No bytes are
 * stored here: only titles, remote URLs and sizes.
 */
(function (root, factory) {
  "use strict";
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.SourceProviders = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const ARCHIVE_EXTS = /\.(zip|7z|rar|tar|gz|tgz|iso|bin|cue|img|nes|snes|gba|gb|gbc|nds|3ds|wbfs|rvz|chd|rom|pkg|wad|cia|nsp|xci|z64|v64|n64|gen|md|sms|gg|arc|cue|zip)$/i;
  const TIMEOUT = 18000;
  let activeFetch = null;

  function httpGet(url, asText) {
    const doFetch = activeFetch || (typeof fetch === "function" ? fetch : null);
    if (!doFetch) throw new Error("Fetch is not available in this environment.");
    const init = { mode: "cors", credentials: "omit", cache: "no-store" };
    if (typeof AbortSignal !== "undefined" && AbortSignal.timeout) init.signal = AbortSignal.timeout(TIMEOUT);
    return doFetch(url, init).then((response) => {
      if (!response || response.ok === false) throw new Error("HTTP " + (response && response.status));
      return asText ? response.text() : response.json();
    });
  }

  function hostOf(url) {
    try { return new URL(url).hostname.toLowerCase(); } catch (_) { return ""; }
  }

  function absUrl(href, base) {
    try { return new URL(href, base).href; } catch (_) { return ""; }
  }

  function platformFrom(name) {
    const value = String(name || "").toLowerCase();
    if (/psx|ps1|playstation/.test(value)) return "psx";
    if (/psp/.test(value)) return "psp";
    if (/ps3/.test(value)) return "ps3";
    if (/psv|vita/.test(value)) return "vita";
    if (/wiiu/.test(value)) return "wiiu";
    if (/gamecube|ngc/.test(value)) return "gc";
    if (/wii/.test(value)) return "wii";
    if (/n64/.test(value)) return "n64";
    if (/snes/.test(value)) return "snes";
    if (/nes/.test(value)) return "nes";
    return "unknown";
  }

  function archiveFileItem(identifier, file, title) {
    const name = String(file.name || file.file || "");
    const size = Number(file.size || file.file_size || 0) || 0;
    if (!name || size < 1024 || !ARCHIVE_EXTS.test(name)) return null;
    const uri = "https://archive.org/download/" + encodeURIComponent(identifier)
      + "/" + name.split("/").map(encodeURIComponent).join("/");
    return {
      title: title || String(file.title || name).replace(/\.[^.]+$/, ""),
      uris: [uri],
      fileSize: size,
      platform: platformFrom(title || name),
      source: "Internet Archive"
    };
  }

  async function internetArchive(url) {
    const parsed = new URL(url);
    const match = parsed.pathname.match(/\/metadata\/([^/]+)/);
    if (match) {
      const identifier = decodeURIComponent(match[1]);
      const meta = await httpGet(url, false);
      const title = meta && meta.metadata && (meta.metadata.title || meta.metadata.identifier) || identifier;
      const items = (meta && meta.files || []).map((file) => archiveFileItem(identifier, file, title)).filter(Boolean);
      return { items: items.slice(0, 2000) };
    }
    if (parsed.pathname.indexOf("advancedsearch.php") >= 0) {
      const payload = await httpGet(url, false);
      const docs = (payload && payload.response && payload.response.docs) || [];
      const groups = await Promise.all(docs.slice(0, 60).map(async (doc) => {
        const identifier = doc.identifier;
        if (!identifier) return [];
        try {
          const meta = await httpGet("https://archive.org/metadata/" + encodeURIComponent(identifier), false);
          const title = doc.title || (meta.metadata && meta.metadata.title) || identifier;
          return (meta.files || []).map((file) => archiveFileItem(identifier, file, title)).filter(Boolean).slice(0, 3);
        } catch (_) { return []; }
      }));
      return { items: groups.flat().slice(0, 1000) };
    }
    throw new Error("Internet Archive: provide a metadata or advancedsearch.php URL.");
  }

  function parseTsv(text, url) {
    const lines = String(text || "").split(/\r?\n/).filter((line) => line.trim());
    if (!lines.length) return [];
    const head = lines[0].split("\t").map((cell) => cell.trim().toLowerCase());
    const at = (names) => {
      for (const name of names) {
        const idx = head.indexOf(name);
        if (idx >= 0) return idx;
      }
      return -1;
    };
    const iTitle = at(["name", "title", "game"]);
    const iUrl = at(["pkg direct link", "url", "link", "direct link"]);
    const iSize = at(["file size", "size", "bytes"]);
    const iRegion = at(["region"]);
    if (iTitle < 0 || iUrl < 0) return [];
    return lines.slice(1).map((line) => {
      const cells = line.split("\t");
      const title = (cells[iTitle] || "").trim();
      const uri = (cells[iUrl] || "").replace(/^http:/, "https:").trim();
      if (!title || !/^https?:\/\//i.test(uri)) return null;
      return {
        title,
        uris: [uri],
        fileSize: Number(String(cells[iSize] || "").replace(/[^\d]/g, "")) || 0,
        platform: platformFrom(url),
        region: (cells[iRegion] || "").trim() || undefined
      };
    }).filter(Boolean);
  }

  async function noPayStation(url) {
    const text = await httpGet(url, true);
    return { items: parseTsv(text, url) };
  }

  async function minerva(url) {
    const payload = await httpGet(url, false);
    const torrents = (payload && payload.torrents) || (Array.isArray(payload) ? payload : []);
    const items = torrents.map((torrent) => {
      const name = String(torrent.name || torrent.title || "");
      const hash = String(torrent.info_hash || torrent.infoHash || "");
      if (!name || !hash) return null;
      const uris = [
        "https://cdn.minerva-archive.org/" + encodeURIComponent(name.replace(/\.torrent$/i, "") + ".torrent"),
        "magnet:?xt=urn:btih:" + encodeURIComponent(hash) + "&dn=" + encodeURIComponent(name)
      ];
      return { title: name.replace(/\.torrent$/i, ""), uris, fileSize: Number(torrent.size_bytes) || 0, platform: "unknown", source: "MiNERVA Archive" };
    }).filter(Boolean);
    return { items: items.slice(0, 2000) };
  }

  async function marioCube(url) {
    const html = await httpGet(url, true);
    const items = [];
    const seen = new Set();
    const re = /href\s*=\s*["']([^"']+)["']/gi;
    let found;
    while ((found = re.exec(html)) && items.length < 1500) {
      const href = found[1];
      if (/^(#|mailto:|javascript:|\?)/i.test(href) || /\/+$/.test(href)) continue;
      const target = absUrl(href, url);
      if (!target || seen.has(target)) continue;
      seen.add(target);
      const path = (() => { try { return decodeURIComponent(new URL(target).pathname); } catch (_) { return target; } })();
      const name = path.split("/").pop() || target;
      if (!name || name.length < 4) continue;
      items.push({
        title: name.replace(/\.[^.]+$/, "").replace(/[_+]/g, " "),
        uris: [target],
        platform: platformFrom(path),
        source: "MarioCube"
      });
    }
    return { items };
  }

  const SWITCH_EXTS = /\.(nsp|nsz|xci|xcz|nca|nro|wad|zip|7z|rar)$/i;

  /* Sakura Shop publishes one JSON file with a flat `files` array. Each entry
     is "files/<bucket>/<Title>/<Title> [TitleID][Region][vN].nsz#<file>"; the
     path before `#` is the real download URL and the file name carries the
     title, TitleID and region tags. */
  const SHOP_TITLE_TAGS = /\[[^\]]*\]/g;
  /* Release-site tags live in parentheses: "(nsw2u.com)", "(nsw2u)", while a
     real language tag such as "(Spanish)" stays in the title. */
  const SHOP_RELEASE_HOST = /\((?:[a-z0-9-]+\.[a-z]{2,}|[^()\s]*(?:nsw2u|nxbrew|ziperto|switch-xci|nswgame|romsfun|romslab)[^()\s]*)\)/gi;
  const SHOP_ORIGIN = "https://sakurashop.st/";

  function shopTitle(name) {
    return String(name || "")
      .replace(/\.[a-z0-9]{2,5}$/i, "")
      .replace(SHOP_TITLE_TAGS, " ")
      .replace(SHOP_RELEASE_HOST, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  function shopRegion(name) {
    const match = String(name || "").match(/\[(US|EU|JP|JPN|KR|TW|CN|HK|AS|WORLD)\]/i);
    if (!match) return "";
    const region = match[1].toUpperCase();
    if (region === "JPN") return "JP";
    if (region === "WORLD") return "World";
    return region;
  }

  function shopTitleId(name) {
    const match = String(name || "").match(/\[([0-9A-F]{16})\]/i);
    return match ? match[1].toUpperCase() : "";
  }

  async function sakuraShop(url) {
    const payload = await httpGet(url, false);
    const files = Array.isArray(payload) ? payload : (payload && Array.isArray(payload.files) ? payload.files : []);
    // The bundled snapshot is addressed relative to the app, so fall back to
    // the shop origin when the URL carries none.
    const base = (() => {
      try { return new URL(url).origin + "/"; } catch (_) { return SHOP_ORIGIN; }
    })();
    const items = [];
    const seen = new Set();
    for (const file of files) {
      const raw = String((file && (file.url || file.path || file.file)) || "");
      if (!raw) continue;
      const localPath = raw.split("#")[0];
      let fileName = "";
      try { fileName = decodeURIComponent(localPath.split("/").pop() || ""); } catch (_) { fileName = localPath.split("/").pop() || ""; }
      if (!fileName || !SWITCH_EXTS.test(fileName)) continue;
      const target = /^https?:\/\//i.test(localPath) ? localPath : absUrl(localPath, base);
      if (!target || seen.has(target)) continue;
      seen.add(target);
      const title = shopTitle(fileName);
      if (!title) continue;
      items.push({
        title,
        uris: [target],
        fileSize: Number((file && (file.size || file.file_size)) || 0) || 0,
        platform: "switch",
        region: shopRegion(fileName) || undefined,
        serial: shopTitleId(fileName) || undefined,
        source: "Sakura Shop"
      });
    }
    return { items: items.slice(0, 40000) };
  }

  function tinfoilFileUrl(file, base) {
    const candidates = [];
    if (typeof file.url === "string") candidates.push(file.url);
    if (typeof file.uri === "string") candidates.push(file.uri);
    if (typeof file.link === "string") candidates.push(file.link);
    if (Array.isArray(file.urls)) candidates.push(...file.urls);
    if (Array.isArray(file.paths)) candidates.push(...file.paths);
    const name = String(file.name || file.title || file.id || "");
    for (const value of candidates) {
      if (/^https?:\/\//i.test(value)) return value;
    }
    if (name && base && !/\.tfl$/i.test(name)) {
      try { return new URL(name, base.endsWith("/") ? base : base + "/").href; } catch (_) { /* noop */ }
    }
    return "";
  }

  async function tinfoil(url) {
    let payload;
    try {
      payload = await httpGet(url, false);
    } catch (error) {
      throw new Error("Tinfoil shop is not a public JSON shop (or it needs Tinfoil/auth): " + (error.message || error));
    }
    const items = [];
    async function addFile(file, base) {
      const name = String(file.name || file.title || file.id || "");
      const target = tinfoilFileUrl(file, base);
      if (!name || !target || !/^https?:\/\//i.test(target)) return;
      if (!SWITCH_EXTS.test(name) && !SWITCH_EXTS.test(target)) return;
      items.push({
        title: name.replace(/\.[^.]+$/, "").replace(/_+/g, " "),
        uris: [target],
        fileSize: Number(file.size || file.file_size || 0) || 0,
        platform: "switch",
        source: "tinfoil-shops"
      });
    }
    const files = (payload && payload.files) || [];
    for (const file of files) await addFile(file, url);
    return { items: items.slice(0, 2000) };
  }

  async function fetchCatalog(url, fetchImpl) {
    const previous = activeFetch;
    activeFetch = fetchImpl || null;
    try { return await dispatch(url); } finally { activeFetch = previous; }
  }

  async function dispatch(url) {
    const host = hostOf(url);
    if (host === "archive.org" || host.endsWith(".archive.org")) return internetArchive(url);
    if (host.indexOf("nopaystation") >= 0) return noPayStation(url);
    if (host.indexOf("minerva-archive") >= 0) return minerva(url);
    if (host.indexOf("mariocube") >= 0) return marioCube(url);
    if (host.indexOf("sakurashop") >= 0 || /sakura-shop\.json$/i.test(url)) return sakuraShop(url);
    if (host.indexOf("tinfoil") >= 0 || host.endsWith("opennx.github.io")) return tinfoil(url);
    if (/tinfoil-shops/i.test(url)) return tinfoil("https://opennx.github.io/tinfoil.json");
    return null;
  }

  return { fetchCatalog, parseTsv, platformFrom, sakuraShop, shopTitle };
});
