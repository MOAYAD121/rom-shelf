"use strict";

const fs = require("node:fs");
const path = require("node:path");

const LEVELS = { debug: 10, info: 20, warn: 30, error: 40 };

class Logger {
  constructor(options = {}) {
    this.level = LEVELS[options.level || "info"] || LEVELS.info;
    this.file = options.file || null;
    if (this.file) {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      this._stream = fs.createWriteStream(this.file, { flags: "a" });
    } else {
      this._stream = null;
    }
  }

  log(level, message, meta) {
    if (LEVELS[level] < this.level) return;
    const line = `[${new Date().toISOString()}] ${level.toUpperCase()} ${message}`
      + (meta === undefined ? "" : ` ${JSON.stringify(meta)}`);
    if (this._stream) this._stream.write(`${line}\n`);
    if (level === "error") console.error(line);
    else if (level === "warn") console.warn(line);
    else console.log(line);
  }

  debug(message, meta) { this.log("debug", message, meta); }
  info(message, meta) { this.log("info", message, meta); }
  warn(message, meta) { this.log("warn", message, meta); }
  error(message, meta) { this.log("error", message, meta); }

  close() {
    if (this._stream) this._stream.end();
  }
}

module.exports = { Logger, LEVELS };
