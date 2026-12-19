/* ROM Shelf — Electron desktop shell.
   Serves the bundled web app over a loopback HTTP server so Service Worker,
   IndexedDB and File System Access all behave as they do in a browser. */
"use strict";

const { app, BrowserWindow, Menu, shell, dialog } = require("electron");
const http = require("http");
const https = require("https");
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "www");
const PORT = 17890;
const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2"
};

let server = null;
let mainWindow = null;

function startServer() {
  return new Promise((resolve, reject) => {
    server = http.createServer((request, response) => {
      let pathname;
      let requestUrl;
      try {
        requestUrl = new URL(request.url, "http://127.0.0.1");
        pathname = decodeURIComponent(requestUrl.pathname);
      } catch (_) {
        response.writeHead(400).end("Bad request");
        return;
      }
      if (pathname === "/catalog-proxy") {
        const target = requestUrl.searchParams.get("url") || "";
        const allowed = target.startsWith("https://wkeynhk.online/") || target.startsWith("https://hydralinks.cloud/");
        if (!allowed) { response.writeHead(403).end("Forbidden"); return; }
        https.get(target, { headers: { "User-Agent": "Mozilla/5.0" } }, (upstream) => {
          if (upstream.statusCode !== 200) { response.writeHead(502).end("Upstream error"); upstream.resume(); return; }
          response.writeHead(200, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-cache" });
          upstream.pipe(response);
        }).on("error", () => response.writeHead(502).end("Upstream error"));
        return;
      }
      if (pathname === "/" || pathname === "") pathname = "/index.html";
      const filePath = path.normalize(path.join(ROOT, pathname));
      if (!filePath.startsWith(ROOT + path.sep) && filePath !== path.join(ROOT, "index.html")) {
        response.writeHead(403).end("Forbidden");
        return;
      }
      fs.stat(filePath, (error, stat) => {
        if (error || !stat.isFile()) {
          response.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
          response.end("Not found");
          return;
        }
        response.writeHead(200, {
          "Content-Type": MIME[path.extname(filePath).toLowerCase()] || "application/octet-stream",
          "Cache-Control": "no-cache"
        });
        fs.createReadStream(filePath).pipe(response);
      });
    });
    server.on("error", reject);
    server.listen(PORT, "127.0.0.1", () => resolve(PORT));
  });
}

function buildMenu() {
  return Menu.buildFromTemplate([
    {
      label: "File",
      submenu: [{ role: "quit", label: "Exit" }]
    },
    {
      label: "View",
      submenu: [
        { role: "reload" },
        { role: "forceReload" },
        { type: "separator" },
        { role: "resetZoom" },
        { role: "zoomIn" },
        { role: "zoomOut" },
        { type: "separator" },
        { role: "togglefullscreen" }
      ]
    },
    {
      label: "Help",
      submenu: [
        {
          label: "About ROM Shelf",
          click: () => {
            dialog.showMessageBox(mainWindow, {
              type: "info",
              title: "ROM Shelf",
              message: "ROM Shelf " + app.getVersion(),
              detail:
                "Local ROM library manager with offline box art and download catalogs.\n" +
                "No download links are provided by this app."
            });
          }
        }
      ]
    }
  ]);
}

async function createWindow() {
  const port = await startServer();
  mainWindow = new BrowserWindow({
    width: 1320,
    height: 860,
    minWidth: 880,
    minHeight: 600,
    backgroundColor: "#0e1116",
    title: "ROM Shelf",
    autoHideMenuBar: false,
    icon: path.join(__dirname, "www", "icon-512.png"),
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false
    }
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/i.test(url)) shell.openExternal(url);
    return { action: "deny" };
  });

  mainWindow.webContents.on("will-navigate", (event, url) => {
    if (!url.startsWith("http://127.0.0.1:" + PORT + "/")) {
      event.preventDefault();
      if (/^https?:/i.test(url)) shell.openExternal(url);
    }
  });

  mainWindow.on("closed", () => {
    mainWindow = null;
  });

  const smoke = process.env.ROM_SHELF_SMOKE === "1";
  if (smoke) {
    mainWindow.webContents.once("did-finish-load", async () => {
      try {
        const result = await mainWindow.webContents.executeJavaScript(
          "(async () => { await new Promise(r => setTimeout(r, 2500));" +
            " return { title: document.title," +
            " view: window.RomShelf && window.RomShelf.state.view," +
            " ready: window.RomShelf && window.RomShelf.state.ready," +
            " items: window.RomShelf ? window.RomShelf.state.items.length : null," +
            " h1: document.querySelector('#main h1') ? document.querySelector('#main h1').textContent : null," +
            " nav: document.querySelectorAll('.side-link').length," +
            " showDirectoryPicker: typeof window.showDirectoryPicker," +
            " showOpenFilePicker: typeof window.showOpenFilePicker," +
            " serviceWorker: 'serviceWorker' in navigator," +
            " indexedDB: typeof indexedDB }; })()"
        );
        console.log("SMOKE " + JSON.stringify(result));
        fs.writeFileSync(path.join(app.getPath("temp"), "rom-shelf-smoke.json"), JSON.stringify(result));
      } catch (error) {
        console.error("SMOKE_ERROR " + error.message);
        fs.writeFileSync(
          path.join(app.getPath("temp"), "rom-shelf-smoke.json"),
          JSON.stringify({ error: error.message })
        );
      }
      app.exit(0);
    });
  }

  await mainWindow.loadURL("http://127.0.0.1:" + PORT + "/" + (smoke ? "?demo=1" : ""));
}

app.setName("ROM Shelf");
app.whenReady().then(() => {
  Menu.setApplicationMenu(buildMenu());
  createWindow();
  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on("window-all-closed", () => {
  if (server) server.close();
  if (process.platform !== "darwin") app.quit();
});
