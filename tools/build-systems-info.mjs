/* Builds the system catalogue used by the new home page.
   Sources (in the user's requested priority order):
   1) art-book-next-es-de metadata / logos / artwork
   2) colorful-simplified-es-de system images
   3) Emulation General Wiki for missing info and for "read more" links.

   Run: node tools/build-systems-info.mjs */
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const ART_REPO = "anthonycaccese/art-book-next-es-de";
const ART_BRANCH = "main";
const COLOR_REPO = "anthonycaccese/colorful-simplified-es-de";
const COLOR_BRANCH = "main";
const RAW = "https://raw.githubusercontent.com";
const WIKI = "https://emulation.gametechwiki.com";

const ALIASES = {
  pce: "pcengine",
  pcecd: "pcenginecd",
  ngp: "neogeopocket",
  vita: "psvita",
  jaguar: "atarijaguar",
  coleco: "colecovision",
  cdi: "cdimono1"
};

// LaunchBox platform keys that differ from ES-DE system ids. Used only to
// attribute catalogue games to the matching system page.
const CATALOG_PLATFORM_ALIASES = {
  tandytrs80: "trs-80",
  bbcmicrocomputersystem: "bbcmicro",
  nintendogamewatch: "gameandwatch",
  texasinstrumentsti994a: "ti99",
  sinclairzx81: "zx81",
  sega: "megadrive",
  trs80colorcomputer: "coco",
  sonypspminis: "psp",
  applemacos: "macintosh",
  oricatmos: "oric",
  sharpx1: "x1",
  commodorecdtv: "cdtv",
  pcenginesupergrafx: "supergrafx",
  fujitsufm7: "fm7",
  watarasupervision: "supervision",
  commodoreamigacd32: "amigacd32",
  msx2plus: "msx2",
  nintendopokemonmini: "pokemini",
  snkneogeocd: "neogeocd",
  snkneogeomvs: "neogeo",
  dragon3264: "dragon32",
  emersonarcadia2001: "arcadia",
  segadreamcastvmu: "dreamcast",
  philipsvideopac: "videopac",
  nokiangage: "ngage",
  necpcfx: "pcfx",
  atarixegs: "atarixe",
  vtechvsmile: "vsmile",
  nintendosatellaview: "satellaview",
  vtechcreativision: "crvision",
  casiopv1000: "pv1000",
  magnavoxodyssey: "odyssey2",
  sammyatomiswave: "atomiswave",
  segastv: "stv",
  epochsupercassettevision: "scv",
  amstradgx4000: "gx4000",
  tigergamecom: "gamecom",
  bandaisupervision8000: "supervision",
  hartunggamemaster: "gmaster",
  funtechsuperacan: "supracan",
  nintendo64dd: "n64dd",
  segatriforce: "triforce",
  segamodel2: "model2",
  segamodel3: "model3"
};

// Variants that do not ship their own image reuse the parent system's art.
const MEDIA_FALLBACK = {
  snesnah: "snes",
  snesh: "snes",
  gbah: "gba",
  gbch: "gbc",
  gbh: "gb",
  genh: "genesis",
  nesh: "nes"
};

// Hash → { ar, fr, es } cache for machine-translated descriptions.
const TRANSLATION_CACHE = path.join(root, "tools", "systems-translations.json");
let translations = {};
if (fs.existsSync(TRANSLATION_CACHE)) {
  try { translations = JSON.parse(fs.readFileSync(TRANSLATION_CACHE, "utf8")); } catch (_) { translations = {}; }
}

const extraContext = { window: {} };
vm.runInNewContext(fs.readFileSync(path.join(root, "assets", "data", "systems-extra.js"), "utf8"), extraContext);
const context = { window: { SYSTEMS_EXTRA: extraContext.window.SYSTEMS_EXTRA } };
vm.runInNewContext(fs.readFileSync(path.join(root, "assets", "systems.js"), "utf8"), context);
const systems = context.window.Systems.list;

async function fetchWithRetry(url, attempts = 4) {
  let lastError = null;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      const response = await fetch(url, { headers: { "user-agent": "rom-shelf-build" } });
      if (response.ok) return response;
      lastError = new Error(`HTTP ${response.status}`);
      if (response.status === 404) return null;
    } catch (error) {
      lastError = error;
    }
    await new Promise((resolve) => setTimeout(resolve, 500 * (attempt + 1)));
  }
  throw lastError || new Error("fetch failed");
}

async function translateText(text, target) {
  if (!text || !text.trim()) return "";
  const url = "https://translate.googleapis.com/translate_a/single?client=gtx&sl=en&tl=" + target +
    "&dt=t&q=" + encodeURIComponent(text);
  const response = await fetchWithRetry(url, 3);
  if (!response) return text;
  const data = await response.json();
  const translated = (Array.isArray(data) && Array.isArray(data[0]) ? data[0] : [])
    .map((part) => part && part[0] || "").join("").trim();
  return translated || text;
}

async function translationsFor(text) {
  const hash = crypto.createHash("sha1").update(text).digest("hex");
  let entry = translations[hash];
  if (!entry) entry = {};
  let changed = false;
  for (const language of ["ar", "fr", "es"]) {
    if (!entry[language]) {
      try {
        entry[language] = await translateText(text, language);
      } catch (_) {
        entry[language] = "";
      }
      changed = true;
    }
  }
  translations[hash] = entry;
  return changed ? entry : entry;
}

async function mapLimit(items, limit, worker) {
  const results = new Array(items.length);
  let index = 0;
  async function run() {
    while (true) {
      const current = index;
      index += 1;
      if (current >= items.length) return;
      results[current] = await worker(items[current], current);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, run));
  return results;
}

async function tree(repo, branch) {
  const response = await fetch(`https://api.github.com/repos/${repo}/git/trees/${branch}?recursive=1`, {
    headers: { "user-agent": "rom-shelf-build" }
  });
  if (!response.ok) throw new Error(`GitHub tree ${repo}: HTTP ${response.status}`);
  return (await response.json()).tree || [];
}

const artTree = await tree(ART_REPO, ART_BRANCH);
const colorTree = await tree(COLOR_REPO, COLOR_BRANCH);
const files = (entries, prefix) =>
  new Set(entries.filter((entry) => entry.path.startsWith(prefix) && entry.type === "blob")
    .map((entry) => entry.path.split("/").pop().replace(/\.[^.]+$/, "")));

const logos = files(artTree, "_inc/systems/logos/");
const artworks = files(artTree, "_inc/systems/artwork/");
const metadata = files(artTree, "_inc/systems/_metadata-global/");
const images = files(colorTree, "_inc/systems/images/");

const pick = (set, candidates) => candidates.find((candidate) => set.has(candidate)) || "";
const normalize = (value) => String(value || "").toLowerCase().replace(/[^a-z0-9]+/g, "");

function decode(value) {
  return String(value || "")
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&nbsp;/g, " ")
    .replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
}

function xmlField(xml, tag) {
  const match = xml.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`, "i"));
  return match ? decode(match[1]) : "";
}

async function download(url, target) {
  const response = await fetch(url, { headers: { "user-agent": "rom-shelf-build" } });
  if (!response.ok) return false;
  const buffer = Buffer.from(await response.arrayBuffer());
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, buffer);
  return true;
}

const OUT = path.join(root, "assets", "systems");
fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });

const info = {};
const gaps = [];
let downloaded = 0;
let bytes = 0;

for (const system of systems) {
  const candidates = [ALIASES[system.id], system.id, ...(system.folders || [])]
    .filter(Boolean)
    .map((candidate) => String(candidate).replace(/\s+/g, "").toLowerCase());
  const key = pick(metadata, candidates) || pick(logos, candidates) || pick(artworks, candidates);
  if (!key) {
    gaps.push(`${system.id}: no theme assets`);
    continue;
  }
  const fallbackKey = MEDIA_FALLBACK[system.id] || "";
  const logoKey = pick(logos, [key, ...candidates]) || pick(logos, [fallbackKey]);
  const artKey = pick(artworks, [key, ...candidates]) || pick(artworks, [fallbackKey]);
  const imageKey = pick(images, [key, ...candidates]) || pick(images, [fallbackKey]);

  let xml = "";
  if (metadata.has(key)) {
    const response = await fetch(`${RAW}/${ART_REPO}/${ART_BRANCH}/_inc/systems/_metadata-global/${key}.xml`);
    if (response.ok) xml = await response.text();
  }

  let logo = "";
  if (logoKey) {
    logo = `assets/systems/logos/${system.id}.svg`;
    if (await download(`${RAW}/${ART_REPO}/${ART_BRANCH}/_inc/systems/logos/${logoKey}.svg`, path.join(OUT, "logos", `${system.id}.svg`))) {
      downloaded += 1;
    } else logo = "";
  }
  let background = "";
  if (artKey) {
    background = `assets/systems/backgrounds/${system.id}.png`;
    if (await download(`${RAW}/${ART_REPO}/${ART_BRANCH}/_inc/systems/artwork/${artKey}.png`, path.join(OUT, "backgrounds", `${system.id}.png`))) {
      downloaded += 1;
    } else background = "";
  }
  let image = "";
  if (imageKey) {
    image = `assets/systems/images/${system.id}.webp`;
    if (await download(`${RAW}/${COLOR_REPO}/${COLOR_BRANCH}/_inc/systems/images/${imageKey}.webp`, path.join(OUT, "images", `${system.id}.webp`))) {
      downloaded += 1;
    } else image = "";
  }

  let description = xmlField(xml, "systemDescription");
  let manufacturer = xmlField(xml, "systemManufacturer");
  let year = xmlField(xml, "systemReleaseYear");
  let date = xmlField(xml, "systemReleaseDateFormated") || xmlField(xml, "systemReleaseDate");
  let hardware = xmlField(xml, "systemHardwareType");
  let name = xmlField(xml, "systemName");

  if (!description) {
    gaps.push(`${system.id}: no description in theme metadata`);
  }

  const color = xmlField(xml, "systemColor") || system.color || "";
  info[system.id] = {
    id: system.id,
    name: name || system.name,
    ar: system.ar,
    short: system.short,
    color: color && !String(color).startsWith("#") ? `#${color}` : color,
    family: system.family,
    manufacturer,
    year,
    date,
    hardware,
    description,
    logo,
    background,
    image,
    wiki: `${WIKI}/index.php?search=${encodeURIComponent(name || system.name)}`,
    source: "art-book-next-es-de"
  };
}

// Fallback metadata for systems the theme does not ship (currently CD-i):
// scrape the Emulation General Wiki page directly.
for (const [id, entry] of Object.entries(info)) {
  if (entry.description && entry.manufacturer) continue;
  const page = id === "cdi" ? "Philips_CD-i" : entry.name.replace(/\s+/g, "_");
  try {
    const response = await fetch(`${WIKI}/index.php/${page}`, { headers: { "user-agent": "rom-shelf-build" } });
    if (!response.ok) continue;
    const html = await response.text();
    const paragraph = html.match(/<div id="mw-content-text"[\s\S]*?<p>([\s\S]*?)<\/p>/i);
    if (paragraph && !entry.description) entry.description = decode(paragraph[1]).slice(0, 1200);
    const infobox = html.match(/<table class="infobox[\s\S]*?<\/table>/i);
    if (infobox) {
      if (!entry.manufacturer) {
        const maker = infobox[0].match(/Manufacturer[\s\S]*?<td[^>]*>([\s\S]*?)<\/td>/i);
        if (maker) entry.manufacturer = decode(maker[1]);
      }
      if (!entry.year) {
        const released = infobox[0].match(/Release date[\s\S]*?<td[^>]*>([\s\S]*?)<\/td>/i);
        if (released) entry.year = (decode(released[1]).match(/\b(19|20)\d{2}\b/) || [""])[0];
      }
    }
    entry.source = entry.description ? "art-book-next-es-de + gametechwiki" : entry.source;
  } catch (_) { /* keep whatever we have */ }
}

for (const entry of Object.values(info)) {
  for (const key of ["logo", "background", "image"]) {
    if (!entry[key]) gaps.push(`${entry.id}: missing ${key}`);
  }
}

// Machine-translate every description into the app's languages (Arabic,
// French, Spanish) and cache by content hash so rebuilds are instant and the
// translations are reviewable in tools/systems-translations.json.
const descriptionTexts = [...new Set(Object.values(info)
  .map((entry) => (entry.description || "").trim())
  .filter(Boolean))];
console.log("translating", descriptionTexts.length, "descriptions…");
await mapLimit(descriptionTexts, 6, async (text) => {
  try {
    await translationsFor(text);
  } catch (error) {
    gaps.push(`translation failed: ${error.message}`);
  }
});
for (const entry of Object.values(info)) {
  const text = (entry.description || "").trim();
  const hash = text ? crypto.createHash("sha1").update(text).digest("hex") : "";
  const cached = hash ? (translations[hash] || {}) : {};
  entry.descriptions = {
    en: text,
    ar: cached.ar || text,
    fr: cached.fr || text,
    es: cached.es || text
  };
}
const sortedTranslations = Object.fromEntries(
  Object.entries(translations).sort(([a], [b]) => a.localeCompare(b))
);
fs.writeFileSync(TRANSLATION_CACHE, JSON.stringify(sortedTranslations, null, 2) + "\n");

// Catalogue counts come from the bundled LaunchBox snapshot: map each
// platform key to a system id so the system page can offer "all games".
try {
  const classicsContext = { window: {} };
  vm.runInNewContext(fs.readFileSync(path.join(root, "assets", "classics-data.js"), "utf8"), classicsContext);
  const snapshot = classicsContext.window.CLASSICS_DATA;
  const fields = (snapshot && snapshot.fields) || [];
  const platformIndex = fields.indexOf("platform");
  const counts = new Map();
  const platformsBySystem = new Map();
  if (platformIndex >= 0) {
    for (const row of snapshot.games || []) {
      const platform = String(row[platformIndex] || "");
      const rawId = context.window.Systems.detectFolder(platform) || "";
      // Prefer the explicit alias when LaunchBox uses a different platform key.
      const aliasId = CATALOG_PLATFORM_ALIASES[normalize(String(platform))] || "";
      const id = aliasId && info[aliasId] ? aliasId : rawId;
      if (!id || !info[id]) continue;
      counts.set(id, (counts.get(id) || 0) + 1);
      if (!platformsBySystem.has(id)) platformsBySystem.set(id, new Set());
      platformsBySystem.get(id).add(platform);
    }
  }
  for (const [id, entry] of Object.entries(info)) {
    entry.catalog = counts.get(id) || 0;
    entry.classicPlatforms = [...(platformsBySystem.get(id) || [])];
  }
} catch (error) {
  gaps.push(`catalogue counts unavailable: ${error.message}`);
}

fs.writeFileSync(
  path.join(root, "assets", "data", "systems-info.js"),
  "/* Generated by tools/build-systems-info.mjs — art-book-next-es-de, colorful-simplified-es-de, Emulation General Wiki. */\n" +
    "window.SYSTEMS_INFO = " + JSON.stringify(info) + ";\n"
);

for (const dir of ["logos", "backgrounds", "images"]) {
  const target = path.join(OUT, dir);
  if (!fs.existsSync(target)) continue;
  for (const file of fs.readdirSync(target)) bytes += fs.statSync(path.join(target, file)).size;
}

console.log("systems", Object.keys(info).length, "files", downloaded, "MB", (bytes / 1048576).toFixed(2));
console.log("gaps", gaps.length);
for (const gap of gaps) console.log(" -", gap);
