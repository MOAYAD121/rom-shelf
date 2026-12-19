/* Builds the Rust media catalog from the web's LaunchBox media bundle.
   Run: node tools/build-rust-media.mjs */
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const load = (file, key) => {
  const context = { window: {} };
  vm.runInNewContext(fs.readFileSync(path.join(root, "assets", file), "utf8"), context, { filename: file });
  return context.window[key];
};

const games = load("classics-data.js", "CLASSICS_DATA");
const media = load("classics-media.js", "CLASSICS_MEDIA");
const fields = games.fields;
const ID = fields.indexOf("id");
const GAMESDB = fields.indexOf("gamesDbId");
const TITLE = fields.indexOf("title");
const PLATFORM = fields.indexOf("platform");

const pick = (entry, category, limit) => {
  const list = entry && Array.isArray(entry[category]) ? entry[category] : [];
  return list.filter((value) => typeof value === "string" && value).slice(0, limit);
};

const output = {};
let matched = 0;
for (const game of games.games) {
  const gameId = String(game[ID] || "");
  const gamesDbId = String(game[GAMESDB] || "");
  if (!gameId || !gamesDbId) continue;
  const entry = media[gamesDbId];
  if (!entry) continue;
  const compact = {
    gameplay: pick(entry, "gameplay", 6),
    fanart: pick(entry, "fanart", 3),
    banner: pick(entry, "banner", 2),
    clearLogo: pick(entry, "clearLogo", 1),
    boxFront: pick(entry, "boxFront", 1)
  };
  if (!compact.gameplay.length && !compact.fanart.length && !compact.banner.length) continue;
  output[gameId] = compact;
  matched += 1;
}

const target = path.join(root, "rust", "data", "classics-media.json");
fs.mkdirSync(path.dirname(target), { recursive: true });
const json = JSON.stringify(output);
fs.writeFileSync(target, json);
console.log("media entries", matched, "bytes", json.length, "MB", (json.length / 1048576).toFixed(2));
