"use strict";

const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

const CHUNK_SIZE = 256 * 1024;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function backoff(attempt, base = 500, max = 20000) {
  const jitter = 0.75 + Math.random() * 0.5;
  return clamp(Math.round(base * Math.pow(2, attempt) * jitter), base, max);
}

function safeFileName(name) {
  return String(name || "download")
    .replace(/[\u0000-\u001f<>:"\\|?*]/g, "_")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 180) || "download";
}

function fileNameFromDisposition(value) {
  if (!value) return "";
  const utf8 = /filename\*\s*=\s*UTF-8''([^;]+)/i.exec(value);
  if (utf8) {
    try { return safeFileName(decodeURIComponent(utf8[1])); } catch (_) { /* ignore */ }
  }
  const plain = /filename\s*=\s*"?([^";]+)"?/i.exec(value);
  return plain ? safeFileName(plain[1]) : "";
}

function fileNameFromUrl(url, fallback = "download") {
  try {
    const pathname = new URL(url).pathname;
    const last = decodeURIComponent(pathname.split("/").filter(Boolean).pop() || "");
    return safeFileName(last || fallback);
  } catch (_) {
    return safeFileName(fallback);
  }
}

function ensureFreePath(directory, name) {
  const safe = safeFileName(name);
  let candidate = path.join(directory, safe);
  let n = 1;
  const ext = path.extname(safe);
  const stem = path.basename(safe, ext);
  while (fs.existsSync(candidate)) {
    candidate = path.join(directory, `${stem} (${n++})${ext}`);
  }
  return candidate;
}

function hashFile(filePath, algorithm = "sha256", onProgress) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash(algorithm);
    const stream = fs.createReadStream(filePath, { highWaterMark: CHUNK_SIZE });
    let done = 0;
    stream.on("data", (chunk) => {
      hash.update(chunk);
      done += chunk.length;
      if (onProgress) onProgress(done);
    });
    stream.on("error", reject);
    stream.on("end", () => resolve(hash.digest("hex")));
  });
}

function parseRangeHeader(value, total) {
  if (!value) return null;
  const match = /^bytes\s+(\d+)-(\d+)\/(\d+|\*)$/i.exec(value.trim());
  if (!match) return null;
  const start = Number(match[1]);
  const end = Number(match[2]);
  const size = match[3] === "*" ? total : Number(match[3]);
  if (start > end || end >= size) return null;
  return { start, end, total: size };
}

/** Token bucket limiter. rate = bytes per second, 0 = unlimited. */
class SpeedLimiter {
  constructor(rate = 0) {
    this.rate = 0;
    this.tokens = 0;
    this.last = Date.now();
    this.setRate(rate);
  }

  setRate(rate) {
    this.rate = Math.max(0, Number(rate) || 0);
    this.tokens = this.rate;
    this.last = Date.now();
  }

  async take(bytes) {
    if (!this.rate) return;
    while (bytes > 0) {
      const now = Date.now();
      this.tokens = Math.min(this.rate, this.tokens + ((now - this.last) / 1000) * this.rate);
      this.last = now;
      if (this.tokens >= bytes) {
        this.tokens -= bytes;
        return;
      }
      const available = Math.floor(this.tokens);
      if (available > 0) {
        bytes -= available;
        this.tokens -= available;
      }
      await sleep(clamp(Math.ceil(((bytes - this.tokens) / this.rate) * 1000), 1, 1000));
    }
  }
}

function formatBytes(bytes) {
  const value = Number(bytes) || 0;
  const units = ["B", "KB", "MB", "GB", "TB"];
  let i = 0;
  let n = value;
  while (n >= 1024 && i < units.length - 1) { n /= 1024; i += 1; }
  return `${n.toFixed(i ? 1 : 0)} ${units[i]}`;
}

module.exports = {
  CHUNK_SIZE,
  sleep,
  clamp,
  backoff,
  safeFileName,
  fileNameFromDisposition,
  fileNameFromUrl,
  ensureFreePath,
  hashFile,
  parseRangeHeader,
  SpeedLimiter,
  formatBytes
};
