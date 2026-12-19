/* Builds assets/data/systems-specs.js from:
     1) Emulation General Wiki pages (a MediaWiki history dump downloaded from
        archive.org, extracted to tools/gtw-wikitext.json):
        https://archive.org/details/wiki-emulation.gametechwiki.com-20250709
     2) LaunchBox GamesDB public API (/api/platforms):
        https://gamesdb.launchbox-app.com/

   Set GTW_WIKITEXT_FILE to use another extracted dump path.
   Run: node tools/build-systems-specs.mjs */
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const WIKITEXT = process.env.GTW_WIKITEXT_FILE || path.join(ROOT, "tools", "gtw-wikitext.json");
if (!fs.existsSync(WIKITEXT)) {
  console.error(`Wiki dump not found: ${WIKITEXT}\nDownload and extract it first (see the file header).`);
  process.exit(1);
}
const pages = JSON.parse(fs.readFileSync(WIKITEXT, "utf8"));
const ctx = { window: {} };
vm.runInNewContext(fs.readFileSync(path.join(ROOT, "assets/data/systems-info.js"), "utf8"), ctx);
const info = ctx.window.SYSTEMS_INFO;
const sysCtx = { window: {} };
vm.runInNewContext(fs.readFileSync(path.join(ROOT, "assets/data/systems-extra.js"), "utf8"), sysCtx);
const sctx = { window: { SYSTEMS_EXTRA: sysCtx.window.SYSTEMS_EXTRA } };
vm.runInNewContext(fs.readFileSync(path.join(ROOT, "assets/systems.js"), "utf8"), sctx);
const systems = sctx.window.Systems.list;

const norm = (s) => String(s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/_/g, " ").replace(/\([^)]*\)/g, " ").replace(/[^a-z0-9]+/g, "");
const pagesByNorm = new Map();
for (const title of Object.keys(pages)) pagesByNorm.set(norm(title), title);

function resolveTitle(title) {
  let current = title;
  for (let i = 0; i < 6; i += 1) {
    const text = pages[current];
    if (!text) return null;
    const m = text.match(/^\s*#REDIRECT\s*\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|[^\]]*)?\]\]/i);
    if (!m) return current;
    current = m[1].trim().replace(/_/g, " ");
    if (!pages[current]) current = pagesByNorm.get(norm(current)) || current;
    else {
      // Prefer the canonical title when several titles differ only by case.
      const canonical = Object.keys(pages).find((key) => key.toLowerCase() === current.toLowerCase());
      if (canonical) current = canonical;
    }
  }
  return current;
}

const EXACT = {
  nes: "Nintendo Entertainment System emulators",
  snes: "Super Nintendo emulators",
  n64: "Nintendo 64 emulators",
  gc: "GameCube emulators",
  wii: "Wii emulators",
  wiiu: "Wii U emulators",
  switch: "Nintendo Switch emulators",
  gb: "Game Boy/Game Boy Color emulators",
  gbc: "Game Boy/Game Boy Color emulators",
  gba: "Game Boy Advance emulators",
  nds: "Nintendo DS emulators",
  "3ds": "Nintendo 3DS emulators",
  vb: "Virtual Boy emulators",
  psx: "PlayStation emulators",
  ps2: "PlayStation 2 emulators",
  ps3: "PlayStation 3 emulators",
  ps4: "PlayStation 4 emulators",
  ps5: "PlayStation 5 emulators",
  psp: "PlayStation Portable emulators",
  vita: "PlayStation Vita emulators",
  megadrive: "Sega Genesis emulators",
  genesis: "Sega Genesis emulators",
  saturn: "Sega Saturn emulators",
  dreamcast: "Dreamcast emulators",
  mastersystem: "Master System emulators",
  gamegear: "Game Gear emulators",
  segacd: "Sega Genesis emulators",
  megadrivejp: "Sega Genesis emulators",
  megacdjp: "Sega Genesis emulators",
  sega32x: "Sega Genesis emulators",
  sega32xjp: "Sega Genesis emulators",
  sega32xna: "Sega Genesis emulators",
  pce: "PC Engine (TurboGrafx-16) emulators",
  pcecd: "PC Engine (TurboGrafx-16) emulators",
  supergrafx: "PC Engine (TurboGrafx-16) emulators",
  ngp: "Neo Geo Pocket emulators",
  ngpc: "Neo Geo Pocket emulators",
  atari2600: "Atari 2600 emulators",
  atari5200: "Atari 5200 emulators",
  atari7800: "Atari 7800 emulators",
  atarixe: "Atari 8-bit emulators",
  lynx: "Atari Lynx emulators",
  jaguar: "Atari Jaguar emulators",
  atarijaguarcd: "Atari Jaguar emulators",
  cdi: "Philips CD-i emulators",
  amiga: "Amiga emulators",
  amiga1200: "Amiga emulators",
  amiga600: "Amiga emulators",
  cdtv: "Amiga emulators",
  amigacd32: "Amiga CD32 emulators",
  c64: "Commodore 64 emulators",
  msx: "MSX emulators",
  msx1: "MSX emulators",
  msxturbor: "MSX emulators",
  zxspectrum: "ZX Spectrum emulators",
  zxnext: "ZX Spectrum emulators",
  intellivision: "Intellivision emulators",
  coleco: "ColecoVision emulators",
  "3do": "3DO emulators",
  arcade: "Arcade emulators",
  cps: "Capcom arcade emulators",
  cps1: "Capcom arcade emulators",
  cps2: "Capcom arcade emulators",
  cps3: "Capcom arcade emulators",
  neogeo: "SNK arcade emulators",
  neogeocd: "SNK arcade emulators",
  neogeocdjp: "SNK arcade emulators",
  atomiswave: "Arcade emulators",
  stv: "Sega Saturn emulators",
  naomi: "Arcade emulators",
  naomi2: "Arcade emulators",
  naomigd: "Arcade emulators",
  triforce: "Arcade emulators",
  mameadvmame: "Arcade emulators",
  xbox: "Xbox emulators",
  xbox360: "Xbox 360 emulators",
  xboxone: "Xbox One emulators",
  fm7: "Fujitsu FM-7 emulators",
  x1: "Sharp X1 emulators",
  x68000: "Sharp X68000 emulators",
  odyssey2: "Magnavox Odyssey² emulators",
  vectrex: "Vectrex emulators",
  archimedes: "Archimedes emulators",
  electron: "BBC Micro emulators",
  gx4000: "Amstrad CPC emulators",
  cpc: "Amstrad CPC emulators",
  macintosh: "Mac OS emulators",
  dos: "DOS",
  windows9x: "Windows 95/98/ME emulators",
  windows3x: "Windows 95/98/ME emulators",
  fds: "Nintendo Entertainment System emulators",
  satellaview: "Super Nintendo emulators",
  sufami: "Super Nintendo emulators",
  gbh: "Game Boy/Game Boy Color emulators",
  gbch: "Game Boy/Game Boy Color emulators",
  gbah: "Game Boy Advance emulators",
  mark3: "Master System emulators",
  snesh: "Super Nintendo emulators",
  snesnah: "Super Nintendo emulators",
  nesh: "Nintendo Entertainment System emulators",
  genh: "Sega Genesis emulators",
  "mame-advmame": "Arcade emulators"
};

const TITLE_ALIASES = {
  "windows95": "Windows 95/98/ME emulators",
  "windows9x": "Windows 95/98/ME emulators",
  "macos": "Mac OS emulators",
  "archimedes": "Archimedes emulators",
  "electron": "BBC Micro emulators",
  "odyssey2": "Magnavox Odyssey² emulators"
};

function findPage(id, system) {
  if (EXACT[id] && pages[EXACT[id]]) return resolveTitle(EXACT[id]);
  const entry = info[id] || {};
  const candidates = [
    `${entry.name} emulators`, `${system.name} emulators`, entry.name, system.name,
    `${entry.short} emulators`, entry.short, `${id} emulators`, id
  ];
  for (const candidate of candidates) {
    if (!candidate) continue;
    let hit = pages[candidate] ? candidate : (TITLE_ALIASES[norm(candidate)] || pagesByNorm.get(norm(candidate)));
    if (hit) return resolveTitle(hit);
  }
  return null;
}

function findTemplate(text) {
  const start = text.indexOf("{{Infobox");
  if (start < 0) return "";
  let depth = 0;
  for (let i = start; i < text.length - 1; i += 1) {
    if (text.startsWith("{{", i)) { depth += 1; i += 1; }
    else if (text.startsWith("}}", i)) {
      depth -= 1;
      if (depth === 0) return text.slice(start, i + 2);
      i += 1;
    }
  }
  return "";
}

function splitTopLevel(body, separator = "|") {
  const parts = [];
  let current = "";
  let template = 0;
  let link = 0;
  for (let i = 0; i < body.length; i += 1) {
    const pair = body.slice(i, i + 2);
    if (pair === "{{") { template += 1; current += pair; i += 1; continue; }
    if (pair === "}}") { template = Math.max(0, template - 1); current += pair; i += 1; continue; }
    if (pair === "[[") { link += 1; current += pair; i += 1; continue; }
    if (pair === "]]") { link = Math.max(0, link - 1); current += pair; i += 1; continue; }
    if (body[i] === separator && template === 0 && link === 0) { parts.push(current); current = ""; continue; }
    current += body[i];
  }
  parts.push(current);
  return parts;
}

const NAMED = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", ndash: "–", mdash: "—", hellip: "…", rsquo: "'", lsquo: "'", rdquo: '"', ldquo: '"', times: "×", middot: "·", check: "✓", cross: "✗", tilde: "~" };

function cleanWiki(raw) {
  let text = String(raw || "");
  text = text.replace(/<ref[^>]*\/>/gi, " ").replace(/<ref[^>]*>[\s\S]*?<\/ref>/gi, " ");
  text = text.replace(/<!--[\s\S]*?-->/g, " ");
  text = text.replace(/<br\s*\/?>/gi, " / ").replace(/<[^>]+>/g, " ");
  text = text.replace(/\{\{Icon\|([^}]*)\}\}/gi, (_, list) => list.split("|").join(" / "));
  text = text.replace(/\{\{Inflation\|([^|}]+)\|([^|}]+)(?:\|[^}]*)?\}\}/gi, (_, currency, amount) => {
    const value = Number(String(amount).replace(/,/g, ""));
    if (currency.toLowerCase() === "usd") return `$${Number.isFinite(value) ? value : amount}`;
    return `${currency} ${amount}`;
  });
  text = text.replace(/\{\{✓\}\}/g, "✓").replace(/\{\{✗\}\}/g, "✗").replace(/\{\{~\}\}/g, "~");
  text = text.replace(/\{\{([^{}]*)\}\}/g, (_, inner) => inner.split("|").filter((part, index) => index > 0 && !/^(size|link)=/i.test(part)).join(" "));
  text = text.replace(/\[\[:/g, "[[");
  text = text.replace(/\[\[(?:[^\]|]*\|)?([^\]]+)\]\]/g, "$1");
  text = text.replace(/\[(https?:\/\/[^\s\]]+)\s+([^\]]+)\]/g, "$2");
  text = text.replace(/\[(https?:\/\/[^\]]+)\]/g, "");
  text = text.replace(/'''|''/g, "");
  text = text.replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#0*39;|&apos;|&#x27;/gi, "'");
  text = text.replace(/&Dagger;/gi, "†").replace(/&dagger;/gi, "†").replace(/&micro;/gi, "µ");
  text = text.replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)));
  text = text.replace(/&#(\d+);/g, (_, num) => String.fromCodePoint(Number(num)));
  text = text.replace(/[ \t]+/g, " ").replace(/\s+([,.;:])/g, "$1");
  text = text.replace(/(\s*\/\s*)+/g, " / ");
  text = text.replace(/^(?:\s*\/\s*)+|(?:\s*\/\s*)+$/g, "");
  text = text.replace(/\s+/g, " ").trim();
  return text;
}

function priceFromProse(text) {
  const intro = text.split(/\n==/)[0] || text;
  let prose = intro.replace(/\{\{[^{}]*\}\}/g, (match) => {
    const inner = match.slice(2, -2);
    const parts = String(inner).split("|");
    if (/^(?:inflation|inflation usd)$/i.test(parts[0] || "")) {
      return `$${parts[2] || parts[1] || ""}`;
    }
    return " ";
  });
  prose = cleanWiki(prose);
  const sentence = prose.split(/(?<=[.!?])\s+/).find((part) => /price|retail|released?.*(?:for|at)|launch/i.test(part)) || prose;
  const match = sentence.match(/(?:US\$|USD\s*|\$|€|£|¥)\s?\d[\d,]*(?:\.\d+)?/);
  return match ? match[0].replace(/\s+/g, " ").trim() : "";
}

function shortPrice(value) {
  const text = String(value || "");
  const usd = text.match(/\$\s?\d[\d,]*(?:\.\d+)?/);
  if (usd) return usd[0].replace(/\s+/g, "");
  const first = text.match(/(?:¥|€|£|₩|NT\$|R\$)\s?\d[\d,]*(?:\.\d+)?/);
  return first ? first[0].replace(/\s+/g, "") : "";
}

function parseInfobox(text) {
  const template = findTemplate(text);
  if (!template) return {};
  const body = template.slice(2, -2);
  const parts = splitTopLevel(body).slice(1);
  const fields = {};
  for (const part of parts) {
    const eq = part.indexOf("=");
    if (eq < 0) continue;
    const key = part.slice(0, eq).trim().toLowerCase().replace(/\s+/g, " ");
    const value = part.slice(eq + 1).trim();
    if (!key) continue;
    if (!(key in fields)) fields[key] = cleanWiki(value);
  }
  return fields;
}

function parseEmulatorRows(text) {
  // All wikitables inside the Emulators section (x86, ARM, console tables,
  // etc.) with Name and Platform(s) headers are combined. Tables outside the
  // section (comparisons, enhancements) are ignored.
  const sectionMatch = text.match(/==+\s*Emulators?\s*==+/i);
  const sectionStart = sectionMatch ? sectionMatch.index + sectionMatch[0].length : -1;
  let sectionEnd = text.length;
  if (sectionStart >= 0) {
    const rest = text.slice(sectionStart);
    const next = rest.search(/\n==[^=]/);
    if (next >= 0) sectionEnd = sectionStart + next;
  }
  const scope = sectionStart >= 0 ? text.slice(sectionStart, sectionEnd) : text;
  const tables = [];
  let cursor = 0;
  while (true) {
    const start = scope.indexOf("{|", cursor);
    if (start < 0) break;
    const end = scope.indexOf("|}", start);
    if (end < 0) break;
    tables.push(scope.slice(start, end + 2));
    cursor = end + 2;
  }
  const result = [];
  for (const table of tables) {
    const chunks = table.split(/\n\|-/);
    let headers = null;
    for (const row of chunks) {
      const lines = row.split(/\n/);
      const headerLines = lines.filter((line) => /^\s*!/.test(line));
      const dataLines = lines.filter((line) => /^\s*\|[^+}]/.test(line));
      if (!dataLines.length && headerLines.length) {
        const parsed = headerLines.map((line) => cleanWiki(cellText(line, true)));
        if (parsed.some((h) => /name/i.test(h)) && parsed.some((h) => /platform/i.test(h)) && !headers) headers = parsed;
        continue;
      }
      if (!headers || !dataLines.length) continue;
      const cells = [];
      for (const line of dataLines) {
        const cell = line.replace(/^\s*\|/, "").replace(/^[^|[{]*=.*?\|/, (prefix) => (prefix.includes("[") || prefix.includes("{") ? prefix : ""));
        // Split packed cells on || outside templates and links.
        const packed = [];
        let buffer = "";
        let template = 0;
        let link = 0;
        for (let i = 0; i < cell.length; i += 1) {
          const pair = cell.slice(i, i + 2);
          if (pair === "{{") { template += 1; buffer += pair; i += 1; continue; }
          if (pair === "}}") { template = Math.max(0, template - 1); buffer += pair; i += 1; continue; }
          if (pair === "[[") { link += 1; buffer += pair; i += 1; continue; }
          if (pair === "]]") { link = Math.max(0, link - 1); buffer += pair; i += 1; continue; }
          if (pair === "||" && template === 0 && link === 0) { packed.push(buffer); buffer = ""; i += 1; continue; }
          buffer += cell[i];
        }
        packed.push(buffer);
        for (const item of packed) {
          const cleanedCell = item.replace(/^[^|[{]*\|/, (prefix) => (/=|align|style|width|class/i.test(prefix) ? "" : prefix + "|"));
          cells.push(cleanedCell);
        }
      }
      const platformIndex = headers.findIndex((h) => /platform/i.test(h));
      const nameIndex = headers.findIndex((h) => /^name$/i.test(h));
      if (platformIndex < 0 || nameIndex < 0 || cells.length <= Math.max(nameIndex, platformIndex)) continue;
      const recIndex = headers.findIndex((h) => /recommended/i.test(h));
      const name = cleanWiki(cells[nameIndex]);
      const platformRaw = cells[platformIndex] || "";
      const platformText = `${cleanWiki(platformRaw)} ${platformRaw}`.toLowerCase();
      const recRaw = recIndex >= 0 ? (cells[recIndex] || "") : "";
      const recommended = /✓/.test(recRaw) && !/✗/.test(recRaw);
      const cleanName = String(name).replace(/_/g, " ").replace(/&Dagger;|&dagger;/gi, "†").replace(/\s+/g, " ").trim();
      if (!cleanName || /^(name|tbd|n\/a|—|-)$/i.test(cleanName)) continue;
      result.push({ name: cleanName, platformText, recommended, order: result.length });
    }
  }
  return result;
}

function cellText(line, isHeader) {
  let text = String(line || "").replace(/^\s*[!|]/, "");
  if (isHeader) {
    // Header cells may carry HTML attributes before the first pipe
    // (e.g. scope="col"|Name) or colspans (group labels).
    text = text.replace(/^[^|[]*\|/, "");
  }
  return text;
}

function emulatorsByPlatform(rows) {
  const groups = { computer: [], linux: [], mobile: [] };
  const seen = { computer: new Set(), linux: new Set(), mobile: new Set() };
  const ordered = rows.slice().sort((a, b) => Number(b.recommended) - Number(a.recommended) || a.order - b.order);
  for (const row of ordered) {
    const { name, platformText } = row;
    const matches = {
      computer: /windows|win32|macos|mac os|os x|macintosh/.test(platformText),
      linux: /linux/.test(platformText),
      mobile: /android|ios|iphone|ipad/.test(platformText)
    };
    for (const group of ["computer", "linux", "mobile"]) {
      if (!matches[group] || seen[group].has(name) || groups[group].length >= 6) continue;
      seen[group].add(name);
      groups[group].push(name);
    }
    if (groups.computer.length >= 6 && groups.linux.length >= 6 && groups.mobile.length >= 6) break;
  }
  return groups;
}

// LaunchBox GamesDB platform ids. The public /api/platforms endpoint supplies
// platform name, release date and notes; the app uses the URL for a "GamesDB"
// link and the notes as a price/description fallback. LaunchBox does not
// expose an emulation-status field, so "Emulated" comes from the wiki.
const LB_IDS = {
  nes: 27, snes: 53, n64: 25, gc: 31, wii: 33, wiiu: 34, switch: 211, gb: 28, gbc: 30, gba: 29, nds: 26, "3ds": 24, vb: 32,
  mastersystem: 43, megadrive: 42, segacd: 39, sega32x: 38, saturn: 45, dreamcast: 40, gamegear: 41,
  psx: 47, ps2: 48, ps3: 49, ps4: 50, psp: 52, vita: 51, xbox: 18, xbox360: 19, xboxone: 20,
  atari2600: 6, atari5200: 7, atari7800: 8, lynx: 11, jaguar: 9, atarijaguarcd: 10, atari800: 102, atarixe: 12, atarist: 76,
  pce: 54, pcecd: 163, "tg-cd": 163, neogeo: 23, neogeocd: 167, neogeocdjp: 167, ngp: 21, wonderswan: 55,
  arcade: 5, "3do": 1, cdi: 37, intellivision: 15, coleco: 13, vectrex: 125, amiga: 2, amiga1200: 2, amiga600: 2, c64: 14,
  zxspectrum: 46, zxnext: 46, msx: 82, msx1: 82, dos: 83, scummvm: 143, pico8: 220, n64dd: 194,
  archimedes: 74, electron: 65, amigacd32: 119, amstradcpc: 3, apple2: 111, apple2gs: 112, arcadia: 79, arduboy: 226,
  atomiswave: 98, astrocade: 77, bbcmicro: 59, cps: 5, cps1: 5, cps2: 5, cps3: 5, cdtv: 120, plus4: 121, channelf: 58,
  fds: 157, fmtowns: 124, fm7: 186, gameandwatch: 166, gamecom: 63, gx4000: 109, macintosh: 17, mark3: 43, megaduck: 127,
  naomi: 99, naomi2: 100, naomigd: 99, ngage: 213, oric: 64, pc88: 192, pc98: 193, pcfx: 161, pokemini: 195, pv1000: 115,
  samcoupe: 71, satellaview: 168, "sg-1000": 80, spectravideo: 201, stv: 146, supracan: 133, scv: 81, supervision: 153,
  "type-x": 169, coco: 164, ti99: 149, triforce: 207, uzebox: 227, vsmile: 221, vic20: 122, videopac: 141, wasm4: 228,
  windows: 84, windows3x: 212, x1: 204, x68000: 128, zx81: 147, android: 4, androidapps: 4, androidgames: 4,
  saturnjp: 45, megadrivejp: 42, megacdjp: 39, sega32xjp: 38, sega32xna: 38, model2: 88, model3: 94,
  "mame-advmame": 5, "atarijaguarcd": 10, "supergrafx": 162, "sg-1000": 80,
  // Homebrew/hack entries share the hardware of their base platform.
  gbh: 28, gbah: 29, gbch: 30, nesh: 27, genh: 42, snesh: 53, snesnah: 53, sufami: 53, snesna: 53,
  gmaster: 136, crvision: 152, daphne: 5, odyssey2: 57, "trs-80": 129, dragon32: 66,
  windows9x: 84, msxturbor: 191, vpinball: 151
};

async function fetchLaunchBox() {
  try {
    const response = await fetch("https://gamesdb-api.launchbox-app.com/api/platforms", {
      headers: { "user-agent": "rom-shelf-build" }
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const data = await response.json();
    return Array.isArray(data) ? data : (data.data || []);
  } catch (error) {
    console.warn(`LaunchBox API unavailable: ${error.message}`);
    return [];
  }
}
const launchboxPlatforms = await fetchLaunchBox();
const lbById = new Map(launchboxPlatforms.map((platform) => [Number(platform.id), platform]));
const lbByNorm = new Map(launchboxPlatforms.map((platform) => [norm(platform.name), platform]));

function slug(value) {
  return String(value || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

function launchboxFor(id, system, entry) {
  let platform = LB_IDS[id] ? lbById.get(Number(LB_IDS[id])) : null;
  if (!platform) {
    for (const candidate of [entry.name, system.name, system.short, id]) {
      platform = lbByNorm.get(norm(candidate));
      if (platform) break;
    }
  }
  if (!platform) return null;
  return {
    id: platform.id,
    name: platform.name,
    releaseDate: platform.releaseDate || "",
    url: `https://gamesdb.launchbox-app.com/platforms/games/${platform.id}-${slug(platform.name)}`,
    image: platform.imageUrl || ""
  };
}

function textPrice(value) {
  const text = String(value || "");
  const match = text.match(/(?:US\$|USD\s*|\$|€|£|¥)\s?\d[\d,]*(?:\.\d+)?/);
  return match ? match[0].replace(/\s+/g, " ").trim() : "";
}

function normalizeEmulated(value) {
  const text = String(value || "").trim();
  if (!text) return "";
  if (/✓|yes|true|supported/i.test(text) && !/no|not|✗/i.test(text)) return "Yes";
  if (/partial|~|部分的|partially/i.test(text)) return "Partial";
  if (/✗|no|false|not supported/i.test(text)) return "No";
  return text;
}

const output = {};
const missing = [];
const missingLb = [];
for (const system of systems) {
  const entry = info[system.id] || {};
  const pageTitle = findPage(system.id, system);
  const wiki = pageTitle && pages[pageTitle]
    ? (() => {
      const text = pages[pageTitle];
      const fields = parseInfobox(text);
      const price = fields.price || priceFromProse(text);
      return {
        page: pageTitle,
        url: `https://emulation.gametechwiki.com/index.php/${encodeURIComponent(pageTitle).replace(/%20/g, "_").replace(/%2F/g, "/")}`,
        developer: fields.developer || "",
        manufacturer: fields.manufacturer || "",
        type: fields.type || "",
        generation: fields.generation || "",
        release: fields.release || fields["release date"] || "",
        discontinued: fields.discontinued || "",
        predecessor: fields.predecessor || "",
        successor: fields.successor || "",
        emulated: normalizeEmulated(fields.emulated || ""),
        price,
        priceShort: shortPrice(price),
        emulators: emulatorsByPlatform(parseEmulatorRows(text))
      };
    })()
    : null;
  if (!wiki) missing.push(system.id);
  const lb = launchboxFor(system.id, system, entry);
  if (!lb) missingLb.push(system.id);
  const lbPlatform = lb ? lbById.get(Number(lb.id)) : null;
  const lbNotes = lbPlatform ? lbPlatform.notes || "" : "";
  const price = (wiki && wiki.price) || textPrice(lbNotes) || "";
  output[system.id] = {
    developer: (wiki && wiki.developer) || "",
    manufacturer: (wiki && wiki.manufacturer) || entry.manufacturer || "",
    type: (wiki && wiki.type) || entry.hardware || "",
    generation: (wiki && wiki.generation) || "",
    releaseDate: (wiki && wiki.release) || entry.date || (lb && lb.releaseDate) || "",
    discontinued: (wiki && wiki.discontinued) || "",
    predecessor: (wiki && wiki.predecessor) || "",
    successor: (wiki && wiki.successor) || "",
    emulated: (wiki && wiki.emulated) || "",
    price,
    priceShort: shortPrice(price),
    emulators: (wiki && wiki.emulators) || { computer: [], linux: [], mobile: [] },
    wikiUrl: (wiki && wiki.url) || "",
    wikiPage: (wiki && wiki.page) || "",
    launchbox: lb ? { id: lb.id, name: lb.name, releaseDate: lb.releaseDate, url: lb.url } : null
  };
}

const banner = `/* Generated by tools/build-systems-specs.mjs. Do not edit by hand.
   Hardware specifications: Emulation General Wiki (https://emulation.gametechwiki.com)
   Platform metadata and catalogue links: LaunchBox GamesDB (https://gamesdb.launchbox-app.com)
   Updated: ${new Date().toISOString().slice(0, 10)} */\n`;
fs.writeFileSync(
  path.join(ROOT, "assets", "data", "systems-specs.js"),
  banner + "window.SYSTEMS_SPECS = " + JSON.stringify(output, null, 2) + ";\n"
);
console.log(`systems: ${systems.length}`);
console.log(`wiki pages: ${Object.values(output).filter((item) => item.wikiPage).length}; missing: ${missing.join(", ")}`);
console.log(`LaunchBox platforms: ${Object.values(output).filter((item) => item.launchbox).length}; missing: ${missingLb.join(", ")}`);
for (const field of ["developer", "manufacturer", "type", "generation", "releaseDate", "discontinued", "predecessor", "successor", "emulated", "price"]) {
  console.log(`  ${field}: ${Object.values(output).filter((item) => item[field]).length}`);
}
for (const id of ["nes", "snes", "gc", "3ds", "ps2", "gba", "wii", "megadrive"]) {
  const item = output[id];
  console.log(`  ${id}: ${item.priceShort || "—"} | ${item.emulated || "—"} | ${item.manufacturer || "—"} | ${item.emulators.computer.slice(0, 2).join(", ") || "—"} | ${item.launchbox ? item.launchbox.url : "no LB"}`);
}
