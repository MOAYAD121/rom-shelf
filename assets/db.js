/* ROM Shelf — IndexedDB persistence. Only metadata is stored; ROM bytes stay on disk. */
(function () {
  "use strict";

  const NAME = "rom-shelf";
  const VERSION = 4;
  let opening = null;

  function open() {
    if (opening) return opening;
    opening = new Promise((resolve, reject) => {
      const request = indexedDB.open(NAME, VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains("items")) {
          const items = db.createObjectStore("items", { keyPath: "id" });
          items.createIndex("system", "system");
          items.createIndex("region", "region");
          items.createIndex("type", "type");
          items.createIndex("rootId", "rootId");
          items.createIndex("addedAt", "addedAt");
          items.createIndex("titleSort", "titleSort");
        }
        if (!db.objectStoreNames.contains("roots")) {
          db.createObjectStore("roots", { keyPath: "id" });
        }
        if (!db.objectStoreNames.contains("settings")) {
          db.createObjectStore("settings", { keyPath: "key" });
        }
        if (!db.objectStoreNames.contains("catalogs")) {
          db.createObjectStore("catalogs", { keyPath: "id" });
        }
        if (!db.objectStoreNames.contains("downloads")) {
          db.createObjectStore("downloads", { keyPath: "id" });
        }
        if (!db.objectStoreNames.contains("downloadSources")) {
          const sources = db.createObjectStore("downloadSources", { keyPath: "id" });
          sources.createIndex("isEnabled", "isEnabled");
        }
        if (!db.objectStoreNames.contains("downloadIndex")) {
          const index = db.createObjectStore("downloadIndex", { keyPath: "id" });
          index.createIndex("sourceId", "sourceId");
          index.createIndex("baseGameKey", "baseGameKey");
          index.createIndex("itemKind", "itemKind");
          index.createIndex("platform", "platform");
          index.createIndex("normalizedTitle", "normalizedTitle");
        }
        if (!db.objectStoreNames.contains("covers")) {
          const covers = db.createObjectStore("covers", { keyPath: "key" });
          covers.createIndex("system", "system");
          covers.createIndex("status", "status");
        }
        if (!db.objectStoreNames.contains("classicGames")) {
          const classics = db.createObjectStore("classicGames", { keyPath: "id" });
          classics.createIndex("platform", "platform");
          classics.createIndex("genre", "genres", { multiEntry: true });
          classics.createIndex("year", "year");
          classics.createIndex("normalizedTitle", "normalizedTitle");
          classics.createIndex("titleSort", "titleSort");
        }
        if (!db.objectStoreNames.contains("classicMedia")) {
          const media = db.createObjectStore("classicMedia", { keyPath: "key" });
          media.createIndex("gameId", "gameId");
          media.createIndex("type", "type");
        }
        if (!db.objectStoreNames.contains("classicCache")) {
          db.createObjectStore("classicCache", { keyPath: "key" });
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error || new Error("Could not open the database."));
    });
    return opening;
  }

  function request(store, mode, action) {
    return open().then(
      (db) =>
        new Promise((resolve, reject) => {
          const tx = db.transaction(store, mode);
          const objectStore = tx.objectStore(store);
          let result;
          try {
            result = action(objectStore, tx);
          } catch (error) {
            try {
              tx.abort();
            } catch (_) {
              /* ignore */
            }
            reject(error);
            return;
          }
          tx.oncomplete = () => resolve(result);
          tx.onerror = () => reject(tx.error || new Error("Database transaction failed."));
          tx.onabort = () => reject(tx.error || new Error("Database transaction aborted."));
        })
    );
  }

  function get(store, key) {
    return open().then(
      (db) =>
        new Promise((resolve, reject) => {
          const tx = db.transaction(store, "readonly");
          const req = tx.objectStore(store).get(key);
          req.onsuccess = () => resolve(req.result);
          req.onerror = () => reject(req.error);
        })
    );
  }

  function getAll(store) {
    return open().then(
      (db) =>
        new Promise((resolve, reject) => {
          const tx = db.transaction(store, "readonly");
          const req = tx.objectStore(store).getAll();
          req.onsuccess = () => resolve(req.result || []);
          req.onerror = () => reject(req.error);
        })
    );
  }

  function getAllByIndex(store, index, value) {
    return open().then(
      (db) =>
        new Promise((resolve, reject) => {
          const tx = db.transaction(store, "readonly");
          const req = tx.objectStore(store).index(index).getAll(value);
          req.onsuccess = () => resolve(req.result || []);
          req.onerror = () => reject(req.error);
        })
    );
  }

  function put(store, value) {
    return request(store, "readwrite", (objectStore) => {
      objectStore.put(value);
      return value;
    });
  }

  function putMany(store, values) {
    if (!values.length) return Promise.resolve(0);
    return request(store, "readwrite", (objectStore) => {
      values.forEach((value) => objectStore.put(value));
      return values.length;
    });
  }

  function remove(store, key) {
    return request(store, "readwrite", (objectStore) => {
      objectStore.delete(key);
    });
  }

  function removeMany(store, keys) {
    if (!keys.length) return Promise.resolve(0);
    return request(store, "readwrite", (objectStore) => {
      keys.forEach((key) => objectStore.delete(key));
      return keys.length;
    });
  }

  function clear(store) {
    return request(store, "readwrite", (objectStore) => {
      objectStore.clear();
    });
  }

  async function putItems(items) {
    const chunkSize = 300;
    for (let index = 0; index < items.length; index += chunkSize) {
      await putMany("items", items.slice(index, index + chunkSize));
    }
    return items.length;
  }

  async function deleteItems(ids) {
    const chunkSize = 300;
    for (let index = 0; index < ids.length; index += chunkSize) {
      await removeMany("items", ids.slice(index, index + chunkSize));
    }
    return ids.length;
  }

  async function deleteItemsByRoot(rootId) {
    const items = await getAllByIndex("items", "rootId", rootId);
    await deleteItems(items.map((item) => item.id));
    return items.length;
  }

  function getItems() {
    return getAll("items");
  }

  function getRoots() {
    return getAll("roots");
  }

  function getRoot(id) {
    return get("roots", id);
  }

  function putRoot(root) {
    return put("roots", root);
  }

  function removeRoot(id) {
    return remove("roots", id);
  }

  async function getSetting(key, fallback) {
    const row = await get("settings", key);
    return row && Object.prototype.hasOwnProperty.call(row, "value") ? row.value : fallback;
  }

  function setSetting(key, value) {
    return put("settings", { key, value });
  }

  function getCatalogs() {
    return getAll("catalogs");
  }

  function putCatalog(catalog) {
    return put("catalogs", catalog);
  }

  function removeCatalog(id) {
    return remove("catalogs", id);
  }

  function getDownloads() {
    return getAll("downloads");
  }

  function putDownload(job) {
    return put("downloads", job);
  }

  function removeDownload(id) {
    return remove("downloads", id);
  }

  function clearDownloads() {
    return clear("downloads");
  }

  function getDownloadSources() {
    return getAll("downloadSources");
  }

  function putDownloadSource(source) {
    return put("downloadSources", source);
  }

  function removeDownloadSource(id) {
    return remove("downloadSources", id);
  }

  function getDownloadIndex() {
    return getAll("downloadIndex");
  }

  function getDownloadIndexBySource(sourceId) {
    return getAllByIndex("downloadIndex", "sourceId", sourceId);
  }

  function getDownloadIndexByBase(baseGameKey) {
    return getAllByIndex("downloadIndex", "baseGameKey", baseGameKey);
  }

  async function putDownloadIndex(items) {
    const chunkSize = 300;
    for (let index = 0; index < items.length; index += chunkSize) {
      await putMany("downloadIndex", items.slice(index, index + chunkSize));
    }
    return items.length;
  }

  async function clearDownloadIndexBySource(sourceId) {
    const items = await getDownloadIndexBySource(sourceId);
    const chunkSize = 300;
    for (let index = 0; index < items.length; index += chunkSize) {
      await removeMany("downloadIndex", items.slice(index, index + chunkSize).map((item) => item.id));
    }
    return items.length;
  }

  function getCovers() {
    return getAll("covers");
  }

  function getCover(key) {
    return get("covers", key);
  }

  function putCover(cover) {
    return put("covers", cover);
  }

  function deleteCover(key) {
    return remove("covers", key);
  }

  async function clearCovers() {
    await clear("covers");
  }

  // Older builds cached artwork in these stores. 9.0.1+ keeps remote images
  // in memory / the browser only, so remove any legacy image rows on startup.
  async function clearLegacyImageCaches() {
    await Promise.all([
      clear("covers").catch(() => undefined),
      clear("classicMedia").catch(() => undefined),
      clear("classicCache").catch(() => undefined)
    ]);
  }

  function getClassicGames() {
    return getAll("classicGames");
  }

  function getClassicGamesByPlatform(platform) {
    return getAllByIndex("classicGames", "platform", platform);
  }

  function getClassicGamesByGenre(genre) {
    return getAllByIndex("classicGames", "genre", genre);
  }

  function getClassicGame(id) {
    return get("classicGames", String(id));
  }

  async function putClassicGames(games) {
    const chunkSize = 300;
    for (let index = 0; index < games.length; index += chunkSize) {
      await putMany("classicGames", games.slice(index, index + chunkSize));
    }
    return games.length;
  }

  function getClassicMedia(key) {
    return get("classicMedia", String(key));
  }

  function putClassicMedia(record) {
    return put("classicMedia", record);
  }

  async function putClassicMediaMany(records) {
    const chunkSize = 300;
    for (let index = 0; index < records.length; index += chunkSize) {
      await putMany("classicMedia", records.slice(index, index + chunkSize));
    }
    return records.length;
  }

  async function getClassicCache(key, fallback) {
    const row = await get("classicCache", String(key));
    return row && Object.prototype.hasOwnProperty.call(row, "value") ? row.value : fallback;
  }

  function setClassicCache(key, value) {
    return put("classicCache", { key: String(key), value, updatedAt: Date.now() });
  }

  async function clearLibrary() {
    await clear("items");
  }

  async function clearEverything() {
    await Promise.all([
      clear("items"),
      clear("roots"),
      clear("settings"),
      clear("catalogs"),
      clear("downloads"),
      clear("downloadSources"),
      clear("downloadIndex"),
      clear("covers"),
      clear("classicGames"),
      clear("classicMedia"),
      clear("classicCache")
    ]);
  }

  async function estimate() {
    if (!navigator.storage || !navigator.storage.estimate) return null;
    try {
      return await navigator.storage.estimate();
    } catch (_) {
      return null;
    }
  }

  window.DB = {
    open,
    getItems,
    putItems,
    deleteItems,
    deleteItemsByRoot,
    getRoots,
    getRoot,
    putRoot,
    removeRoot,
    getSetting,
    setSetting,
    getCatalogs,
    putCatalog,
    removeCatalog,
    getDownloads,
    putDownload,
    removeDownload,
    clearDownloads,
    getDownloadSources,
    putDownloadSource,
    removeDownloadSource,
    getDownloadIndex,
    getDownloadIndexBySource,
    getDownloadIndexByBase,
    putDownloadIndex,
    clearDownloadIndexBySource,
    getCovers,
    getCover,
    putCover,
    deleteCover,
    clearCovers,
    clearLegacyImageCaches,
    getClassicGames,
    getClassicGamesByPlatform,
    getClassicGamesByGenre,
    getClassicGame,
    putClassicGames,
    getClassicMedia,
    putClassicMedia,
    putClassicMediaMany,
    getClassicCache,
    setClassicCache,
    clearLibrary,
    clearEverything,
    estimate
  };
})();
