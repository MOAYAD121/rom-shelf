"use strict";

const path = require("node:path");
const fs = require("node:fs");

let DatabaseSync;
try {
  ({ DatabaseSync } = require("node:sqlite"));
} catch (_) {
  throw new Error("This engine needs Node.js 22.5+ with node:sqlite (Electron 30+ also works).");
}

class SQLiteStore {
  constructor(file = path.join(process.cwd(), "downloads.sqlite")) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    this.db = new DatabaseSync(file);
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA synchronous = NORMAL;
      CREATE TABLE IF NOT EXISTS downloads (
        id TEXT PRIMARY KEY,
        type TEXT NOT NULL,
        url TEXT NOT NULL,
        name TEXT NOT NULL,
        dest TEXT NOT NULL,
        total INTEGER NOT NULL DEFAULT 0,
        downloaded INTEGER NOT NULL DEFAULT 0,
        uploaded INTEGER NOT NULL DEFAULT 0,
        status TEXT NOT NULL DEFAULT 'queued',
        error TEXT,
        infoHash TEXT,
        createdAt INTEGER NOT NULL,
        updatedAt INTEGER NOT NULL,
        options TEXT NOT NULL DEFAULT '{}'
      );
      CREATE TABLE IF NOT EXISTS segments (
        downloadId TEXT NOT NULL,
        idx INTEGER NOT NULL,
        start INTEGER NOT NULL,
        end INTEGER NOT NULL,
        downloaded INTEGER NOT NULL DEFAULT 0,
        status TEXT NOT NULL DEFAULT 'pending',
        PRIMARY KEY (downloadId, idx)
      );
      CREATE INDEX IF NOT EXISTS idx_segments_download ON segments(downloadId);
    `);
  }

  saveDownload(task) {
    const now = Date.now();
    this.db.prepare(`
      INSERT INTO downloads
        (id, type, url, name, dest, total, downloaded, uploaded, status, error, infoHash, createdAt, updatedAt, options)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        name=excluded.name, dest=excluded.dest, total=excluded.total,
        downloaded=excluded.downloaded, uploaded=excluded.uploaded,
        status=excluded.status, error=excluded.error, infoHash=excluded.infoHash,
        updatedAt=excluded.updatedAt, options=excluded.options
    `).run(
      String(task.id || ""), String(task.type || "http"), String(task.url || ""),
      String(task.name || ""), String(task.dest || ""),
      Number(task.total) || 0, Number(task.downloaded) || 0, Number(task.uploaded) || 0,
      String(task.status || "queued"),
      task.error == null ? null : String(task.error && task.error.message ? task.error.message : task.error),
      task.infoHash == null ? null : String(task.infoHash),
      Number(task.createdAt) || now, now, JSON.stringify(task.options || {})
    );
  }

  getDownload(id) {
    const row = this.db.prepare("SELECT * FROM downloads WHERE id = ?").get(id);
    if (!row) return null;
    return { ...row, options: JSON.parse(row.options || "{}") };
  }

  listDownloads() {
    return this.db.prepare("SELECT * FROM downloads ORDER BY createdAt DESC").all()
      .map((row) => ({ ...row, options: JSON.parse(row.options || "{}") }));
  }

  removeDownload(id) {
    this.db.prepare("DELETE FROM segments WHERE downloadId = ?").run(id);
    this.db.prepare("DELETE FROM downloads WHERE id = ?").run(id);
  }

  replaceSegments(downloadId, segments) {
    const del = this.db.prepare("DELETE FROM segments WHERE downloadId = ?");
    const ins = this.db.prepare(`
      INSERT INTO segments (downloadId, idx, start, end, downloaded, status)
      VALUES (?, ?, ?, ?, ?, ?)
    `);
    this.db.exec("BEGIN");
    try {
      del.run(downloadId);
      for (const segment of segments) {
        ins.run(downloadId, segment.index, segment.start, segment.end, segment.downloaded || 0, segment.status || "pending");
      }
      this.db.exec("COMMIT");
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  listSegments(downloadId) {
    return this.db.prepare("SELECT * FROM segments WHERE downloadId = ? ORDER BY idx").all(downloadId)
      .map((row) => ({ index: row.idx, start: row.start, end: row.end, downloaded: row.downloaded, status: row.status }));
  }

  close() { this.db.close(); }
}

module.exports = { SQLiteStore };
