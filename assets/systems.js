/* ROM Shelf — system catalogue.
   Folder aliases follow the conventions used by ES-DE, RetroBat and EmulationStation. */
(function () {
  "use strict";

  const SYSTEMS = [
    {
      id: "nes", name: "Nintendo Entertainment System", ar: "نينتندو إنترتينمنت سيستم", short: "NES",
      family: "cart", color: "#e0645f", folders: ["nes", "famicom", "fc", "nintendo entertainment system"],
      libretroRepo: "Nintendo_-_Nintendo_Entertainment_System",
      ext: [".nes", ".unf", ".unif", ".fds", ".nsf"]
    },
    {
      id: "snes", name: "Super Nintendo", ar: "سوبر نينتندو", short: "SNES",
      family: "cart", color: "#9a86d8", folders: ["snes", "sfc", "supernintendo", "super nintendo", "super famicom"],
      libretroRepo: "Nintendo_-_Super_Nintendo_Entertainment_System",
      ext: [".sfc", ".smc", ".fig", ".swc", ".bs"]
    },
    {
      id: "n64", name: "Nintendo 64", ar: "نينتندو 64", short: "N64",
      family: "cart", color: "#5bb37a", folders: ["n64", "nintendo64", "nintendo 64"],
      libretroRepo: "Nintendo_-_Nintendo_64",
      ext: [".z64", ".n64", ".v64", ".rom"]
    },
    {
      id: "gc", name: "Nintendo GameCube", ar: "نينتندو جيم كيوب", short: "GCN",
      family: "disc", color: "#738cff", folders: ["gc", "gamecube", "ngc", "game cube"],
      libretroRepo: "Nintendo_-_GameCube",
      ext: [".iso", ".gcm", ".rvz"]
    },
    {
      id: "wii", name: "Nintendo Wii", ar: "نينتندو وي", short: "Wii",
      family: "disc", color: "#63c8d8", folders: ["wii", "nintendo wii"],
      libretroRepo: "Nintendo_-_Wii",
      ext: [".iso", ".wbfs", ".wad", ".rvz"]
    },
    {
      id: "wiiu", name: "Nintendo Wii U", ar: "نينتندو وي يو", short: "Wii U",
      family: "disc", color: "#43a9a5", folders: ["wiiu", "wii u"],
      libretroRepo: "Nintendo_-_Wii_U",
      ext: [".wud", ".wux", ".rpx"]
    },
    {
      id: "switch", name: "Nintendo Switch", ar: "نينتندو سويتش", short: "Switch",
      family: "card", color: "#e25563", folders: ["switch", "nsw", "nintendo switch"],
      libretroRepo: "",
      ext: [".nsp", ".xci", ".nsz", ".xcz"]
    },
    {
      id: "gb", name: "Game Boy", ar: "جيم بوي", short: "GB",
      family: "handheld", color: "#a8b653", folders: ["gb", "gameboy", "game boy"],
      libretroRepo: "Nintendo_-_Game_Boy",
      ext: [".gb", ".sgb"]
    },
    {
      id: "gbc", name: "Game Boy Color", ar: "جيم بوي كولر", short: "GBC",
      family: "handheld", color: "#dfa93c", folders: ["gbc", "gameboycolor", "game boy color"],
      libretroRepo: "Nintendo_-_Game_Boy_Color",
      ext: [".gbc"]
    },
    {
      id: "gba", name: "Game Boy Advance", ar: "جيم بوي أدفانس", short: "GBA",
      family: "handheld", color: "#8267dd", folders: ["gba", "gameboyadvance", "game boy advance"],
      libretroRepo: "Nintendo_-_Game_Boy_Advance",
      ext: [".gba", ".agb"]
    },
    {
      id: "nds", name: "Nintendo DS", ar: "نينتندو دي إس", short: "NDS",
      family: "handheld", color: "#b5b7c8", folders: ["nds", "ds", "nintendods", "nintendo ds"],
      libretroRepo: "Nintendo_-_Nintendo_DS",
      ext: [".nds", ".dsi"]
    },
    {
      id: "3ds", name: "Nintendo 3DS", ar: "نينتندو 3DS", short: "3DS",
      family: "handheld", color: "#dc5b85", folders: ["3ds", "n3ds", "nintendo 3ds"],
      libretroRepo: "Nintendo_-_Nintendo_3DS",
      ext: [".3ds", ".cia", ".cci", ".cxi"]
    },
    {
      id: "vb", name: "Virtual Boy", ar: "فيرتشوال بوي", short: "VB",
      family: "handheld", color: "#cb4747", folders: ["virtualboy", "virtual boy", "vb"],
      libretroRepo: "Nintendo_-_Virtual_Boy",
      ext: [".vb", ".vboy"]
    },
    {
      id: "mastersystem", name: "Sega Master System", ar: "سيجا ماستر سيستم", short: "SMS",
      family: "cart", color: "#4d86dd", folders: ["mastersystem", "master system", "sms", "sega master system"],
      libretroRepo: "Sega_-_Master_System_-_Mark_III",
      ext: [".sms", ".sg"]
    },
    {
      id: "megadrive", name: "Sega Mega Drive / Genesis", ar: "سيجا ميجا درايف / جينيسيس", short: "MD",
      family: "cart", color: "#3777d4", folders: ["megadrive", "mega drive", "genesis", "sega genesis", "md"],
      libretroRepo: "Sega_-_Mega_Drive_-_Genesis",
      ext: [".md", ".gen", ".bin", ".smd"]
    },
    {
      id: "segacd", name: "Sega CD", ar: "سيجا سي دي", short: "SCD",
      family: "disc", color: "#8576df", folders: ["segacd", "sega cd", "megacd", "mega cd"],
      libretroRepo: "Sega_-_Mega-CD_-_Sega_CD",
      ext: [".cue", ".bin", ".iso", ".chd"]
    },
    {
      id: "sega32x", name: "Sega 32X", ar: "سيجا 32X", short: "32X",
      family: "cart", color: "#d76542", folders: ["sega32x", "sega 32x", "32x"],
      libretroRepo: "Sega_-_32X",
      ext: [".32x", ".bin"]
    },
    {
      id: "saturn", name: "Sega Saturn", ar: "سيجا ساترن", short: "Saturn",
      family: "disc", color: "#6178dd", folders: ["saturn", "sega saturn"],
      libretroRepo: "Sega_-_Saturn",
      ext: [".cue", ".bin", ".iso", ".chd", ".mds"]
    },
    {
      id: "dreamcast", name: "Sega Dreamcast", ar: "سيجا دريم كاست", short: "DC",
      family: "disc", color: "#e37342", folders: ["dreamcast", "dc", "sega dreamcast"],
      libretroRepo: "Sega_-_Dreamcast",
      ext: [".cdi", ".gdi", ".chd", ".cue", ".bin", ".dat"]
    },
    {
      id: "gamegear", name: "Game Gear", ar: "جيم جير", short: "GG",
      family: "handheld", color: "#48a7da", folders: ["gamegear", "game gear", "gg"],
      libretroRepo: "Sega_-_Game_Gear",
      ext: [".gg"]
    },
    {
      id: "psx", name: "Sony PlayStation", ar: "سوني بلايستيشن", short: "PS1",
      family: "disc", color: "#949bb0", folders: ["psx", "ps1", "playstation", "sony playstation"],
      libretroRepo: "Sony_-_PlayStation",
      ext: [".cue", ".bin", ".iso", ".chd", ".pbp"]
    },
    {
      id: "ps2", name: "Sony PlayStation 2", ar: "سوني بلايستيشن 2", short: "PS2",
      family: "disc", color: "#5877de", folders: ["ps2", "playstation 2", "sony playstation 2"],
      libretroRepo: "Sony_-_PlayStation_2",
      ext: [".iso", ".chd", ".bin", ".cue"]
    },
    {
      id: "ps3", name: "Sony PlayStation 3", ar: "سوني بلايستيشن 3", short: "PS3",
      family: "disc", color: "#4664b5", folders: ["ps3", "playstation 3", "sony playstation 3"],
      libretroRepo: "Sony_-_PlayStation_3",
      ext: [".iso", ".pkg", ".dec"]
    },
    {
      id: "psp", name: "PlayStation Portable", ar: "بلايستيشن بورتبل", short: "PSP",
      family: "handheld", color: "#7b7c9c", folders: ["psp", "playstation portable"],
      libretroRepo: "Sony_-_PlayStation_Portable",
      ext: [".iso", ".cso", ".pbp", ".chd"]
    },
    {
      id: "vita", name: "PlayStation Vita", ar: "بلايستيشن فيتا", short: "Vita",
      family: "handheld", color: "#5185dc", folders: ["vita", "psvita", "ps vita", "playstation vita"],
      libretroRepo: "Sony_-_PlayStation_Vita",
      ext: [".vpk", ".psvita"]
    },
    {
      id: "xbox", name: "Microsoft Xbox", ar: "مايكروسوفت إكس بوكس", short: "Xbox",
      family: "disc", color: "#58a858", folders: ["xbox", "microsoft xbox"],
      libretroRepo: "Microsoft_-_Xbox",
      ext: [".iso", ".xiso"]
    },
    {
      id: "xbox360", name: "Xbox 360", ar: "إكس بوكس 360", short: "X360",
      family: "disc", color: "#79c257", folders: ["xbox360", "xbox 360", "x360"],
      libretroRepo: "Microsoft_-_Xbox_360",
      ext: [".iso", ".god", ".xex"]
    },
    {
      id: "atari2600", name: "Atari 2600", ar: "أتاري 2600", short: "2600",
      family: "cart", color: "#cb8245", folders: ["atari2600", "atari 2600", "a2600"],
      libretroRepo: "Atari_-_2600",
      ext: [".a26", ".bin"]
    },
    {
      id: "atari5200", name: "Atari 5200", ar: "أتاري 5200", short: "5200",
      family: "cart", color: "#b97445", folders: ["atari5200", "atari 5200", "a5200"],
      libretroRepo: "Atari_-_5200",
      ext: [".a52", ".bin"]
    },
    {
      id: "atari7800", name: "Atari 7800", ar: "أتاري 7800", short: "7800",
      family: "cart", color: "#a96545", folders: ["atari7800", "atari 7800", "a7800"],
      libretroRepo: "Atari_-_7800",
      ext: [".a78", ".bin"]
    },
    {
      id: "lynx", name: "Atari Lynx", ar: "أتاري لينكس", short: "Lynx",
      family: "handheld", color: "#d6aa45", folders: ["lynx", "atarilynx", "atari lynx"],
      libretroRepo: "Atari_-_Lynx",
      ext: [".lnx"]
    },
    {
      id: "jaguar", name: "Atari Jaguar", ar: "أتاري جاكوار", short: "Jaguar",
      family: "cart", color: "#bd5454", folders: ["jaguar", "atarijaguar", "atari jaguar"],
      libretroRepo: "Atari_-_Jaguar",
      ext: [".jag", ".j64", ".rom"]
    },
    {
      id: "pce", name: "PC Engine / TurboGrafx-16", ar: "بي سي إنجن / توربو جرافكس-16", short: "PCE",
      family: "cart", color: "#d87645", folders: ["pcengine", "pc engine", "pce", "turbografx16", "turbografx-16", "tg16"],
      libretroRepo: "NEC_-_PC_Engine_-_TurboGrafx_16",
      ext: [".pce", ".sgx"]
    },
    {
      id: "pcecd", name: "PC Engine CD", ar: "بي سي إنجن سي دي", short: "PCE-CD",
      family: "disc", color: "#ad558f", folders: ["pcenginecd", "pc engine cd", "pcecd", "turbografxcd", "turbografx cd"],
      libretroRepo: "NEC_-_PC_Engine_CD_-_TurboGrafx-CD",
      ext: [".cue", ".bin", ".iso", ".chd"]
    },
    {
      id: "neogeo", name: "Neo Geo", ar: "نيو جيو", short: "Neo Geo",
      family: "arcade", color: "#d7b745", folders: ["neogeo", "neo geo", "neo-geo"],
      libretroRepo: "SNK_-_Neo_Geo",
      ext: [".zip", ".7z"]
    },
    {
      id: "neogeocd", name: "Neo Geo CD", ar: "نيو جيو سي دي", short: "NGCD",
      family: "disc", color: "#aa8245", folders: ["neogeocd", "neo geo cd", "neo-geo cd"],
      libretroRepo: "SNK_-_Neo_Geo_CD",
      ext: [".cue", ".bin", ".iso", ".chd"]
    },
    {
      id: "ngp", name: "Neo Geo Pocket", ar: "نيو جيو بوكيت", short: "NGP",
      family: "handheld", color: "#779445", folders: ["ngp", "neogeopocket", "neo geo pocket", "ngpc", "neogeopocketcolor"],
      libretroRepo: "SNK_-_Neo_Geo_Pocket",
      ext: [".ngp", ".ngpc"]
    },
    {
      id: "wonderswan", name: "WonderSwan", ar: "وندر سوان", short: "WS",
      family: "handheld", color: "#9577dc", folders: ["wonderswan", "wonder swan", "ws", "wsc", "wonderswancolor"],
      libretroRepo: "Bandai_-_WonderSwan",
      ext: [".ws", ".wsc"]
    },
    {
      id: "arcade", name: "Arcade / MAME / FBNeo", ar: "أركيد / MAME / FBNeo", short: "Arcade",
      family: "arcade", color: "#e58345", folders: ["arcade", "mame", "fbneo", "fba", "finalburnneo"],
      libretroRepo: "MAME",
      ext: [".zip", ".7z", ".chd"]
    },
    {
      id: "3do", name: "3DO Interactive Multiplayer", ar: "3DO", short: "3DO",
      family: "disc", color: "#9696a8", folders: ["3do", "panasonic3do", "3do interactive multiplayer"],
      libretroRepo: "The_3DO_Company_-_3DO",
      ext: [".iso", ".cue", ".bin", ".chd"]
    },
    {
      id: "cdi", name: "Philips CD-i", ar: "فيليبس سي دي-آي", short: "CD-i",
      family: "disc", color: "#8888a0", folders: ["cdi", "cd-i", "philipscdi", "philips cd-i"],
      libretroRepo: "Philips_-_CD-i",
      ext: [".cue", ".bin", ".iso", ".chd"]
    },
    {
      id: "intellivision", name: "Mattel Intellivision", ar: "إنتيليفيجن", short: "Intv",
      family: "cart", color: "#bd9145", folders: ["intellivision", "intv", "mattel intellivision"],
      libretroRepo: "Mattel_-_Intellivision",
      ext: [".int", ".bin"]
    },
    {
      id: "coleco", name: "ColecoVision", ar: "كوليكو فيجن", short: "Coleco",
      family: "cart", color: "#956445", folders: ["coleco", "colecovision", "coleco vision"],
      libretroRepo: "Coleco_-_ColecoVision",
      ext: [".col", ".bin"]
    },
    {
      id: "vectrex", name: "Vectrex", ar: "فيكتركس", short: "Vectrex",
      family: "cart", color: "#62c9c4", folders: ["vectrex"],
      libretroRepo: "GCE_-_Vectrex",
      ext: [".vec", ".bin"]
    },
    {
      id: "amiga", name: "Commodore Amiga", ar: "كومودور أميجا", short: "Amiga",
      family: "computer", color: "#6594d8", folders: ["amiga", "commodoreamiga", "commodore amiga"],
      libretroRepo: "Commodore_-_Amiga",
      ext: [".adf", ".adz", ".dms", ".ipf", ".lha", ".hdf", ".cue"]
    },
    {
      id: "c64", name: "Commodore 64", ar: "كومودور 64", short: "C64",
      family: "computer", color: "#7777dc", folders: ["c64", "commodore64", "commodore 64"],
      libretroRepo: "Commodore_-_64",
      ext: [".d64", ".t64", ".prg", ".crt", ".tap", ".d71", ".d81"]
    },
    {
      id: "zxspectrum", name: "ZX Spectrum", ar: "زد إكس سبكتروم", short: "ZX",
      family: "computer", color: "#d85591", folders: ["zxspectrum", "zx spectrum", "zxs", "spectrum"],
      libretroRepo: "Sinclair_-_ZX_Spectrum",
      ext: [".tzx", ".tap", ".z80", ".sna", ".szx", ".dsk", ".trd"]
    },
    {
      id: "msx", name: "MSX / MSX2", ar: "MSX / MSX2", short: "MSX",
      family: "computer", color: "#559595", folders: ["msx", "msx2", "msx 2"],
      libretroRepo: "Microsoft_-_MSX",
      ext: [".rom", ".mx1", ".mx2", ".dsk", ".cas"]
    },
    {
      id: "dos", name: "DOS", ar: "دوس", short: "DOS",
      family: "computer", color: "#989876", folders: ["dos", "msdos", "ms-dos", "pc"],
      libretroRepo: "DOS",
      ext: [".exe", ".com", ".bat", ".zip", ".conf"]
    },
    {
      id: "scummvm", name: "ScummVM", ar: "ScummVM", short: "ScummVM",
      family: "computer", color: "#76a576", folders: ["scummvm"],
      libretroRepo: "ScummVM",
      ext: [".scummvm", ".zip"]
    },
    {
      id: "pico8", name: "PICO-8", ar: "بيكو-8", short: "PICO-8",
      family: "fantasy", color: "#e55586", folders: ["pico8", "pico-8", "pico 8"],
      libretroRepo: "",
      ext: [".p8", ".png"]
    },
    {
      id: "ports", name: "Game Ports", ar: "منافذ الألعاب", short: "Ports",
      family: "computer", color: "#8a8a8a", folders: ["ports", "port"],
      libretroRepo: "",
      ext: [".sh", ".exe", ".zip"]
    }
  ];

  const ARCHIVE_EXT = [".zip", ".7z", ".rar", ".gz"];

  // Optional expanded catalogue (ES-DE systems) generated by
  // tools/build-extra-systems.mjs. Loaded before this file.
  if (typeof window !== "undefined" && Array.isArray(window.SYSTEMS_EXTRA)) {
    window.SYSTEMS_EXTRA.forEach((extra) => {
      if (extra && extra.id && !SYSTEMS.some((system) => system.id === extra.id)) {
        SYSTEMS.push(extra);
      }
    });
  }

  const normalize = (value) =>
    String(value || "")
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9\u0600-\u06ff]+/g, "");

  const BY_ID = new Map(SYSTEMS.map((system) => [system.id, system]));

  const FOLDER_INDEX = new Map();
  SYSTEMS.forEach((system) => {
    system.folders.forEach((folder) => {
      FOLDER_INDEX.set(normalize(folder), system.id);
    });
    FOLDER_INDEX.set(normalize(system.id), system.id);
    FOLDER_INDEX.set(normalize(system.short), system.id);
  });

  const EXT_INDEX = new Map();
  SYSTEMS.forEach((system) => {
    system.ext.forEach((ext) => {
      if (!EXT_INDEX.has(ext)) EXT_INDEX.set(ext, []);
      EXT_INDEX.get(ext).push(system.id);
    });
  });

  function byId(id) {
    return BY_ID.get(id) || null;
  }

  function label(id, locale) {
    const system = byId(id);
    if (!system) return null;
    if (locale === "ar" && system.ar) return system.ar;
    return system.name;
  }

  function short(id) {
    const system = byId(id);
    return system ? system.short : "?";
  }

  function folderFor(id) {
    const system = byId(id);
    return system ? system.folders[0] : "unknown";
  }

  function color(id) {
    const system = byId(id);
    return system ? system.color : "#8a8a8a";
  }

  function family(id) {
    const system = byId(id);
    return system ? system.family : "cart";
  }

  function libretroRepo(id) {
    const system = byId(id);
    return system ? String(system.libretroRepo || "") : "";
  }

  function detectFolder(name) {
    return FOLDER_INDEX.get(normalize(name)) || null;
  }

  function detectPath(parts, rootHint) {
    if (rootHint) return rootHint;
    for (let index = parts.length - 1; index >= 0; index -= 1) {
      const found = detectFolder(parts[index]);
      if (found) return found;
    }
    return null;
  }

  function extensionOf(filename) {
    const name = String(filename || "").toLowerCase();
    const dot = name.lastIndexOf(".");
    return dot >= 0 ? name.slice(dot) : "";
  }

  function isArchive(filename) {
    return ARCHIVE_EXT.includes(extensionOf(filename));
  }

  function detectExtension(ext) {
    const list = EXT_INDEX.get(String(ext || "").toLowerCase());
    return list && list.length === 1 ? list[0] : null;
  }

  function detectExtensionAny(ext) {
    return EXT_INDEX.get(String(ext || "").toLowerCase()) || [];
  }

  function isKnownExtension(ext) {
    return EXT_INDEX.has(String(ext || "").toLowerCase());
  }

  function allExtensions() {
    return Array.from(EXT_INDEX.keys());
  }

  const API = {
    list: SYSTEMS,
    archiveExtensions: ARCHIVE_EXT,
    byId,
    label,
    short,
    folderFor,
    color,
    family,
    libretroRepo,
    detectFolder,
    detectPath,
    detectExtension,
    detectExtensionAny,
    extensionOf,
    isArchive,
    isKnownExtension,
    allExtensions,
    normalize
  };
  if (typeof window !== "undefined") window.Systems = API;
  if (typeof module === "object" && module.exports) module.exports = API;
})();
