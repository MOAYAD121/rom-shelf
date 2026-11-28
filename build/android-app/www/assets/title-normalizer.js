/* ROM Shelf — title normalizer and content classifier.
 *
 * Pure functions, no DOM. Usable as `window.TitleNormalizer` in the app and as
 * a CommonJS module in the unit tests.
 */
(function (root, factory) {
  "use strict";
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.TitleNormalizer = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const ROMAN_TO_NUMBER = {
    i: 1, ii: 2, iii: 3, iv: 4, v: 5, vi: 6, vii: 7, viii: 8, ix: 9, x: 10,
    xi: 11, xii: 12, xiii: 13, xiv: 14, xv: 15, xvi: 16, xvii: 17, xviii: 18,
    xix: 19, xx: 20
  };

  const STOP_WORDS = new Set([
    "the", "edition", "remastered", "goty", "game", "year", "definitive",
    "ultimate", "complete", "deluxe", "standard", "collector", "collectors",
    "limited", "special", "essential"
  ]);

  const DLC_MARKER = /\b(dlc|add[-\s]?on|expansion|weapon\s+set|additional\s+character|character\s*:|character\s+pack|costume|skin\s+pack|map\s+pack|season\s+pass|extra\s+content|bonus\s+content|story\s+pack|content\s+pack)\b/i;
  const UPDATE_MARKER = /\b(update|patch|hotfix|firmware|title\s+update|ver\.?\s*\d+|\bv\d+(?:\.\d+)+\b)\b/i;

  const PLATFORM_PATTERNS = [
    ["psvita", /\b(ps\s*vita|psvita|psv|playstation\s*vita)\b/i],
    ["ps2", /\b(ps2|playstation\s*2|play\s?station\s*2)\b/i],
    ["ps3", /\b(ps3|playstation\s*3)\b/i],
    ["ps4", /\b(ps4|playstation\s*4)\b/i],
    ["ps5", /\b(ps5|playstation\s*5)\b/i],
    ["psp", /\b(psp|playstation\s*portable)\b/i],
    ["ps1", /\b(ps1|psx|playstation)\b/i],
    ["switch", /\b(switch|nintendo\s*switch|ns)\b/i],
    ["3ds", /\b(3ds|nintendo\s*3ds)\b/i],
    ["wiiu", /\b(wii\s*u|wiiu)\b/i],
    ["wii", /\b(wii)\b/i],
    ["gamecube", /\b(gamecube|game\s*cube|ngc)\b/i],
    ["n64", /\b(n64|nintendo\s*64)\b/i],
    ["snes", /\b(snes|super\s*nintendo)\b/i],
    ["nes", /\b(nes|nintendo\s*entertainment)\b/i],
    ["gba", /\b(gba|game\s*boy\s*advance)\b/i],
    ["xbox360", /\b(xbox\s*360|xb360)\b/i],
    ["xboxone", /\b(xbox\s*one|xbox\s*series)\b/i],
    ["xbox", /\b(xbox)\b/i],
    ["dreamcast", /\b(dreamcast)\b/i],
    ["sega", /\b(genesis|mega\s*drive|sega)\b/i],
    ["pc", /\b(pc|windows|win32|steam|gog|repack)\b/i]
  ];

  function stripBrackets(value) {
    return String(value || "")
      .replace(/\[[^\]]*\]/g, " ")
      .replace(/\([^)]*\)/g, " ")
      .replace(/\{[^}]*\}/g, " ");
  }

  function normalizeSegment(segment) {
    return String(segment || "")
      .toLocaleLowerCase("en-US")
      .replace(/[^\p{L}\p{N}]+/gu, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  function tokenize(value) {
    const matches = String(value || "").match(/[\p{L}\p{N}]+/gu);
    return matches ? matches.map((token) => token.toLocaleLowerCase("en-US")) : [];
  }

  function mapRomans(tokens) {
    return tokens.map((token) => (
      Object.prototype.hasOwnProperty.call(ROMAN_TO_NUMBER, token)
        ? String(ROMAN_TO_NUMBER[token])
        : token
    ));
  }

  function dedupeSequential(tokens) {
    return tokens.filter((token, index) => index === 0 || token !== tokens[index - 1]);
  }

  function removeStopWords(tokens) {
    const kept = [];
    const removed = [];
    tokens.forEach((token) => {
      if (STOP_WORDS.has(token)) removed.push(token);
      else kept.push(token);
    });
    return { tokens: kept, stopWords: removed };
  }

  function extractSequel(tokens) {
    for (const token of tokens) {
      if (/^\d{1,2}$/.test(token)) {
        const number = Number(token);
        if (number >= 1 && number <= 20) return number;
      }
    }
    return 1;
  }

  function detectPlatform(rawTitle) {
    const value = String(rawTitle || "");
    for (const [id, pattern] of PLATFORM_PATTERNS) {
      if (pattern.test(value)) return id;
    }
    return "";
  }

  /** Classify an item before any cleaning so markers inside `(...)` still count. */
  function classifyItemKind(rawTitle) {
    const value = String(rawTitle || "");
    if (DLC_MARKER.test(value)) return "dlc";
    if (UPDATE_MARKER.test(value)) return "update";
    return "base";
  }

  function splitSegments(value) {
    return String(value || "")
      .split(/\s*[-:|/_\u2013\u2014]+\s*/)
      .map((part) => part.trim())
      .filter(Boolean);
  }

  /**
   * @returns {{rawTitle:string, cleanTitle:string, baseGameKey:string,
   *   tokens:string[], baseTokens:string[], sequelNumber:number,
   *   itemKind:'base'|'dlc'|'update', stopWords:string[], platform:string}}
   */
  function normalizeTitle(rawTitle) {
    const raw = String(rawTitle || "").trim();
    const itemKind = classifyItemKind(raw);
    const platform = detectPlatform(raw);
    const segments = splitSegments(stripBrackets(raw));
    const baseSegments = segments.slice();

    if (itemKind === "dlc" || itemKind === "update") {
      const marker = itemKind === "dlc" ? DLC_MARKER : UPDATE_MARKER;
      const suffixIndex = segments.findIndex((segment, index) => index > 0 && marker.test(segment));
      if (suffixIndex > 0) baseSegments.length = suffixIndex;
    }

    const allTokens = dedupeSequential(mapRomans(tokenize(segments.join(" "))));
    const titleTokens = dedupeSequential(mapRomans(tokenize(baseSegments.join(" "))));
    const cleanedAll = removeStopWords(allTokens);
    const cleanedBase = removeStopWords(titleTokens);

    const cleanTitle = cleanedAll.tokens.join(" ") || normalizeSegment(stripBrackets(raw));
    const baseGameKey = cleanedBase.tokens.join(" ") || cleanTitle;
    const sequelNumber = extractSequel(titleTokens.length ? titleTokens : allTokens);

    return {
      rawTitle: raw,
      cleanTitle,
      baseGameKey,
      tokens: cleanedAll.tokens,
      baseTokens: cleanedBase.tokens,
      sequelNumber,
      itemKind,
      stopWords: cleanedAll.stopWords,
      platform
    };
  }

  return {
    normalizeTitle,
    classifyItemKind,
    detectPlatform,
    stripBrackets,
    tokenize,
    ROMAN_TO_NUMBER,
    STOP_WORDS
  };
});
