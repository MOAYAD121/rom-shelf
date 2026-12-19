/* Bridge between the web interface and the native Rust core of the merged
   edition. The Rust host serves this script from the same origin and injects
   the per-launch token in assets/native-config.js. In web/Electron/PWA builds
   window.ROM_SHELF_NATIVE is null, so window.RomShelfNative stays null and the
   existing browser code paths are used unchanged. */
(function () {
  "use strict";

  const config = window.ROM_SHELF_NATIVE;
  if (!config || !config.available || !config.token) {
    window.RomShelfNative = null;
    return;
  }

  function joinPath(base, relative) {
    const left = String(base || "").replace(/[\\/]+$/, "");
    const right = String(relative || "").replace(/^[\\/]+/, "").replace(/\\/g, "/");
    if (!right) return left;
    if (!left) return right;
    return left + "/" + right;
  }

  async function api(path, options) {
    const opts = options || {};
    const headers = { "X-RomShelf-Token": config.token, Accept: "application/json" };
    if (opts.body !== undefined) headers["Content-Type"] = "application/json";
    let response;
    try {
      response = await fetch(path, {
        method: opts.method || (opts.body !== undefined ? "POST" : "GET"),
        headers,
        body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
        cache: "no-store"
      });
    } catch (error) {
      throw new Error("native core unreachable: " + ((error && error.message) || error));
    }
    const text = await response.text();
    let data = null;
    if (text) {
      try { data = JSON.parse(text); } catch (_) { data = null; }
    }
    if (!response.ok) {
      const message = data && data.error ? data.error : "HTTP " + response.status;
      throw new Error(message);
    }
    return data;
  }

  const native = {
    available: true,
    version: config.version || "",
    engine: "rust",
    programDir: config.programDir || "",
    gamesDir: config.gamesDir || "",
    joinPath,

    mediaUrl(kind, file) {
      if (!config.token || !file) return "";
      return "/api/native/launchbox-media?kind=" + encodeURIComponent(kind) +
        "&file=" + encodeURIComponent(file) +
        "&token=" + encodeURIComponent(config.token);
    },

    async pickFolder() {
      return api("/api/native/pick-folder", { body: {} });
    },
    async scan(path) {
      const result = await api("/api/native/scan", { body: { path } });
      return Array.isArray(result && result.files) ? result.files : [];
    },
    async listFolders(path) {
      const result = await api("/api/native/list-folders", { body: { path } });
      return Array.isArray(result && result.folders) ? result.folders : [];
    },
    async open(path) {
      await api("/api/native/open", { body: { path } });
    },
    async readFile(path) {
      const response = await fetch("/api/native/file?path=" + encodeURIComponent(path), {
        headers: { "X-RomShelf-Token": config.token },
        cache: "no-store"
      });
      if (!response.ok) throw new Error("failed to read file (HTTP " + response.status + ")");
      return response.blob();
    },
    async writeFile(path, data, overwrite) {
      const response = await fetch("/api/native/write-file?path=" + encodeURIComponent(path) +
        (overwrite ? "&overwrite=1" : ""), {
        method: "POST",
        headers: { "X-RomShelf-Token": config.token, "Content-Type": "application/octet-stream" },
        body: data
      });
      const text = await response.text();
      let payload = null;
      try { payload = text ? JSON.parse(text) : null; } catch (_) { payload = null; }
      if (!response.ok) {
        throw new Error((payload && payload.error) || ("failed to write file (HTTP " + response.status + ")"));
      }
      return payload || {};
    },
    async extract(archivePath, destination, overwrite) {
      return api("/api/native/extract", {
        body: { path: archivePath, destination, overwrite: Boolean(overwrite) }
      });
    },

    async startDownload(url, directory, filename) {
      const result = await api("/api/native/download/start", { body: { url, directory, filename } });
      return result && result.id;
    },
    async listDownloads() {
      const result = await api("/api/native/download/list");
      return Array.isArray(result && result.jobs) ? result.jobs : [];
    },
    async cancelDownload(id) {
      await api("/api/native/download/cancel", { body: { id } });
    },
    async removeDownload(id) {
      await api("/api/native/download/remove", { body: { id } });
    },

    async startTorrent(payload) {
      const result = await api("/api/native/torrent/start", { body: payload });
      return result && result.id;
    },
    async listTorrents() {
      const result = await api("/api/native/torrent/list");
      return Array.isArray(result && result.jobs) ? result.jobs : [];
    },
    async pauseTorrent(id) {
      await api("/api/native/torrent/pause", { body: { id } });
    },
    async resumeTorrent(id) {
      await api("/api/native/torrent/resume", { body: { id } });
    },
    async cancelTorrent(id) {
      await api("/api/native/torrent/cancel", { body: { id } });
    },
    async removeTorrent(id) {
      await api("/api/native/torrent/remove", { body: { id } });
    },
    async status() {
      return api("/api/native/status");
    }
  };

  window.RomShelfNative = native;
  document.documentElement.dataset.engine = "rust";
})();
