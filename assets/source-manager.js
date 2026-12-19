/* ROM Shelf — download source manager.
 *
 * Fetches a source JSON once, normalizes every row a single time, persists the
 * index in IndexedDB, and answers game lookups from an in-memory index.
 */
(function (root, factory) {
  "use strict";
  const deps = (typeof module === "object" && module.exports)
    ? {
        Types: require("./download-types.js"),
        Normalizer: require("./title-normalizer.js"),
        Matcher: require("./game-matcher.js"),
        Providers: require("./source-providers.js"),
        Mothdex: require("./mothdex.js")
      }
    : {
        Types: root && root.DownloadTypes,
        Normalizer: root && root.TitleNormalizer,
        Matcher: root && root.GameMatcher,
        Providers: root && root.SourceProviders,
        Mothdex: root && root.RomShelfMothdex
      };
  const api = factory(deps);
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.SourceManager = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function (deps) {
  "use strict";

  const Types = deps.Types;
  const Normalizer = deps.Normalizer;
  const Matcher = deps.Matcher;
  const Mothdex = deps.Mothdex || null;

  function createSourceManager(options) {
    const config = options || {};
    const db = config.db || (typeof window !== "undefined" && window.DB) || null;
    const fetchImpl = config.fetch || (typeof globalThis !== "undefined" ? globalThis.fetch : null);
    let sources = [];
    let index = [];
    let ready = false;
    const listeners = new Set();

    function emit() {
      listeners.forEach((listener) => { try { listener(); } catch (_) { /* noop */ } });
    }

    function subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    }

    async function init() {
      if (ready) return { sources, index };
      if (db && typeof db.getDownloadSources === "function") {
        const [storedSources, storedIndex] = await Promise.all([
          db.getDownloadSources().catch(() => []),
          db.getDownloadIndex().catch(() => [])
        ]);
        sources = (storedSources || []).map((source) => Types.createDownloadSource(source));
        index = storedIndex || [];
      }
      ready = true;
      return { sources, index };
    }

    function setSources(list) {
      sources = (Array.isArray(list) ? list : []).map((source) => Types.createDownloadSource(source));
      ready = true;
      return sources;
    }

    function listSources() {
      return sources.slice();
    }

    async function toggleSource(id) {
      const source = sources.find((entry) => entry.id === id);
      if (!source) return null;
      source.isEnabled = source.isEnabled === false;
      if (db && typeof db.putDownloadSource === "function") await db.putDownloadSource(source);
      emit();
      return source;
    }

    function getIndex() {
      return index.slice();
    }

    async function addSource(input, options) {
      const source = Types.createDownloadSource(input);
      if (db && typeof db.putDownloadSource === "function") await db.putDownloadSource(source);
      sources = sources.filter((entry) => entry.id !== source.id).concat(source);
      emit();
      if (options && options.skipFetch) return { source, count: 0, items: [] };
      return refreshSource(source.id);
    }

    /** Normalize raw rows exactly once and replace the rows for one source. */
    async function indexRows(source, rows) {
      // Normalize each row exactly once, then reuse the indexed form everywhere.
      const items = rows
        .map((row) => Types.toRawDownloadItem(row, source))
        .filter((raw) => Types.isRawDownloadItem(raw))
        .map((raw) => Types.createIndexedItem(raw, source, Normalizer.normalizeTitle(raw.title)));
      if (!items.length) throw new Error("The source has no usable download items.");

      if (db && typeof db.clearDownloadIndexBySource === "function") {
        await db.clearDownloadIndexBySource(source.id);
      }
      if (db && typeof db.putDownloadIndex === "function") await db.putDownloadIndex(items);
      index = index.filter((item) => item.sourceId !== source.id).concat(items);

      source.lastUpdated = Date.now();
      source.itemCount = items.length;
      if (db && typeof db.putDownloadSource === "function") await db.putDownloadSource(source);
      emit();
      return { source, count: items.length, items };
    }

    async function refreshSource(id) {
      const source = sources.find((entry) => entry.id === id);
      if (!source) throw new Error("Unknown download source.");
      if (!fetchImpl) throw new Error("Fetch is not available in this environment.");

      // Mothdex API sources use POST /search with `{info,data}` envelopes.
      if (Mothdex && (source.type === "mothdex" || Mothdex.isMothdexUrl(source.url))) {
        const rows = await Mothdex.refreshRows(Object.assign({ fetch: fetchImpl }, source));
        if (!rows.length) throw new Error("Mothdex: no usable download items.");
        return indexRows(source, rows);
      }

      // Some catalogs sit behind a challenge that blocks direct fetches. When
      // the live URL fails, retry the bundled snapshot before giving up.
      const urls = [source.url, source.fallbackUrl].filter(Boolean);
      let payload = null;
      let lastError = null;
      for (const candidate of urls) {
        try {
          const adapter = deps.Providers && deps.Providers.fetchCatalog
            ? await deps.Providers.fetchCatalog(candidate, fetchImpl)
            : null;
          if (adapter) {
            payload = adapter;
            break;
          }
          const response = await fetchImpl(candidate, { cache: "no-store", credentials: "omit" });
          if (response && response.ok === false) throw new Error("HTTP " + response.status);
          payload = response && typeof response.json === "function" ? await response.json() : response;
          if (payload) break;
        } catch (error) {
          lastError = error;
        }
      }
      if (!payload) throw lastError || new Error("Failed to load the source.");
      const rows = Types.extractRawItems(payload);
      if (!rows.length) throw new Error("Invalid source structure: no item array found.");
      return indexRows(source, rows);
    }

    /** Import a local JSON catalog without a network round-trip. */
    async function ingestSource(id, payload) {
      const source = sources.find((entry) => entry.id === id);
      if (!source) throw new Error("Unknown download source.");
      const rows = Types.extractRawItems(payload);
      if (!rows.length) throw new Error("Invalid source structure: no item array found.");
      return indexRows(source, rows);
    }

    async function refreshAll() {
      const results = [];
      for (const source of sources.filter((entry) => entry.isEnabled !== false)) {
        try {
          results.push(await refreshSource(source.id));
        } catch (error) {
          results.push({ source, error });
        }
      }
      return results;
    }

    async function removeSource(id) {
      if (db) {
        if (typeof db.clearDownloadIndexBySource === "function") await db.clearDownloadIndexBySource(id);
        if (typeof db.removeDownloadSource === "function") await db.removeDownloadSource(id);
      }
      sources = sources.filter((source) => source.id !== id);
      index = index.filter((item) => item.sourceId !== id);
      emit();
      return true;
    }

    function query(options) {
      const config = options || {};
      let rows = index;
      if (config.sourceId) rows = rows.filter((item) => item.sourceId === config.sourceId);
      const wantedKinds = Array.isArray(config.itemKinds) ? config.itemKinds : null;
      if (wantedKinds) rows = rows.filter((item) => wantedKinds.indexOf(item.itemKind) >= 0);
      if (config.platform) {
        const platform = Matcher.normalizePlatform(config.platform);
        if (platform) {
          rows = rows.filter((item) => {
            const itemPlatform = Matcher.normalizePlatform(item.detectedPlatform || item.platform || "");
            return !itemPlatform || itemPlatform === platform;
          });
        }
      }
      if (config.baseGameKey) {
        const info = Normalizer.normalizeTitle(config.baseGameKey);
        const key = info.baseGameKey;
        rows = rows.filter((item) => (
          // Never fold `Super Mario World 2`, `... Yoshi's Island`, or an
          // unrelated `... Super Mario Bros. 4` into the requested base game.
          item.baseGameKey === key &&
          (!config.sequelNumber || Number(item.sequelNumber) === config.sequelNumber)
        ));
      }
      if (config.officialTitle) rows = Matcher.findMatches(Object.assign({}, config, { items: rows }));
      return Matcher.sortResults(rows);
    }

    function optionsForGame(game) {
      const config = game || {};
      const key = config.baseGameKey || config.title || "";
      const baseQuery = { baseGameKey: key, platform: config.platform || "", sequelNumber: config.sequelNumber || 0, itemKinds: ["base"] };
      const extraQuery = { baseGameKey: key, platform: config.platform || "", sequelNumber: config.sequelNumber || 0, itemKinds: ["dlc", "update"] };
      return {
        versions: query(baseQuery),
        extras: query(extraQuery),
        total: query(baseQuery).length + query(extraQuery).length
      };
    }

    function stats() {
      return {
        sources: sources.length,
        enabled: sources.filter((source) => source.isEnabled !== false).length,
        items: index.length,
        base: index.filter((item) => item.itemKind === "base").length,
        extras: index.filter((item) => item.itemKind !== "base").length,
        lastUpdated: sources.reduce((latest, source) => Math.max(latest, Number(source.lastUpdated) || 0), 0)
      };
    }

    return {
      init,
      setSources,
      subscribe,
      listSources,
      toggleSource,
      getIndex,
      addSource,
      refreshSource,
      ingestSource,
      refreshAll,
      removeSource,
      query,
      optionsForGame,
      stats
    };
  }

  return { createSourceManager };
});
