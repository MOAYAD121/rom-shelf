/* ROM Shelf — optional SteamGridDB artwork provider (v2 API).
 *
 * SteamGridDB requires a personal API key. Nothing is sent unless the user
 * adds a key in Settings; images stay remote URLs and are never written to
 * the device by this module.
 */
(function (root, factory) {
  "use strict";
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.RomShelfSgdb = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const BASE = "https://www.steamgriddb.com/api/v2/";
  const TIMEOUT = 8000;

  function keyOf(settings) {
    return String((settings && settings.sgdbKey) || "").trim();
  }

  function hasKey(settings) {
    return keyOf(settings).length > 0;
  }

  function request(path, key, asJson) {
    const init = {
      method: "GET",
      mode: "cors",
      credentials: "omit",
      cache: "no-store",
      headers: { Authorization: "Bearer " + key, Accept: "application/json" }
    };
    if (typeof AbortSignal !== "undefined" && AbortSignal.timeout) init.signal = AbortSignal.timeout(TIMEOUT);
    return fetch(BASE + path, init).then((response) => {
      if (!response || response.ok === false) {
        const error = new Error("SteamGridDB HTTP " + (response && response.status));
        error.code = response && response.status === 401 ? "auth" : "http";
        throw error;
      }
      return asJson === false ? response.text() : response.json();
    });
  }

  function plain(value) {
    return String(value || "").toLowerCase().replace(/[^a-z0-9]+/g, "");
  }

  async function search(title, settings, options) {
    const key = keyOf(settings);
    if (!key || !title) return [];
    const opts = options || {};
    const payload = await request("search/autocomplete/" + encodeURIComponent(title), key);
    const rows = (payload && payload.data) || [];
    if (!rows.length) return [];
    const wanted = plain(title);
    const exact = rows.find((row) => plain(row.name) === wanted) || rows[0];
    if (!exact || !exact.id) return [];
    const kinds = opts.types || ["grids", "heroes", "logos", "icons"];
    const lists = await Promise.all(kinds.map(async (kind) => {
      try {
        const data = await request(kind + "/game/" + encodeURIComponent(exact.id), key);
        return (data && data.data || []).map((image) => ({
          url: image.url,
          type: kind,
          id: image.id,
          width: Number(image.width) || 0,
          height: Number(image.height) || 0
        }));
      } catch (_) { return []; }
    }));
    return lists.flat().filter((image) => /^https?:\/\//i.test(image.url)).slice(0, 24);
  }

  return { BASE, hasKey, keyOf, search, request, normalize: plain };
});
