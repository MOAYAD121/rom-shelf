/* ROM Shelf 4.0 — automatic metadata enrichment.
   No account, no key, no sign-in. Uses public Wikipedia / Wikidata endpoints
   (CORS enabled) to fill in the story, genres, developer, publisher and year
   for a game. Results are cached locally for 30 days. IGDB is still used
   silently when credentials already exist, but the app never asks for them. */
(function () {
  "use strict";

  const CACHE_KEY = "rom-shelf-meta-cache-v1";
  const TTL = 1000 * 60 * 60 * 24 * 30;
  const MAX_CACHE = 400;
  const memory = new Map();
  let cache = null;

  function loadCache() {
    if (cache) return cache;
    try {
      cache = JSON.parse(localStorage.getItem(CACHE_KEY) || "{}") || {};
    } catch (_) {
      cache = {};
    }
    return cache;
  }

  function saveCache() {
    try {
      const data = loadCache();
      const keys = Object.keys(data);
      if (keys.length > MAX_CACHE) {
        keys.sort((a, b) => (data[a].at || 0) - (data[b].at || 0));
        keys.slice(0, keys.length - MAX_CACHE).forEach((key) => delete data[key]);
      }
      localStorage.setItem(CACHE_KEY, JSON.stringify(data));
    } catch (_) {
      /* storage full or unavailable — memory cache still works */
    }
  }

  function normalize(value) {
    return String(value || "")
      .toLocaleLowerCase("en-US")
      .replace(/[™®©]/g, "")
      .replace(/[’'`´]/g, "")
      .replace(/&/g, "and")
      .replace(/[^a-z0-9\u0600-\u06ff\u00c0-\u024f]+/g, " ")
      .trim();
  }

  function timeout(ms) {
    return new Promise((resolve) => setTimeout(() => resolve(null), ms));
  }

  async function fetchJson(url) {
    const controller = typeof AbortController === "function" ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), 7000) : null;
    try {
      const response = await fetch(url, {
        mode: "cors",
        credentials: "omit",
        signal: controller ? controller.signal : undefined,
        headers: { Accept: "application/json" }
      });
      if (!response.ok) return null;
      return await response.json();
    } catch (_) {
      return null;
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  async function wikiSummary(title, lang) {
    const endpoint = "https://" + lang + ".wikipedia.org/api/rest_v1/page/summary/" +
      encodeURIComponent(title.replace(/ /g, "_"));
    const data = await fetchJson(endpoint);
    if (!data || !data.extract || data.type === "disambiguation") return null;
    return {
      overview: String(data.extract).trim(),
      page: data.content_urls && data.content_urls.desktop ? data.content_urls.desktop.page : "",
      image: data.thumbnail && data.thumbnail.source ? data.thumbnail.source : ""
    };
  }

  function claimIds(entity, property) {
    const claims = (entity && entity.claims && entity.claims[property]) || [];
    const ids = [];
    for (const claim of claims) {
      const value = claim && claim.mainsnak && claim.mainsnak.datavalue && claim.mainsnak.datavalue.value;
      if (!value) continue;
      if (value.id) ids.push(value.id);
      else if (value.time) ids.push(value.time);
    }
    return ids;
  }

  function claimNumbers(entity, property) {
    const claims = (entity && entity.claims && entity.claims[property]) || [];
    const numbers = [];
    for (const claim of claims) {
      const value = claim && claim.mainsnak && claim.mainsnak.datavalue && claim.mainsnak.datavalue.value;
      if (!value || value.amount == null) continue;
      const amount = Number(String(value.amount).replace(/^\+/, ""));
      if (Number.isFinite(amount) && amount > 0) numbers.push(amount);
    }
    return numbers;
  }

  async function labelsFor(ids, lang) {
    const unique = Array.from(new Set(ids.filter((id) => /^Q\d+$/.test(id)))).slice(0, 40);
    if (!unique.length) return {};
    const url = "https://www.wikidata.org/w/api.php?action=wbgetentities&format=json&origin=*" +
      "&props=labels&languages=" + encodeURIComponent(lang + "|en|mul") +
      "&ids=" + unique.join("|");
    const data = await fetchJson(url);
    const out = {};
    if (!data || !data.entities) return out;
    for (const [id, entity] of Object.entries(data.entities)) {
      const labels = (entity && entity.labels) || {};
      const label = (labels[lang] || labels.en || labels.mul || {}).value;
      if (label) out[id] = label;
    }
    return out;
  }

  async function wikidataFacts(title, lang) {
    const searchUrl = "https://www.wikidata.org/w/api.php?action=wbsearchentities&format=json&origin=*" +
      "&limit=8&language=" + encodeURIComponent(lang) + "&uselang=en&search=" + encodeURIComponent(title);
    const found = await fetchJson(searchUrl);
    const candidates = (found && found.search) || [];
    if (!candidates.length) return null;

    const wanted = normalize(title);
    const scored = candidates.map((item) => {
      const label = normalize(item.label);
      const description = String(item.description || "").toLocaleLowerCase("en-US");
      let score = 0;
      if (label === wanted) score += 6;
      else if (label.startsWith(wanted) || wanted.startsWith(label)) score += 3;
      if (/video game|computer game|لعبة فيديو|jeu vidéo|videojuego/.test(description)) score += 8;
      if (/series|film|television|album|song|manga|anime|character/.test(description)) score -= 5;
      return { item, score };
    }).sort((a, b) => b.score - a.score);

    if (!scored.length || scored[0].score < 6) return null;
    const id = scored[0].item.id;

    const entityUrl = "https://www.wikidata.org/w/api.php?action=wbgetentities&format=json&origin=*" +
      "&props=claims&ids=" + encodeURIComponent(id);
    const entityData = await fetchJson(entityUrl);
    const entity = entityData && entityData.entities ? entityData.entities[id] : null;
    if (!entity) return null;

    const genreIds = claimIds(entity, "P136");
    const developerIds = claimIds(entity, "P178");
    const publisherIds = claimIds(entity, "P123");
    const gameModeIds = claimIds(entity, "P404");
    const franchiseIds = claimIds(entity, "P179");
    const maxPlayersClaim = claimNumbers(entity, "P1873");
    const dates = claimIds(entity, "P577");
    const labels = await labelsFor([].concat(genreIds, developerIds, publisherIds, gameModeIds, franchiseIds), lang);

    const years = dates
      .map((value) => Number(String(value).slice(1, 5)))
      .filter((year) => year > 1950 && year < 2100)
      .sort((a, b) => a - b);

    return {
      genres: genreIds.map((gid) => labels[gid]).filter(Boolean).slice(0, 6),
      gameModes: gameModeIds.map((gid) => labels[gid]).filter(Boolean).slice(0, 4),
      franchise: franchiseIds.map((gid) => labels[gid]).filter(Boolean).slice(0, 3).join(", "),
      developer: developerIds.map((gid) => labels[gid]).filter(Boolean)[0] || "",
      publisher: publisherIds.map((gid) => labels[gid]).filter(Boolean)[0] || "",
      maxPlayers: maxPlayersClaim.length ? Math.max(...maxPlayersClaim) : 0,
      year: years[0] || 0,
      wikidataId: id
    };
  }

  function readCacheEntry(key) {
    if (memory.has(key)) return memory.get(key);
    const data = loadCache();
    const entry = data[key];
    if (!entry || Date.now() - (entry.at || 0) > TTL) return null;
    memory.set(key, entry.value);
    return entry.value;
  }

  function writeCacheEntry(key, value) {
    memory.set(key, value);
    const data = loadCache();
    data[key] = { at: Date.now(), value };
    saveCache();
  }

  /* Enrich a single title. Never throws, never prompts, resolves with the
     fields that could be found (possibly none). */
  async function enrich(title, platform, options) {
    const opts = options || {};
    const clean = String(title || "").trim();
    if (!clean) return null;
    const lang = opts.lang || "en";
    const key = lang + "|" + normalize(clean);
    const cached = readCacheEntry(key);
    if (cached) return cached;

    const fallbackLang = lang === "ar" ? "en" : "en";
    const work = (async () => {
      const [facts, summary] = await Promise.all([
        wikidataFacts(clean, lang),
        wikiSummary(clean, lang).then((result) => result || (fallbackLang !== lang ? wikiSummary(clean, fallbackLang) : null))
      ]);
      const record = {
        source: "auto",
        title: clean,
        overview: summary && summary.overview ? summary.overview : "",
        genres: (facts && facts.genres) || [],
        gameModes: (facts && facts.gameModes) || [],
        franchise: (facts && facts.franchise) || "",
        developer: (facts && facts.developer) || "",
        publisher: (facts && facts.publisher) || "",
        maxPlayers: (facts && facts.maxPlayers) || 0,
        year: (facts && facts.year) || 0,
        wikiUrl: summary && summary.page ? summary.page : "",
        image: summary && summary.image ? summary.image : ""
      };
      const hasData = record.overview || record.genres.length || record.gameModes.length || record.franchise || record.developer || record.publisher || record.maxPlayers || record.year;
      return hasData ? record : null;
    })();

    const result = await Promise.race([work, timeout(opts.timeout || 9000)]);
    if (result) writeCacheEntry(key, result);
    return result;
  }

  function clearCache() {
    memory.clear();
    cache = {};
    try { localStorage.removeItem(CACHE_KEY); } catch (_) { /* ignore */ }
  }

  function cacheSize() {
    return Object.keys(loadCache()).length;
  }

  window.RomShelfMeta = { enrich, clearCache, cacheSize, normalize };
})();
