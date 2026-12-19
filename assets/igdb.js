/* ROM Shelf — IGDB data provider.
   Needs a free Twitch developer Client-ID and app access token. */
(function (root, factory) {
  "use strict";
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.RomShelfIgdb = api;
})(typeof window !== "undefined" ? window : globalThis, function () {
  "use strict";

  const IGDB = "https://api.igdb.com/v4/";
  const TOKEN_URL = "https://id.twitch.tv/oauth2/token";
  const FIELDS = [
    "name", "summary", "storyline", "rating", "aggregated_rating", "first_release_date",
    "genres.name", "game_modes.name", "player_perspectives.name", "franchises.name",
    "platforms.name", "involved_companies.company.name",
    "involved_companies.developer", "involved_companies.publisher",
    "cover.url", "screenshots.url", "artworks.url", "videos.video_id", "websites.url", "slug"
  ].join(",");

  const cache = new Map();
  let tokenPromise = null;

  async function fetchJson(url, options) {
    const response = await fetch(url, Object.assign({ signal: AbortSignal.timeout(12000) }, options || {}));
    if (!response.ok) throw new Error("HTTP " + response.status);
    return response.json();
  }

  async function getToken(clientId, clientSecret) {
    if (!clientId || !clientSecret) return "";
    if (tokenPromise) return tokenPromise;
    tokenPromise = fetchJson(TOKEN_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: clientId,
        client_secret: clientSecret,
        grant_type: "client_credentials"
      })
    }).then((data) => data.access_token || "").catch(() => "");
    return tokenPromise;
  }

  function credentials(settings) {
    const config = settings || {};
    return {
      clientId: String(config.igdbClientId || "").trim(),
      secret: String(config.igdbSecret || "").trim(),
      token: String(config.igdbToken || "").trim()
    };
  }

  function headers(config, token) {
    return {
      "Client-ID": config.clientId,
      Authorization: "Bearer " + token,
      Accept: "application/json"
    };
  }

  function imageUrl(url, size) {
    if (!url) return "";
    const clean = String(url).replace(/^\/\//, "https://").replace(/t_original/, size || "t_1080p");
    return clean.startsWith("http") ? clean : "https:" + clean;
  }

  function normalizeTitle(value) {
    return String(value || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "")
      .toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  }

  function yearOf(timestamp) {
    if (!timestamp) return 0;
    const date = new Date(Number(timestamp) * 1000);
    return Number.isNaN(date.getTime()) ? 0 : date.getFullYear();
  }

  function toRecord(game) {
    const developers = [];
    const publishers = [];
    for (const company of game.involved_companies || []) {
      const name = company.company && company.company.name;
      if (!name) continue;
      if (company.developer) developers.push(name);
      if (company.publisher) publishers.push(name);
    }
    return {
      id: game.id,
      gamesDbId: "",
      title: game.name || "",
      platform: "",
      platformName: (game.platforms || []).map((p) => p.name).join(", "),
      year: yearOf(game.first_release_date),
      genres: (game.genres || []).map((g) => g.name).filter(Boolean),
      gameModes: (game.game_modes || []).map((mode) => mode.name).filter(Boolean),
      perspectives: (game.player_perspectives || []).map((perspective) => perspective.name).filter(Boolean),
      franchise: (game.franchises || []).map((franchise) => franchise.name).filter(Boolean).join(", "),
      overview: game.summary || game.storyline || "",
      developer: developers.join(", "),
      publisher: publishers.join(", "),
      rating: Number(game.rating || game.aggregated_rating || 0) / 10,
      votes: 0,
      cover: imageUrl(game.cover && game.cover.url, "t_1080p").split("/").pop() || "",
      boxFront: game.cover ? [imageUrl(game.cover.url, "t_1080p")] : [],
      screenshotTitle: (game.artworks || []).map((a) => imageUrl(a.url)).slice(0, 4),
      screenshotGameplay: (game.screenshots || []).map((s) => imageUrl(s.url, "t_1080p")),
      fanartBackground: (game.artworks || []).map((a) => imageUrl(a.url)).slice(0, 4),
      videoUrl: (game.videos || [])[0] ? "https://www.youtube.com/watch?v=" + game.videos[0].video_id : "",
      source: "igdb"
    };
  }

  function isComplete(record) {
    return Boolean(record && record.title && record.overview && record.cover
      && record.rating && (record.genres || []).length && (record.screenshotGameplay || []).length);
  }

  async function search(title, settings) {
    const config = credentials(settings);
    if (!config.clientId) return null;
    const key = normalizeTitle(title);
    if (cache.has(key)) return cache.get(key);
    const task = (async () => {
      const token = config.token || await getToken(config.clientId, config.secret);
      if (!token) return null;
      const query = 'search "' + String(title).replace(/"/g, '\\"') + '"; fields ' + FIELDS + '; limit 8;';
      const data = await fetchJson(IGDB + "games", {
        method: "POST",
        headers: headers(config, token),
        body: query
      });
      if (!Array.isArray(data) || !data.length) return null;
      const exact = data.find((game) => normalizeTitle(game.name) === key) || data[0];
      return toRecord(exact);
    })().catch(() => null);
    cache.set(key, task);
    return task;
  }

  function clearCache() {
    cache.clear();
    tokenPromise = null;
  }

  return { search, toRecord, isComplete, normalizeTitle, getToken, clearCache };
});
