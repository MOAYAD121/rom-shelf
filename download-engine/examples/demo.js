"use strict";

const http = require("node:http");
const os = require("node:os");
const path = require("node:path");
const fs = require("node:fs");
const crypto = require("node:crypto");
const { createDownloadManager } = require("../src");

const payload = Buffer.from("ROM Shelf demo payload ".repeat(40000));
const server = http.createServer((req, res) => {
  const headers = {
    "Content-Length": payload.length,
    "Accept-Ranges": "bytes",
    "Content-Disposition": 'attachment; filename="demo-game.zip"'
  };
  if (req.method === "HEAD") { res.writeHead(200, headers); res.end(); return; }
  const match = /bytes=(\d+)-(\d+)/.exec(req.headers.range || "");
  if (match) {
    const start = Number(match[1]);
    const end = Math.min(Number(match[2]), payload.length - 1);
    res.writeHead(206, {
      ...headers,
      "Content-Length": end - start + 1,
      "Content-Range": `bytes ${start}-${end}/${payload.length}`
    });
    res.end(payload.subarray(start, end + 1));
    return;
  }
  res.writeHead(200, headers);
  res.end(payload);
});

(async () => {
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "rs-demo-"));
  const manager = createDownloadManager({ root, segments: 8, maxConcurrent: 1 });
  console.log("Demo files in:", root);

  const task = manager.create({ url: `http://127.0.0.1:${port}/game.zip` });
  task.on("progress", (status) => {
    process.stdout.write(`\r${Math.round(status.percent)}%  ${status.speed} B/s`);
  });
  const status = await new Promise((resolve) => manager.on("complete", resolve));
  console.log("\nFinished:", status.status, status.name, status.dest);

  const hash = crypto.createHash("sha256").update(fs.readFileSync(task.dest)).digest("hex");
  console.log("SHA-256:", hash);

  manager.close();
  server.closeAllConnections();
  server.close();
})();
