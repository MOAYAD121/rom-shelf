/* ROM Shelf — Mothdex API client.
 *
 * Mothdex (https://api.mothdex.net/v1) is a public, no-auth catalogue with
 * CORS `Access-Control-Allow-Origin: *`. Every response is `{ info, data }`.
 * We always check the HTTP status AND `info.error` / `info.message`, even on a
 * 2xx, and surface `info.message` to the user while letting callers branch on
 * `info.error` (e.g. ENTRY_NOT_FOUND, RATE_LIMIT_ERROR, 429).
 */
(function (root, factory) {
  "use strict";
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.RomShelfMothdex = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const BASE = "https://api.mothdex.net/v1";
  const TIMEOUT = 12000;
  const MAX_RESULTS = 100;

  function MothdexError(message, error, status) {
    const err = new Error(message || error || "Mothdex error");
    err.name = "MothdexError";
    err.mothdexError = error || null;
    err.status = status || 0;
    return err;
  }

  function baseOf(source) {
    const url = String((source && (source.url || source.base)) || "").trim();
    return (url || BASE).replace(/\/+$/, "");
  }

  function isMothdexUrl(url) {
    try {
      const host = new URL(String(url || "")).hostname.toLowerCase();
      return host === "api.mothdex.net" || host.endsWith(".mothdex.net") || host === "mothdex.net";
    } catch (_) { return String(url || "").includes("mothdex"); }
  }

  function activeFetch() {
    if (typeof fetch === "function") return fetch.bind(globalThis);
    return null;
  }

  /** Core request. `method` GET/POST. Body object → JSON for POST. */
  async function request(base, path, options) {
    const opts = options || {};
    const method = opts.method || "POST";
    const doFetch = opts.fetch || activeFetch();
    if (!doFetch) throw MothdexError("Fetch is not available in this environment.", "NO_FETCH");
    const url = (base || BASE).replace(/\/+$/, "") + path;
    const init = { method, mode: "cors", credentials: "omit", cache: "no-store", headers: {} };
    // A JSON content type triggers a CORS preflight that the Mothdex API does
    // not answer, which blocked every search in the browser. A plain-text body
    // is a CORS-safelisted request, and the API still parses the JSON inside.
    if (method === "POST") init.headers["Content-Type"] = "text/plain;charset=UTF-8";
    if (opts.body !== undefined && method !== "GET") init.body = JSON.stringify(opts.body);
    if (typeof AbortSignal !== "undefined" && AbortSignal.timeout) init.signal = AbortSignal.timeout(opts.timeout || TIMEOUT);

    let response;
    try {
      response = await doFetch(url, init);
    } catch (error) {
      throw MothdexError("Mothdex: network error — " + (error.message || error), "NETWORK_ERROR", 0);
    }
    if (!response || response.ok === false) {
      let payload = null;
      try { payload = await response.json(); } catch (_) { payload = null; }
      const info = (payload && payload.info) || {};
      const message = info.message || ("HTTP " + (response ? response.status : 0));
      throw MothdexError("Mothdex: " + message, info.error || ("HTTP_" + (response ? response.status : 0)), response ? response.status : 0);
    }
    let payload;
    try { payload = await response.json(); } catch (_) { throw MothdexError("Mothdex: invalid JSON response.", "INVALID_JSON", response.status); }
    const info = (payload && payload.info) || {};
    // Always honor info.error / info.message even on HTTP 200.
    if (info.error) throw MothdexError("Mothdex: " + (info.message || info.error), info.error, response.status);
    if (!payload || typeof payload !== "object") throw MothdexError("Mothdex: invalid response.", "INVALID_RESPONSE", response.status);
    return payload;
  }

  async function search(source, params) {
    const filters = Object.assign({}, (source && source.filters) || {}, params || {});
    const body = {};
    if (filters.search_key !== undefined) body.search_key = filters.search_key;
    if (filters.platforms !== undefined) body.platforms = filters.platforms;
    if (filters.regions !== undefined) body.regions = filters.regions;
    if (filters.serial !== undefined) body.serial = filters.serial;
    body.max_results = Math.min(MAX_RESULTS, Math.max(1, Number(filters.max_results) || MAX_RESULTS));
    body.page = Math.max(1, Number(filters.page) || 1);
    const payload = await request(baseOf(source), "/search", { method: "POST", body, fetch: (source && source.fetch) || (params && params.fetch) });
    const data = payload.data || {};
    return {
      results: Array.isArray(data.results) ? data.results : [],
      current_results: Number(data.current_results) || (data.results ? data.results.length : 0),
      total_results: Number(data.total_results) || 0,
      current_page: Number(data.current_page) || body.page,
      total_pages: Number(data.total_pages) || 0,
      info: payload.info || {}
    };
  }

  /** Page through every result (max 100 per page) collecting raw entries. */
  async function searchAll(source, params) {
    const first = await search(source, params);
    let all = first.results.slice();
    const totalPages = first.total_pages || 1;
    const filters = Object.assign({}, (source && source.filters) || {}, params || {});
    for (let page = 2; page <= totalPages && page <= 500; page++) {
      const next = await search(source, Object.assign({}, filters, { page, max_results: MAX_RESULTS, fetch: source && source.fetch }));
      all = all.concat(next.results);
      if (!next.results.length) break;
    }
    return { results: all, total_results: first.total_results || all.length, total_pages: totalPages };
  }

  async function entry(source, slug) {
    const payload = await request(baseOf(source), "/entry", { method: "POST", body: { slug: String(slug || "") }, fetch: source && source.fetch });
    return (payload.data && payload.data.entry) || null;
  }

  async function random(source, filters) {
    const body = Object.assign({}, (source && source.filters) || {}, filters || {});
    const payload = await request(baseOf(source), "/entry/random", { method: "POST", body, fetch: source && source.fetch });
    return (payload.data && payload.data.entry) || null;
  }

  async function platforms(source, method) {
    const payload = await request(baseOf(source), "/platforms", { method: method || "POST", body: {}, fetch: source && source.fetch });
    return (payload.data && payload.data.platforms) || {};
  }

  async function regions(source, method) {
    const payload = await request(baseOf(source), "/regions", { method: method || "POST", body: {}, fetch: source && source.fetch });
    return (payload.data && payload.data.regions) || [];
  }

  async function info(source, method) {
    const payload = await request(baseOf(source), "/info", { method: method || "POST", body: {}, fetch: source && source.fetch });
    return (payload.data && Number(payload.data.total_entries)) || 0;
  }

  /** Convert a Mothdex `Link` for the existing download system. */
  function linkToDownload(entry, link) {
    const filename = String(link.filename || link.url || "").split("/").pop() || String(entry.title || "download");
    return {
      title: String(entry.title || filename),
      slug: entry.slug || "",
      filename,
      url: String(link.url || ""),
      uris: link.url ? [String(link.url)] : [],
      fileSize: Number(link.size) || 0,
      size_str: link.size_str || "",
      sizeBytes: Number(link.size) || 0,
      platform: entry.platform || "unknown",
      sourceName: link.source_name || "Mothdex",
      sourceUrl: link.source_url || BASE,
      // Keep every link field available for display.
      link: {
        type: link.type || "", extras: link.extras || "", format: link.format || "",
        filename: link.filename || "", url: link.url || "", size: link.size || 0,
        size_str: link.size_str || "", source_name: link.source_name || "", source_url: link.source_url || ""
      }
    };
  }

  /** Mothdex `Entry` → RawDownloadItem (one per `links[]`; skip linkless). */
  function toRawDownloadItems(entry) {
    if (!entry || typeof entry !== "object") return [];
    const links = Array.isArray(entry.links) ? entry.links : [];
    const platform = entry.platform || "unknown";
    const regions = Array.isArray(entry.regions) ? entry.regions : [];
    if (!links.length) return [];
    return links.map((link) => {
      const item = linkToDownload(entry, link);
      item.platform = platform;
      item.regions = regions;
      item.serial = entry.serial || "";
      item.cover_url = entry.cover_url || "";
      item.slug = entry.slug || "";
      return item;
    }).filter((item) => item.uris.length);
  }

  /** Rows ready for SourceManager.indexRows(). */
  async function refreshRows(source, params) {
    const { results } = await searchAll(source, params);
    const rows = [];
    for (const entry of results) rows.push(...toRawDownloadItems(entry));
    return rows;
  }

  return {
    BASE, MAX_RESULTS, MothdexError, isMothdexUrl, baseOf,
    request, search, searchAll, entry, random, platforms, regions, info,
    linkToDownload, toRawDownloadItems, refreshRows
  };
});
