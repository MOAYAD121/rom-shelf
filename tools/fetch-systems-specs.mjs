/* Collects hardware specifications from Emulation General Wiki (via Wayback
   Machine snapshots, because the wiki rejects automated requests) and platform
   records from the LaunchBox GamesDB API.

   Output: tools/systems-specs.json
     wiki:       developer / manufacturer / type / generation / release date /
                 discontinued / predecessor / successor / emulated / price /
                 emulators { computer, linux, mobile }
     launchbox:  platform id, name, release date, image, notes

   Run: node tools/fetch-systems-specs.mjs
   Page HTML is cached under %TEMP%/rom-shelf-gtw-cache while running. */
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const CACHE_DIR = path.join(process.env.TEMP || process.env.TMP || path.join(root, ".tmp"), "rom-shelf-gtw-cache");
fs.mkdirSync(CACHE_DIR, { recursive: true });

const CDX_FILE = process.env.GTW_CDX_FILE || "";
const OUT_FILE = path.join(root, "tools", "systems-specs.json");

// System id → Emulation General Wiki page titles, in priority order.
const PAGE_ALIASES = {
  nes: ["Nintendo_Entertainment_System"],
  snes: ["Super_Nintendo_Entertainment_System"],
  n64: ["Nintendo_64"],
  gc: ["Nintendo_GameCube"],
  gb: ["Game_Boy"],
  gbc: ["Game_Boy_(Color)", "Game_Boy_Color"],
  nds: ["Nintendo_DS"],
  "3ds": ["Nintendo_3DS"],
  psx: ["PlayStation"],
  ps2: ["PlayStation_2"],
  ps3: ["PlayStation_3"],
  ps4: ["PlayStation_4"],
  psp: ["PlayStation_Portable", "PSP"],
  vita: ["PlayStation_Vita", "PS_Vita", "PSVita"],
  switch: ["Nintendo_Switch", "Switch"],
  wii: ["Wii", "Nintendo_Wii"],
  wiiu: ["Wii_U", "Nintendo_Wii_U"],
  megadrive: ["Sega_Mega_Drive", "Mega_Drive", "Sega_Genesis", "Genesis"],
  genesis: ["Sega_Mega_Drive", "Sega_Genesis", "Genesis"],
  saturn: ["Sega_Saturn", "Saturn"],
  dreamcast: ["Dreamcast", "Sega_Dreamcast"],
  mastersystem: ["Master_System", "Sega_Master_System"],
  gamegear: ["Game_Gear", "Sega_Game_Gear"],
  segacd: ["Sega_CD", "Mega-CD"],
  sega32x: ["Sega_32X", "32X"],
  pce: ["PC_Engine", "PC_Engine_(TurboGrafx-16)", "TurboGrafx-16"],
  pcecd: ["PC_Engine_CD", "TurboGrafx-CD"],
  ngp: ["Neo_Geo_Pocket"],
  ngpc: ["Neo_Geo_Pocket_Color", "Neo_Geo_Pocket/Neo_Geo_Pocket_Color"],
  atari2600: ["Atari_2600"],
  atari5200: ["Atari_5200"],
  atari7800: ["Atari_7800"],
  atarixe: ["Atari_XEGS"],
  lynx: ["Atari_Lynx"],
  atarilynx: ["Atari_Lynx"],
  jaguar: ["Atari_Jaguar"],
  atarijaguar: ["Atari_Jaguar"],
  cdi: ["CD-i", "Philips_CD-i"],
  amiga: ["Amiga", "Commodore_Amiga"],
  c64: ["Commodore_64", "C64"],
  dos: ["DOS", "MS-DOS"],
  msx: ["MSX"],
  zxspectrum: ["ZX_Spectrum"],
  intellivision: ["Intellivision"],
  coleco: ["ColecoVision"],
  "3do": ["3DO", "3DO_Interactive_Multiplayer"],
  arcade: ["Arcade", "MAME"],
  scummvm: ["ScummVM"],
  xbox: ["Xbox"],
  xbox360: ["Xbox_360"],
  xboxone: ["Xbox_One"],
  fm7: ["Fujitsu_FM-7_emulators"],
  x1: ["Sharp_X1"],
  odyssey2: ["Magnavox_Odyssey_emulators", "Magnavox_Odyssey²_Emulators"],
  pv1000: ["Casio_PV-1000_emulators"],
  naomi: ["Sega_Naomi", "NAOMI"],
  naomi2: ["Sega_Naomi", "NAOMI"],
  naomigd: ["Sega_Naomi", "NAOMI"],
  mameadvmame: ["MAME"],
  cps2: ["CP_System_II"],
  atarijaguarcd: ["Atari_Jaguar"]
};

// Variants that share a parent's wiki page. Only generic fields are copied from
// these pages so variant-specific release dates stay from the theme metadata.
const FALLBACK_ALIASES = {
  amiga1200: "Amiga",
  amiga600: "Amiga",
  cdtv: "Amiga",
  msx1: "MSX",
  msxturbor: "MSX",
  n64dd: "Nintendo_64",
  gx4000: "Amstrad_CPC",
  mark3: "Master_System",
  cps1: "CP_System_II",
  cps3: "CP_System_II",
  supergrafx: "PC_Engine",
  atarijaguarcd: "Atari_Jaguar"
};

const context = { window: {} };
vm.runInNewContext(fs.readFileSync(path.join(root, "assets", "data", "systems-extra.js"), "utf8"), context);
const extra = context.window.SYSTEMS_EXTRA;
const systemsContext = { window: { SYSTEMS_EXTRA: extra } };
vm.runInNewContext(fs.readFileSync(path.join(root, "assets", "systems.js"), "utf8"), systemsContext);
const systems = systemsContext.window.Systems.list;
const infoContext = { window: {} };
vm.runInNewContext(fs.readFileSync(path.join(root, "assets", "data", "systems-info.js"), "utf8"), infoContext);
const systemsInfo = infoContext.window.SYSTEMS_INFO;

const named = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", ndash: "–", mdash: "—",
  hellip: "…", rsquo: "’", lsquo: "‘", rdquo: "”", ldquo: "“", middot: "·", times: "×",
  copy: "©", reg: "®", trade: "™", deg: "°", shy: ""
};

function decodeEntities(value) {
  return String(value || "")
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, number) => String.fromCodePoint(Number(number)))
    .replace(/&([a-z]+);/gi, (match, name) => (Object.prototype.hasOwnProperty.call(named, name.toLowerCase()) ? named[name.toLowerCase()] : match));
}

function stripHtml(value) {
  return decodeEntities(
    String(value || "")
      .replace(/<script[\s\S]*?<\/script>/gi, " ")
      .replace(/<style[\s\S]*?<\/style>/gi, " ")
      .replace(/<sup[\s\S]*?<\/sup>/gi, " ")
      .replace(/<br\s*\/?>/gi, " / ")
      .replace(/<[^>]+>/g, " ")
  ).replace(/\[[^\]]*\]/g, " ").replace(/\s+/g, " ").trim();
}

function infoboxFields(html) {
  const table = (
    html.match(/<table[^>]*style="[^"]*float:right[^"]*"[^>]*>[\s\S]*?<\/table>/i) ||
    html.match(/<table[^>]*class="[^"]*infobox[^"]*"[^>]*>[\s\S]*?<\/table>/i) ||
    [""]
  )[0];
  const fields = {};
  for (const row of table.match(/<tr[\s\S]*?<\/tr>/gi) || []) {
    const th = row.match(/<th[^>]*>([\s\S]*?)<\/th>/i);
    const td = row.match(/<td[^>]*>([\s\S]*?)<\/td>/i);
    if (!th || !td || /colspan/i.test(th[0])) continue;
    const key = stripHtml(th[1]).replace(/:\s*$/, "");
    const value = stripHtml(td[1]);
    if (key && !(key in fields)) fields[key] = value;
  }
  return fields;
}

function priceFrom(html) {
  const fields = infoboxFields(html);
  for (const [key, value] of Object.entries(fields)) {
    if (/price/i.test(key) && value) return value;
  }
  const start = html.indexOf("mw-parser-output");
  const body = start >= 0 ? html.slice(start) : html;
  const paragraphs = [...body.matchAll(/<p[^>]*>([\s\S]*?)<\/p>/gi)]
    .slice(0, 4)
    .map((match) => stripHtml(match[1]));
  const text = paragraphs.join(" ");
  // Prefer a currency amount that is tied to a release sentence.
  const sentence = text.split(/(?<=[.!?])\s+/).find((part) => /price|retail|released?.*(?:for|at)|launch/i.test(part)) || text;
  const match = sentence.match(/(?:US\$|USD\s*|\$|€|£|¥)\s?\d[\d,]*(?:\.\d+)?/);
  return match ? match[0].replace(/\s+/g, " ").trim() : "";
}

function emulatorsFrom(html) {
  const idx = html.indexOf('id="Emulators"');
  if (idx < 0) return { computer: [], linux: [], mobile: [] };
  const rest = html.slice(idx + 12);
  const end = rest.indexOf("<h2");
  const chunk = end >= 0 ? rest.slice(0, end) : rest;
  const tableMatch = chunk.match(/<table[^>]*class="[^"]*wikitable[^"]*"[^>]*>[\s\S]*?<\/table>/i);
  const groups = { computer: [], linux: [], mobile: [] };
  if (!tableMatch) return groups;
  const rows = tableMatch[0].match(/<tr[\s\S]*?<\/tr>/gi) || [];
  let headers = [];
  const entries = [];
  for (const row of rows) {
    const ths = [...row.matchAll(/<th[^>]*>([\s\S]*?)<\/th>/gi)].map((match) => stripHtml(match[1]));
    const tds = [...row.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)];
    if (ths.length >= 3 && !tds.length) {
      headers = ths;
      continue;
    }
    if (tds.length < 2) continue;
    const name = stripHtml(tds[0][1]);
    if (!name || /^=?$/.test(name)) continue;
    const platformCell = tds[1][1];
    const icons = [...platformCell.matchAll(/<img[^>]+(?:alt|title)="([^"]+)"/gi)].map((match) => match[1]);
    const platformText = `${icons.join(" ")} ${stripHtml(platformCell)}`.toLowerCase();
    const recIndex = headers.findIndex((header) => /recommended/i.test(header));
    const recCell = recIndex >= 0 && tds[recIndex] ? tds[recIndex][1] : "";
    const recommended = /table-yes2|✓|data-sort-value="Yes"/i.test(recCell);
    entries.push({ name, platformText, recommended });
  }
  // Deduplicate by name and prefer recommended entries first while keeping the
  // wiki's original ordering for equal rows.
  const seen = new Set();
  const ordered = entries.slice().sort((a, b) => Number(b.recommended) - Number(a.recommended));
  for (const entry of ordered) {
    if (seen.has(entry.name)) continue;
    const isComputer = /windows|win32|macos|mac os|os x/.test(entry.platformText);
    const isLinux = /linux/.test(entry.platformText);
    const isMobile = /android|ios|iphone|ipad/.test(entry.platformText);
    if (!isComputer && !isLinux && !isMobile) continue;
    seen.add(entry.name);
    if (isComputer && groups.computer.length < 6) groups.computer.push(entry.name);
    if (isLinux && groups.linux.length < 6) groups.linux.push(entry.name);
    if (isMobile && groups.mobile.length < 6) groups.mobile.push(entry.name);
    if (Object.values(groups).every((list) => list.length >= 6)) break;
  }
  return groups;
}

function normalize(value) {
  return String(value || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "");
}

function normalizeTitleKey(value) {
  return normalize(String(value || "").replace(/_/g, " "));
}

async function fetchText(url, attempts = 5) {
  let lastError;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      const response = await fetch(url, { headers: { "user-agent": "Mozilla/5.0 (compatible; rom-shelf-build)" } });
      if (response.ok) return await response.text();
      if (response.status === 404) return "";
      lastError = new Error(`HTTP ${response.status}`);
      if (response.status === 429) await new Promise((resolve) => setTimeout(resolve, 8000 * (attempt + 1)));
    } catch (error) {
      lastError = error;
    }
    await new Promise((resolve) => setTimeout(resolve, 2000 * (attempt + 1)));
  }
  throw lastError || new Error("fetch failed");
}

// ---------------------------------------------------------------------------
// Title index (CDX). Reuse a local copy when provided, otherwise fetch it.
// ---------------------------------------------------------------------------
let cdxText = "";
if (CDX_FILE && fs.existsSync(CDX_FILE)) {
  cdxText = fs.readFileSync(CDX_FILE, "utf8");
} else {
  console.log("Fetching CDX page index…");
  cdxText = await fetchText("https://web.archive.org/cdx/search/cdx?url=emulation.gametechwiki.com/index.php/*&output=json&fl=original&collapse=urlkey&filter=statuscode:200&limit=100000");
}
const cdxRows = JSON.parse(cdxText).slice(1);
const titles = new Map();
for (const row of cdxRows) {
  try {
    const url = new URL(row[0]);
    if (!url.pathname.startsWith("/index.php/")) continue;
    let title = decodeURIComponent(url.pathname.slice("/index.php/".length));
    if (!title || title.includes("?") || title.includes("&")) continue;
    if (/^(File|Category|Special|Template|Help|Talk|User|MediaWiki):/i.test(title)) continue;
    title = title.replace(/\+/g, " ").trim();
    const key = normalizeTitleKey(title);
    if (!key) continue;
    const cost = /_emulators$/i.test(title) || /\/.*_emulators$/i.test(title) ? 2 : 1;
    if (!titles.has(key) || cost < titles.get(key).cost) titles.set(key, { title, cost });
  } catch (_) { /* ignore malformed archive rows */ }
}
console.log("Wiki page titles:", titles.size);

// LaunchBox platform catalogue
let launchboxPlatforms = [];
try {
  const response = await fetch("https://gamesdb-api.launchbox-app.com/api/platforms", { headers: { "user-agent": "rom-shelf-build" } });
  if (response.ok) launchboxPlatforms = (await response.json()).data || [];
} catch (error) {
  console.log("LaunchBox platforms unavailable:", error.message);
}
const launchboxByKey = new Map(launchboxPlatforms.map((platform) => [normalize(platform.name), platform]));

function launchboxAliasName(id, system, info) {
  const explicit = {
    nes: "Nintendo Entertainment System",
    snes: "Super Nintendo Entertainment System",
    gc: "Nintendo GameCube",
    gb: "Game Boy",
    gbc: "Game Boy Color",
    gba: "Game Boy Advance",
    nds: "Nintendo DS",
    "3ds": "Nintendo 3DS",
    psx: "Sony Playstation",
    megadrive: "Sega Genesis",
    mastersystem: "Sega Master System",
    gamegear: "Sega Game Gear",
    pce: "NEC TurboGrafx-16",
    pcecd: "NEC TurboGrafx-CD",
    ngp: "SNK Neo Geo Pocket",
    ngpc: "SNK Neo Geo Pocket Color",
    atari2600: "Atari 2600",
    atari5200: "Atari 5200",
    atari7800: "Atari 7800",
    atarixe: "Atari XE",
    lynx: "Atari Lynx",
    jaguar: "Atari Jaguar",
    cdi: "Philips CD-i",
    amiga: "Commodore Amiga",
    c64: "Commodore 64",
    "3do": "3DO Interactive Multiplayer",
    wonderswan: "Bandai WonderSwan",
    wonderswancolor: "Bandai WonderSwan Color",
    wiiu: "Nintendo Wii U",
    switch: "Nintendo Switch",
    xbox: "Microsoft Xbox",
    xbox360: "Microsoft Xbox 360",
    xboxone: "Microsoft Xbox One",
    dos: "MS-DOS",
    fm7: "Fujitsu FM-7",
    x1: "Sharp X1",
    cps1: "Capcom CPS-I",
    cps2: "Capcom CPS-II",
    cps3: "Capcom CPS-III"
  };
  return [explicit[id], info.name, system.name, ...(system.folders || [])].filter(Boolean);
}

function extractPage(html, title) {
  const fields = infoboxFields(html);
  const lower = {};
  for (const [key, value] of Object.entries(fields)) lower[key.toLowerCase()] = value;
  const get = (...names) => {
    for (const name of names) {
      const key = name.toLowerCase();
      if (lower[key]) return lower[key];
    }
    return "";
  };
  let emulated = get("emulated");
  if (/✓|yes/i.test(emulated) && !/no/i.test(emulated)) emulated = "Yes";
  else if (/✗|no/i.test(emulated)) emulated = "No";
  else if (/~|partial|partially/i.test(emulated)) emulated = "Partial";
  return {
    wikiTitle: title,
    wikiUrl: `https://emulation.gametechwiki.com/index.php/${encodeURIComponent(title).replace(/%2F/g, "/")}`,
    developer: get("developer"),
    manufacturer: get("manufacturer"),
    type: get("type"),
    generation: get("generation"),
    releaseDate: get("release date", "release"),
    discontinued: get("discontinued"),
    predecessor: get("predecessor"),
    successor: get("successor"),
    emulated,
    price: priceFrom(html),
    emulators: emulatorsFrom(html)
  };
}

async function pageForTitle(title) {
  const cacheFile = path.join(CACHE_DIR, crypto.createHash("sha1").update(title).digest("hex") + ".html");
  if (fs.existsSync(cacheFile) && fs.statSync(cacheFile).size > 10000) {
    return fs.readFileSync(cacheFile, "utf8");
  }
  const url = `https://web.archive.org/web/2024id_/https://emulation.gametechwiki.com/index.php/${encodeURI(title).replace(/%2F/g, "/")}`;
  const html = await fetchText(url);
  if (html && html.length > 5000 && /Emulation General Wiki/i.test(html)) {
    fs.writeFileSync(cacheFile, html);
    return html;
  }
  throw new Error("no archived wiki page");
}

async function mapLimit(items, limit, worker) {
  let index = 0;
  const results = new Array(items.length);
  async function run() {
    while (true) {
      const current = index;
      index += 1;
      if (current >= items.length) return;
      results[current] = await worker(items[current], current);
      await new Promise((resolve) => setTimeout(resolve, 350));
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, run));
  return results;
}

const tasks = [];
for (const system of systems) {
  const info = systemsInfo[system.id] || {};
  const candidates = [PAGE_ALIASES[system.id] || [], [system.name, info.name, system.short, system.id], (system.folders || [])].flat().filter(Boolean);
  let title = "";
  let fallback = false;
  for (const candidate of candidates) {
    const clean = String(candidate).replace(/\s+/g, " ");
    const direct = titles.get(normalizeTitleKey(clean));
    if (direct) { title = direct.title; break; }
    const withEmulators = titles.get(normalizeTitleKey(clean + " emulators"));
    if (withEmulators) { title = withEmulators.title; break; }
  }
  if (!title && FALLBACK_ALIASES[system.id]) {
    const fallbackKey = normalizeTitleKey(FALLBACK_ALIASES[system.id]);
    const hit = titles.get(fallbackKey) || titles.get(normalizeTitleKey(FALLBACK_ALIASES[system.id] + " emulators"));
    if (hit) { title = hit.title; fallback = true; }
  }
  const lb = launchboxByKey.get(normalize(info.name)) ||
    launchboxAliasName(system.id, system, info).map((name) => launchboxByKey.get(normalize(name))).find(Boolean) ||
    null;
  tasks.push({ system, info, title, fallback, lb });
}

console.log("Systems to fetch:", tasks.filter((task) => task.title).length, "of", tasks.length, "missing:", tasks.filter((task) => !task.title).map((task) => task.system.id).join(", "));

let done = 0;
const wiki = {};
await mapLimit(tasks.filter((task) => task.title), 2, async (task) => {
  try {
    const html = await pageForTitle(task.title);
    const specs = extractPage(html, task.title);
    specs.fallback = task.fallback;
    wiki[task.system.id] = specs;
  } catch (error) {
    console.log(`  ! ${task.system.id}: ${error.message}`);
  }
  done += 1;
  if (done % 10 === 0) console.log(`  fetched ${done}/${tasks.filter((task) => task.title).length}`);
});

const launchbox = {};
for (const task of tasks) {
  if (!task.lb) continue;
  launchbox[task.system.id] = {
    id: task.lb.id,
    name: task.lb.name,
    releaseDate: task.lb.releaseDate || "",
    imageUrl: task.lb.imageUrl || "",
    notes: task.lb.notes || "",
    url: `https://gamesdb.launchbox-app.com/platforms/games/${task.lb.id}-${task.lb.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")}`
  };
}

fs.writeFileSync(OUT_FILE, JSON.stringify({ generatedAt: new Date().toISOString(), wiki, launchbox }, null, 2) + "\n");
console.log("wiki pages:", Object.keys(wiki).length, "launchbox platforms:", Object.keys(launchbox).length, "->", OUT_FILE);
for (const id of ["nes", "snes", "ps2", "3ds", "gbc", "arcade", "windows", "xboxone"]) {
  console.log(id, JSON.stringify(wiki[id], null, 0).slice(0, 600));
}
