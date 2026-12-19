/* Torrent transfer behaviour, exercised against a fake WebTorrent client and a
   memory IndexedDB so the suite stays offline and deterministic. Run: node --test tests */
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { EventEmitter } = require("node:events");

const ENGINE_SOURCE = fs.readFileSync(path.join(__dirname, "..", "assets", "dl-engine.js"), "utf8");

function request(result) {
  const entry = { result, onsuccess: null, onerror: null };
  queueMicrotask(() => { if (entry.onsuccess) entry.onsuccess(); });
  return entry;
}

function memoryIndexedDB() {
  const stores = new Map();
  const store = (name) => {
    if (!stores.has(name)) stores.set(name, new Map());
    return stores.get(name);
  };
  const db = {
    objectStoreNames: { contains: (name) => stores.has(name) },
    createObjectStore(name) { store(name); return {}; },
    transaction(name) {
      const data = store(name);
      const tx = { error: null, oncomplete: null, onabort: null, onerror: null };
      const api = {
        put(value) {
          const key = value && value.taskId !== undefined
            ? JSON.stringify([value.taskId, value.index])
            : value.id;
          data.set(key, structuredClone(value));
          return request(undefined);
        },
        get(key) { return request(data.get(key)); },
        getAll() { return request([...data.values()]); },
        delete(key) { data.delete(key); return request(undefined); },
        index() { return { getAllKeys: () => request([...data.keys()]) }; }
      };
      tx.objectStore = () => api;
      setTimeout(() => { if (tx.oncomplete) tx.oncomplete(); }, 0);
      return tx;
    }
  };
  return {
    stores,
    open() {
      const req = { result: null, onsuccess: null, onupgradeneeded: null, onerror: null };
      setTimeout(() => {
        req.result = db;
        if (req.onupgradeneeded) req.onupgradeneeded();
        if (req.onsuccess) req.onsuccess();
      }, 0);
      return req;
    }
  };
}

function fakeDocument() {
  const clicks = [];
  return {
    clicks,
    body: { appendChild() {}, removeChild() {} },
    createElement() {
      return {
        href: "", download: "", rel: "", style: {},
        click() { clicks.push(this.download); },
        remove() {}
      };
    }
  };
}

class FakeFile {
  constructor(name, length) {
    this.name = name;
    this.length = length;
    this.downloaded = 0;
  }
  // WebTorrent 2.x exposes the finished bytes as a promise for a Blob.
  async blob() {
    return new Blob([new Uint8Array(64)], { type: "application/octet-stream" });
  }
  getBlobURL(callback) {
    queueMicrotask(() => callback(null, "blob:fake/" + encodeURIComponent(this.name)));
  }
}

class FakeTorrent extends EventEmitter {
  constructor(input) {
    super();
    this.input = input;
    this.name = "Fake Game";
    this.length = 1000;
    this.downloaded = 0;
    this.uploaded = 0;
    this.uploadSpeed = 0;
    this.paused = false;
    this.infoHash = "f".repeat(40);
    this.files = [new FakeFile("Fake Game/game.rom", 600), new FakeFile("Fake Game/manual.pdf", 400)];
    this.selected = new Set([0, 1]);
  }
  select(index) { this.selected.add(index); }
  deselectAll() { this.selected.clear(); }
  pause() { this.paused = true; }
  resume() { this.paused = false; }
}

class FakeWebTorrent {
  constructor() {
    this.torrents = [];
    this.added = [];
    this.destroyed = false;
    FakeWebTorrent.last = this;
  }
  add(input, callback) {
    const torrent = new FakeTorrent(input);
    this.torrents.push(torrent);
    this.added.push(input);
    if (typeof callback === "function") queueMicrotask(() => callback(torrent));
    return torrent;
  }
  remove(torrent) {
    this.torrents = this.torrents.filter((entry) => entry !== torrent);
  }
}

const fakeFetch = async (url) => {
  if (String(url).startsWith("blob:")) {
    return { ok: true, blob: async () => ({ size: 64 }) };
  }
  return {
    ok: true,
    arrayBuffer: async () => new Uint8Array([1, 2, 3, 4]).buffer
  };
};

function loadEngine(indexedDB) {
  const document = fakeDocument();
  // Timers created inside the engine (blob revoke, throttled persistence) must
  // not hold the test process alive.
  const timer = (callback, delay, ...args) => {
    const handle = setTimeout(callback, delay, ...args);
    if (handle.unref) handle.unref();
    return handle;
  };
  const context = {
    window: {},
    document,
    indexedDB: indexedDB || memoryIndexedDB(),
    WebTorrent: FakeWebTorrent,
    fetch: fakeFetch,
    URL,
    setTimeout: timer,
    clearTimeout,
    queueMicrotask,
    console
  };
  vm.runInNewContext(ENGINE_SOURCE, context, { filename: "dl-engine.js" });
  return { engine: context.window.DownloadEngine, document, indexedDB: context.indexedDB };
}

async function waitFor(check, timeout) {
  const deadline = Date.now() + (timeout || 1500);
  for (;;) {
    const value = check();
    if (value) return value;
    if (Date.now() > deadline) throw new Error("timed out waiting for torrent state");
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

const MAGNET = "magnet:?xt=urn:btih:" + "a".repeat(40) + "&dn=Fake%20Game";

test("a magnet torrent starts and reports progress like any download", async () => {
  const { engine } = loadEngine();
  const task = engine.create({ url: MAGNET, name: "Crash Bandicoot", kind: "torrent" });
  assert.equal(task.kind, "torrent");
  assert.equal(engine.list().length, 1);

  const started = await engine.start(task.id);
  assert.equal(started.status, "downloading");

  const client = FakeWebTorrent.last;
  const torrent = client.torrents[0];
  // A browser cannot use udp/http trackers, so WSS trackers must be added.
  assert.ok(String(torrent.input).includes("tr=wss%3A%2F%2Ftracker.openwebtorrent.com"),
    "public WebSocket trackers are appended to the magnet link");

  torrent.downloaded = 400;
  torrent.files[0].downloaded = 400;
  torrent.emit("download", 400);
  torrent.emit("progress");
  const running = engine.list()[0];
  assert.equal(running.downloaded, 400);
  assert.ok(running.percent > 0);
});

test("completion saves the files and keeps the torrent type in the list", async () => {
  const { engine, document } = loadEngine();
  const task = engine.create({ url: MAGNET, name: "Fake Game", kind: "torrent" });
  await engine.start(task.id);
  const torrent = FakeWebTorrent.last.torrents[0];

  torrent.downloaded = torrent.length;
  torrent.emit("done");

  const done = await waitFor(() => {
    const row = engine.list()[0];
    return row && row.status === "completed" ? row : null;
  });
  assert.equal(done.kind, "torrent");
  assert.equal(done.total, 1000);
  assert.equal(done.savedFiles.length, 2, "every selected file is handed over");
  assert.equal(document.clicks.length, 2, "the browser download path is used without a library folder");
  assert.ok(done.finishedAt > 0);
});

test("the library folder handler receives the finished blobs", async () => {
  const { engine, document } = loadEngine();
  const written = [];
  const task = engine.create({
    url: MAGNET,
    name: "Fake Game",
    kind: "torrent",
    saveFile: async ({ name, size, blob }) => {
      written.push({ name, size, blob });
      return "Fake Game/" + name.split("/").pop();
    }
  });
  await engine.start(task.id);
  const torrent = FakeWebTorrent.last.torrents[0];
  torrent.downloaded = torrent.length;
  torrent.emit("done");

  const done = await waitFor(() => {
    const row = engine.list()[0];
    return row && row.status === "completed" ? row : null;
  });
  assert.equal(written.length, 2);
  assert.equal(written[0].size, 64);
  assert.equal(document.clicks.length, 0, "no browser download when the library write succeeds");
  assert.match(done.savedFiles[0].path, /^Fake Game\//);
});

test("pause keeps the torrent paused and resume continues it", async () => {
  const { engine } = loadEngine();
  const task = engine.create({ url: MAGNET, kind: "torrent" });
  await engine.start(task.id);
  const torrent = FakeWebTorrent.last.torrents[0];

  await engine.pause(task.id);
  assert.equal(engine.list()[0].status, "paused");
  assert.equal(torrent.paused, true);

  await engine.resume(task.id);
  assert.equal(engine.list()[0].status, "downloading");
  assert.equal(torrent.paused, false);
});

test("a .torrent file URL is fetched and handed to WebTorrent as bytes", async () => {
  const { engine } = loadEngine();
  const task = engine.create({ url: "https://example.test/game.torrent", name: "Game", kind: "torrent" });
  await engine.start(task.id);
  const input = FakeWebTorrent.last.added[0];
  assert.ok(input && typeof input === "object" && typeof input.byteLength === "number",
    "the .torrent body is passed as a Uint8Array");
  assert.equal(input.byteLength, 4);
});

test("cancel removes the task from the list and from storage", async () => {
  const { engine } = loadEngine();
  const task = engine.create({ url: MAGNET, kind: "torrent" });
  await engine.start(task.id);
  assert.equal(engine.list().length, 1);
  await engine.cancel(task.id);
  assert.equal(engine.list().length, 0);
  assert.equal(engine.get(task.id), null);
});

test("a failed torrent can be retried by adding the magnet again", async () => {
  const { engine } = loadEngine();
  const task = engine.create({ url: MAGNET, kind: "torrent" });
  await engine.start(task.id);
  const client = FakeWebTorrent.last;
  client.torrents[0].emit("error", new Error("no peers"));

  assert.equal(engine.list()[0].status, "failed");
  assert.match(engine.list()[0].error, /no peers/);

  await engine.resume(task.id);
  assert.equal(engine.list()[0].status, "downloading");
  assert.equal(client.added.length, 2, "the magnet is added again instead of resuming a dead transfer");
});

test("a finished torrent stays in the downloads history after a restart", async () => {
  const indexedDB = memoryIndexedDB();
  const first = loadEngine(indexedDB);
  const task = first.engine.create({ url: MAGNET, name: "Fake Game", kind: "torrent" });
  await first.engine.start(task.id);
  const torrent = FakeWebTorrent.last.torrents[0];
  torrent.downloaded = torrent.length;
  torrent.emit("done");
  await waitFor(() => {
    const row = first.engine.list()[0];
    return row && row.status === "completed";
  });

  const second = loadEngine(indexedDB);
  const rows = await second.engine.restore();
  assert.equal(rows.length, 1);
  assert.equal(rows[0].status, "completed");
  assert.equal(rows[0].kind, "torrent");
  assert.equal(rows[0].savedFiles.length, 2, "the saved files survive the restart");
  assert.equal(rows[0].finishedAt > 0, true);
});

test("restore brings a running torrent back as a paused row that resumes", async () => {
  const indexedDB = memoryIndexedDB();
  const first = loadEngine(indexedDB);
  const task = first.engine.create({ url: MAGNET, name: "Fake Game", kind: "torrent" });
  await first.engine.start(task.id);

  const second = loadEngine(indexedDB);
  await second.engine.restore();
  const rows = second.engine.list();
  assert.equal(rows.length, 1);
  assert.equal(rows[0].status, "paused");
  assert.equal(rows[0].kind, "torrent");
  assert.equal(second.engine.get(rows[0].id).resumeOnBoot, true);

  await second.engine.resume(rows[0].id);
  assert.equal(second.engine.list()[0].status, "downloading");
});
