/* Copies the static app into build/www for the desktop and Android shells. */
"use strict";

const fs = require("fs");
const path = require("path");
const { pathToFileURL } = require("url");

const ROOT = path.resolve(__dirname, "..");
const OUT = path.join(__dirname, "www");

const FILES = [
  "index.html",
  "manifest.webmanifest",
  "sw.js",
  "icon.svg",
  "icon-192.png",
  "icon-512.png",
  "icon-maskable-512.png",
  "apple-touch-icon.png"
];

async function main() {
  // Build the split Classics catalog when the large snapshot is present.
  try {
    const generator = await import(pathToFileURL(path.join(ROOT, "scripts", "build-classics-shards.mjs")).href);
    generator.buildClassicsShards();
  } catch (error) {
    console.warn("[prepare-www] classics shard build failed:", String(error && error.message || error).slice(0, 160));
  }
  const hasSplitIndex = fs.existsSync(path.join(ROOT, "assets", "data", "classics", "index.json"));

  fs.rmSync(OUT, { recursive: true, force: true });
  fs.mkdirSync(OUT, { recursive: true });

  for (const file of FILES) {
    fs.copyFileSync(path.join(ROOT, file), path.join(OUT, file));
  }
  fs.cpSync(path.join(ROOT, "assets"), path.join(OUT, "assets"), {
    recursive: true,
    filter: (source) => {
      if (!hasSplitIndex) return true;
      const normalized = source.replace(/\\/g, "/");
      return !normalized.endsWith("/assets/classics-data.js");
    }
  });

  // Minify JS/CSS in the packaged copy only (sources stay readable for tests).
  try {
    const esbuild = require("esbuild");
    const assetsDir = path.join(OUT, "assets");
    const skip = /(?:webtorrent\.bundle\.js|classics-media\.js|hltb-data\.js|classics-data\.js)$/;
    const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (full.replace(/\\/g, "/").endsWith("/assets/data/classics")) return [];
        return walk(full);
      }
      return [full];
    });
    const targets = walk(assetsDir).filter((file) => {
      const relative = file.replace(/\\/g, "/");
      if (relative.includes("/assets/systems/") || relative.includes("/assets/data/")) return false;
      if (skip.test(relative)) return false;
      if (!/\.(?:js|css)$/i.test(relative)) return false;
      return fs.statSync(file).size < 3 * 1024 * 1024;
    });
    let before = 0;
    let after = 0;
    for (const file of targets) {
      const source = fs.readFileSync(file, "utf8");
      before += Buffer.byteLength(source);
      try {
        const loader = file.toLowerCase().endsWith(".css") ? "css" : "js";
        const result = esbuild.transformSync(source, {
          loader,
          minify: true,
          legalComments: "none",
          target: loader === "css" ? undefined : "es2019",
          charset: "utf8"
        });
        if (result.code && result.code.length > 0) {
          fs.writeFileSync(file, result.code);
          after += Buffer.byteLength(result.code);
        }
      } catch (error) {
        after += Buffer.byteLength(source);
        console.warn("[prepare-www] minify skipped:", path.basename(file), String(error && error.message || error).slice(0, 120));
      }
    }
    console.log(`[prepare-www] minified ${targets.length} files: ${(before / 1024).toFixed(0)} KB → ${(after / 1024).toFixed(0)} KB`);
  } catch (_) {
    console.warn("[prepare-www] esbuild not installed — shipping unminified assets");
  }

  // Optional admin backend defaults baked into desktop/APK builds.
  const adminUrl = String(process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || "").trim();
  const adminKey = String(process.env.SUPABASE_ANON_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "").trim();
  fs.writeFileSync(
    path.join(OUT, "assets", "admin-defaults.js"),
    `window.ROM_SHELF_ADMIN_DEFAULTS = ${JSON.stringify({ url: adminUrl, key: adminKey })};\n`
  );

  // The desktop shell ships its own copy so electron-packager includes it in the asar.
  const DESKTOP = path.join(__dirname, "desktop", "www");
  fs.rmSync(DESKTOP, { recursive: true, force: true });
  fs.cpSync(OUT, DESKTOP, { recursive: true });

  // The lightweight WebView2 EXE loads its files from its own dist/www folder.
  const WEBVIEW = path.join(__dirname, "webview2", "dist", "www");
  fs.rmSync(WEBVIEW, { recursive: true, force: true });
  fs.cpSync(OUT, WEBVIEW, { recursive: true });

  // Capacitor copies this folder into the Android app on `npx cap sync android`.
  const ANDROID = path.join(__dirname, "android-app", "www");
  fs.rmSync(ANDROID, { recursive: true, force: true });
  fs.cpSync(OUT, ANDROID, { recursive: true });

  function directorySize(target) {
    const stat = fs.statSync(target);
    if (!stat.isDirectory()) return stat.size;
    return fs.readdirSync(target, { withFileTypes: true })
      .reduce((sum, entry) => sum + directorySize(path.join(target, entry.name)), 0);
  }
  const total = directorySize(OUT);

  console.log("build/www ready (" + Math.round(total / 1024) + " KB)");
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
