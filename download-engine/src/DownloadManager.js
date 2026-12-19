"use strict";

const path = require("node:path");
const fs = require("node:fs");
const { EventEmitter } = require("node:events");
const { STATUS } = require("./DownloadTask");
const { HttpDownloader } = require("./HttpDownloader");
const { TorrentDownloader } = require("./TorrentDownloader");

const CATEGORY_BY_EXT = {
  zip: "Archives", "7z": "Archives", rar: "Archives", iso: "Discs", cue: "Discs", bin: "Discs",
  nsp: "Switch", nsz: "Switch", xci: "Switch", nro: "Switch",
  pkg: "PlayStation", "4": "PlayStation",
  nes: "NES", snes: "SNES", "3ds": "3DS", gba: "Game Boy", gb: "Game Boy",
  elf: "PS2", cso: "PSP", pbp: "PSP"
};

/** Central queue: owns engine instances, concurrency, scheduling and events. */
class DownloadManager extends EventEmitter {
  constructor(options = {}) {
    super();
    this.store = options.store || null;
    this.logger = options.logger || console;
    this.downloadDir = options.downloadDir || path.join(process.cwd(), "downloads");
    this.maxConcurrent = Math.max(1, Number(options.maxConcurrent) || 3);
    this.defaults = {
      segments: Number(options.segments) || 8,
      speedLimit: Number(options.speedLimit) || 0,
      retries: Number(options.retries) ?? 5,
      categorize: options.categorize !== false,
      proxy: options.proxy || ""
    };
    this.tasks = new Map();
    this.queue = [];
    this.activeCount = 0;
    this.notify = typeof options.notify === "function" ? options.notify : null;
    this._timer = setInterval(() => this._tick(), 1000);
    this._restore();
    this._setupProxy();
  }

  _setupProxy() {
    if (!this.defaults.proxy) return;
    try {
      const { setGlobalDispatcher, ProxyAgent } = require("undici");
      setGlobalDispatcher(new ProxyAgent(this.defaults.proxy));
      this.logger.info("proxy enabled", { proxy: this.defaults.proxy });
    } catch (_) {
      this.logger.warn("proxy requested but undici is unavailable; install: npm i undici");
    }
  }

  _restore() {
    if (!this.store) return;
    for (const row of this.store.listDownloads()) {
      if (["completed", "cancelled", "failed"].includes(row.status)) continue;
      const task = this._buildTask({ ...row.options, id: row.id, type: row.type, name: row.name, dest: row.dest, url: row.url });
      task.status = STATUS.PAUSED;
      task.total = row.total || 0;
      task.downloaded = row.downloaded || 0;
      task.createdAt = row.createdAt;
      this.tasks.set(task.id, task);
      this._wire(task);
    }
  }

  _buildTask(options) {
    const type = options.type || (String(options.url || "").startsWith("magnet:") ? "torrent" : "http");
    const common = {
      ...this.defaults,
      ...options,
      store: this.store,
      logger: this.logger,
      downloadDir: options.downloadDir || this._targetDir(options)
    };
    if (type === "torrent") return new TorrentDownloader(common);
    return new HttpDownloader(common);
  }

  _targetDir(options) {
    if (!this.defaults.categorize) return this.downloadDir;
    const ext = path.extname(String(options.name || options.url || "").split("?")[0]).slice(1).toLowerCase();
    const category = CATEGORY_BY_EXT[ext] || "Games";
    const folder = path.join(this.downloadDir, category);
    fs.mkdirSync(folder, { recursive: true });
    return folder;
  }

  _wire(task) {
    task.on("status", (status) => {
      this.emit("status", status);
      if (task.status === STATUS.COMPLETED && this.notify) this.notify(status);
    });
    task.on("progress", (status) => this.emit("progress", status));
    task.on("complete", (status) => this.emit("complete", status));
    task.on("error", (error) => this.emit("error", { id: task.id, error }));
  }

  create(options) {
    const task = this._buildTask(options);
    this.tasks.set(task.id, task);
    this._wire(task);
    if (this.store) this.store.saveDownload(task);
    this.queue.push(task.id);
    this.emit("status", task.getStatus());
    this._tick();
    return task;
  }

  get(id) { return this.tasks.get(id) || null; }
  list() { return [...this.tasks.values()].map((task) => task.getStatus()); }

  async start(id) {
    const task = this.get(id);
    if (!task) throw new Error("Unknown download");
    if (task.status === STATUS.DOWNLOADING || task.status === STATUS.SEEDING) return task.getStatus();
    try {
      await task.start();
    } catch (error) {
      this.logger.error("download failed", { id, error: error.message });
    } finally {
      this.activeCount = Math.max(0, this.activeCount - 1);
      this.queue = this.queue.filter((entry) => entry !== id);
      this._tick();
    }
    return task.getStatus();
  }

  async pause(id) {
    const task = this.get(id);
    if (!task) return null;
    await task.pause();
    return task.getStatus();
  }

  async resume(id) {
    const task = this.get(id);
    if (!task) return null;
    if (!this.queue.includes(id)) this.queue.push(id);
    this._tick();
    return task.getStatus();
  }

  async cancel(id, options) {
    const task = this.get(id);
    if (!task) return false;
    await task.cancel(options);
    this.queue = this.queue.filter((entry) => entry !== id);
    this.tasks.delete(id);
    return true;
  }

  schedule(id, when) {
    const task = this.get(id);
    if (!task) return false;
    task.options.scheduledAt = new Date(when).getTime();
    if (this.store) this.store.saveDownload(task);
    return true;
  }

  _tick() {
    while (this.activeCount < this.maxConcurrent && this.queue.length) {
      const index = this.queue.findIndex((id) => {
        const task = this.get(id);
        if (!task) return true;
        const at = Number(task.options.scheduledAt) || 0;
        return at <= Date.now();
      });
      if (index < 0) return;
      const [id] = this.queue.splice(index, 1);
      if (!this.get(id)) continue;
      this.activeCount += 1;
      this.start(id);
    }
  }

  close() {
    clearInterval(this._timer);
    for (const task of this.tasks.values()) {
      if (typeof task.pause === "function") task.pause().catch(() => undefined);
    }
  }
}

module.exports = { DownloadManager, CATEGORY_BY_EXT };
