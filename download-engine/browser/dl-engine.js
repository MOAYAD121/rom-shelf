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
      this.options = options;
      this.createdAt = Date.now();
      this.files = [];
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
        files: this.files
      };
    }
    statusPatch(patch) { Object.assign(this, patch); this.save(); emit("status", this.getStatus()); }
    save() {
      return idb("tasks", "readwrite", (store) => store.put({
        id: this.id, kind: this.kind, url: this.url, name: this.name, total: this.total,
        downloaded: this.downloaded, status: this.status, options: this.options, createdAt: this.createdAt
      })).catch(() => undefined);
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
      this.selected = options.selectedFiles || null;
      this.sequential = Boolean(options.sequential);
      this.seedRatio = Number(options.seedRatio) || 0;
      this.downloadLimit = Number(options.downloadLimit || options.speedLimit) || 0;
      this.uploadLimit = Number(options.uploadLimit) || 0;
      this.governor = null;
    }

    async prepare() {
      this.statusPatch({ status: "preparing" });
      if (typeof WebTorrent === "undefined") throw new Error("webtorrent.bundle.js غير محمّل.");
      this.client = new WebTorrent();
      let input = this.url;
      if (/\.torrent($|\?)/i.test(this.url)) {
        const response = await fetch(this.url, { credentials: "omit" });
        if (!response.ok) throw new Error("HTTP " + response.status);
        input = new Uint8Array(await response.arrayBuffer());
      }
      this.torrent = this.client.add(input, (torrent) => this._onTorrent(torrent));
      this._onTorrent(this.torrent);
      await sleep(50);
    }

    _onTorrent(torrent) {
      if (this.torrent !== torrent) this.torrent = torrent;
      this.name = this.name || torrent.name || "torrent";
      this.total = torrent.length || this.total;
      this.files = (torrent.files || []).map((file, index) => ({
        index, name: file.name, size: file.length, downloaded: file.downloaded || 0
      }));
      if (this.selected) {
        if (torrent.deselectAll) torrent.deselectAll();
        this.selected.forEach((index) => torrent.select(index));
      }
      torrent.on("download", (bytes) => {
        this.downloaded = torrent.downloaded;
        this.total = torrent.length || this.total;
        this.trackSpeed(bytes);
        emit("progress", this.getStatus());
      });
      torrent.on("upload", (bytes) => { this.uploaded = torrent.uploaded; void bytes; });
      torrent.on("progress", () => {
        this.downloaded = torrent.downloaded;
        this.save();
        if (!this.governor) this.governor = setInterval(() => this._govern(), 1000);
      });
      torrent.on("done", () => {
        this.statusPatch({ status: this.seedRatio > 0 ? "seeding" : "completed", speed: 0 });
        this._saveFiles();
        if (!this.seedRatio && this.client) this.client.destroy();
        emit("complete", this.getStatus());
      });
      torrent.on("error", (error) => {
        this.statusPatch({ status: "failed", error });
        emit("error", { id: this.id, error });
      });
    }

    async _saveFiles() {
      const files = this.torrent && this.torrent.files ? this.torrent.files : [];
      for (const file of files) {
        if (this.selected && !this.selected.includes(this.files.findIndex((entry) => entry.name === file.name))) continue;
        await new Promise((resolve) => {
          if (file.getBlobURL) file.getBlobURL((error, url) => {
            if (!error && url) {
              const anchor = document.createElement("a");
              anchor.href = url;
              anchor.download = file.name;
              document.body.appendChild(anchor);
              anchor.click();
              anchor.remove();
              setTimeout(() => URL.revokeObjectURL(url), 120000);
            }
            resolve();
          });
          else resolve();
        });
        await sleep(250);
      }
    }

    _govern() {
      if (!this.torrent) return;
      const down = this.downloadLimit && this.speed > this.downloadLimit * 1.1;
      const up = this.uploadLimit && this.torrent.uploadSpeed > this.uploadLimit * 1.1;
      if ((down || up) && !this.torrent.paused && this.torrent.pause) this.torrent.pause();
      else if (!down && !up && this.torrent.paused && this.torrent.resume) this.torrent.resume();
    }

    selectFiles(indices) {
      this.selected = indices.slice();
      if (this.torrent) {
        if (this.torrent.deselectAll) this.torrent.deselectAll();
        this.selected.forEach((index) => this.torrent.select(index));
      }
      this.save();
    }

    async preview() {
      await this.prepare();
      if (this.torrent && this.torrent.pause) this.torrent.pause();
      return this.files;
    }

    async start() {
      await this.prepare();
      if (this.torrent && this.torrent.resume) this.torrent.resume();
      this.statusPatch({ status: "downloading" });
      return this.getStatus();
    }

    async pause() {
      if (this.torrent && this.torrent.pause) this.torrent.pause();
      this.statusPatch({ status: "paused", speed: 0 });
    }

    async cancel() {
      if (this.governor) clearInterval(this.governor);
      if (this.client) this.client.destroy();
      await idb("tasks", "readwrite", (store) => store.delete(this.id));
      tasks.delete(this.id);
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
      if (["completed", "failed"].includes(row.status)) continue;
      const options = { ...row.options, id: row.id, url: row.url, name: row.name };
      const task = /^magnet:/i.test(row.url || "") || /\.torrent($|\?)/i.test(row.url || "") || row.kind === "torrent"
        ? new TorrentTask(options) : new HttpTask(options);
      task.total = row.total || 0;
      task.downloaded = row.downloaded || 0;
      task.status = "paused";
      tasks.set(task.id, task);
    }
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
    on: (name, callback) => {
      if (!listeners.has(name)) listeners.set(name, new Set());
      listeners.get(name).add(callback);
      return () => listeners.get(name).delete(callback);
    }
  };
})();
