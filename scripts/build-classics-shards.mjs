/* Builds the split Classics catalog from the large classics-data.js snapshot.
 *
 * Input  (release asset, gitignored): assets/classics-data.js  (~55 MB, 190k games)
 * Output (release asset, gitignored): assets/data/classics/
 *   index.json            compact listing index (search/filter/sort fields only)
 *   details/<0..63>.json  per-game details (overview, downloads, media ids…)
 *                         keyed by game id, sharded by FNV-1a(id) % 64
 *
 * The browser loads the small index to browse/search and fetches a single
 * ~400 KB shard only when a game page is opened, instead of downloading and
 * parsing the entire 55 MB snapshot on every visit to Classics.
 *
 * Run manually:  node scripts/build-classics-shards.mjs [--force]
 * It is also called by scripts/vercel-build.mjs and build/prepare-www.js.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SRC = path.join(root, "assets", "classics-data.js");
const OUT_DIR = path.join(root, "assets", "data", "classics");
const INDEX_FILE = path.join(OUT_DIR, "index.json");
const SHARD_COUNT = 64;
const INDEX_FIELDS = [
  "id", "title", "platform", "year", "genres", "developer", "publisher",
  "alternates", "rating", "votes", "cover", "sources"
];

function hashString(value) {
  let hash = 2166136261;
  const text = String(value == null ? "" : value);
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function readSnapshot() {
  const text = fs.readFileSync(SRC, "utf8");
  const marker = "window.CLASSICS_DATA = JSON.parse(";
  const start = text.indexOf(marker) + marker.length;
  const end = text.lastIndexOf(");");
  return JSON.parse(JSON.parse(text.slice(start, end)));
}

function compact(value) {
  if (value === undefined || value === null || value === "") return null;
  if (Array.isArray(value) && !value.length) return null;
  return value;
}

export function buildClassicsShards(options = {}) {
  if (!fs.existsSync(SRC)) {
    console.log("[classics-shards] assets/classics-data.js not present — skipping");
    return null;
  }
  if (!options.force && fs.existsSync(INDEX_FILE)) {
    const srcTime = fs.statSync(SRC).mtimeMs;
    if (fs.statSync(INDEX_FILE).mtimeMs >= srcTime) {
      console.log("[classics-shards] up to date");
      return null;
    }
  }
  const snapshot = readSnapshot();
  const fields = snapshot.fields || [];
  const index = Object.fromEntries(fields.map((name, position) => [name, position]));
  const rows = Array.isArray(snapshot.games) ? snapshot.games : [];
  const games = [];
  const shards = Array.from({ length: SHARD_COUNT }, () => ({}));

  for (const row of rows) {
    if (!Array.isArray(row)) continue;
    const get = (name) => (index[name] === undefined ? undefined : row[index[name]]);
    const id = String(get("id") || "");
    if (!id) continue;

    // Unique download source names — everything the list view needs to filter
    // by source and show the "sources" line on cards.
    const downloads = get("downloads");
    let sources = null;
    if (Array.isArray(downloads) && downloads.length) {
      const names = [];
      for (const entry of downloads) {
        const name = entry && typeof entry.sourceName === "string" ? entry.sourceName.trim() : "";
        if (name && !names.includes(name)) names.push(name);
      }
      if (names.length) sources = names;
    }

    const title = get("title") || "";
    const platform = get("platform") || "";
    const year = Number(get("year")) || 0;
    games.push([
      id,
      title,
      platform,
      year,
      compact(get("genres")),
      compact(get("developer")),
      compact(get("publisher")),
      compact(get("alternates")),
      Number(get("rating")) || 0,
      Number(get("votes")) || 0,
      compact(get("cover")),
      sources
    ]);

    const detail = {};
    for (const name of ["gamesDbId", "overview", "boxFront", "boxFrontReconstructed", "clearLogo",
      "screenshotTitle", "screenshotGameplay", "fanartBackground", "videoUrl", "downloads",
      "releaseDate", "maxPlayers", "cooperative"]) {
      const value = compact(get(name));
      if (value !== null) detail[name] = value;
    }
    if (Object.keys(detail).length) {
      shards[hashString(id) % SHARD_COUNT][id] = detail;
    }
  }

  fs.rmSync(OUT_DIR, { recursive: true, force: true });
  fs.mkdirSync(path.join(OUT_DIR, "details"), { recursive: true });
  fs.writeFileSync(INDEX_FILE, JSON.stringify({
    v: 1,
    generatedAt: new Date().toISOString(),
    source: snapshot.source || "LaunchBox GamesDB",
    platforms: snapshot.platforms || {},
    fields: INDEX_FIELDS,
    shardCount: SHARD_COUNT,
    count: games.length,
    games
  }));
  for (let shard = 0; shard < SHARD_COUNT; shard += 1) {
    fs.writeFileSync(path.join(OUT_DIR, "details", shard + ".json"), JSON.stringify(shards[shard]));
  }
  const indexMB = (fs.statSync(INDEX_FILE).size / 1048576).toFixed(1);
  const shardBytes = fs.readdirSync(path.join(OUT_DIR, "details"))
    .reduce((sum, name) => sum + fs.statSync(path.join(OUT_DIR, "details", name)).size, 0);
  console.log(`[classics-shards] ${games.length} games → index ${indexMB} MB + ${SHARD_COUNT} shards (${(shardBytes / 1048576).toFixed(1)} MB)`);
  return { games: games.length, indexBytes: fs.statSync(INDEX_FILE).size, shardBytes };
}

const invokedDirectly = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (invokedDirectly) {
  buildClassicsShards({ force: process.argv.includes("--force") });
}
