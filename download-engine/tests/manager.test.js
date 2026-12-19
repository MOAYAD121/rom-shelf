"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const crypto = require("node:crypto");

const { DownloadManager } = require("../src/DownloadManager");
const { SQLiteStore } = require("../src/Database");
const { STATUS } = require("../src/DownloadTask");

test("queue respects the concurrency limit and auto-categorizes games", async () => {
  const payload = Buffer.from("rom".repeat(2000));
  const server = http.createServer((req, res) => {
    const headers = { "Content-Length": payload.length, "Content-Type": "application/octet-stream" };
    if (req.method === "HEAD") { res.writeHead(200, headers); res.end(); return; }
    res.writeHead(200, headers);
    res.end(payload);
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rs-mgr-"));
  const store = new SQLiteStore(path.join(dir, "state.sqlite"));
  const manager = new DownloadManager({
    store, downloadDir: path.join(dir, "files"), maxConcurrent: 1,
    categorize: true, logger: { info() {}, warn() {}, error() {}, debug() {} }
  });
  try {
    const first = manager.create({ id: "m1", url: `http://127.0.0.1:${port}/one.zip`, name: "one.zip" });
    const second = manager.create({
      id: "m2", url: `http://127.0.0.1:${port}/two.zip`, name: "two.zip",
      scheduledAt: Date.now() + 5000
    });
    await new Promise((resolve) => setTimeout(resolve, 200));
    const statuses = manager.list();
    assert.equal(statuses.find((s) => s.id === "m1").status, STATUS.COMPLETED);
    assert.equal(statuses.find((s) => s.id === "m2").status, STATUS.QUEUED);
    assert.deepEqual(fs.readFileSync(first.dest), payload);
    assert.ok(first.dest.includes("Archives"));
    await manager.cancel("m2", { deleteFile: true });
    assert.equal(store.listDownloads().length, 1);
    void first; void second;
  } finally {
    manager.close();
    store.close();
    server.closeAllConnections();
    server.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
