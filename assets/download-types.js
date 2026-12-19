/* ROM Shelf — download catalog data contracts.
 *
 * Loaded as a plain script in the browser and as a CommonJS module in Node tests.
 * Runtime validators mirror the JSDoc schemas below so a malformed source JSON
 * can be rejected before it ever reaches the index.
 */
(function (root, factory) {
  "use strict";
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.DownloadTypes = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  /**
   * @typedef {Object} DownloadSource
   * @property {string} id
   * @property {string} name                 Ex. "Redump", "Rutracker"
   * @property {string} url                  URL of the JSON file
   * @property {boolean} isEnabled
   * @property {string|number} [lastUpdated]
   */

  /**
   * @typedef {Object} RawDownloadItem
   * @property {string} title               Untouched, original title (for display)
   * @property {string[]} uris              HTTP/magnet/ed2k links
   * @property {string|number} [fileSize]
   * @property {string|number} [uploadDate]
   * @property {string} [platform]
   */

  /**
   * @typedef {Object} IndexedDownloadItem
   * @property {string} id
   * @property {string} title
   * @property {string[]} uris
   * @property {string|number} [fileSize]
   * @property {string|number} [uploadDate]
   * @property {string} [platform]
   * @property {string} sourceId
   * @property {string} sourceName
   * @property {string} normalizedTitle
   * @property {string} baseGameKey
   * @property {string[]} tokens
   * @property {number} sequelNumber
   * @property {'base'|'dlc'|'update'} itemKind
   */

  const SOURCE_FIELDS = ["id", "name", "url", "fallbackUrl", "isEnabled", "lastUpdated", "type", "filters", "kind"];
  const RAW_FIELDS = ["title", "uris", "fileSize", "uploadDate", "platform",
    "slug", "serial", "regions", "coverUrl", "sourceName", "sourceUrl", "sizeStr", "link"];
  const INDEXED_FIELDS = RAW_FIELDS.concat([
    "id", "sourceId", "sourceName", "normalizedTitle", "baseGameKey",
    "tokens", "sequelNumber", "itemKind", "sizeBytes"
  ]);

  function text(value) {
    if (value === null || value === undefined) return "";
    return String(value).trim();
  }

  function pick(source, keys) {
    for (const key of keys) {
      if (source && Object.prototype.hasOwnProperty.call(source, key) && source[key] !== null && source[key] !== undefined) {
        return source[key];
      }
    }
    return undefined;
  }

  function asUriList(value) {
    if (Array.isArray(value)) {
      return value.map((entry) => {
        if (entry && typeof entry === "object") return text(entry.url || entry.uri || entry.link || entry.magnet || entry.href || "");
        return text(entry);
      }).filter(Boolean);
    }
    const single = text(value);
    if (!single) return [];
    return single.split(/\r?\n|,|\s{2,}/).map(text).filter(Boolean);
  }

  /** Small, deterministic hash so the same source row keeps the same id. */
  function hashId(input) {
    const value = String(input || "");
    let hash = 0x811c9dc5;
    for (let index = 0; index < value.length; index += 1) {
      hash ^= value.charCodeAt(index);
      hash = Math.imul(hash, 0x01000193) >>> 0;
    }
    return hash.toString(16).padStart(8, "0");
  }

  /** Parse both English and Arabic size labels into bytes. */
  function parseSize(value) {
    if (typeof value === "number" && Number.isFinite(value)) return Math.max(0, Math.round(value));
    const match = text(value).replace(/,/g, "").match(/([0-9]+(?:\.[0-9]+)?)\s*(B|KB|MB|GB|TB|ج\.?ب|ك\.?ب|م\.?ب)/i);
    if (!match) return 0;
    const unit = match[2].toLowerCase();
    const multipliers = {
      b: 1, kb: 1024, mb: 1024 ** 2, gb: 1024 ** 3, tb: 1024 ** 4,
      "ج.ب": 1024 ** 3, "جب": 1024 ** 3, "ك.ب": 1024, "كب": 1024,
      "م.ب": 1024 ** 2, "مب": 1024 ** 2
    };
    return Math.round(Number(match[1]) * (multipliers[unit] || 1));
  }

  function isDownloadSource(value) {
    if (!value || typeof value !== "object") return false;
    return text(value.id).length > 0 && text(value.name).length > 0 &&
      text(value.url).length > 0 && typeof value.isEnabled === "boolean";
  }

  function createDownloadSource(value) {
    const source = value && typeof value === "object" ? value : {};
    const url = text(pick(source, ["url", "sourceUrl", "jsonUrl"]));
    const name = text(pick(source, ["name", "title"])) || url;
    return {
      id: text(pick(source, ["id"])) || hashId(url + "|" + name),
      name,
      url,
      fallbackUrl: text(pick(source, ["fallbackUrl", "fallback"])),
      isEnabled: source.isEnabled !== false,
      lastUpdated: pick(source, ["lastUpdated", "updatedAt", "lastUpdatedAt"]) || null,
      type: text(pick(source, ["type", "kind", "provider"])) || "json",
      filters: (source.filters && typeof source.filters === "object") ? source.filters : {}
    };
  }

  function isRawDownloadItem(value) {
    if (!value || typeof value !== "object") return false;
    return text(pick(value, ["title", "name"])).length > 0 &&
      Array.isArray(pick(value, ["uris", "urls", "links", "magnets"]));
  }

  function toRawDownloadItem(value, source) {
    const row = value && typeof value === "object" ? value : { title: text(value) };
    const title = text(pick(row, ["title", "name", "game", "fileName", "file"]));
    const uris = asUriList(pick(row, ["uris", "urls", "links", "magnets", "uri", "url", "link", "magnet"]));
    const fileSize = pick(row, ["fileSize", "size", "bytes", "file_size"]);
    const uploadDate = pick(row, ["uploadDate", "date", "uploadedAt", "addedAt", "timestamp", "updatedAt"]);
    const platform = text(pick(row, ["platform", "system", "console", "platformName"]));
    const sourceId = source ? source.id || "" : "";
    return {
      id: hashId(sourceId + "|" + platform + "|" + title + "|" + (uris[0] || "")),
      title,
      uris,
      fileSize: fileSize === undefined ? "" : fileSize,
      sizeBytes: parseSize(fileSize),
      uploadDate: uploadDate === undefined ? null : uploadDate,
      platform,
      sourceId,
      slug: text(pick(row, ["slug"])),
      serial: text(pick(row, ["serial"])),
      regions: Array.isArray(row.regions) ? row.regions : [],
      coverUrl: text(pick(row, ["coverUrl", "cover_url"])),
      sourceName: text(pick(row, ["sourceName", "source_name"])) || (source ? source.name || "" : ""),
      sourceUrl: text(pick(row, ["sourceUrl", "source_url"])),
      sizeStr: text(pick(row, ["sizeStr", "size_str"])),
      link: (row.link && typeof row.link === "object") ? row.link : null
    };
  }

  /** Accept a bare array or the common `{ items: [...] }` style envelopes. */
  function extractRawItems(payload) {
    if (Array.isArray(payload)) return payload;
    if (!payload || typeof payload !== "object") return [];
    const keys = ["items", "data", "results", "games", "roms", "downloads", "list", "catalog", "entries",
      "files", "docs", "rows", "records", "torrents"];
    for (const key of keys) {
      if (Array.isArray(payload[key])) return payload[key];
      if (payload[key] && typeof payload[key] === "object") {
        if (Array.isArray(payload[key].items)) return payload[key].items;
        if (Array.isArray(payload[key].docs)) return payload[key].docs;
        if (Array.isArray(payload[key].files)) return payload[key].files;
      }
    }
    const values = Object.values(payload).filter((entry) => entry && typeof entry === "object" && !Array.isArray(entry));
    if (values.length && values.every((entry) => pick(entry, ["title", "name"]) !== undefined)) return values;
    return [];
  }

  function createIndexedItem(raw, source, normalized) {
    const info = normalized || {};
    return {
      id: text(raw.id) || hashId((source && source.id) + "|" + raw.title + "|" + (raw.uris || [])[0]),
      title: text(raw.title),
      uris: Array.isArray(raw.uris) ? raw.uris.map(text).filter(Boolean) : [],
      fileSize: raw.fileSize === undefined ? "" : raw.fileSize,
      sizeBytes: Number(raw.sizeBytes) || parseSize(raw.fileSize),
      uploadDate: raw.uploadDate === undefined ? null : raw.uploadDate,
      platform: text(raw.platform),
      detectedPlatform: text(info.platform),
      sourceId: source ? source.id : "",
      sourceName: source ? source.name : "",
      normalizedTitle: text(info.cleanTitle || info.normalizedTitle || raw.title),
      baseGameKey: text(info.baseGameKey || info.cleanTitle || raw.title),
      tokens: Array.isArray(info.tokens) ? info.tokens.slice() : [],
      sequelNumber: Number(info.sequelNumber) || 1,
      itemKind: ["base", "dlc", "update"].indexOf(info.itemKind) >= 0 ? info.itemKind : "base",
      slug: text(raw.slug),
      serial: text(raw.serial),
      regions: Array.isArray(raw.regions) ? raw.regions : [],
      coverUrl: text(raw.coverUrl),
      sourceUrl: text(raw.sourceUrl),
      sizeStr: text(raw.sizeStr),
      link: raw.link || null
    };
  }

  function isIndexedDownloadItem(value) {
    if (!value || typeof value !== "object") return false;
    return text(value.id).length > 0 && text(value.title).length > 0 &&
      Array.isArray(value.uris) && Array.isArray(value.tokens) &&
      text(value.sourceId).length > 0 && text(value.baseGameKey).length > 0 &&
      ["base", "dlc", "update"].indexOf(value.itemKind) >= 0;
  }

  return {
    SOURCE_FIELDS,
    RAW_FIELDS,
    INDEXED_FIELDS,
    createDownloadSource,
    toRawDownloadItem,
    createIndexedItem,
    extractRawItems,
    isDownloadSource,
    isRawDownloadItem,
    isIndexedDownloadItem,
    parseSize,
    hashId
  };
});
