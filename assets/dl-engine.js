/* ROM Shelf — in-app mini download manager (browser / WebView / Electron).
   Runs entirely inside the app: segmented HTTP + WebTorrent, state in IndexedDB. */
(function () {
  "use strict";

  const DB_NAME = "rom-shelf-downloads";
  const DB_VERSION = 1;
  const settings = { segments: 8, speedLimit: 0, maxConcurrent: 3, downloadDir: "" };
  const tasks = new Map();
  const listeners = new Map();
  let dbPromise = null;

  function openDB() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains("tasks")) db.createObjectStore("tasks", { keyPath: "id" });
        if (!db.objectStoreNames.contains("chunks")) db.createObjectStore("chunks", { keyPath: ["taskId", "index"] });
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    return dbPromise;
  }

  function idb(storeName, mode, run) {
    return openDB().then((db) => new Promise((resolve, reject) => {
      const transaction = db.transaction(storeName, mode);
      const request = run(transaction.objectStore(storeName));
      let value = null;
      if (request) request.onsuccess = () => { value = request.result; };
      transaction.oncomplete = () => resolve(value);
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error);
    }));
  }

  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  function backoff(attempt) { return Math.min(20000, Math.round(400 * Math.pow(2, attempt) * (0.8 + Math.random() * 0.4))); }
  function safeName(name) {
    return String(name || "download").replace(/[<>:"\\|?*\u0000-\u001f]/g, "_").replace(/\s+/g, " ").trim().slice(0, 160) || "download";
  }
  function nameFromUrl(url, fallback) {
    try {
      const pathname = new URL(url).pathname;
      return safeName(decodeURIComponent(pathname.split("/").filter(Boolean).pop() || "") || fallback);
    } catch (_) { return safeName(fallback || "download"); }
  }
  function nameFromDisposition(value) {
    if (!value) return "";
    const utf8 = /filename\*\s*=\s*UTF-8''([^;]+)/i.exec(value);
    if (utf8) { try { return safeName(decodeURIComponent(utf8[1])); } catch (_) { /* ignore */ } }
    const plain = /filename\s*=\s*"?([^";]+)"?/i.exec(value);
    return plain ? safeName(plain[1]) : "";
  }

  function saveBlob(blob, name) {
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = safeName(name);
    anchor.rel = "noopener";
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 120000);
  }

  function emit(name, payload) {
    for (const callback of (listeners.get(name) || [])) {
      try { callback(payload); } catch (_) { /* UI callback error */ }
    }
  }

  /* Public WebSocket trackers. Desktop torrent sites list udp:// and http://
     trackers, which a browser cannot speak; a magnet link that only carries
     those never finds a peer. We append the WSS trackers WebTorrent supports
     so an in-app torrent can still start from an ordinary magnet link. */
  const TORRENT_TRACKERS = [
    "wss://tracker.openwebtorrent.com",
    "wss://tracker.btorrent.xyz",
    "wss://tracker.webtorrent.dev",
    "wss://tracker.files.fm:7073/announce"
  ];

  function magnetWithTrackers(value) {
    const url = String(value || "").trim();
    if (!/^magnet:\?/i.test(url)) return url;
    const lower = url.toLowerCase();
    const missing = TORRENT_TRACKERS.filter((tracker) =>
      lower.indexOf("tr=" + encodeURIComponent(tracker).toLowerCase()) < 0);
    if (!missing.length) return url;
    const separator = url.indexOf("?") >= 0 ? "&" : "?";
    return url + separator + missing.map((tracker) => "tr=" + encodeURIComponent(tracker)).join("&");
  }

  /* One WebTorrent client for the whole page: every torrent task shares it, so
     connections, tracker pools and WebRTC state are not rebuilt per download. */
  let sharedTorrentClient = null;
  function torrentClient() {
    if (!sharedTorrentClient || sharedTorrentClient.destroyed) {
      if (typeof WebTorrent === "undefined") throw new Error("محرك التورنت غير محمّل (assets/webtorrent.bundle.js).");
      sharedTorrentClient = new WebTorrent();
    }
    return sharedTorrentClient;
  }

  /* WebTorrent 2.x dropped file.getBlobURL in favour of file.blob(). Accept
     both so an older bundled build keeps working. */
  async function fileBlob(file) {
    if (!file) return null;
    if (typeof file.blob === "function") {
      try {
        const blob = await file.blob();
        if (blob) return blob;
      } catch (_) { /* fall back to the legacy API */ }
    }
    if (typeof file.getBlobURL === "function") {
      const url = await fileBlobUrl(file);
      if (!url) return null;
      try {
        const response = await fetch(url);
        return await response.blob();
      } catch (_) {
        return null;
      }
    }
    if (typeof file.arrayBuffer === "function") {
      try {
        const buffer = await file.arrayBuffer();
        return new Blob([buffer], { type: "application/octet-stream" });
      } catch (_) {
        return null;
      }
    }
    return null;
  }

  function fileBlobUrl(file) {
    return new Promise((resolve) => {
      if (!file || typeof file.getBlobURL !== "function") return resolve("");
      try {
        file.getBlobURL((error, url) => resolve(error || !url ? "" : url));
      } catch (_) {
        resolve("");
      }
    });
  }

  class DLTask {
    constructor(options) {
      this.id = options.id || ("dl-" + Date.now() + "-" + Math.random().toString(36).slice(2, 8));
      this.kind = options.kind || "http";
      this.url = options.url || "";
      this.name = options.name || nameFromUrl(this.url, "download");
      this.total = 0;
      this.downloaded = 0;
      this.uploaded = 0;
      this.speed = 0;
      this.status = "queued";
      this.error = null;
      this.sourceName = String(options.sourceName || "");
      this.system = String(options.system || "");
      this.peers = 0;
      this.seeds = 0;
      this.options = options;
      this.createdAt = Date.now();
      this.finishedAt = 0;
      this.files = [];
      this.savedFiles = [];
      this._window = 0;
      this._windowAt = Date.now();
    }
    getStatus() {
      const percent = this.total > 0 ? Math.min(100, (this.downloaded / this.total) * 100) : 0;
      const eta = this.speed > 0 && this.total > this.downloaded
        ? Math.ceil((this.total - this.downloaded) / this.speed) : null;
      return {
        id: this.id, kind: this.kind, name: this.name, url: this.url, status: this.status,
        total: this.total, downloaded: this.downloaded, uploaded: this.uploaded,
        percent, speed: this.speed, eta, error: this.error ? String(this.error.message || this.error) : null,
        sourceName: this.sourceName || "", system: this.system || "",
        peers: Number(this.peers) || 0, seeds: Number(this.seeds) || 0,
        files: this.files, createdAt: this.createdAt, finishedAt: this.finishedAt || 0,
        savedFiles: this.savedFiles || []
      };
    }
    statusPatch(patch) {
      if (patch && ["completed", "failed", "cancelled"].indexOf(patch.status) >= 0) this.finishedAt = Date.now();
      Object.assign(this, patch);
      this.save();
      emit("status", this.getStatus());
    }
    save() {
      // Store only cloneable, portable fields: a task can carry live objects
      // (directory handles, callbacks) that IndexedDB refuses to clone.
      if (tasks.get(this.id) !== this) return Promise.resolve();
      const options = this.options || {};
      const persisted = {
        id: this.id, kind: this.kind, url: this.url, name: this.name, total: this.total,
        downloaded: this.downloaded, status: this.status, createdAt: this.createdAt,
        finishedAt: this.finishedAt || 0, savedFiles: this.savedFiles || [],
        options: {
          name: options.name,
          sourceName: options.sourceName,
          system: options.system,
          segments: options.segments,
          speedLimit: options.speedLimit,
          retries: options.retries,
          selectedFiles: options.selectedFiles,
          sequential: options.sequential,
          seedRatio: options.seedRatio,
          downloadLimit: options.downloadLimit,
          uploadLimit: options.uploadLimit
        }
      };
      return idb("tasks", "readwrite", (store) => store.put(persisted)).catch(() => undefined);
    }
    trackSpeed(bytes) {
      this._window += bytes;
      const now = Date.now();
      if (now - this._windowAt >= 1000) {
        this.speed = Math.round((this._window * 1000) / (now - this._windowAt));
        this._window = 0;
        this._windowAt = now;
      }
    }
    async start() { throw new Error("Not implemented"); }
    async pause() { throw new Error("Not implemented"); }
    async resume() { return this.start(); }
    async cancel() { throw new Error("Not implemented"); }
  }

  class HttpTask extends DLTask {
    constructor(options) {
      super({ ...options, kind: "http" });
      this.segments = [];
      this.controllers = new Set();
      this.aborted = false;
      this.single = false;
      this.fingerprint = "";
      this.limit = Number(options.speedLimit ?? settings.speedLimit) || 0;
      this.retries = Number(options.retries ?? 5);
      this.maxSegments = Math.max(1, Math.min(32, Number(options.segments || settings.segments) || 8));
    }

    async prepare() {
      this.statusPatch({ status: "preparing" });
      let rangeSupport = false;
      try {
        const response = await fetch(this.url, { method: "HEAD", credentials: "omit" });
        if (!response.ok) throw new Error("HTTP " + response.status);
        this.total = Number(response.headers.get("content-length")) || 0;
        rangeSupport = /bytes/i.test(response.headers.get("accept-ranges") || "");
        this.name = nameFromDisposition(response.headers.get("content-disposition")) || this.name;
        this.fingerprint = `${this.total}|${response.headers.get("etag") || ""}|${response.headers.get("last-modified") || ""}`;
      } catch (error) {
        this.error = error;
        rangeSupport = false;
      }
      this.single = !rangeSupport || this.total < 2 * 1024 * 1024;

      const saved = await idb("tasks", "readonly", (store) => store.get(this.id));
      const savedChunks = saved && saved.fingerprint === this.fingerprint
        ? await idb("chunks", "readonly", (store) => store.getAll()).then((rows) => rows.filter((row) => row.taskId === this.id))
        : [];

      const count = this.single ? 1 : this.maxSegments;
      const size = this.total > 0 ? Math.floor(this.total / count) : 1024 * 1024;
      this.segments = [];
      for (let i = 0; i < count; i += 1) {
        const start = i * size;
        const end = i === count - 1 ? (this.total || (i + 1) * size) : start + size;
        const chunk = savedChunks.find((row) => row.index === i);
        this.segments.push({
          index: i, start, end,
          downloaded: chunk ? chunk.bytes : 0,
          status: chunk && start + chunk.bytes >= end ? "done" : "pending"
        });
      }
      this.downloaded = this.segments.reduce((sum, segment) => sum + segment.downloaded, 0);
      this.statusPatch({ status: "queued" });
    }

    async start() {
      await this.prepare();
      if (this.status === "completed") return this.getStatus();
      this.aborted = false;
      this.statusPatch({ status: "downloading", error: null });
      const workers = Array.from({ length: this.single ? 1 : this.maxSegments }, () => this._worker());
      await Promise.all(workers);
      if (this.aborted) return this.getStatus();
      if (this.segments.some((segment) => segment.downloaded < segment.end - segment.start)) {
        throw new Error("اكتملت بعض الأجزاء فقط؛ أعد المحاولة لاستئناف الباقي.");
      }
      await this._finish();
      return this.getStatus();
    }

    async _worker() {
      while (!this.aborted) {
        const segment = this.segments.find((entry) => entry.status === "pending");
        if (!segment) {
          if (this._split()) continue;
          return;
        }
        segment.status = "active";
        try { await this._downloadSegment(segment); }
        catch (error) {
          segment.status = "pending";
          if (!this.aborted) {
            this.statusPatch({ status: "failed", error });
            emit("error", { id: this.id, error });
            throw error;
          }
        }
      }
    }

    _split() {
      const busy = this.segments
        .filter((segment) => segment.status === "active" && segment.end - segment.start - segment.downloaded > 4 * 1024 * 1024)
        .sort((a, b) => (b.end - b.start - b.downloaded) - (a.end - a.start - a.downloaded))[0];
      if (!busy) return false;
      const mid = Math.floor((busy.start + busy.end) / 2);
      if (busy.start + busy.downloaded >= mid) return false;
      this.segments.push({ index: this.segments.length, start: mid, end: busy.end, downloaded: 0, status: "pending" });
      busy.end = mid;
      this.segments.sort((a, b) => a.start - b.start).forEach((entry, index) => { entry.index = index; });
      return true;
    }

    async _downloadSegment(segment) {
      let attempt = 0;
      while (!this.aborted) {
        try {
          const from = segment.start + segment.downloaded;
          const headers = this.total > 0 ? { Range: `bytes=${from}-${segment.end - 1}` } : {};
          const controller = new AbortController();
          this.controllers.add(controller);
          const response = await fetch(this.url, { headers, credentials: "omit", signal: controller.signal });
          this.controllers.delete(controller);
          if (response.status === 416) { segment.status = "done"; return; }
          if (!response.ok) throw new Error("HTTP " + response.status);
          const buffer = await response.arrayBuffer();
          const bytes = new Uint8Array(buffer);
          if (this.limit && bytes.length) {
            let sent = 0;
            while (sent < bytes.length) {
              const step = Math.min(64 * 1024, bytes.length - sent);
              const wait = Math.max(1, Math.round((step / this.limit) * 1000));
              await sleep(wait);
              sent += step;
            }
          }
          await idb("chunks", "readwrite", (store) => store.put({
            taskId: this.id, index: segment.index, bytes: segment.downloaded + bytes.length, data: buffer
          }));
          segment.downloaded += bytes.length;
          this.downloaded += bytes.length;
          this.trackSpeed(bytes.length);
          if (this.total === 0) this.total = this.downloaded;
          this.save();
          emit("progress", this.getStatus());
          segment.status = "done";
          return;
        } catch (error) {
          if (this.aborted) return;
          if (attempt >= this.retries) throw error;
          attempt += 1;
          await sleep(backoff(attempt));
        }
      }
    }

    async _finish() {
      const chunks = await idb("chunks", "readonly", (store) => store.getAll())
        .then((rows) => rows.filter((row) => row.taskId === this.id).sort((a, b) => a.index - b.index));
      const blob = new Blob(chunks.map((chunk) => chunk.data), { type: "application/octet-stream" });
      saveBlob(blob, this.name);
      this.statusPatch({ status: "completed", speed: 0, downloaded: this.total });
      emit("complete", this.getStatus());
    }

    async pause() {
      this.aborted = true;
      for (const controller of this.controllers) controller.abort();
      this.controllers.clear();
      for (const segment of this.segments) if (segment.status === "active") segment.status = "pending";
      this.statusPatch({ status: "paused", speed: 0 });
    }

    async cancel() {
      await this.pause();
      await idb("chunks", "readwrite", (store) => {
        const index = store.index("taskId");
        const request = index.getAllKeys(this.id);
        request.onsuccess = () => request.result.forEach((key) => store.delete(key));
      });
      await idb("tasks", "readwrite", (store) => store.delete(this.id));
      tasks.delete(this.id);
    }
  }

  class TorrentTask extends DLTask {
    constructor(options) {
      super({ ...options, kind: "torrent" });
      this.client = null;
      this.torrent = null;
      this.selected = Array.isArray(options.selectedFiles) ? options.selectedFiles.slice() : null;
      this.sequential = Boolean(options.sequential);
      this.seedRatio = Number(options.seedRatio) || 0;
      this.downloadLimit = Number(options.downloadLimit || options.speedLimit) || 0;
      this.uploadLimit = Number(options.uploadLimit) || 0;
      this.governor = null;
      this.saveFile = typeof options.saveFile === "function" ? options.saveFile : null;
      this.resumeOnBoot = false;
      this._bound = null;
      this._persistTimer = 0;
    }

    _peerStats() {
      const torrent = this.torrent;
      if (!torrent) return { peers: 0, seeds: 0 };
      const wires = Array.isArray(torrent.wires) ? torrent.wires : [];
      const connected = Number(torrent.numPeers);
      const peers = Number.isFinite(connected) ? connected : wires.length;
      let seeds = Number(torrent.seeds) || Number(torrent.numSeeds) || 0;
      const pieceCount = Array.isArray(torrent.pieces) ? torrent.pieces.length : 0;
      if (!seeds && pieceCount > 0) {
        seeds = wires.filter((wire) => {
          const pieces = wire && wire.peerPieces;
          if (!pieces) return false;
          const length = Number(pieces.length) || 0;
          if (length < pieceCount) return false;
          for (let index = 0; index < pieceCount; index += 1) {
            const has = typeof pieces.get === "function" ? pieces.get(index) : Boolean(pieces[index]);
            if (!has) return false;
          }
          return true;
        }).length;
      }
      return { peers: Math.max(0, peers || 0), seeds: Math.max(0, seeds || 0) };
    }

    getStatus() {
      const status = super.getStatus();
      const stats = this._peerStats();
      this.peers = stats.peers;
      this.seeds = stats.seeds;
      status.peers = stats.peers;
      status.seeds = stats.seeds;
      return status;
    }

    async prepare() {
      if (this.torrent) return this.getStatus();
      this.statusPatch({ status: "preparing" });
      this.client = torrentClient();
      let input = magnetWithTrackers(this.url);
      if (/\.torrent(?:[?#]|$)/i.test(this.url)) {
        let response = null;
        try {
          response = await fetch(this.url, { credentials: "omit", mode: "cors" });
        } catch (error) {
          throw new Error("تعذّر تنزيل ملف التورنت (" + ((error && error.message) || error) + "). استخدم رابط magnet إن كان الموقع يمنع الوصول.");
        }
        if (!response.ok) throw new Error("تعذّر تنزيل ملف التورنت — HTTP " + response.status);
        input = new Uint8Array(await response.arrayBuffer());
      }
      try {
        this.torrent = this.client.add(input, (torrent) => this._onTorrent(torrent));
      } catch (error) {
        throw new Error("رابط التورنت غير صالح أو غير مدعوم — " + ((error && error.message) || error));
      }
      this._onTorrent(this.torrent);
      await sleep(60);
      return this.getStatus();
    }

    _onTorrent(torrent) {
      if (!torrent) return;
      this.torrent = torrent;
      this.total = torrent.length || this.total;
      this.name = (this.options && this.options.name) || torrent.name || this.name || "torrent";
      this.files = (torrent.files || []).map((file, index) => ({
        index, name: file.name, size: file.length, downloaded: file.downloaded || 0
      }));
      if (this._bound === torrent) return;
      this._bound = torrent;

      const applySelection = () => {
        if (!torrent.files || !torrent.files.length) return;
        if (!this.selected) return;
        if (torrent.deselectAll) torrent.deselectAll();
        this.selected.forEach((index) => {
          if (torrent.select) torrent.select(index);
        });
      };
      if (torrent.once) torrent.once("metadata", applySelection);
      applySelection();

      torrent.on("download", (bytes) => {
        this.downloaded = torrent.downloaded;
        this.total = torrent.length || this.total;
        this.trackSpeed(bytes);
        emit("progress", this.getStatus());
      });
      torrent.on("wire", () => { emit("progress", this.getStatus()); });
      torrent.on("upload", () => { this.uploaded = torrent.uploaded || 0; });
      torrent.on("progress", () => {
        this.downloaded = torrent.downloaded;
        this.total = torrent.length || this.total;
        this._persistSoon();
        if (this.downloadLimit || this.uploadLimit) this._startGovernor();
      });
      torrent.on("done", () => {
        this._stopGovernor();
        this.downloaded = torrent.length || torrent.downloaded || this.total;
        this.total = torrent.length || this.total;
        this.statusPatch({ status: "saving", speed: 0 });
        this._saveFiles()
          .catch(() => undefined)
          .then(() => {
            this.statusPatch({
              status: this.seedRatio > 0 ? "seeding" : "completed",
              savedFiles: this.savedFiles.slice()
            });
            if (!this.seedRatio) this._detach();
            emit("complete", this.getStatus());
          });
      });
      torrent.on("error", (error) => {
        this._stopGovernor();
        this.statusPatch({ status: "failed", error: error || new Error("تعذّر إكمال التورنت") });
        // Drop the dead torrent so "resume" can add the magnet again instead of
        // resuming a destroyed transfer.
        this._detach();
        emit("error", { id: this.id, error });
      });
    }

    _persistSoon() {
      if (this._persistTimer) return;
      this._persistTimer = setTimeout(() => {
        this._persistTimer = 0;
        this.save();
      }, 1000);
    }

    async _saveFiles() {
      const files = (this.torrent && this.torrent.files) || [];
      for (let index = 0; index < files.length; index += 1) {
        if (this.selected && this.selected.indexOf(index) < 0) continue;
        const file = files[index];
        const name = (file && file.name) || safeName(this.name);
        const blob = await fileBlob(file);
        if (!blob) {
          this.savedFiles.push({ name, path: "", size: (file && file.length) || 0 });
          continue;
        }
        let savedTo = "";
        try {
          if (this.saveFile) {
            savedTo = (await this.saveFile({ name, size: blob.size, blob })) || "";
            if (!savedTo) saveBlob(blob, name);
          } else {
            saveBlob(blob, name);
          }
        } catch (_) {
          // A denied folder permission only loses the in-app copy; the file is
          // still handed to the browser so the download is never lost.
          try { saveBlob(blob, name); } catch (_) { /* ignore */ }
        }
        this.savedFiles.push({ name, path: savedTo, size: blob.size });
        await sleep(120);
      }
    }

    _startGovernor() {
      if (this.governor) return;
      this.governor = setInterval(() => this._govern(), 1000);
    }

    _stopGovernor() {
      if (!this.governor) return;
      clearInterval(this.governor);
      this.governor = null;
    }

    _govern() {
      if (!this.torrent) return;
      const down = this.downloadLimit && this.speed > this.downloadLimit * 1.1;
      const up = this.uploadLimit && (this.torrent.uploadSpeed || 0) > this.uploadLimit * 1.1;
      if ((down || up) && !this.torrent.paused && this.torrent.pause) this.torrent.pause();
      else if (!down && !up && this.torrent.paused && this.torrent.resume) this.torrent.resume();
    }

    _detach() {
      const torrent = this.torrent;
      this.torrent = null;
      this._bound = null;
      if (!torrent || !this.client || typeof this.client.remove !== "function") return;
      try { this.client.remove(torrent, { destroyStore: true }); } catch (_) { /* already removed */ }
    }

    selectFiles(indices) {
      this.selected = (indices || []).slice();
      if (!this.torrent) return;
      if (this.torrent.deselectAll) this.torrent.deselectAll();
      this.selected.forEach((index) => {
        if (this.torrent.select) this.torrent.select(index);
      });
      this.save();
    }

    async preview() {
      await this.prepare();
      if (this.torrent && this.torrent.pause) this.torrent.pause();
      return this.files;
    }

    async start() {
      await this.prepare();
      if (this.status === "completed") return this.getStatus();
      if (this.torrent && this.torrent.resume) this.torrent.resume();
      this.statusPatch({ status: "downloading", error: null });
      if (this.downloadLimit || this.uploadLimit) this._startGovernor();
      return this.getStatus();
    }

    async pause() {
      this._stopGovernor();
      if (this.torrent && this.torrent.pause) this.torrent.pause();
      this.statusPatch({ status: "paused", speed: 0 });
    }

    async cancel() {
      this._stopGovernor();
      if (this._persistTimer) {
        clearTimeout(this._persistTimer);
        this._persistTimer = 0;
      }
      this._detach();
      await idb("tasks", "readwrite", (store) => store.delete(this.id));
      tasks.delete(this.id);
      emit("status", { ...this.getStatus(), status: "cancelled" });
    }
  }

  function create(options) {
    const task = /^magnet:/i.test(options.url || "") || /\.torrent($|\?)/i.test(options.url || "") || options.kind === "torrent"
      ? new TorrentTask(options)
      : new HttpTask(options);
    tasks.set(task.id, task);
    task.save();
    emit("status", task.getStatus());
    return task;
  }

  async function restore() {
    const rows = await idb("tasks", "readonly", (store) => store.getAll());
    for (const row of rows) {
      if (tasks.has(row.id)) continue;
      const options = { ...row.options, id: row.id, url: row.url, name: row.name };
      const task = /^magnet:/i.test(row.url || "") || /\.torrent($|\?)/i.test(row.url || "") || row.kind === "torrent"
        ? new TorrentTask(options) : new HttpTask(options);
      // A reload interrupts every transfer. Keep the row visible in the same
      // Downloads list, remember the finished ones, and mark the interrupted
      // ones paused so the app can pick them back up.
      const interrupted = ["downloading", "queued", "preparing", "seeding", "saving"].includes(row.status);
      task.total = row.total || 0;
      task.downloaded = row.downloaded || 0;
      task.createdAt = Number(row.createdAt) || Date.now();
      task.finishedAt = Number(row.finishedAt) || 0;
      task.savedFiles = Array.isArray(row.savedFiles) ? row.savedFiles.slice() : [];
      task.resumeOnBoot = interrupted;
      task.status = interrupted ? "paused"
        : (row.status === "completed" ? "completed" : row.status === "failed" ? "failed" : "paused");
      tasks.set(task.id, task);
    }
    return [...tasks.values()].map((task) => task.getStatus());
  }

  window.DownloadEngine = {
    settings,
    create,
    restore,
    list: () => [...tasks.values()].map((task) => task.getStatus()),
    get: (id) => tasks.get(id) || null,
    start: (id) => { const task = tasks.get(id); return task ? task.start() : Promise.reject(new Error("مهمة غير موجودة")); },
    pause: (id) => { const task = tasks.get(id); return task ? task.pause() : Promise.resolve(false); },
    resume: (id) => { const task = tasks.get(id); return task ? task.resume() : Promise.resolve(false); },
    cancel: (id) => { const task = tasks.get(id); return task ? task.cancel() : Promise.resolve(false); },
    selectFiles: (id, indices) => { const task = tasks.get(id); if (task && task.selectFiles) task.selectFiles(indices); },
    setSaveHandler: (id, handler) => {
      const task = tasks.get(id);
      if (task) task.saveFile = typeof handler === "function" ? handler : null;
    },
    on: (name, callback) => {
      if (!listeners.has(name)) listeners.set(name, new Set());
      listeners.get(name).add(callback);
      return () => listeners.get(name).delete(callback);
    }
  };
})();
