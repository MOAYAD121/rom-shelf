/* ROM Shelf — LaunchBox GamesDB catalog helpers.
 *
 * Pure functions, no DOM. Used by the Classics Catalog view and by unit tests.
 * The bundled snapshot is generated from LaunchBox's official metadata export;
 * runtime code never needs a LaunchBox API request.
 */
(function (root, factory) {
  "use strict";
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.LaunchBox = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const IMAGE_BASE = "https://images.launchbox-app.com/";
  const GAME_BASE = "https://gamesdb.launchbox-app.com/games/details/";
  const SEARCH_BASE = "https://gamesdb.launchbox-app.com/games/results/";

  const IMAGE_TYPES = {
    BOX_FRONT: "Box - Front",
    BOX_FRONT_RECONSTRUCTED: "Box - Front - Reconstructed",
    BOX_BACK: "Box - Back",
    CLEAR_LOGO: "Clear Logo",
    SCREENSHOT_TITLE: "Screenshot - Game Title",
    SCREENSHOT_GAMEPLAY: "Screenshot - Gameplay",
    FANART_BACKGROUND: "Fanart - Background",
    BANNER: "Banner",
    FANART_CART_FRONT: "Fanart - Cart - Front",
    CART_FRONT: "Cart - Front",
    DISC: "Disc",
    BOX_3D: "Box - 3D",
    BOX_SPINE: "Box - Spine",
    FLYER_FRONT: "Advertisement Flyer - Front",
    FANART_BOX_FRONT: "Fanart - Box - Front",
    CART_3D: "Cart - 3D"
  };

  const PLATFORMS = {
    ps1: ["sony playstation", "playstation", "psx", "ps1"],
    ps2: ["sony playstation 2", "playstation 2", "ps2"],
    ps3: ["sony playstation 3", "playstation 3", "ps3"],
    ps4: ["sony playstation 4", "playstation 4", "ps4"],
    ps5: ["sony playstation 5", "playstation 5", "ps5"],
    psp: ["sony psp", "sony playstation portable", "playstation portable", "psp"],
    psvita: ["sony psvita", "playstation vita", "ps vita", "vitai", "psvita"],
    nes: ["nintendo entertainment system", "nes", "famicom"],
    snes: ["super nintendo entertainment system", "snes", "super famicom"],
    gba: ["nintendo game boy advance", "game boy advance", "gba"],
    gbc: ["nintendo game boy color", "game boy color", "gbc"],
    gb: ["nintendo game boy", "game boy", "gb"],
    n64: ["nintendo 64", "n64"],
    gamecube: ["nintendo gamecube", "gamecube", "gc", "game cube"],
    wii: ["nintendo wii", "wii"],
    wiiu: ["nintendo wii u", "wii u", "wiiu"],
    "3ds": ["nintendo 3ds", "3ds"],
    switch: ["nintendo switch", "switch"],
    ds: ["nintendo ds", "ds"],
    sms: ["sega master system", "master system"],
    gamegear: ["sega game gear", "game gear"],
    segacd: ["sega cd", "mega cd", "sega mega cd"],
    neogeo: ["snk neo geo aes", "neo geo aes", "neo geo", "neogeo"],
    tgcd: ["nec turbografx cd", "turbo grafx cd", "tg cd"],
    tg16: ["nec turbografx 16", "turbo grafx 16", "tg 16"],
    "3do": ["3do interactive multiplayer", "3do"],
    cdi: ["philips cd i", "cd i"],
    "32x": ["sega 32x", "32x"],
    dreamcast: ["sega dreamcast", "dreamcast", "dc"],
    sega: ["sega genesis", "mega drive", "genesis", "megadrive"],
    saturn: ["sega saturn", "saturn"],
    xbox: ["xbox", "original xbox"],
    xbox360: ["xbox 360", "xbox360"],
    xboxone: ["xbox one", "xboxone"],
    pc: ["pc", "windows"],
    msx: ["microsoft msx", "msx"],
    msx2: ["microsoft msx2", "msx2"],
    msx2plus: ["microsoft msx2+", "msx2+", "msx2 plus"]
  };

  const REGION_ALIASES = {
    usa: "USA",
    us: "USA",
    ntsc: "USA",
    northamerica: "USA",
    europe: "Europe",
    eu: "Europe",
    pal: "Europe",
    japan: "Japan",
    jp: "Japan",
    world: "World",
    worldwide: "World",
    korea: "Korea",
    china: "China",
    taiwan: "Taiwan",
    brazil: "Brazil",
    germany: "Germany",
    france: "France",
    spain: "Spain",
    italy: "Italy",
    australia: "Australia",
    canada: "Canada",
    russia: "Russia",
    asia: "Asia"
  };

  const STOP_WORDS = new Set([
    "the", "a", "an", "and", "of", "for", "in", "to", "with", "edition",
    "remastered", "goty", "game", "year", "definitive", "ultimate", "complete",
    "deluxe", "standard", "collector", "collectors", "limited", "special"
  ]);

  // One shared collator keeps sorting the 190k+ game snapshot fast.
  const TITLE_COLLATOR = typeof Intl !== "undefined" && Intl.Collator
    ? new Intl.Collator("en", { sensitivity: "base", numeric: true })
    : null;

  function compareTitles(a, b) {
    const left = String(a == null ? "" : a);
    const right = String(b == null ? "" : b);
    return TITLE_COLLATOR ? TITLE_COLLATOR.compare(left, right) : left.localeCompare(right);
  }

  function decode(value) {
    const text = String(value == null ? "" : value).trim();
    try {
      return decodeURIComponent(text.replace(/\+/g, " "));
    } catch (_) {
      return text.replace(/\+/g, " ");
    }
  }

  function slug(value) {
    return String(value || "")
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLocaleLowerCase("en-US")
      .replace(/[^a-z0-9]+/g, "")
      .trim();
  }

  // slug() drops punctuation, so "MSX2+" would collide with "MSX2".
  const PLATFORM_NAME_OVERRIDES = {
    "microsoft msx2+": "msx2plus",
    "msx2+": "msx2plus",
    "msx2 plus": "msx2plus"
  };

  // Pre-index every alias once: platform filters used to walk all 36 platform
  // definitions for every one of the 190k games on each filter change.
  const PLATFORM_ALIAS_LOOKUP = (() => {
    const map = new Map();
    for (const [id, aliases] of Object.entries(PLATFORMS)) {
      // First definition wins (same behaviour as the old linear scan;
      // "microsoft msx2+" slugifies to the same key as "microsoft msx2").
      for (const alias of aliases) {
        const key = slug(alias);
        if (!map.has(key)) map.set(key, id);
      }
    }
    return map;
  })();

  /** Normalize a platform name or short id to the app's canonical id. */
  function normalizePlatform(value) {
    const name = String(value || "").trim().toLocaleLowerCase("en-US");
    if (PLATFORM_NAME_OVERRIDES[name]) return PLATFORM_NAME_OVERRIDES[name];
    const key = slug(value);
    if (!key) return "";
    return PLATFORM_ALIAS_LOOKUP.get(key) || key;
  }

  /** Remove ROM filename conventions: path, extension, region, revision, disc tags. */
  function cleanRomTitle(value) {
    let title = decode(value).replace(/\\/g, "/").split("/").pop() || "";
    title = title.replace(/\.[a-z0-9]{2,5}$/i, "");
    title = title.replace(/[\(\[][^\)\]]*?(rev|alt|alternate|beta|proto|hack|mod|charset|crc|md5|disc|disk|region|free|nondrm|no[\s-]?drm)[^\)\]]*[\)\]]/gi, " ");
    title = title.replace(/[\(\[][^\)\]]*[\)\]]/g, " ");
    title = title.replace(/[\{\}][^\{\}]*[\{\}]/g, " ");
    title = title.replace(/\s*[-–—]\s*(rev|alt|disc|disk)\b.*$/i, " ");
    title = title.replace(/[_-]+/g, " ").replace(/\s+/g, " ").trim();
    return title;
  }

  /** Index/search key. Accent-insensitive, punctuation-insensitive, stable. */
  function normalizeTitle(value) {
    return cleanRomTitle(value)
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLocaleLowerCase("en-US")
      .replace(/[^a-z0-9\u0600-\u06ff]+/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  function tokens(value) {
    return normalizeTitle(value).split(" ").filter((token) => token && !STOP_WORDS.has(token));
  }

  function regionFromTitle(value) {
    const text = decode(value);
    const tags = text.match(/[\(\[][^\)\]]*[\)\]]/g) || [];
    for (const tag of tags) {
      const inner = tag.slice(1, -1).toLocaleLowerCase("en-US");
      if (/usa\s*&\s*europe|usa\s*\/\s*europe/.test(inner)) return "USA";
      const match = inner.match(/\b(usa|us|europe|eu|pal|japan|jp|world|worldwide|korea|china|taiwan|brazil|germany|france|spain|italy|australia|canada|russia|asia|northamerica)\b/);
      if (match && REGION_ALIASES[match[1]]) return REGION_ALIASES[match[1]];
    }
    return "";
  }

  function discFromTitle(value) {
    const match = decode(value).match(/\b(dis[ck])\s*(\d+)\s*(?:of\s*\d+)?\b/i);
    return match ? Number(match[2]) : 0;
  }

  function imageUrl(fileName, full) {
    const name = String(fileName || "").trim();
    if (!name) return "";
    if (/^https?:\/\//i.test(name)) return name;
    return IMAGE_BASE + encodeURIComponent(name);
  }

  /** Direct game page; use the verified GamesDB id when the record has one. */
  function gameUrl(game) {
    const id = game && typeof game === "object" ? (game.gamesDbId || game.id) : game;
    return id ? GAME_BASE + encodeURIComponent(String(id)) : "";
  }

  /** Search results for games whose GamesDB id could not be verified. */
  function gameSearchUrl(title) {
    return title ? SEARCH_BASE + encodeURIComponent(String(title)) : "";
  }

  function yearOf(game) {
    const raw = game && (game.year || game.releaseYear || game.releaseDate);
    const match = String(raw || "").match(/\b(19\d{2}|20\d{2})\b/);
    return match ? Number(match[1]) : 0;
  }

  function platformLabel(game) {
    if (!game) return "";
    if (game.platformName) return String(game.platformName).trim();
    if (game.platform && typeof game.platform === "object") return String(game.platform.name || "").trim();
    return String(game.platform || "").trim();
  }

  function buildIndex(games) {
    const byKey = new Map();
    const byId = new Map();
    for (const game of games || []) {
      const id = String(game.id || game.gameKey || "");
      if (!id) continue;
      const normalized = normalizeTitle(game.title || game.name);
      const platform = normalizePlatform(game.platform || game.platformName);
      byId.set(id, game);
      byKey.set(platform + "|" + normalized, game);
      if (!byKey.has(normalized)) byKey.set(normalized, game);
      for (const alt of game.alternates || game.alternativeNames || []) {
        const altName = typeof alt === "string" ? alt : alt.name;
        const key = normalizeTitle(altName);
        if (!key) continue;
        byKey.set(platform + "|" + key, game);
        if (!byKey.has(key)) byKey.set(key, game);
      }
    }
    return { byKey, byId, games: games || [] };
  }

  function lookup(index, title, platform) {
    if (!index) return null;
    const normalized = normalizeTitle(title);
    const id = platform ? normalizePlatform(platform) + "|" + normalized : normalized;
    return index.byKey.get(id) || index.byKey.get(normalized) || null;
  }

  function optionSet(games, key) {
    const counts = new Map();
    for (const game of games || []) {
      const values = key === "platform" ? [platformLabel(game)] : (game[key] || []);
      for (const value of [].concat(values)) {
        const name = String(value || "").trim();
        if (!name) continue;
        counts.set(name, (counts.get(name) || 0) + 1);
      }
    }
    return Array.from(counts, ([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count || compareTitles(a.name, b.name));
  }

  function platformOptions(games) {
    const counts = new Map();
    const ids = new Map();
    for (const game of games || []) {
      const name = platformLabel(game);
      if (!name) continue;
      let id = ids.get(name);
      if (id === undefined) {
        id = normalizePlatform(name);
        ids.set(name, id);
      }
      if (!id) continue;
      if (!counts.has(id)) counts.set(id, { id, name, count: 0 });
      counts.get(id).count += 1;
    }
    return Array.from(counts.values()).sort((a, b) => compareTitles(a.name, b.name));
  }

  // Normalising 190k titles on every keystroke was the biggest search cost;
  // cache each game's searchable haystack lazily (WeakMap = GC friendly).
  const TITLE_HAYSTACK_CACHE = typeof WeakMap !== "undefined" ? new WeakMap() : null;
  function titleHaystack(game) {
    if (!game || typeof game !== "object") return "";
    if (TITLE_HAYSTACK_CACHE) {
      const cached = TITLE_HAYSTACK_CACHE.get(game);
      if (cached !== undefined) return cached;
    }
    const value = normalizeTitle([
      game.title,
      game.name,
      ...(game.alternates || game.alternativeNames || []).map((alt) => typeof alt === "string" ? alt : alt.name)
    ].join(" "));
    if (TITLE_HAYSTACK_CACHE) TITLE_HAYSTACK_CACHE.set(game, value);
    return value;
  }

  function matchesQuery(game, query) {
    if (!query) return true;
    const wanted = tokens(query);
    if (!wanted.length) return normalizeTitle(game.title || game.name).includes(normalizeTitle(query));
    // The split catalog index ships a pre-normalized haystack in `n`.
    const haystack = game && typeof game.n === "string" ? game.n : titleHaystack(game);
    return wanted.every((token) => haystack.includes(token));
  }

  /** Normalize a single value or set of values into a lowercase lookup set. */
  function wantedSet(value) {
    const set = new Set();
    if (value == null) return set;
    const values = typeof value === "string" || typeof value === "number"
      ? [value]
      : Array.from(value);
    for (const item of values) {
      const text = String(item == null ? "" : item).trim();
      if (!text || text.toLowerCase() === "all") continue;
      set.add(text.toLocaleLowerCase("en-US"));
    }
    return set;
  }

  function anyWanted(values, wanted) {
    if (!wanted.size) return true;
    return values.some((value) => wanted.has(String(value == null ? "" : value).toLocaleLowerCase("en-US")));
  }

  function ratingOf(game) {
    const raw = game && (game.rating != null ? game.rating : game.communityRating);
    return Number(raw) || 0;
  }

  function votesOf(game) {
    const raw = game && (game.votes != null ? game.votes : game.totalVotes);
    return Number(raw) || 0;
  }

  function titleOf(game) {
    return String((game && (game.title || game.name)) || "");
  }

  /** Download source names from either the full rows or the compact index. */
  function sourceNames(game) {
    if (!game) return [];
    const list = Array.isArray(game.sources) && game.sources.length
      ? game.sources.map(String)
      : (game.downloads || []).map((entry) => entry && entry.sourceName).filter(Boolean).map(String);
    return list.filter((name, index) => name && list.indexOf(name) === index);
  }

  const PLATFORM_ID_CACHE = typeof WeakMap !== "undefined" ? new WeakMap() : null;
  function gamePlatformKey(game) {
    if (!game || typeof game !== "object") return normalizePlatform(platformLabel(game));
    if (PLATFORM_ID_CACHE) {
      const cached = PLATFORM_ID_CACHE.get(game);
      if (cached !== undefined) return cached;
    }
    const value = normalizePlatform(platformLabel(game));
    if (PLATFORM_ID_CACHE) PLATFORM_ID_CACHE.set(game, value);
    return value;
  }

  /** Filter + sort the in-memory snapshot. Search is token indexed by normalizeTitle. */
  function queryGames(games, options) {
    const opts = options || {};
    const q = String(opts.q || "").trim();
    const platforms = wantedSet(opts.platforms);
    const singlePlatform = wantedSet(opts.platform);
    singlePlatform.forEach((value) => platforms.add(normalizePlatform(value)));
    const genres = wantedSet(opts.genres);
    wantedSet(opts.genre).forEach((value) => genres.add(value));
    const developers = wantedSet(opts.developers);
    const publishers = wantedSet(opts.publishers);
    const sources = wantedSet(opts.sources);
    // Normalise the query once instead of inside matchesQuery for every row.
    const queryTokens = q ? tokens(q) : [];
    const rawQuery = q && !queryTokens.length ? normalizeTitle(q) : "";
    const results = (games || []).filter((game) => {
      if (platforms.size && !platforms.has(gamePlatformKey(game))) return false;
      if (genres.size && !anyWanted(game.genres || [], genres)) return false;
      if (developers.size && !developers.has(String(game.developer || "").toLocaleLowerCase("en-US"))) return false;
      if (publishers.size && !publishers.has(String(game.publisher || "").toLocaleLowerCase("en-US"))) return false;
      if (sources.size && !anyWanted(sourceNames(game), sources)) return false;
      if (opts.year && yearOf(game) !== Number(opts.year)) return false;
      if (q) {
        if (queryTokens.length) {
          const haystack = game && typeof game.n === "string" ? game.n : titleHaystack(game);
          if (!queryTokens.every((token) => haystack.includes(token))) return false;
        } else if (!normalizeTitle(game.title || game.name).includes(rawQuery)) {
          return false;
        }
      }
      return true;
    });
    const sort = opts.sort || "popularity";
    // The split catalog index ships pre-sorted by popularity (votes, rating,
    // title), so the default sort — and every search that keeps it — needs no
    // 190k-row sort on the client.
    if (sort === "popularity" && opts.presorted) return results;
    return results.slice().sort((a, b) => {
      if (sort === "popularity") {
        return votesOf(b) - votesOf(a) || ratingOf(b) - ratingOf(a) || compareTitles(titleOf(a), titleOf(b));
      }
      if (sort === "newest" || sort === "year") {
        return yearOf(b) - yearOf(a) || compareTitles(titleOf(a), titleOf(b));
      }
      if (sort === "oldest") {
        return (yearOf(a) || 9999) - (yearOf(b) || 9999) || compareTitles(titleOf(a), titleOf(b));
      }
      if (sort === "rating") {
        return ratingOf(b) - ratingOf(a) || votesOf(b) - votesOf(a) || compareTitles(titleOf(a), titleOf(b));
      }
      if (sort === "rating-asc") {
        return (ratingOf(a) || 99) - (ratingOf(b) || 99) || compareTitles(titleOf(a), titleOf(b));
      }
      if (sort === "title-desc") {
        return compareTitles(titleOf(b), titleOf(a));
      }
      return compareTitles(titleOf(a), titleOf(b));
    });
  }

  function paginate(items, page, pageSize) {
    const size = Math.max(1, Number(pageSize) || 40);
    const total = (items || []).length;
    const count = Math.ceil(total / size);
    const current = Math.max(1, Math.min(Number(page) || 1, count || 1));
    const start = (current - 1) * size;
    return {
      items: (items || []).slice(start, start + size),
      page: current,
      pages: count,
      total,
      hasMore: start + size < total
    };
  }

  function titleSimilarity(a, b) {
    const left = tokens(a);
    const right = new Set(tokens(b));
    if (!left.length || !right.size) return 0;
    const shared = left.filter((token) => right.has(token)).length;
    return shared / Math.max(left.length, right.size);
  }

  // Release-only words may appear outside the `(...)`/`[...]` tags. They are
  // NOT part of game identity. Sequel numbers, subtitles, `Yoshi's Island`,
  // `Super Mario Bros. 4`, hacks and unrelated spin-offs must not leak in.
  function stripReleaseNoise(value) {
    let title = String(value || "");
    title = title
      .replace(/\b(?:rev(?:ision)?|ver(?:sion)?|v)\s*\d+(?:\.\d+)*\b/ig, " ")
      .replace(/\b(?:alt|alternate|beta|proto(?:type)?|demo|sample|trial|hack|mod|nodrm|no[\s-]?drm|free|nondrm)\b/ig, " ")
      .replace(/\b(?:U\.S\.A\.|USA|US|EUR|EU|Europe|Japan|JPN|JP|Korea|KR|Australia|AU|Brazil|BR|China|CN|Taiwan|TW|Germany|DE|France|FR|Spain|ES|Italy|IT|Canada|CA|Russia|RU|Asia|NTSC|PAL)\b/ig, " ")
      .replace(/\b(?:disc|disk|cd|dvd|side|track)\s*\d+\b/ig, " ")
      .replace(/\b(?:disc|disk|cd|dvd|side|track)\b/ig, " ");
    return title.replace(/\s+/g, " ").trim();
  }

  const RELEASE_GROUP_WORDS = new Set([
    "rev", "revision", "ver", "version", "v", "alt", "alternate", "beta", "proto", "prototype",
    "demo", "sample", "trial", "hack", "mod", "nodrm", "free", "nondrm", "repack", "patch", "fix", "hotfix",
    "usa", "us", "eur", "eu", "europe", "japan", "jpn", "jp", "korea", "kr", "australia", "au",
    "brazil", "br", "china", "cn", "taiwan", "tw", "germany", "de", "france", "fr", "spain", "es",
    "italy", "it", "canada", "ca", "russia", "ru", "asia", "ntsc", "pal", "world", "worldwide",
    "en", "fr", "de", "es", "it", "ja", "ko", "zh", "pt", "nl", "sv", "fi", "da", "no", "pl", "ru", "tr", "ar",
    "disc", "disk", "cd", "dvd", "side", "track", "a", "b", "c", "d", "e", "f", "!"
  ]);

  function normalizeExactTitle(value) {
    return String(value || "")
      .replace(/\.[a-z0-9]{2,5}$/i, "")
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLocaleLowerCase("en-US")
      .replace(/[^a-z0-9\u0600-\u06ff]+/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  function isReleaseGroup(inner) {
    const raw = String(inner || "").trim();
    if (!raw) return true;
    if (/^(?:v\s*)?\d+(?:\.\d+)*$/i.test(raw)) return true;
    if (/^\d{4}[-.\s]\d{1,2}[-.\s]\d{1,2}$/.test(raw)) return true;
    const words = normalizeExactTitle(raw).split(" ").filter(Boolean);
    return words.length > 0 && words.every((word) => RELEASE_GROUP_WORDS.has(word) || /^\d+$/.test(word));
  }

  function stripReleaseGroups(value) {
    return String(value || "").replace(/\(([^()]*)\)|\[([^\[\]]*)\]|\{([^{}]*)\}/g, (match, paren, bracket, brace) => {
      const inner = paren !== undefined ? paren : (bracket !== undefined ? bracket : brace);
      return isReleaseGroup(inner) ? " " : match;
    });
  }

  /** True only when the candidate is the SAME base game, not a sequel/suffix. */
  function matchesGameTitle(wantedName, candidate, alternatives) {
    const candidateName = normalizeExactTitle(stripReleaseNoise(stripReleaseGroups(candidate)));
    if (!candidateName) return false;
    const names = [wantedName].concat(alternatives || []);
    return names.some((name) => {
      const wanted = normalizeExactTitle(stripReleaseNoise(stripReleaseGroups(name)));
      return Boolean(wanted) && wanted === candidateName;
    });
  }

  /** Aggregate indexed download rows that belong to one LaunchBox game. */
  function downloadsForGame(game, items, options) {
    const opts = options || {};
    const gamePlatform = normalizePlatform(game.platform || game.platformName || game.system);
    const altNames = (game.alternates || game.alternativeNames || []).map((alt) => typeof alt === "string" ? alt : alt.name);
    const names = [game.title, game.name, game.baseTitle].concat(altNames).filter(Boolean);
    const matches = (items || []).filter((item) => {
      if (!item) return false;
      if (item.itemKind === "dlc" || item.itemKind === "update") return false;
      const itemPlatform = normalizePlatform(item.platform || item.detectedPlatform || item.system);
      if (gamePlatform && itemPlatform && gamePlatform !== itemPlatform) return false;
      const rawTitle = item.title || item.filename;
      const itemTitle = cleanRomTitle(rawTitle);
      const normalizedItem = normalizeTitle(itemTitle);
      if (!normalizedItem) return false;
      // Do not use substring/startsWith/token-fuzzy matching here. A base
      // game title must not pull in sequels, alternate bases or unrelated
      // spin-offs. `matchesGameTitle` strips release noise only.
      return names.some((name) => matchesGameTitle(name, rawTitle));
    });
    const sorted = matches.slice().sort((a, b) => {
      const discA = discFromTitle(a.title) || 99;
      const discB = discFromTitle(b.title) || 99;
      if (discA !== discB) return discA - discB;
      const rank = { USA: 0, Europe: 1, World: 2 };
      const rankOf = (item) => {
        const value = rank[regionFromTitle(item.title)];
        return value === undefined ? 3 : value;
      };
      return rankOf(a) - rankOf(b);
    });
    const seen = new Set();
    const unique = sorted.filter((item) => {
      const uris = (item.uris || []).map((uri) => String(uri)).join("|");
      const key = normalizeTitle(item.title || item.filename) + "|" +
        normalizePlatform(item.platform || item.detectedPlatform || item.system) + "|" + uris;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
    if (opts.region && opts.region !== "All") {
      const filtered = unique.filter((item) => regionFromTitle(item.title) === opts.region);
      if (filtered.length) return filtered;
    }
    return unique;
  }

  /** Keep every disc of a multi-disc release together in the details list. */
  function groupDiscs(items) {
    const groups = new Map();
    for (const item of items || []) {
      const disc = discFromTitle(item.title) || 0;
      const key = disc || 0;
      if (!groups.has(key)) groups.set(key, { disc, label: disc ? "Disc " + disc : "", items: [] });
      groups.get(key).items.push(item);
    }
    return Array.from(groups.values()).sort((a, b) => (a.disc || 99) - (b.disc || 99));
  }

  function debounce(fn, wait) {
    let timer = 0;
    return function debounced() {
      const args = arguments;
      if (typeof clearTimeout === "function") clearTimeout(timer);
      const set = typeof setTimeout === "function" ? setTimeout : (fn0, ms) => root.setTimeout(fn0, ms);
      timer = set(() => fn.apply(null, args), wait);
    };
  }

  /** Extract image URLs by type from a raw gameImages array. */
  function getImagesByType(gameImages, typeName) {
    const images = [];
    for (const img of gameImages || []) {
      if (img.imageTypeName === typeName && img.fullGameImageFileName) {
        images.push(IMAGE_BASE + encodeURIComponent(img.fullGameImageFileName));
      }
    }
    return images;
  }

  /** Read one of the flattened snapshot media fields as full image URLs. */
  function snapshotImages(game, key) {
    const value = game && game[key];
    if (!value) return [];
    const list = Array.isArray(value) ? value : [value];
    return list
      .map((entry) => imageUrl(entry && typeof entry === "object" ? (entry.fileName || entry.name || "") : entry))
      .filter(Boolean);
  }

  const EXTRA_MEDIA_MAP = {
    gameplay: "screenshotGameplay",
    banner: "banner",
    fanart: "fanartBackground",
    cartArt: "cartArt",
    disc: "disc",
    cartFront: "cartFront",
    boxSpine: "boxSpine",
    fanartBox: "fanartBoxFront",
    boxFront: "boxFront",
    clearLogo: "clearLogo",
    titleShot: "screenshotTitle"
  };

  /** Merge the lazy-loaded GamesDB media supplement into a snapshot game. */
  function withExtraMedia(game) {
    const media = typeof window !== "undefined" && window.CLASSICS_MEDIA ? window.CLASSICS_MEDIA : null;
    if (!media) return game || {};
    const dbKey = game && game.gamesDbId != null ? String(game.gamesDbId) : "";
    const idKey = game && game.id != null ? String(game.id) : "";
    const safeLookup = (k) => (k && k !== "__art" && k !== "__byTitle" && Object.prototype.hasOwnProperty.call(media, k)) ? media[k] : null;
    const extra = safeLookup(dbKey) || safeLookup(idKey);
    if (!extra) return game || {};
    const merged = Object.assign({}, game || {});
    const providerMode = !!(game && (game.__source === "providers" || (Array.isArray(game.__providers) && game.__providers.length)));
    for (const [sourceKey, targetKey] of Object.entries(EXTRA_MEDIA_MAP)) {
      const values = extra[sourceKey];
      if (!Array.isArray(values) || !values.length) continue;
      const current = Array.isArray(merged[targetKey]) ? merged[targetKey] : (merged[targetKey] ? [merged[targetKey]] : []);
      // The provider chain owns the visible media. Local LaunchBox extras must
      // only fill a field that the provider did not supply at all; otherwise
      // old LaunchBox logos/screenshots would reappear beside provider art.
      if (providerMode && current.length) continue;
      merged[targetKey] = [...new Set(current.concat(values))];
    }
    return merged;
  }

  /** Prefer the raw API gameImages, then the bundled snapshot's flattened field. */
  function mediaOf(game, typeName, key) {
    const merged = withExtraMedia(game);
    const fromApi = getImagesByType(merged && merged.gameImages, typeName);
    return fromApi.length ? fromApi : snapshotImages(merged, key);
  }

  /** Only real box art: Box - Front first, then Box - Front - Reconstructed. */
  function getBoxFront(game) {
    return [
      ...mediaOf(game, IMAGE_TYPES.BOX_FRONT, "boxFront"),
      ...mediaOf(game, IMAGE_TYPES.BOX_FRONT_RECONSTRUCTED, "boxFrontReconstructed")
    ];
  }

  /** Flat 2D reconstruction only (no 3D box render). */
  function getBoxFrontReconstructed(game) {
    return mediaOf(game, IMAGE_TYPES.BOX_FRONT_RECONSTRUCTED, "boxFrontReconstructed");
  }

  /** Get clear logo images. */
  function getClearLogo(game) {
    return mediaOf(game, IMAGE_TYPES.CLEAR_LOGO, "clearLogo");
  }

  /** Get screenshot - game title images. */
  function getScreenshotTitle(game) {
    return mediaOf(game, IMAGE_TYPES.SCREENSHOT_TITLE, "screenshotTitle");
  }

  /** Get screenshot - gameplay images. */
  function getScreenshotGameplay(game) {
    return mediaOf(game, IMAGE_TYPES.SCREENSHOT_GAMEPLAY, "screenshotGameplay");
  }

  /** Get fanart background images. */
  function getFanartBackground(game) {
    return mediaOf(game, IMAGE_TYPES.FANART_BACKGROUND, "fanartBackground");
  }

  /** Get banner images (falls back to fanart in the UI when absent). */
  function getBanner(game) {
    return mediaOf(game, IMAGE_TYPES.BANNER, "banner");
  }

  /** Get box spine images. */
  function getBoxSpine(game) {
    return mediaOf(game, IMAGE_TYPES.BOX_SPINE, "boxSpine");
  }

  /** Get cart-front images. */
  function getCartFront(game) {
    return mediaOf(game, IMAGE_TYPES.CART_FRONT, "cartFront");
  }

  /** Get small fanart cart-front art used in the hero's empty side. */
  function getFanartCartFront(game) {
    return mediaOf(game, IMAGE_TYPES.FANART_CART_FRONT, "cartArt");
  }

  /** Disc art is the fallback when no cart fanart exists. */
  function getDisc(game) {
    return mediaOf(game, IMAGE_TYPES.DISC, "disc");
  }

  /** Cover art is strictly Box - Front or Box - Front - Reconstructed. */
  function coverUrl(game) {
    return getBoxFront(game)[0] || "";
  }

  /* The bundled art index was generated from GamesDB URLs, so a few punctuation
     marks survive in its keys as "xNN" (an apostrophe is "x27", "+" is "x2b")
     while the rest of the punctuation and every space is dropped. Looking only
     for the plain normalized key therefore missed every title with an
     apostrophe, such as "Majora's Mask" or "Diddy's Kong Quest". */
  const ART_KEEP_ENCODED = /['+&.!?\u2019\u2018\u201c\u201d\u2013\u2014]/;

  function encodeArtKey(value, keepPattern) {
    let out = "";
    for (const char of String(value == null ? "" : value).toLocaleLowerCase("en-US")) {
      if (/[a-z0-9]/.test(char)) {
        out += char;
        continue;
      }
      if (keepPattern) {
        if (keepPattern.test(char)) out += "x" + char.codePointAt(0).toString(16);
        continue;
      }
      if (/\s/.test(char)) continue;
      out += "x" + char.codePointAt(0).toString(16);
    }
    return out;
  }

  /** Every key shape the bundled __art index may use for this title. */
  function artKeys(title) {
    const keys = [];
    const add = (key) => {
      if (key && keys.indexOf(key) === -1) keys.push(key);
    };
    for (const base of [String(title == null ? "" : title), cleanRomTitle(title)]) {
      add(normalizeTitle(base).replace(/\s+/g, ""));
      add(encodeArtKey(base, null));
      add(encodeArtKey(base, ART_KEEP_ENCODED));
    }
    return keys;
  }

  /** Exact title+platform artwork, with an id-keyed GamesDB fallback. */
  function titleArt(game) {
    const media = typeof window !== "undefined" && window.CLASSICS_MEDIA ? window.CLASSICS_MEDIA : {};
    const art = media.__art || {};
    const byTitle = media.__byTitle || {};
    const platform = String(game && game.platform || "");
    for (const key of artKeys(game && (game.baseTitle || game.title))) {
      const hit = art[platform + "|" + key] || byTitle[key];
      if (hit) return [imageUrl(typeof hit === "object" ? hit.cover : hit)];
    }
    const fallback = byTitle[String(game && game.id || "")];
    return fallback ? [imageUrl(typeof fallback === "object" ? fallback.cover : fallback)] : [];
  }

  /**
   * Ordered artwork candidates for a card or hero: real box art first, then the
   * exact GamesDB index, then cart, disc, fanart and title screenshots. Used by
   * the UI so a single dead image URL is replaced by the next real one.
   */
  function coverCandidates(game) {
    const urls = [];
    const add = (url) => {
      if (url && urls.indexOf(url) === -1) urls.push(url);
    };
    getBoxFront(game).forEach(add);
    titleArt(game).forEach(add);
    getFanartCartFront(game).forEach(add);
    getDisc(game).forEach(add);
    getFanartBackground(game).forEach(add);
    getScreenshotTitle(game).forEach(add);
    getScreenshotGameplay(game).forEach(add);
    if (game && game.cover) add(imageUrl(game.cover));
    return urls;
  }

  /**
   * Best artwork for a card. Box front and exact GamesDB art come first;
   * games without either still get real art (cart, disc, fanart or title
   * screenshot) instead of an empty cover with initials.
   */
  function displayCover(game) {
    return getBoxFront(game)[0]
      || titleArt(game)[0]
      || getFanartCartFront(game)[0]
      || getDisc(game)[0]
      || getFanartBackground(game)[0]
      || getScreenshotTitle(game)[0]
      || (game && game.cover ? imageUrl(game.cover) : "");
  }

  /** Get video URL if available. */
  function getVideoUrl(game) {
    return game && game.videoUrl ? String(game.videoUrl) : "";
  }

  /** Get platform name. */
  function getPlatformName(game) {
    if (!game) return "";
    if (game.platformName) return String(game.platformName);
    if (game.platform && typeof game.platform === "object") return String(game.platform.name || "");
    return String(game.platform || "");
  }

  /** Get genres. */
  function getGenres(game) {
    if (!game) return [];
    if (Array.isArray(game.genres) && game.genres.length) return game.genres.map(String);
    if (Array.isArray(game.gameGenres)) return game.gameGenres.map((genre) => String(genre && genre.name || "")).filter(Boolean);
    return [];
  }

  /** Get overview/description. */
  function getOverview(game) {
    return game && game.overview ? String(game.overview) : "";
  }

  /** Get the community rating on its original 5-point scale. */
  function getRating(game) {
    return ratingOf(game);
  }

  /** Get release year. */
  function getReleaseYear(game) {
    if (!game) return 0;
    if (game.year) return Number(game.year);
    if (game.releaseYear) return Number(game.releaseYear);
    if (game.releaseDate) {
      const match = String(game.releaseDate).match(/\b(19\d{2}|20\d{2})\b/);
      return match ? Number(match[1]) : 0;
    }
    return 0;
  }

  /** Get total votes. */
  function getTotalVotes(game) {
    return votesOf(game);
  }

  /** Get ESRB rating. */
  function getESRB(game) {
    if (!game) return null;
    if (game.esrb) return String(game.esrb);
    if (game.esrbRating) return String(game.esrbRating);
    if (game.gameRatings) {
      for (const rating of game.gameRatings) {
        if (rating && rating.type && String(rating.type).toLowerCase() === "esrb") {
          return String(rating.value || "");
        }
      }
    }
    return null;
  }

  /** Get PEGI rating. */
  function getPEGI(game) {
    if (!game) return null;
    if (game.pegi) return String(game.pegi);
    if (game.pegiRating) return String(game.pegiRating);
    if (game.gameRatings) {
      for (const rating of game.gameRatings) {
        if (rating && rating.type && String(rating.type).toLowerCase() === "pegi") {
          return String(rating.value || "");
        }
      }
    }
    return null;
  }

  /** Get age rating (ESRB or PEGI). */
  function getAgeRating(game) {
    return getESRB(game) || getPEGI(game) || null;
  }

  /** Get max players. */
  function getMaxPlayers(game) {
    if (!game) return null;
    if (game.maxPlayers != null) return Number(game.maxPlayers);
    if (game.maxPlayersOriginal != null) return Number(game.maxPlayersOriginal);
    if (game.players != null) return Number(game.players);
    if (game.coop != null) return Number(game.coop);
    if (game.gameModes) {
      for (const mode of game.gameModes) {
        if (mode && mode.players != null) return Number(mode.players);
      }
    }
    return null;
  }

  return {
    IMAGE_BASE,
    GAME_BASE,
    SEARCH_BASE,
    PLATFORMS,
    IMAGE_TYPES,
    decode,
    slug,
    normalizePlatform,
    cleanRomTitle,
    normalizeTitle,
    tokens,
    regionFromTitle,
    discFromTitle,
    imageUrl,
    gameUrl,
    gameSearchUrl,
    yearOf,
    platformLabel,
    buildIndex,
    lookup,
    optionSet,
    platformOptions,
    matchesQuery,
    sourceNames,
    queryGames,
    paginate,
    titleSimilarity,
    matchesGameTitle,
    stripReleaseNoise,
    downloadsForGame,
    groupDiscs,
    debounce,
    getImagesByType,
    getBoxFront,
    getBoxFrontReconstructed,
    getClearLogo,
    getScreenshotTitle,
    getScreenshotGameplay,
    getFanartBackground,
    getBanner,
    getBoxSpine,
    getCartFront,
    getFanartCartFront,
    getDisc,
    withExtraMedia,
    artKeys,
    titleArt,
    coverCandidates,
    displayCover,
    coverUrl,
    getVideoUrl,
    getPlatformName,
    getGenres,
    getOverview,
    getRating,
    getReleaseYear,
    getTotalVotes,
    getESRB,
    getPEGI,
    getAgeRating,
    getMaxPlayers
  };
});
