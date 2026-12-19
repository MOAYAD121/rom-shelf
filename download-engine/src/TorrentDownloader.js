"use strict";

const fs = require("node:fs");
const fsp = require("node:fs/promises");
const path = require("node:path");
const { DownloadTask, STATUS } = require("./DownloadTask");

/**
 * BitTorrent engine backed by WebTorrent (DHT + magnet + WebRTC peers).
 *
 * WebTorrent is the browser-safe libtorrent equivalent: it handles magnets,
 * DHT, selective files, fast re-verification of existing files and seeding.
 * PEX/LSD/UPnP are native-libtorrent features and are not available in the
 * WebRTC swarm; the optional `aria2` adapter can be added later for those.
 */
class TorrentDownloader extends DownloadTask {
  constructor(options = {}) {
    super({ ...options, type: "torrent" });
    this.store = options.store || null;
    this.logger = options.logger || console;
    this.torrentFile = options.torrentFile || null;
    this.downloadDir = options.downloadDir || process.cwd();
    this.selectedFiles = options.selectedFiles || null;
    this.maxConnections = Math.max(1, Number(options.maxConnections) || 50);
    this.downloadLimit = Number(options.downloadLimit || options.speedLimit) || 0;
    this.uploadLimit = Number(options.uploadLimit) || 0;
    this.seedRatio = Number(options.seedRatio) || 0;
    this.sequential = Boolean(options.sequential);
    this.client = null;
    this.torrent = null;
    this._governor = null;
    this._windowDownload = 0;
    this._windowUpload = 0;
  }

  _log(level, message, meta) {
    if (this.logger && typeof this.logger[level] === "function") this.logger[level](message, meta);
  }

  _loadWebTorrent() {
    try { return require("webtorrent"); }
    catch (_) { throw new Error("Torrent support needs: npm install webtorrent"); }
  }

  async prepare() {
    if (this.client) return;
    const WebTorrent = this._loadWebTorrent();
    this.client = new WebTorrent({ dht: true, maxConns: this.maxConnections });
    await fsp.mkdir(this.downloadDir, { recursive: true });

    const saved = this.store ? this.store.getDownload(this.id) : null;
    if (saved && saved.options && Array.isArray(saved.options.selectedFiles)) {
      this.selectedFiles = saved.options.selectedFiles;
    }

    const input = this.torrentFile
      ? await fsp.readFile(this.torrentFile)
      : this.url;
    this.torrent = this.client.add(input, { path: this.downloadDir }, (torrent) => {
      this._onTorrent(torrent);
    });
    this._onTorrent(this.torrent);
  }

  _onTorrent(torrent) {
    if (this.torrent !== torrent) this.torrent = torrent;
    this.infoHash = torrent.infoHash || this.infoHash;
    this.name = this.name || torrent.name || this.infoHash;
    this.total = torrent.length || this.total;

    if (this.selectedFiles && this.selectedFiles.length) {
      if (typeof torrent.deselectAll === "function") torrent.deselectAll();
      for (const index of this.selectedFiles) torrent.select(index);
    }
    if (this.sequential && typeof torrent.setPieceStrategy === "function") {
      torrent.setPieceStrategy("sequential");
    }

    torrent.on("download", (bytes) => {
      this._windowDownload += bytes;
      this.downloaded = torrent.downloaded;
      this.total = torrent.length || this.total;
      this._updateSpeeds();
    });
    torrent.on("upload", (bytes) => {
      this._windowUpload += bytes;
      this.uploaded = torrent.uploaded;
      this._updateSpeeds();
    });
    torrent.on("progress", () => {
      this.downloaded = torrent.downloaded;
      this.total = torrent.length || this.total;
      this.emit("progress", this.getStatus());
      this._persistThrottled();
      if (!this._governor) this._governor = setInterval(() => this._govern(), 1000);
    });
    torrent.on("done", () => {
      this._log("info", "torrent download finished", { infoHash: this.infoHash });
      if (this.seedRatio > 0) {
        this.emitStatus({ status: STATUS.SEEDING });
      } else {
        this.emitStatus({ status: STATUS.COMPLETED });
        this._persist();
        if (this.client) this.client.remove(this.infoHash);
        this.emit("complete", this.getStatus());
      }
    });
    torrent.on("error", (error) => {
      this.emitStatus({ status: STATUS.FAILED, error });
      this._persist();
      this.emit("error", error);
    });
    this._persist();
  }

  _updateSpeeds() {
    const now = Date.now();
    if (!this._speedAt) this._speedAt = now;
    if (now - this._speedAt >= 1000) {
      const seconds = (now - this._speedAt) / 1000;
      this.speed = Math.round(this._windowDownload / seconds);
      this.uploadSpeed = Math.round(this._windowUpload / seconds);
      this._windowDownload = 0;
      this._windowUpload = 0;
      this._speedAt = now;
      if (this.seedRatio > 0 && this.downloaded > 0 && this.uploaded / this.downloaded >= this.seedRatio) {
        this._log("info", "seed ratio reached", { ratio: this.uploaded / this.downloaded });
        this._stopClient();
        this.emitStatus({ status: STATUS.COMPLETED });
        this.emit("complete", this.getStatus());
      }
    }
  }

  /** Coarse but effective: pause/resume the torrent to stay near the cap. */
  _govern() {
    if (!this.torrent) return;
    const downCap = this.downloadLimit && this.speed > this.downloadLimit * 1.1;
    const upCap = this.uploadLimit && this.uploadSpeed > this.uploadLimit * 1.1;
    if ((downCap || upCap) && !this.torrent.paused) {
      if (typeof this.torrent.pause === "function") this.torrent.pause();
    } else if (!downCap && !upCap && this.torrent.paused && this.status === STATUS.DOWNLOADING) {
      if (typeof this.torrent.resume === "function") this.torrent.resume();
    }
  }

  async start() {
    await this.prepare();
    this.emitStatus({ status: STATUS.DOWNLOADING, error: null });
    if (this.torrent && this.torrent.paused) this.torrent.resume();
    return this.getStatus();
  }

  getFiles() {
    if (!this.torrent || !this.torrent.files) return [];
    return this.torrent.files.map((file, index) => ({
      index,
      name: file.name,
      path: path.join(this.downloadDir, file.path),
      size: file.length,
      downloaded: file.downloaded || 0,
      selected: !file.deselected
    }));
  }

  async preview() {
    await this.prepare();
    if (this.torrent) this.torrent.pause();
    return this.getFiles();
  }

  selectFiles(indices) {
    this.selectedFiles = indices.slice();
    if (!this.torrent) return;
    if (typeof this.torrent.deselectAll === "function") this.torrent.deselectAll();
    for (const index of this.selectedFiles) this.torrent.select(index);
    this._persist();
  }

  async pause() {
    if (this.torrent && typeof this.torrent.pause === "function") this.torrent.pause();
    this.emitStatus({ status: STATUS.PAUSED, speed: 0, uploadSpeed: 0 });
    this._persist();
  }

  async resume() { return this.start(); }

  async forceRecheck() {
    const infoHash = this.infoHash;
    if (!this.client || !infoHash) return;
    this.client.remove(infoHash, { destroyStore: false });
    this.torrent = null;
    await this.prepare();
    this._log("info", "force recheck started", { infoHash });
  }

  _stopClient() {
    if (this._governor) { clearInterval(this._governor); this._governor = null; }
    if (this.client) this.client.destroy();
    this.client = null;
  }

  async cancel(options = {}) {
    this._stopClient();
    this.emitStatus({ status: STATUS.CANCELLED, speed: 0, uploadSpeed: 0 });
    if (options.deleteFiles !== false && this.torrent && this.torrent.files) {
      for (const file of this.torrent.files) {
        const target = path.join(this.downloadDir, file.path);
        await fsp.unlink(target).catch(() => undefined);
        const directory = path.dirname(target);
        if (directory !== this.downloadDir) await fsp.rmdir(directory).catch(() => undefined);
      }
    }
    if (this.store) this.store.removeDownload(this.id);
    void fs;
  }

  _persistThrottled() {
    const now = Date.now();
    if (this._lastPersist && now - this._lastPersist < 2000) return;
    this._lastPersist = now;
    this._persist();
  }

  _persist() {
    if (!this.store) return;
    this.store.saveDownload({
      ...this,
      options: {
        ...this.options,
        selectedFiles: this.selectedFiles,
        sequential: this.sequential,
        seedRatio: this.seedRatio,
        downloadLimit: this.downloadLimit,
        uploadLimit: this.uploadLimit
      }
    });
  }
}

module.exports = { TorrentDownloader };
