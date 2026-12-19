"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const crypto = require("node:crypto");

const { HttpDownloader } = require("../src/HttpDownloader");
const { SQLiteStore } = require("../src/Database");
const { STATUS } = require("../src/DownloadTask");

function makeServer(payload, { ranges = true } = {}) {
  const server = http.createServer((request, response) => {
    const range = request.headers.range;
    const headers = {
      "Content-Type": "application/octet-stream",
      "Content-Disposition": 'attachment; filename="game-rom.zip"',
      "Content-Length": payload.length,
      "ETag": `"${crypto.createHash("md5").update(payload).digest("hex")}"`
    };
    if (ranges) headers["Accept-Ranges"] = "bytes";
    if (request.method === "HEAD") {
      response.writeHead(200, headers);
      response.end();
      return;
    }
    if (range && ranges) {
      const match = /bytes=(\d+)-(\d+)/.exec(range);
      if (match) {
        const start = Number(match[1]);
        const end = Math.min(Number(match[2]), payload.length - 1);
        response.writeHead(206, {
          ...headers,
          "Content-Length": end - start + 1,
          "Content-Range": `bytes ${start}-${end}/${payload.length}`
        });
        response.end(payload.subarray(start, end + 1));
        return;
      }
    }
    response.writeHead(200, headers);
    response.end(payload);
  });
  return new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve(server)));
}

function tmpDir(name) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), name));
  return dir;
}

test("segmented download writes the exact file and reports completion", async () => {
  const payload = crypto.randomBytes(1024 * 3000);
  const server = await makeServer(payload);
  const { port } = server.address();
  const dir = tmpDir("rs-http-");
  const downloader = new HttpDownloader({
    url: `http://127.0.0.1:${port}/game.bin`,
    downloadDir: dir,
    segments: 4,
    id: "seg-test"
  });
  try {
    const status = await downloader.start();
    assert.equal(status.status, STATUS.COMPLETED);
    assert.equal(status.downloaded, payload.length);
    assert.equal(downloader.segments.length, 4);
    assert.deepEqual(fs.readFileSync(downloader.dest), payload);
    assert.equal(path.basename(downloader.dest), "game-rom.zip");
  } finally {
    await downloader.cancel({ deleteFile: true });
    server.closeAllConnections();
    server.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("resume continues from saved segment offsets", async () => {
  const payload = crypto.randomBytes(1024 * 3600);
  const server = await makeServer(payload);
  const { port } = server.address();
  const dir = tmpDir("rs-resume-");
  const dbFile = path.join(dir, "state.sqlite");
  const store = new SQLiteStore(dbFile);
  const downloader = new HttpDownloader({
    id: "resume-test",
    url: `http://127.0.0.1:${port}/game.bin`,
    downloadDir: dir,
    segments: 4,
    store
  });
  try {
    const progress = new Promise((resolve) => downloader.once("progress", resolve));
    const running = downloader.start();
    await progress;
    await downloader.pause();
    await running.catch(() => undefined);
    const saved = store.getDownload("resume-test");
    assert.equal(saved.status, STATUS.PAUSED);
    assert.ok(store.listSegments("resume-test").some((s) => s.downloaded > 0));
    const status = await downloader.resume();
    assert.equal(status.status, STATUS.COMPLETED);
    assert.deepEqual(fs.readFileSync(downloader.dest), payload);
  } finally {
    await downloader.cancel({ deleteFile: true });
    store.close();
    server.closeAllConnections();
    server.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("server without Range falls back to one stream", async () => {
  const payload = Buffer.from("no-range-support".repeat(1000));
  const server = await makeServer(payload, { ranges: false });
  const { port } = server.address();
  const dir = tmpDir("rs-single-");
  const downloader = new HttpDownloader({
    url: `http://127.0.0.1:${port}/game.bin`,
    downloadDir: dir,
    segments: 8
  });
  try {
    const status = await downloader.start();
    assert.equal(status.status, STATUS.COMPLETED);
    assert.equal(downloader.segments.length, 1);
    assert.deepEqual(fs.readFileSync(downloader.dest), payload);
  } finally {
    await downloader.cancel({ deleteFile: true });
    server.closeAllConnections();
    server.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
