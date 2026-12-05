/* ROM Shelf — game matching, version grouping and DLC separation engine. */
(function (root, factory) {
  "use strict";
  const Types = (typeof module === "object" && module.exports)
    ? require("./download-types.js")
    : (root && root.DownloadTypes);
  const Normalizer = (typeof module === "object" && module.exports)
    ? require("./title-normalizer.js")
    : (root && root.TitleNormalizer);
  const api = factory(Types, Normalizer);
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.GameMatcher = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function (Types, Normalizer) {
  "use strict";

  const DEFAULT_THRESHOLD = 0.85;

  function normalizePlatform(value) {
    const detected = Normalizer.detectPlatform(String(value || ""));
    if (detected) return detected;
    const slug = String(value || "").toLocaleLowerCase("en-US").replace(/[^a-z0-9]+/g, "");
    const aliases = { ps2: "ps2", playstation2: "ps2", psvita: "psvita", vitai: "psvita" };
    return aliases[slug] || "";
  }

  function prepareTarget(officialTitle, alternativeNames, platform) {
    const primary = Normalizer.normalizeTitle(String(officialTitle || ""));
    const alternatives = (Array.isArray(alternativeNames) ? alternativeNames : [])
      .map((name) => Normalizer.normalizeTitle(String(name || "")));
    return {
      officialTitle: String(officialTitle || ""),
      platform: normalizePlatform(platform),
      sequelNumber: primary.sequelNumber,
      keys: [primary].concat(alternatives)
    };
  }

  function itemTokens(item) {
    const info = Normalizer.normalizeTitle(String(item && item.title ? item.title : item || ""));
    const tokens = Array.isArray(item.baseTokens) && item.baseTokens.length
      ? item.baseTokens
      : (Array.isArray(item.tokens) && item.tokens.length ? item.tokens : info.baseTokens);
    return {
      info,
      tokens: tokens.length ? tokens : info.baseTokens,
      sequelNumber: Number(item && item.sequelNumber) || info.sequelNumber,
      platform: normalizePlatform(
        (item && (item.detectedPlatform || item.platform)) || info.platform || ""
      )
    };
  }

  function scoreForTokens(tokens, target) {
    const keyTokens = Array.isArray(target.baseTokens) && target.baseTokens.length
      ? target.baseTokens
      : target.tokens;
    if (!tokens.length || !keyTokens.length) return 0;
    const wanted = new Set(keyTokens);
    const uniqueTokens = new Set(tokens);
    let shared = 0;
    uniqueTokens.forEach((token) => { if (wanted.has(token)) shared += 1; });
    // Count unique tokens only: repeating "mario" cannot make an unrelated
    // `Super Mario World - Mario` score as an exact `Super Mario World`.
    return shared / Math.max(uniqueTokens.size, wanted.size);
  }

  function scoreItem(item, target, options) {
    const threshold = options && typeof options.threshold === "number" ? options.threshold : DEFAULT_THRESHOLD;
    const details = itemTokens(item);
    if (target.platform && details.platform && target.platform !== details.platform) {
      return { accepted: false, score: 0, reason: "platform", matchedName: "", info: details.info };
    }
    if (details.sequelNumber !== target.sequelNumber) {
      return { accepted: false, score: 0, reason: "sequel", matchedName: "", info: details.info };
    }
    let best = 0;
    let matchedName = "";
    let bestKey = null;
    target.keys.forEach((key) => {
      const score = scoreForTokens(details.tokens, key);
      if (score > best) {
        best = score;
        matchedName = key.cleanTitle;
        bestKey = key;
      }
    });
    // Require the canonical base key as well as a high score. Token repetition
    // or a suffix cannot turn `Super Mario World - Mario` into `Super Mario World`.
    const rawTitle = String((item && item.title) || (item && item.name) || "");
    const NON_RELEASE_VARIANT = /\b(?:arcade|virtual\s+console|classic\s+mini|switch\s+online|repack|hack|prototype|proto)\b/i;
    const exactBase = Boolean(bestKey) && details.info.baseGameKey === bestKey.baseGameKey && !NON_RELEASE_VARIANT.test(rawTitle);
    const accepted = best >= threshold && exactBase;
    return {
      accepted,
      score: Number(best.toFixed(4)),
      reason: accepted ? "match" : "score",
      matchedName,
      info: details.info
    };
  }

  function uploadTime(item) {
    const value = item && item.uploadDate;
    if (typeof value === "number") return value;
    const parsed = Date.parse(String(value || ""));
    return Number.isFinite(parsed) ? parsed : 0;
  }

  function sortResults(items) {
    return items.slice().sort((left, right) => {
      const byScore = Number(right.matchScore || 0) - Number(left.matchScore || 0);
      if (byScore) return byScore;
      const byDate = uploadTime(right) - uploadTime(left);
      if (byDate) return byDate;
      return String(left.title || "").localeCompare(String(right.title || ""));
    });
  }

  function findMatches(options) {
    const config = options || {};
    const target = config.target || prepareTarget(
      config.officialTitle,
      config.alternativeNames,
      config.platform
    );
    const accepted = [];
    (Array.isArray(config.items) ? config.items : []).forEach((item) => {
      const result = scoreItem(item, target, config);
      if (result.accepted) {
        accepted.push(Object.assign({}, item, {
          matchScore: result.score,
          matchedName: result.matchedName,
          itemKind: item.itemKind || result.info.itemKind,
          baseGameKey: item.baseGameKey || result.info.baseGameKey,
          detectedPlatform: item.detectedPlatform || result.info.platform
        }));
      }
    });
    return sortResults(accepted);
  }

  function groupKey(item) {
    const info = Normalizer.normalizeTitle(String(item && item.title ? item.title : item || ""));
    const platform = normalizePlatform((item && (item.detectedPlatform || item.platform)) || info.platform) || "any";
    const key = String((item && item.baseGameKey) || info.baseGameKey || info.cleanTitle || "");
    return { key: platform + "|" + key, baseGameKey: key, platform };
  }

  /** Group by base game + platform, then fold abbreviated DLC names into full base keys. */
  function groupItems(items) {
    const groups = new Map();
    (Array.isArray(items) ? items : []).forEach((item) => {
      const info = groupKey(item);
      if (!groups.has(info.key)) {
        groups.set(info.key, {
          key: info.key,
          baseGameKey: info.baseGameKey,
          platform: info.platform,
          base: [],
          extras: []
        });
      }
      const group = groups.get(info.key);
      const kind = item.itemKind || Normalizer.classifyItemKind(String(item.title || ""));
      if (kind === "dlc" || kind === "update") group.extras.push(item);
      else group.base.push(item);
    });

    const list = Array.from(groups.values());
    list.forEach((group) => {
      if (group.base.length) return;
      const candidates = list.filter((candidate) => candidate.base.length &&
        candidate.platform === group.platform &&
        (candidate.baseGameKey.startsWith(group.baseGameKey + " ") ||
          group.baseGameKey.startsWith(candidate.baseGameKey + " ")));
      if (!candidates.length) return;
      candidates.sort((left, right) => right.baseGameKey.length - left.baseGameKey.length);
      const parent = candidates[0];
      parent.extras = parent.extras.concat(group.extras);
      group.extras = [];
    });
    return list.filter((group) => group.base.length || group.extras.length);
  }

  function buildCatalogCards(items, options) {
    const config = options || {};
    return groupItems(items)
      .filter((group) => group.base.length > 0)
      .map((group) => {
        const newest = sortResults(group.base)[0];
        return {
          id: config.idForGroup ? config.idForGroup(group) : group.key,
          key: group.key,
          baseGameKey: group.baseGameKey,
          platform: group.platform,
          title: config.titleForGroup ? config.titleForGroup(group) : group.baseGameKey,
          cover: config.coverForGroup ? config.coverForGroup(group) : "",
          versions: group.base.length,
          extrasCount: group.extras.length,
          newest,
          items: group.base,
          extras: group.extras
        };
      });
  }

  function gameDetails(groupOrKey, items) {
    const groups = groupItems(items);
    const group = groups.find((entry) => entry.key === groupOrKey || entry.baseGameKey === groupOrKey);
    return {
      versions: group ? sortResults(group.base) : [],
      extras: group ? sortResults(group.extras) : []
    };
  }

  function matchGame(options) {
    const config = options || {};
    const accepted = findMatches(config);
    return {
      accepted,
      cards: buildCatalogCards(accepted, config),
      groups: groupItems(accepted)
    };
  }

  return {
    DEFAULT_THRESHOLD,
    normalizePlatform,
    prepareTarget,
    scoreItem,
    findMatches,
    sortResults,
    groupItems,
    buildCatalogCards,
    gameDetails,
    matchGame
  };
});
