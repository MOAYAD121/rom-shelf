/* Copies the static app into build/www for the desktop and Android shells. */
"use strict";

const fs = require("fs");
const path = require("path");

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

fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });

for (const file of FILES) {
  fs.copyFileSync(path.join(ROOT, file), path.join(OUT, file));
}
fs.cpSync(path.join(ROOT, "assets"), path.join(OUT, "assets"), { recursive: true });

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

const total = FILES.concat(["assets"]).reduce((sum, entry) => {
  const target = path.join(OUT, entry);
  const stat = fs.statSync(target);
  if (stat.isDirectory()) {
    return sum + fs.readdirSync(target).reduce((inner, name) => inner + fs.statSync(path.join(target, name)).size, 0);
  }
  return sum + stat.size;
}, 0);

console.log("build/www ready (" + Math.round(total / 1024) + " KB)");
