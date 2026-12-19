/* Builds a compact classics catalog for the Rust edition from the web data.
   Run: node tools/build-rust-classics.mjs */
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const source = fs.readFileSync(path.join(root, "assets", "classics-data.js"), "utf8");
const context = { window: {} };
vm.runInNewContext(source, context, { filename: "classics-data.js" });
const data = context.window.CLASSICS_DATA;
const fields = data.fields;
const index = (name) => fields.indexOf(name);
const ID = index("id");
const TITLE = index("title");
const PLATFORM = index("platform");
const YEAR = index("year");
const OVERVIEW = index("overview");
const DEVELOPER = index("developer");
const PUBLISHER = index("publisher");
const COVER = index("cover");
const BOX_FRONT = index("boxFront");
const BOX_RECON = index("boxFrontReconstructed");
const CLEAR_LOGO = index("clearLogo");
const SHOT_TITLE = index("screenshotTitle");
const SHOT_GAME = index("screenshotGameplay");
const FANART = index("fanartBackground");
const ALTERNATES = index("alternates");
const RATING = index("rating");
const VOTES = index("votes");
const RELEASE = index("releaseDate");
const DOWNLOADS = index("downloads");

const first = (value) => (Array.isArray(value) && value.length ? value[0] : null);
const list = (value, limit) => (Array.isArray(value) ? value.filter((entry) => typeof entry === "string").slice(0, limit) : []);
const text = (value) => (typeof value === "string" ? value : null);
const alternates = (value) => {
  if (!Array.isArray(value)) return [];
  return value
    .map((entry) => (typeof entry === "string" ? entry : entry && (entry.name || entry.title) ? (entry.name || entry.title) : null))
    .filter(Boolean)
    .slice(0, 6);
};
const downloads = (value) => {
  if (!Array.isArray(value)) return [];
  return value
    .map((entry) => {
      if (!entry || typeof entry !== "object") return null;
      const uris = (Array.isArray(entry.uris) ? entry.uris : []).filter((uri) => typeof uri === "string" && uri);
      if (!uris.length) return null;
      return {
        t: String(entry.title || "").slice(0, 160),
        u: uris.slice(0, 3),
        s: String(entry.fileSize || entry.sizeStr || "").slice(0, 40),
        n: String(entry.sourceName || entry.source_name || "").slice(0, 60)
      };
    })
    .filter(Boolean)
    .slice(0, 8);
};

const games = [];
for (const game of data.games) {
  const title = text(game[TITLE]);
  if (!title) continue;
  const cover = text(game[COVER]) || first(game[BOX_FRONT]) || first(game[BOX_RECON]);
  const row = [
    String(game[ID] || ""),
    title,
    text(game[PLATFORM]) || "",
    Number(game[YEAR]) || 0,
    (text(game[OVERVIEW]) || "").slice(0, 1400),
    (text(game[DEVELOPER]) || "").slice(0, 120),
    (text(game[PUBLISHER]) || "").slice(0, 120),
    cover ? String(cover) : "",
    first(game[CLEAR_LOGO]) ? String(first(game[CLEAR_LOGO])) : "",
    list(game[SHOT_TITLE], 2).concat(list(game[SHOT_GAME], 2)),
    list(game[FANART], 2),
    Number(game[RATING]) || 0,
    Number(game[VOTES]) || 0,
    text(game[RELEASE]) || "",
    alternates(game[ALTERNATES]),
    downloads(game[DOWNLOADS])
  ];
  games.push(row);
}

const output = {
  generatedAt: data.generatedAt || new Date().toISOString(),
  platforms: data.platforms || {},
  games
};
const target = path.join(root, "rust", "data", "classics.json");
fs.mkdirSync(path.dirname(target), { recursive: true });
const json = JSON.stringify(output);
fs.writeFileSync(target, json);
console.log("games", games.length, "bytes", json.length, "MB", (json.length / 1048576).toFixed(2));
