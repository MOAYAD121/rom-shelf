/* Copies only the browser app into public/ for Vercel (and any static host).
   Run: node scripts/vercel-build.mjs */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const out = path.join(root, "public");

const files = [
  "index.html",
  "manifest.webmanifest",
  "sw.js",
  "icon.svg",
  "icon-192.png",
  "icon-512.png",
  "icon-maskable-512.png",
  "apple-touch-icon.png"
];

// 2.0: games come from live SteamGridDB search, so the huge LaunchBox
// snapshot, its split index/shards and the media supplement are never shipped.
const LEGACY_HEAVY = [
  "/assets/classics-data.js",
  "/assets/classics-media.js",
  "/assets/data/classics"
];

fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });
for (const file of files) {
  const source = path.join(root, file);
  if (fs.existsSync(source)) fs.copyFileSync(source, path.join(out, file));
}
fs.cpSync(path.join(root, "assets"), path.join(out, "assets"), {
  recursive: true,
  filter: (source) => {
    const normalized = source.replace(/\\/g, "/");
    return !LEGACY_HEAVY.some((suffix) => normalized.endsWith(suffix) || normalized.includes(suffix + "/"));
  }
});
if (fs.existsSync(path.join(root, "site"))) {
  fs.cpSync(path.join(root, "site"), path.join(out, "site"), { recursive: true });
}

// Minify JS/CSS in the published copy only (sources stay readable for tests
// and development). Large generated data files are skipped.
async function minifyPublishedAssets() {
  let esbuild;
  try {
    esbuild = await import("esbuild");
  } catch (_) {
    console.warn("[vercel-build] esbuild not installed — skipping minification");
    return;
  }
  const assetsDir = path.join(out, "assets");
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
    if (relative.includes("/assets/systems/") || relative.includes("/assets/data/") || relative.includes("/assets/fonts/")) return false;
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
      const result = await esbuild.transform(source, {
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
      console.warn("[vercel-build] minify skipped:", path.basename(file), String(error && error.message || error).slice(0, 120));
    }
  }
  console.log(`[vercel-build] minified ${targets.length} files: ${(before / 1024).toFixed(0)} KB → ${(after / 1024).toFixed(0)} KB`);
}
await minifyPublishedAssets();

// Optional deployment defaults for the admin backend. Set these in
// Vercel → Project → Environment Variables so the deployed app can send
// anonymous diagnostics and read the admin announcement. The anon key is a
// public browser key protected by Supabase RLS; never put a service key here.
const adminUrl = String(process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || "").trim();
const adminKey = String(process.env.SUPABASE_ANON_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "").trim();
fs.writeFileSync(
  path.join(out, "assets", "admin-defaults.js"),
  `window.ROM_SHELF_ADMIN_DEFAULTS = ${JSON.stringify({ url: adminUrl, key: adminKey })};\n`
);

function directorySize(target) {
  const stat = fs.statSync(target);
  if (!stat.isDirectory()) return stat.size;
  return fs.readdirSync(target, { withFileTypes: true })
    .reduce((sum, entry) => sum + directorySize(path.join(target, entry.name)), 0);
}
const bytes = directorySize(out);
console.log(`public/ ready (${(bytes / 1024 / 1024).toFixed(1)} MB)`);
