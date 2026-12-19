"use strict";

const fs = require("node:fs");
const fsp = require("node:fs/promises");
const path = require("node:path");
const crypto = require("node:crypto");
const { DownloadTask, STATUS } = require("./DownloadTask");
const {
  CHUNK_SIZE, sleep, backoff, safeFileName, fileNameFromDisposition,
  fileNameFromUrl, ensureFreePath, hashFile, SpeedLimiter
} = require("./utils");

const MIN_SPLIT = 1024 * 1024;

/**
 * HTTP/HTTPS/FTP downloader with segmented parallel transfers, dynamic
 * work-stealing, resume from SQLite state, backoff retries and a token-bucket
 * speed limiter. Every segment writes straight to disk; nothing is buffered
 * in memory beyond one chunk.
 */
class HttpDownloader extends DownloadTask {
  constructor(options = {}) {
    super({ ...options, type: options.url.startsWith("ftp:") ? "ftp" : "http" });
    this.store = options.store || null;
    this.logger = options.logger || console;
    this.headers = { "User-Agent": "ROM Shelf Downloader/1.0", ...(options.headers || {}) };
    this.maxSegments = Math.max(1, Math.min(32, Number(options.segments) || 8));
    this.retries = Math.max(0, Number(options.retries) ?? 5);
    this.downloadDir = options.downloadDir || process.cwd();
    this.speedLimit = Number(options.speedLimit) || 0;
    this.limiter = new SpeedLimiter(this.speedLimit);
    this.checksum = options.checksum || null; // { algorithm, expected }
    this.abortController = null;
    this.aborted = false;
    this.segments = [];
    this.fingerprint = null;
    this.singleStream = false;
    this.prepared = false;
    this._window = 0;
    this._windowAt = Date.now();
    this._lastPersist = 0;
    this._active = new Set();
  }

  _log(level, message, meta) {
    if (this.logger && typeof this.logger[level] === "function") this.logger[level](message, meta);
  }

  async prepare() {
    if (this.prepared) return;
    this.emitStatus({ status: STATUS.PREPARING });

    if (this.url.startsWith("ftp:")) {
      await this._prepareFtp();
    } else {
      await this._prepareHttp();
    }

    await fsp.mkdir(path.dirname(this.dest), { recursive: true });
    const saved = this.store ? this.store.getDownload(this.id) : null;
    const savedSegments = saved && saved.options && saved.options.fingerprint === this.fingerprint
      ? this.store.listSegments(this.id)
      : [];

    // Create (and, for known sizes, pre-allocate) the file in every mode so
    // a single-stream download or a resume never fails with ENOENT.
    const handle = await fsp.open(this.dest, "a+");
    await handle.close();
    const stat = await fsp.stat(this.dest);
    if (this.total > 0 && stat.size < this.total) await fsp.truncate(this.dest, this.total);

    if (this.total > 0 && !this.singleStream) {
      if (savedSegments.length && savedSegments.reduce((sum, s) => sum + s.end - s.start, 0) === this.total) {
        this.segments = savedSegments;
      } else {
        this.segments = this._planSegments(this.total, this.maxSegments);
      }
    } else {
      this.segments = [{ index: 0, start: 0, end: this.total || Number.MAX_SAFE_INTEGER, downloaded: 0, status: "pending" }];
    }

    this.downloaded = this.segments.reduce((sum, segment) => sum + segment.downloaded, 0);
    this.prepared = true;
    this._persist();
    this._log("info", "prepared", { id: this.id, total: this.total, segments: this.segments.length, single: this.singleStream });
  }

  async _prepareHttp() {
    const response = await fetch(this.url, {
      method: "HEAD", headers: this.headers, redirect: "follow", signal: AbortSignal.timeout(20000)
    });
    if (!response.ok) throw new Error(`HEAD failed: HTTP ${response.status}`);
    const length = Number(response.headers.get("content-length")) || 0;
    const ranges = /bytes/i.test(response.headers.get("accept-ranges") || "");
    const etag = response.headers.get("etag") || "";
    const lastModified = response.headers.get("last-modified") || "";
    const disposition = response.headers.get("content-disposition") || "";
    const finalUrl = response.url || this.url;

    this.total = length;
    this.singleStream = !ranges || length < MIN_SPLIT * 2;
    this.fingerprint = `${length}|${etag}|${lastModified}`;
    this.name = fileNameFromDisposition(disposition) || fileNameFromUrl(finalUrl, this.name || "download");
    if (!this.dest) this.dest = ensureFreePath(this.downloadDir, this.name);
  }

  async _prepareFtp() {
    const { basicFtp } = this;
    const parsed = new URL(this.url);
    this.name = safeFileName(decodeURIComponent(parsed.pathname.split("/").pop() || this.name || "download"));
    if (!this.dest) this.dest = ensureFreePath(this.downloadDir, this.name);
    this.total = Number(parsed.searchParams.get("size")) || 0;
    this.singleStream = true;
    this.fingerprint = `ftp|${this.name}|${this.total}`;
  }

  _planSegments(total, count) {
    const size = Math.floor(total / count);
    const segments = [];
    for (let i = 0; i < count; i += 1) {
      const start = i * size;
      const end = i === count - 1 ? total : start + size;
      if (end > start) segments.push({ index: i, start, end, downloaded: 0, status: "pending" });
    }
    return segments;
  }

  async start() {
    await this.prepare();
    if (this.status === STATUS.COMPLETED) return this.getStatus();
    this.aborted = false;
    this.abortController = new AbortController();
    this.emitStatus({ status: STATUS.DOWNLOADING, error: null });

    try {
      if (this.type === "ftp") await this._runFtp();
      else await this._runHttp();

      if (this.checksum && this.checksum.expected) {
        this._log("info", "verifying checksum", { algorithm: this.checksum.algorithm });
        const actual = await hashFile(this.dest, this.checksum.algorithm || "sha256");
        if (actual.toLowerCase() !== String(this.checksum.expected).toLowerCase()) {
          throw new Error(`Checksum mismatch: expected ${this.checksum.expected}, got ${actual}`);
        }
      }
      this.emitStatus({ status: STATUS.COMPLETED, downloaded: this.total, speed: 0 });
      this._persist();
      this.emit("complete", this.getStatus());
    } catch (error) {
      if (this.aborted) return this.getStatus();
      this.emitStatus({ status: STATUS.FAILED, error });
      this._persist();
      this.emit("error", error);
      throw error;
    }
    return this.getStatus();
  }

  async _runHttp() {
    const workerCount = this.singleStream ? 1 : this.maxSegments;
    const workers = Array.from({ length: workerCount }, () => this._worker());
    await Promise.all(workers);
    if (this.segments.some((segment) => segment.downloaded < segment.end - segment.start)) {
      throw new Error("Download stopped before all segments completed.");
    }
  }

  async _worker() {
    while (!this.aborted) {
      const segment = this._takeSegment();
      if (!segment) {
        if (this._splitBusySegment()) continue;
        return;
      }
      this._active.add(segment.index);
      try {
        await this._downloadSegment(segment);
      } finally {
        this._active.delete(segment.index);
      }
    }
  }

  _takeSegment() {
    const segment = this.segments.find((entry) => entry.status === "pending" && !this._active.has(entry.index));
    if (segment) segment.status = "active";
    return segment || null;
  }

  /** Dynamic segmentation: when nothing is queued, split the busiest segment in half. */
  _splitBusySegment() {
    const candidates = this.segments
      .filter((entry) => entry.status === "active" && entry.end - entry.start - entry.downloaded > MIN_SPLIT * 2)
      .sort((a, b) => (b.end - b.downloaded) - (a.end - a.downloaded));
    if (!candidates.length) return false;
    const source = candidates[0];
    const mid = Math.floor((source.start + source.end) / 2);
    if (source.downloaded > mid - source.start) return false;
    const newSegment = {
      index: this.segments.length,
      start: mid,
      end: source.end,
      downloaded: 0,
      status: "pending"
    };
    source.end = mid;
    if (source.downloaded >= source.end - source.start) source.status = "done";
    this.segments.push(newSegment);
    this.segments.sort((a, b) => a.start - b.start).forEach((entry, index) => { entry.index = index; });
    this._log("debug", "split segment", { source: source.index, newSegment: newSegment.index });
    this._persist();
    return true;
  }

  async _downloadSegment(segment) {
    let attempt = 0;
    while (!this.aborted) {
      try {
        const start = segment.start + segment.downloaded;
        const end = segment.end - 1;
        if (start > end) { segment.status = "done"; return; }
        const headers = { ...this.headers, Range: `bytes=${start}-${end}` };
        const response = await fetch(this.url, { headers, redirect: "follow", signal: this.abortController.signal });
        if (response.status === 416) { segment.status = "done"; return; }
        if (response.status !== 206 && !this.singleStream) {
          throw new Error(`Range request failed: HTTP ${response.status}`);
        }
        if (!response.ok) throw new Error(`HTTP ${response.status}`);

        // A server that ignores Range on a single stream starts at byte 0.
        let offset = start;
        if (response.status === 200 && start > 0) offset = 0;

        const handle = await fsp.open(this.dest, "r+");
        try {
          for await (const chunk of response.body) {
            if (this.aborted) break;
            await this.limiter.take(chunk.length);
            await handle.write(chunk, 0, chunk.length, offset);
            offset += chunk.length;
            segment.downloaded += chunk.length;
            this.downloaded += chunk.length;
            this._trackSpeed(chunk.length);
            this._emitProgress();
          }
        } finally {
          await handle.close();
        }
        segment.status = "done";
        this._persist();
        return;
      } catch (error) {
        if (this.aborted) return;
        if (attempt >= this.retries) {
          segment.status = "failed";
          throw new Error(`Segment ${segment.index} failed after ${attempt} retries: ${error.message}`);
        }
        const delay = backoff(attempt);
        attempt += 1;
        this._log("warn", "segment retry", { segment: segment.index, attempt, delay, error: error.message });
        await sleep(delay);
      }
    }
  }

  async _runFtp() {
    const ftp = require("basic-ftp");
    const parsed = new URL(this.url);
    const client = new ftp.Client();
    client.ftp.verbose = false;
    try {
      await client.access({
        host: parsed.hostname,
        port: Number(parsed.port) || 21,
        user: decodeURIComponent(parsed.username) || "anonymous",
        password: decodeURIComponent(parsed.password) || "anonymous@",
        secure: parsed.protocol === "ftps:"
      });
      const existing = fs.existsSync(this.dest) ? fs.statSync(this.dest).size : 0;
      if (existing) await client.rest(existing);
      const writeStream = fs.createWriteStream(this.dest, { flags: existing ? "a" : "w" });
      await client.downloadTo(writeStream, decodeURIComponent(parsed.pathname).replace(/^\//, ""));
      writeStream.end();
      this.downloaded = fs.existsSync(this.dest) ? fs.statSync(this.dest).size : existing;
      if (this.total && this.downloaded < this.total) throw new Error("FTP download ended early.");
      this.total = this.downloaded;
      this.segments[0].downloaded = this.downloaded;
      this.segments[0].status = "done";
    } finally {
      client.close();
    }
  }

  _trackSpeed(bytes) {
    this._window += bytes;
    const now = Date.now();
    if (now - this._windowAt >= 1000) {
      this.speed = Math.round((this._window * 1000) / (now - this._windowAt));
      this._window = 0;
      this._windowAt = now;
    }
  }

  _emitProgress() {
    const now = Date.now();
    if (now - this._lastPersist > 500) {
      this._lastPersist = now;
      this._persist();
    }
    this.emit("progress", this.getStatus());
  }

  _persist() {
    if (!this.store) return;
    this.store.saveDownload({
      ...this,
      options: {
        ...this.options,
        fingerprint: this.fingerprint,
        segments: this.maxSegments,
        headers: this.headers,
        checksum: this.checksum,
        speedLimit: this.speedLimit
      }
    });
    this.store.replaceSegments(this.id, this.segments.map((segment) => ({
      index: segment.index, start: segment.start, end: segment.end,
      downloaded: segment.downloaded, status: segment.status
    })));
  }

  async pause() {
    this.aborted = true;
    if (this.abortController) this.abortController.abort();
    this.status = STATUS.PAUSED;
    for (const segment of this.segments) {
      if (segment.status === "active") segment.status = "pending";
    }
    this.speed = 0;
    this._persist();
    this.emitStatus({ status: STATUS.PAUSED });
  }

  async resume() { return this.start(); }

  async cancel(options = {}) {
    this.aborted = true;
    if (this.abortController) this.abortController.abort();
    this.status = STATUS.CANCELLED;
    if (options.deleteFile !== false && this.dest && fs.existsSync(this.dest)) {
      await fsp.unlink(this.dest).catch(() => undefined);
    }
    if (this.store) this.store.removeDownload(this.id);
    this.emitStatus({ status: STATUS.CANCELLED });
  }

  getFiles() {
    return [{ name: this.name, path: this.dest, size: this.total, downloaded: this.downloaded }];
  }
}

module.exports = { HttpDownloader };
