"use strict";

const { EventEmitter } = require("node:events");

const STATUS = {
  QUEUED: "queued",
  PREPARING: "preparing",
  DOWNLOADING: "downloading",
  PAUSED: "paused",
  COMPLETED: "completed",
  FAILED: "failed",
  CANCELLED: "cancelled",
  SEEDING: "seeding"
};

/** Common contract implemented by both the HTTP and the torrent engine. */
class DownloadTask extends EventEmitter {
  constructor(options = {}) {
    super();
    this.id = options.id || require("node:crypto").randomUUID();
    this.type = options.type || "http";
    this.url = options.url || "";
    this.name = options.name || "";
    this.dest = options.dest || "";
    this.total = 0;
    this.downloaded = 0;
    this.uploaded = 0;
    this.speed = 0;
    this.uploadSpeed = 0;
    this.status = STATUS.QUEUED;
    this.error = null;
    this.infoHash = null;
    this.createdAt = options.createdAt || Date.now();
    this.options = options;
    this.logger = options.logger;
  }

  emitStatus(patch = {}) {
    Object.assign(this, patch);
    this.emit("status", this.getStatus());
  }

  getStatus() {
    const percent = this.total > 0 ? Math.min(100, (this.downloaded / this.total) * 100) : 0;
    const eta = this.speed > 0 && this.total > this.downloaded
      ? Math.ceil((this.total - this.downloaded) / this.speed)
      : null;
    return {
      id: this.id,
      type: this.type,
      name: this.name,
      url: this.url,
      dest: this.dest,
      status: this.status,
      total: this.total,
      downloaded: this.downloaded,
      uploaded: this.uploaded,
      percent,
      speed: this.speed,
      uploadSpeed: this.uploadSpeed,
      eta,
      error: this.error ? String(this.error.message || this.error) : null,
      infoHash: this.infoHash
    };
  }

  // Subclasses implement these five methods.
  async start() { throw new Error("Not implemented"); }
  async pause() { throw new Error("Not implemented"); }
  async resume() { return this.start(); }
  async cancel(options = {}) { throw new Error("Not implemented"); }
  getFiles() { return []; }
}

module.exports = { DownloadTask, STATUS };
