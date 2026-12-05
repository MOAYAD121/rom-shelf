/* ROM Shelf — external cheat/save source links.
   Pure helpers: no DOM, no network. Shared with unit tests. */
(function (root, factory) {
  "use strict";
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.RomShelfSaveSources = api;
})(typeof window !== "undefined" ? window : globalThis, function () {
  "use strict";

  const GAMEFAQS = "https://gamefaqs.gamespot.com/search?game=";
  const APOLLO = "https://github.com/bucanero/apollo-saves";
  const PS2_TOOLS = "https://github.com/ocamposfaria/ps2-save-tools";
  const ARCHIVE = "https://archive.org/search?query=";
  const RETROPIE_SAVES = "https://github.com/madmodder123/retropie_saves";
  const MEMCARD_PRO = "https://github.com/Pezz82/MemCard-Pro-Packs";
  const ZOPHAR = "https://www.zophar.net/savestates.html";
  const SAVEGAMEWORLD = "https://www.savegameworld.com/?s=";

  // Apollo Save Tool names its device folders this way. Other systems (Switch,
  // Wii U, 3DS) are still reachable through the GitHub TitleID search fallback.
  const APOLLO_DEVICE = {
    ps1: "PS1", playstation: "PS1",
    ps2: "PS2", playstation2: "PS2",
    ps3: "PS3", playstation3: "PS3",
    ps4: "PS4", playstation4: "PS4",
    psp: "PSP",
    psvita: "PSV", vita: "PSV", psv: "PSV",
    dreamcast: "DC", dc: "DC"
  };

  const enc = (value) => encodeURIComponent(String(value == null ? "" : value).trim());
  const titleOf = (game) => String((game && (game.baseTitle || game.title)) || "").trim();

  function systemOf(game) {
    return String((game && (game.system || game.platform)) || "").toLowerCase()
      .replace(/[^a-z0-9]+/g, "")
      .replace(/^microsoft|^sony|^nintendo|^sega/, "");
  }

  function titleIdOf(game) {
    if (!game) return "";
    const raw = String(game.titleId || game.titleID || "").trim();
    const match = raw.match(/([0-9a-f]{16})|([a-z]{4}[-_]?\d{5})/i);
    return match ? (match[1] || match[2]).replace(/[-_]/g, "").toUpperCase() : "";
  }

  function gamefaqsUrl(game, suffix) {
    const title = titleOf(game);
    return title ? GAMEFAQS + enc(title) + (suffix || "") : GAMEFAQS.slice(0, -1);
  }

  function apolloUrl(game) {
    const title = titleOf(game);
    const id = titleIdOf(game);
    const device = APOLLO_DEVICE[systemOf(game)];
    if (id && device) return APOLLO + "/tree/master/" + device + "/" + id;
    if (device) return APOLLO + "/tree/master/" + device;
    return "https://github.com/search?q=" + enc((id || title) + " apollo save") + "&type=repositories";
  }

  function switchSavesUrl(game) {
    const id = titleIdOf(game);
    if (/^[0-9A-F]{16}$/.test(id)) {
      return "https://github.com/search?q=" + enc('"' + id + '"') + "&type=code";
    }
    return "https://github.com/search?q=" + enc('"' + titleOf(game) + '" JKSV') + "&type=code";
  }

  function ps2ToolsUrl(game) {
    return "https://github.com/search?q=" + enc(titleOf(game) + " PS2 save cbs psu") + "&type=code";
  }

  function memoryCardUrl(game) {
    return "https://github.com/search?q=" + enc(titleOf(game) + " PS2 .ps2 .mcr save") + "&type=code";
  }

  function exodosUrl(game) {
    return ARCHIVE + enc(titleOf(game) + " eXoDOS save");
  }

  function retropieSavesUrl(game) {
    const title = titleOf(game);
    return "https://github.com/search?q=" + enc(title + " repo:madmodder123/retropie_saves") + "&type=code";
  }

  function memcardProUrl(game) {
    const title = titleOf(game);
    return "https://github.com/search?q=" + enc(title + " repo:Pezz82/MemCard-Pro-Packs") + "&type=code";
  }

  function zopharUrl(game) {
    const title = titleOf(game);
    return title ? "https://www.zophar.net/search?search=" + enc(title) : ZOPHAR;
  }

  function savegameworldUrl(game) {
    const title = titleOf(game);
    return title ? SAVEGAMEWORLD + enc(title) : "https://www.savegameworld.com/";
  }

  const SOURCES = [
    { id: "gamefaqs-cheats", nameKey: "saveSource.gamefaqsCheats", detailKey: "saveSource.gamefaqsCheatsHint", url: gamefaqsUrl },
    { id: "gamefaqs-saves", nameKey: "saveSource.gamefaqsSaves", detailKey: "saveSource.gamefaqsSavesHint", url: gamefaqsUrl },
    { id: "apollo-saves", nameKey: "saveSource.apolloSaves", detailKey: "saveSource.apolloSavesHint", url: apolloUrl },
    { id: "switch-saves", nameKey: "saveSource.switchSaves", detailKey: "saveSource.switchSavesHint", url: switchSavesUrl },
    { id: "ps2-save-tools", nameKey: "saveSource.ps2Tools", detailKey: "saveSource.ps2ToolsHint", url: ps2ToolsUrl },
    { id: "ps2-memory-card", nameKey: "saveSource.ps2MemoryCard", detailKey: "saveSource.ps2MemoryCardHint", url: memoryCardUrl },
    { id: "exodos-saves", nameKey: "saveSource.exodosSaves", detailKey: "saveSource.exodosSavesHint", url: exodosUrl },
    { id: "retropie-saves", nameKey: "saveSource.retropieSaves", detailKey: "saveSource.retropieSavesHint", url: retropieSavesUrl },
    { id: "memcard-pro", nameKey: "saveSource.memcardPro", detailKey: "saveSource.memcardProHint", url: memcardProUrl },
    { id: "zophar-saves", nameKey: "saveSource.zopharSaves", detailKey: "saveSource.zopharSavesHint", url: zopharUrl },
    { id: "savegameworld", nameKey: "saveSource.savegameworld", detailKey: "saveSource.savegameworldHint", url: savegameworldUrl }
  ];

  function buildSources(game) {
    return SOURCES.map((source) => ({
      id: source.id,
      nameKey: source.nameKey,
      detailKey: source.detailKey,
      url: source.url(game)
    }));
  }

  return {
    buildSources,
    gamefaqsUrl,
    apolloUrl,
    switchSavesUrl,
    ps2ToolsUrl,
    memoryCardUrl,
    exodosUrl,
    retropieSavesUrl,
    memcardProUrl,
    zopharUrl,
    savegameworldUrl,
    titleIdOf,
    APOLLO,
    PS2_TOOLS,
    RETROPIE_SAVES,
    MEMCARD_PRO,
    ZOPHAR
  };
});
