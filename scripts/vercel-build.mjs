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

fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });
for (const file of files) {
  const source = path.join(root, file);
  if (fs.existsSync(source)) fs.copyFileSync(source, path.join(out, file));
}
fs.cpSync(path.join(root, "assets"), path.join(out, "assets"), { recursive: true });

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

let bytes = 0;
for (const entry of fs.readdirSync(out, { withFileTypes: true })) {
  if (entry.isDirectory()) {
    for (const nested of fs.readdirSync(path.join(out, entry.name))) {
      bytes += fs.statSync(path.join(out, entry.name, nested)).size;
    }
  } else {
    bytes += fs.statSync(path.join(out, entry.name)).size;
  }
}
console.log(`public/ ready (${(bytes / 1024 / 1024).toFixed(1)} MB)`);
