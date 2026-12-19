/* Expands the systems catalogue with every real system shipped by ES-DE's
   art-book-next-es-de theme (metadata + logos + artwork) and
   colorful-simplified-es-de (device images).

   Outputs:
     assets/data/systems-extra.js   (loaded before assets/systems.js)
     rust/src/systems_extra.rs      (compiled into rust/src/systems.rs)

   Extensions/fullnames come from ES-DE's es_systems.xml; names, hardware
   types and colours come from the theme metadata XML files.

   Run: node tools/build-extra-systems.mjs */
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const ART_REPO = "anthonycaccese/art-book-next-es-de";
const ART_BRANCH = "main";
const RAW = "https://raw.githubusercontent.com";
const ESDE_SYSTEMS_URL = "https://gitlab.com/es-de/emulationstation-de/-/raw/master/resources/systems/linux/es_systems.xml";
const NAME_CACHE = path.join(root, "tools", "systems-name-translations.json");

const ALIASES = {
  pce: "pcengine",
  pcecd: "pcenginecd",
  ngp: "neogeopocket",
  vita: "psvita",
  jaguar: "atarijaguar",
  coleco: "colecovision",
  cdi: "cdimono1"
};

const HARDWARE_FAMILY = {
  Portable: "handheld",
  Computer: "computer",
  OS: "computer",
  Engine: "computer",
  Emulator: "computer",
  Arcade: "arcade"
};

// Extensions for systems that ES-DE does not list directly (hack variants and
// Playdate), so files in their folders still resolve to the right system.
const FALLBACK_EXTS = {
  gbah: ["gba", "agb"],
  gbch: ["gbc"],
  gbh: ["gb", "sgb"],
  genh: ["md", "gen", "bin", "smd"],
  nesh: ["nes", "unf", "unif"],
  snesh: ["sfc", "smc", "fig", "swc", "bs"],
  snesnah: ["sfc", "smc", "fig", "swc", "bs"],
  playdate: ["pdx"]
};
const PARENT_EXTS = {
  gbah: "gba",
  gbch: "gbc",
  gbh: "gb",
  genh: "genesis",
  nesh: "nes",
  snesh: "snes",
  snesnah: "snes"
};

// Arabic names that machine translation gets wrong (brands and software).
const NAME_OVERRIDES = {
  windows: "ويندوز",
  windows3x: "ويندوز 3.X",
  windows9x: "ويندوز 9X",
  steam: "ستيم",
  doom: "دووم",
  quake: "كوايك",
  flash: "أدوبي فلاش",
  kodi: "كودي",
  lutris: "لوترس",
  lutro: "لوترو",

  mame: "ميم",
  mess: "ميس",
  fba: "فاينال بيرن ألفا",
  fbneo: "فاينال بيرن نيو",
  daphne: "دافني",
  zmachine: "زد-ماشين",
  wasm4: "واسم 4",
  j2me: "جي 2 إم إي",
  vic20: "فيك 20",
  c64: "كومودور 64",
  pico8: "بيكو 8",
  ags: "أدفنتشر غيم ستوديو",
  easyrpg: "إيزي آر بي جي",
  openbor: "أوبن بور",
  mugen: "موغن",
  solarus: "سولاروس",
  stratagus: "ستراتاغوس",
  tic80: "تيك 80",
  vpinball: "فيجوال بينبول",
  fpinball: "فيوتشر بينبول",
  chailove: "تشاي لوف",
  lowresnx: "لوريس إن إكس",
  vircon32: "فيركون 32",
  uzebox: "يوز بوكس",
  stv: "ST-V",
  cps: "كابكوم بلاي سيستم",
  cps1: "CPS-I",
  cps2: "CPS-II",
  cps3: "CPS-III",
  mameadvmame: "أدفانس ميم",
  naomi: "ناومي",
  naomi2: "ناومي 2",
  naomigd: "ناومي GD-ROM",
  model2: "سيجا موديل 2",
  model3: "سيجا موديل 3",
  triforce: "ترايفورس",
  "type-x": "تايتو تايب إكس",
  atomiswave: "أتوميسويف",
  atarijaguarcd: "أتاري جاكوار CD",
  multivision: "أوثيلو مالتي فيجن",
  palm: "بالم",
  lcdgames: "ألعاب شاشات LCD",
  androidgames: "ألعاب أندرويد",
  xboxone: "إكس بوكس ون",

  pv1000: "PV-1000",
  pc88: "PC-88",
  pc98: "PC-98",
  x68000: "X68000",
  x1: "X1",
  fm7: "FM-7",
  fmtowns: "FM تاونز",
  to8: "تو 8",
  moto: "MOTO",
  ti99: "TI-99/4",
  tanodragon: "تانو دراغون",
  dragon32: "دراغون 32",
  trs80: "TRS-80",
  bbcmicro: "بي بي سي ميكرو",
  electron: "أكورن إلكترون",
  archimedes: "أكورن أرخميدس",
  samcoupe: "سام كوبيه",
  zx81: "ZX81",
  zxnext: "ZX سبكتروم نكست",
  oric: "أوريك",
  apple2: "أبل II",
  apple2gs: "أبل IIGS",
  macintosh: "ماكنتوش",
  adam: "كوليكو آدم",
  atari800: "أتاري 800",
  atarixe: "أتاري XE",
  atarist: "أتاري ST",
  amiga600: "أميجا 600",
  amiga1200: "أميجا 1200",
  amigacd32: "أميجا CD32",
  cdtv: "CDTV",
  amstradcpc: "أمستراد CPC",
  gx4000: "GX4000",
  coco: "تاندي CoCo",
  plus4: "كومودور بلس/4",
  spectravideo: "سبكترافيديو",
  msx1: "MSX 1",
  msx2: "MSX 2",
  msxturbor: "MSX Turbo R",
  sg1000: "SG-1000",
  mark3: "مارك III",
  scv: "سوبر كاسيت فيجن",
  supergrafx: "سوبر غرافكس",
  pcfx: "PC-FX",
  tgcd: "توربوغرافكس CD",
  neogeocdjp: "نيو جيو CD (اليابان)",
  megadrivejp: "ميجا درايف (اليابان)",
  megacdjp: "ميجا-CD (اليابان)",
  saturnjp: "سيجا ساترن (اليابان)",
  sega32xjp: "سوبر 32X",
  sega32xna: "سيجا 32X (أمريكا)",
  snesna: "سوبر نينتندو (أمريكا)",
  snesh: "تعديلات سوبر نينتندو",
  snesnah: "تعديلات سوبر نينتندو (أمريكا)",
  nesh: "تعديلات نينتندو",
  gbh: "تعديلات جيم بوي",
  gbch: "تعديلات جيم بوي كولر",
  gbah: "تعديلات جيم بوي أدفانس",
  genh: "تعديلات سيجا جينيسيس",
  fds: "فاميكوم ديسك سيستم",
  n64dd: "64DD",
  satellaview: "ساتيلافيو",
  sgb: "سوبر جيم بوي",
  sufami: "سوفامي توربو",
  gamate: "غيميت",
  gameandwatch: "غيم آند ووتش",
  gamecom: "غيم.كوم",
  gmaster: "غيم ماستر",
  megaduck: "ميجا دك",
  supervision: "سوبيرفيشن",
  pokemini: "بوكيمون ميني",
  playdate: "بلاي ديت",
  arduboy: "أردوبوي",
  ngage: "إن-غيج",
  ngpc: "نيو جيو بوكيت كولر",
  wonderswancolor: "وندر سوان كولر",
  odyssey2: "أوديسي 2",
  videopac: "فيديوباك",
  crvision: "كرياتي فيجن",
  pv1000: "PV-1000",
  arcadia: "أركاديا 2001",
  astrocade: "بالي أستروكيد",
  channelf: "فيرتشايلد تشانل F",

  vectrex: "فيكتركس",
  supracan: "سوبر أكان",
  scv: "سوبر كاسيت فيجن",

  vsmile: "V.Smile",
  gx4000: "GX4000",
  typex: "تايتو تايب إكس",

  amiga1200: "أميجا 1200"
};

function decode(value) {
  return String(value || "")
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&#x27;/g, "'")
    .replace(/&nbsp;/g, " ").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
}

function xmlField(xml, tag) {
  const match = xml.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`, "i"));
  return match ? decode(match[1]) : "";
}

async function fetchWithRetry(url, attempts = 4) {
  let lastError;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      const response = await fetch(url, { headers: { "user-agent": "rom-shelf-build" } });
      if (response.ok) return response;
      lastError = new Error(`HTTP ${response.status}`);
      if (response.status === 404) return null;
    } catch (error) {
      lastError = error;
    }
    await new Promise((resolve) => setTimeout(resolve, 400 * (attempt + 1)));
  }
  throw lastError;
}

function normalize(value) {
  return String(value || "").toLowerCase().replace(/[^a-z0-9]+/g, "");
}

function hexToRgb(hex) {
  const value = String(hex || "").trim().replace(/^#/, "");
  if (value.length === 6) {
    return [parseInt(value.slice(0, 2), 16), parseInt(value.slice(2, 4), 16), parseInt(value.slice(4, 6), 16)];
  }
  return [122, 162, 255];
}

const FAMILY_COLORS = {
  handheld: "#d4a44c",
  computer: "#5aa7d6",
  arcade: "#e0645f",
  cart: "#9a86d8",
  disc: "#738cff",
  other: "#7aa2ff"
};

const cn = (value) => String(value).replace(/[^A-Za-z0-9]+/g, "").toLowerCase();

// Load existing systems exactly like the app does.
const systemsContext = { window: {} };
vm.runInNewContext(fs.readFileSync(path.join(root, "assets", "systems.js"), "utf8"), systemsContext);
const existing = systemsContext.window.Systems.list;
const existingById = new Map(existing.map((system) => [system.id, system]));

const esdeMarkup = await (await fetchWithRetry(ESDE_SYSTEMS_URL)).text();

const esde = {};
for (const block of esdeMarkup.split("<system>").slice(1)) {
  const text = block.split("</system>")[0];
  const name = xmlField(text, "name");
  const theme = xmlField(text, "theme");
  const fullname = xmlField(text, "fullname");
  const extension = xmlField(text, "extension");
  const platform = xmlField(text, "platform");
  const exts = extension.split(/\s+/).map((value) => value.trim().replace(/^\./, "").toLowerCase())
    .filter((value) => value && !["zip", "7z", "rar"].includes(value));
  const record = { name, theme, fullname, exts, platform };
  if (theme) esde[theme] = record;
  if (name) esde[name] = Object.assign(esde[name] || {}, record);
}

// Collect metadata keys from the GitHub tree.
const treeResponse = await fetchWithRetry(`https://api.github.com/repos/${ART_REPO}/git/trees/${ART_BRANCH}?recursive=1`);
const tree = (await treeResponse.json()).tree || [];
const metadataKeys = tree
  .filter((entry) => entry.path.startsWith("_inc/systems/_metadata-global/") && entry.type === "blob" && entry.path.endsWith(".xml"))
  .map((entry) => entry.path.split("/").pop().replace(/\.xml$/, ""));

const metadata = {};
let cursor = 0;
async function metadataWorker() {
  while (cursor < metadataKeys.length) {
    const key = metadataKeys[cursor++];
    try {
      const response = await fetchWithRetry(`${RAW}/${ART_REPO}/${ART_BRANCH}/_inc/systems/_metadata-global/${key}.xml`);
      if (!response) continue;
      const xml = await response.text();
      metadata[key] = {
        key,
        name: xmlField(xml, "systemName"),
        hardware: xmlField(xml, "systemHardwareType"),
        manufacturer: xmlField(xml, "systemManufacturer"),
        year: xmlField(xml, "systemReleaseYear"),
        color: xmlField(xml, "systemColor")
      };
    } catch (_) { /* skip */ }
  }
}
await Promise.all(Array.from({ length: 8 }, metadataWorker));

// Theme keys already represented by the base 52 systems (same resolution as
// tools/build-systems-info.mjs).
const existingCandidates = new Map();
for (const system of existing) {
  const candidates = [ALIASES[system.id], system.id, ...(system.folders || [])]
    .filter(Boolean).map((value) => String(value).replace(/\s+/g, "").toLowerCase());
  existingCandidates.set(system.id, candidates);
}
const usedKeys = new Set();
for (const key of Object.keys(metadata)) {
  const flat = key.replace(/\s+/g, "").toLowerCase();
  for (const candidates of existingCandidates.values()) {
    if (candidates.includes(flat)) { usedKeys.add(key); break; }
  }
}
// The base catalogue's shared folders cover some additional theme keys.
const usedByFolder = new Set();
for (const system of existing) {
  for (const folder of [system.id, ...(system.folders || [])]) usedByFolder.add(normalize(folder));
}

const SKIP_HARDWARE = new Set(["Folder", "Collection"]);
const newKeys = Object.keys(metadata)
  .filter((key) => {
    const entry = metadata[key];
    if (key.startsWith("_")) return false;
    if (!entry.name || entry.name.includes("${")) return false;
    if (usedKeys.has(key)) return false;
    if (SKIP_HARDWARE.has(entry.hardware)) return false;
    return true;
  })
  .sort((a, b) => metadata[a].name.localeCompare(metadata[b].name, "en"));

// Translation cache for Arabic names (description translations live in
// tools/systems-translations.json and are handled by build-systems-info.mjs).
let nameCache = {};
if (fs.existsSync(NAME_CACHE)) {
  try { nameCache = JSON.parse(fs.readFileSync(NAME_CACHE, "utf8")); } catch (_) { nameCache = {}; }
}

async function translateName(name) {
  const hash = crypto.createHash("sha1").update(name).digest("hex");
  if (nameCache[hash]) return nameCache[hash];
  try {
    const url = "https://translate.googleapis.com/translate_a/single?client=gtx&sl=en&tl=ar&dt=t&q=" + encodeURIComponent(name);
    const response = await fetchWithRetry(url);
    const data = await response.json();
    const text = (data && data[0] || []).map((part) => part && part[0] || "").join("").trim();
    nameCache[hash] = text || name;
  } catch (_) {
    nameCache[hash] = name;
  }
  return nameCache[hash];
}

const usedNormalized = new Set();
for (const system of existing) {
  usedNormalized.add(normalize(system.id));
  usedNormalized.add(normalize(system.short));
  for (const folder of system.folders || []) usedNormalized.add(normalize(folder));
}

function uniqueShort(name, key) {
  const base = (() => {
    const clean = name.replace(/\([^)]*\)/g, " ").trim();
    const words = clean.split(/[\s\-+/]+/).filter(Boolean);
    const number = (clean.match(/\b(\d{1,4})\b/) || [])[1] || "";
    if (words.length >= 2 && /^(playstation|super|sega|nintendo|mega|game|pc|atari|commodore|amiga|acorn|apple|philips|microsoft|sony|nec|casio|bandai|snk|sharp|tandy|texas|coleco|magnavox|fairchild|mattel|emerson|vtech|watara|funtech|epoch|tiger|welback|hartung|bit)|com/ .test(clean.toLowerCase())) {
      const letters = words.filter((word) => !/^\d+$/.test(word)).map((word) => word[0]).join("").toUpperCase();
      return (letters + number).slice(0, 7);
    }
    if (words.length >= 2) {
      const letters = words.map((word) => word[0]).join("").toUpperCase();
      if (letters.length >= 3) return (letters + number).slice(0, 6);
    }
    return (clean.replace(/[^A-Za-z0-9]/g, "") + number).toUpperCase().slice(0, 6) || key.toUpperCase().slice(0, 6);
  })();
  let candidate = base || key.toUpperCase().slice(0, 6);
  let counter = 2;
  while (usedNormalized.has(normalize(candidate))) {
    candidate = (base.slice(0, 4) || key.toUpperCase().slice(0, 3)) + counter;
    counter += 1;
  }
  usedNormalized.add(normalize(candidate));
  return candidate;
}

function familyFor(entry, exts) {
  if (HARDWARE_FAMILY[entry.hardware]) return HARDWARE_FAMILY[entry.hardware];
  if (entry.hardware === "Arcade") return "arcade";
  if (entry.hardware === "Console" || entry.hardware === "Peripheral") {
    const disc = exts.some((ext) => ["iso", "cue", "chd", "cso", "gdi", "rvz", "wbfs", "pbp", "pkg", "vpk", "wud", "wux"].includes(ext));
    return disc ? "disc" : "cart";
  }
  return "cart";
}

const extras = [];
for (const key of newKeys) {
  const entry = metadata[key];
  const esdeEntry = esde[key] || {};
  const rawExts = (esdeEntry.exts && esdeEntry.exts.length)
    ? esdeEntry.exts
    : (FALLBACK_EXTS[key] || []);
  const exts = [...new Set(rawExts.map((ext) => String(ext).replace(/^\./, "").toLowerCase()))];
  const family = familyFor(entry, exts);
  const short = uniqueShort(entry.name, key);
  const ar = NAME_OVERRIDES[key] || await translateName(entry.name);
  const folders = [];
  for (const candidate of [key, normalize(key), entry.name, normalize(entry.name)]) {
    const value = String(candidate || "").trim().toLowerCase();
    if (!value) continue;
    const norm = normalize(value);
    if (!norm || usedNormalized.has(norm)) continue;
    if (!folders.includes(value)) folders.push(value);
  }
  if (!folders.length) folders.push(key.toLowerCase());
  for (const folder of folders) usedNormalized.add(normalize(folder));
  const color = entry.color && /^#?[0-9a-f]{6}$/i.test(entry.color)
    ? (entry.color.startsWith("#") ? entry.color : `#${entry.color}`)
    : FAMILY_COLORS[family] || FAMILY_COLORS.other;
  extras.push({
    id: key,
    name: entry.name,
    ar,
    short,
    family,
    color,
    folders,
    libretroRepo: "",
    ext: exts.map((ext) => `.${ext}`)
  });
}

fs.writeFileSync(NAME_CACHE, JSON.stringify(nameCache, Object.keys(nameCache).sort(), 2) + "\n");
fs.writeFileSync(
  path.join(root, "assets", "data", "systems-extra.js"),
  "/* Generated by tools/build-extra-systems.mjs — ES-DE systems (art-book-next-es-de) + exts from es_systems.xml. */\n" +
    "window.SYSTEMS_EXTRA = " + JSON.stringify(extras) + ";\n"
);

const rustEscape = (value) => String(value).replace(/\\/g, "\\\\").replace(/"/g, '\\"');
const rustLines = [
  "// Generated by tools/build-extra-systems.mjs. Do not edit by hand.",
  "// Additional ES-DE systems (art-book-next-es-de) beyond the base catalogue.",
  "",
  "pub const SYSTEMS_EXTRA: &[SystemInfo] = &["
];
for (const extra of extras) {
  const [r, g, b] = hexToRgb(extra.color);
  const exts = extra.ext.map((ext) => ext.replace(/^\./, "")).map((ext) => `"${rustEscape(ext)}"`).join(", ");
  const folders = [...new Set(extra.folders.map((folder) => normalize(folder)).filter(Boolean))]
    .map((folder) => `"${rustEscape(folder)}"`).join(", ");
  rustLines.push(
    `    SystemInfo { id: "${rustEscape(extra.id)}", label_ar: "${rustEscape(extra.ar)}", label_en: "${rustEscape(extra.name)}", color: (${r}, ${g}, ${b}), exts: &[${exts}], folders: &[${folders}] },`
  );
}
rustLines.push("];", "");
fs.writeFileSync(path.join(root, "rust", "src", "systems_extra.rs"), rustLines.join("\n"));

console.log("existing", existing.length, "used theme keys", usedKeys.size, "new systems", extras.length, "total", existing.length + extras.length);
console.log("examples", extras.slice(0, 5).map((extra) => `${extra.id}:${extra.name}:${extra.ar}:${extra.short}`).join(" | "));
