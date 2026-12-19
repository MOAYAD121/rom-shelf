/// Console/system catalogue used by the Rust edition.
///
/// Each entry knows the file extensions it owns and folder hints that resolve
/// ambiguous extensions (`iso`, `chd`, `cue`, `bin`, `pbp` …).

#[derive(Clone, Copy, Debug)]
pub struct SystemInfo {
    pub id: &'static str,
    pub label_ar: &'static str,
    pub label_en: &'static str,
    pub color: (u8, u8, u8),
    pub exts: &'static [&'static str],
    pub folders: &'static [&'static str],
}

pub const UNKNOWN: SystemInfo = SystemInfo {
    id: "unknown",
    label_ar: "غير معروف",
    label_en: "Unknown",
    color: (120, 128, 140),
    exts: &[],
    folders: &[],
};

macro_rules! system {
    ($id:literal, $ar:literal, $en:literal, $r:literal, $g:literal, $b:literal, $exts:expr, $folders:expr) => {
        SystemInfo {
            id: $id,
            label_ar: $ar,
            label_en: $en,
            color: ($r, $g, $b),
            exts: $exts,
            folders: $folders,
        }
    };
}

pub const SYSTEMS: &[SystemInfo] = &[
    system!("nes", "نينتندو إنترتينمنت سيستم", "Nintendo Entertainment System", 220, 90, 90,
        &["nes", "unf", "unif", "fds"], &["nes", "famicom", "fds"]),
    system!("snes", "سوبر نينتندو", "Super Nintendo", 150, 120, 220,
        &["sfc", "smc", "fig", "swc", "bs", "st"], &["snes", "supernintendo", "sfc"]),
    system!("n64", "نينتندو 64", "Nintendo 64", 90, 160, 220,
        &["z64", "n64", "v64", "ndd"], &["n64", "nintendo64"]),
    system!("gamecube", "نينتندو جيم كيوب", "Nintendo GameCube", 130, 110, 210,
        &["gcm", "dol", "rvz"], &["gamecube", "gc", "ngc"]),
    system!("wii", "نينتندو وي", "Nintendo Wii", 210, 210, 220,
        &["wbfs", "wad", "rvz", "iso"], &["wii"]),
    system!("wiiu", "نينتندو وي يو", "Nintendo Wii U", 80, 150, 220,
        &["wud", "wux", "rpx", "wua"], &["wiiu"]),
    system!("switch", "نينتندو سويتش", "Nintendo Switch", 230, 70, 80,
        &["nsp", "xci", "nsz", "xcz", "nca"], &["switch", "nsp", "nsz"]),
    system!("gb", "جيم بوي", "Game Boy", 150, 150, 90,
        &["gb"], &["gb", "gameboy"]),
    system!("gbc", "جيم بوي كولر", "Game Boy Color", 220, 190, 80,
        &["gbc"], &["gbc", "gameboycolor"]),
    system!("gba", "جيم بوي أدفانس", "Game Boy Advance", 120, 90, 200,
        &["gba", "agb"], &["gba", "gameboyadvance"]),
    system!("nds", "نينتندو دي إس", "Nintendo DS", 200, 100, 150,
        &["nds", "dsi"], &["nds", "nintendods", "ds"]),
    system!("3ds", "نينتندو 3DS", "Nintendo 3DS", 220, 70, 70,
        &["3ds", "cia", "cci", "cxi"], &["3ds", "nintendo3ds"]),
    system!("ps1", "بلايستيشن 1", "PlayStation", 100, 130, 200,
        &["pbp", "cue", "bin", "img", "chd", "iso"], &["ps1", "psx", "playstation"]),
    system!("ps2", "بلايستيشن 2", "PlayStation 2", 60, 90, 190,
        &["iso", "chd", "bin", "cue"], &["ps2", "playstation2"]),
    system!("ps3", "بلايستيشن 3", "PlayStation 3", 40, 70, 150,
        &["pkg", "iso"], &["ps3", "playstation3"]),
    system!("psp", "بلايستيشن بورتبل", "PlayStation Portable", 40, 80, 120,
        &["cso", "pbp", "iso"], &["psp", "playstationportable"]),
    system!("psvita", "بلايستيشن فيتا", "PlayStation Vita", 60, 100, 160,
        &["vpk"], &["vita", "psvita"]),
    system!("genesis", "سيجا جينسيس", "Sega Genesis", 60, 120, 90,
        &["md", "gen", "smd", "32x"], &["genesis", "megadrive", "mega"]),
    system!("sms", "سيجا ماستر سيستم", "Sega Master System", 200, 60, 60,
        &["sms"], &["mastersystem", "sms"]),
    system!("gg", "سيجا جيم جير", "Sega Game Gear", 60, 60, 140,
        &["gg"], &["gamegear", "gg"]),
    system!("saturn", "سيجا ساترن", "Sega Saturn", 100, 100, 160,
        &["chd", "cue"], &["saturn", "segasaturn"]),
    system!("dreamcast", "سيجا دريم كاست", "Sega Dreamcast", 220, 240, 240,
        &["gdi", "cdi"], &["dreamcast"]),
    system!("pce", "توربو جرافكس", "TurboGrafx-16", 230, 150, 60,
        &["pce", "sgx"], &["pce", "turbografx", "pcengine"]),
    system!("ngp", "نيو جيو بوكيت", "Neo Geo Pocket", 90, 160, 120,
        &["ngp", "ngc"], &["ngp", "neogeopocket"]),
    system!("ws", "وندر سوان", "WonderSwan", 140, 120, 200,
        &["ws", "wsc"], &["wonderswan", "ws"]),
    system!("atari2600", "أتاري 2600", "Atari 2600", 200, 160, 70,
        &["a26"], &["atari2600", "2600", "a26"]),
    system!("atari5200", "أتاري 5200", "Atari 5200", 180, 140, 60,
        &["a52"], &["atari5200", "5200"]),
    system!("atari7800", "أتاري 7800", "Atari 7800", 160, 120, 50,
        &["a78"], &["atari7800", "7800"]),
    system!("lynx", "أتاري لينكس", "Atari Lynx", 190, 140, 90,
        &["lnx"], &["lynx"]),
    system!("jaguar", "أتاري جاجوار", "Atari Jaguar", 180, 60, 60,
        &["jag", "j64"], &["jaguar"]),
    system!("c64", "كومودور 64", "Commodore 64", 140, 120, 200,
        &["d64", "t64", "prg", "crt", "tap"], &["c64", "commodore"]),
    system!("amiga", "أميغا", "Amiga", 90, 140, 180,
        &["adf", "ipf", "dms"], &["amiga"]),
    system!("msx", "إم إس إكس", "MSX", 120, 160, 160,
        &["mx1", "mx2", "rom"], &["msx"]),
    system!("arcade", "أركيد", "Arcade", 220, 120, 60,
        &[], &["arcade", "mame", "cps1", "cps2", "neogeo"]),
    system!("vb", "فيرتشوال بوي", "Virtual Boy", 203, 71, 71,
        &["vb", "vboy"], &["virtualboy", "virtual boy", "vb"]),
    system!("segacd", "سيجا سي دي", "Sega CD", 133, 118, 223,
        &["cue", "bin", "iso", "chd"], &["segacd", "sega cd", "megacd", "mega cd"]),
    system!("sega32x", "سيجا 32X", "Sega 32X", 215, 101, 66,
        &["32x", "bin"], &["sega32x", "sega 32x", "32x"]),
    system!("xbox", "مايكروسوفت إكس بوكس", "Microsoft Xbox", 88, 168, 88,
        &["iso", "xiso"], &["xbox", "microsoft xbox"]),
    system!("xbox360", "إكس بوكس 360", "Xbox 360", 121, 194, 87,
        &["iso", "god", "xex"], &["xbox360", "xbox 360", "x360"]),
    system!("pcecd", "بي سي إنجن سي دي", "PC Engine CD", 173, 85, 143,
        &["cue", "bin", "iso", "chd"], &["pcenginecd", "pc engine cd", "pcecd", "turbografxcd", "turbografx cd"]),
    system!("neogeo", "نيو جيو", "Neo Geo", 215, 183, 69,
        &[], &["neogeo", "neo geo", "neo-geo"]),
    system!("neogeocd", "نيو جيو سي دي", "Neo Geo CD", 170, 130, 69,
        &["cue", "bin", "iso", "chd"], &["neogeocd", "neo geo cd", "neo-geo cd"]),
    system!("3do", "3DO", "3DO Interactive Multiplayer", 150, 150, 168,
        &["iso", "cue", "bin", "chd"], &["3do", "panasonic3do", "3do interactive multiplayer"]),
    system!("cdi", "فيليبس سي دي-آي", "Philips CD-i", 136, 136, 160,
        &["cue", "bin", "iso", "chd"], &["cdi", "cd-i", "philipscdi", "philips cd-i"]),
    system!("intellivision", "إنتيليفيجن", "Mattel Intellivision", 189, 145, 69,
        &["int", "bin"], &["intellivision", "intv", "mattel intellivision"]),
    system!("coleco", "كوليكو فيجن", "ColecoVision", 149, 100, 69,
        &["col", "bin"], &["coleco", "colecovision", "coleco vision"]),
    system!("vectrex", "فيكتركس", "Vectrex", 98, 201, 196,
        &["vec", "bin"], &["vectrex"]),
    system!("zxspectrum", "زد إكس سبكتروم", "ZX Spectrum", 216, 85, 145,
        &["tzx", "tap", "z80", "sna", "szx", "dsk", "trd"], &["zxspectrum", "zx spectrum", "zxs", "spectrum"]),
    system!("dos", "دوس", "DOS", 152, 152, 118,
        &["exe", "com", "bat", "conf"], &["dos", "msdos", "ms-dos", "pc"]),
    system!("scummvm", "ScummVM", "ScummVM", 118, 165, 118,
        &["scummvm"], &["scummvm"]),
    system!("pico8", "بيكو-8", "PICO-8", 229, 85, 134,
        &["p8"], &["pico8", "pico-8", "pico 8"]),
    system!("ports", "منافذ الألعاب", "Game Ports", 138, 138, 138,
        &["sh", "exe"], &["ports", "port"]),
];

// Every ES-DE system from art-book-next-es-de beyond the base catalogue.
include!("systems_extra.rs");

/// Extensions we show in the library even when the system is ambiguous.
pub const ROM_EXTS: &[&str] = &[
    "nes", "unf", "unif", "fds", "sfc", "smc", "fig", "swc", "bs", "st", "z64", "n64", "v64",
    "ndd", "gcm", "dol", "rvz", "wbfs", "wad", "iso", "wud", "wux", "rpx", "wua", "nsp", "xci",
    "nsz", "xcz", "nca", "gb", "gbc", "gba", "agb", "nds", "dsi", "3ds", "cia", "cci", "cxi",
    "pbp", "cue", "bin", "img", "chd", "pkg", "cso", "vpk", "md", "gen", "smd", "32x", "sms",
    "gg", "gdi", "cdi", "pce", "sgx", "ngp", "ngc", "ws", "wsc", "a26", "a52", "a78", "lnx",
    "jag", "j64", "d64", "t64", "prg", "crt", "tap", "adf", "ipf", "dms", "mx1", "mx2", "rom",
    "vb", "vboy", "xiso", "god", "xex", "int", "col", "vec", "tzx", "z80", "sna", "szx", "dsk",
    "trd", "exe", "com", "bat", "conf", "scummvm", "p8", "sh",
    "zip", "7z", "rar",
];

pub const ARCHIVE_EXTS: &[&str] = &["zip", "7z", "rar"];

pub fn is_archive_ext(ext: &str) -> bool {
    let ext = ext.trim_start_matches('.').to_ascii_lowercase();
    ARCHIVE_EXTS.contains(&ext.as_str())
}

fn every_system() -> impl Iterator<Item = &'static SystemInfo> {
    SYSTEMS.iter().chain(SYSTEMS_EXTRA.iter())
}

fn normalized_tokens(text: &str) -> Vec<String> {
    text.split(|c: char| !c.is_ascii_alphanumeric())
        .filter(|part| !part.is_empty())
        .map(|part| part.to_ascii_lowercase())
        .collect()
}

/// Path segments normalized to lowercase alphanumerics, e.g.
/// `C:\Roms\sg-1000\game.bin` → `["c", "roms", "sg1000", "game", "bin"]`.
fn normalized_path_segments(path: &str) -> Vec<String> {
    path.split(|c| c == '/' || c == '\\' || c == ':' || c == '|')
        .map(|segment| {
            segment
                .chars()
                .filter(|c| c.is_ascii_alphanumeric())
                .flat_map(char::to_lowercase)
                .collect::<String>()
        })
        .filter(|segment| !segment.is_empty())
        .collect()
}

fn system_matches_path(system: &SystemInfo, segments: &[String]) -> bool {
    let id = normalized_tokens(system.id).join("");
    if !id.is_empty() && segments.iter().any(|segment| segment == &id) {
        return true;
    }
    if system.folders.iter().any(|folder| {
        let normalized = normalized_tokens(folder).join("");
        !normalized.is_empty() && segments.iter().any(|segment| segment == &normalized)
    }) {
        return true;
    }
    let label = normalized_tokens(system.label_en).join("");
    !label.is_empty() && segments.iter().any(|segment| segment == &label)
}

pub fn is_known_extension(ext: &str) -> bool {
    let ext = ext.trim_start_matches('.').to_ascii_lowercase();
    if ext.is_empty() {
        return false;
    }
    ROM_EXTS.contains(&ext.as_str())
        || every_system().any(|system| system.exts.iter().any(|known| *known == ext))
}

/// Picks the most likely system for an extension plus its path.
pub fn detect(ext: &str, path: &str) -> &'static SystemInfo {
    let ext = ext.trim_start_matches('.').to_ascii_lowercase();
    if ext.is_empty() {
        return &UNKNOWN;
    }
    let candidates: Vec<&'static SystemInfo> = every_system()
        .filter(|system| system.exts.iter().any(|known| *known == ext))
        .collect();
    if candidates.is_empty() {
        // Archives are not tied to a console; the folder hint decides.
        return system_from_path(path).unwrap_or(&UNKNOWN);
    }
    if candidates.len() == 1 {
        return candidates[0];
    }
    let segments = normalized_path_segments(path);
    // Folder hints are much stronger than the ambiguous extension.
    for candidate in &candidates {
        if system_matches_path(candidate, &segments) {
            return candidate;
        }
    }
    candidates[0]
}

fn system_from_path(path: &str) -> Option<&'static SystemInfo> {
    let segments = normalized_path_segments(path);
    if segments.is_empty() {
        return None;
    }
    every_system().find(|system| system_matches_path(system, &segments))
}

pub fn by_id(id: &str) -> &'static SystemInfo {
    every_system()
        .find(|system| system.id == id)
        .unwrap_or(&UNKNOWN)
}

pub fn all() -> impl Iterator<Item = &'static SystemInfo> {
    every_system()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn unique_extensions_map_directly() {
        assert_eq!(detect("nes", r"C:\Roms\anything.nes").id, "nes");
        assert_eq!(detect(".GBA", r"C:\x\game.gba").id, "gba");
        assert_eq!(detect("nsz", r"C:\x\game.nsz").id, "switch");
    }

    #[test]
    fn ambiguous_extensions_use_the_folder() {
        assert_eq!(detect("iso", r"C:\Roms\PS2\Game.iso").id, "ps2");
        assert_eq!(detect("iso", r"C:\Roms\Wii\Game.iso").id, "wii");
        assert_eq!(detect("chd", r"C:\Roms\Saturn\Game.chd").id, "saturn");
        assert_eq!(detect("cue", r"C:\Roms\PlayStation\Game.cue").id, "ps1");
    }

    #[test]
    fn archives_fall_back_to_the_folder() {
        assert_eq!(detect("zip", r"C:\Roms\SNES\Pack.zip").id, "snes");
        assert_eq!(detect("zip", r"C:\Roms\unknown\Pack.zip").id, "unknown");
    }

    #[test]
    fn expanded_catalogue_covers_es_de_systems() {
        assert!(all().count() >= 180);
        assert_eq!(by_id("ps4").id, "ps4");
        assert_eq!(by_id("xboxone").id, "xboxone");
        assert_eq!(by_id("atari800").id, "atari800");
        assert_eq!(system_from_path(r"C:\Roms\PS4\Game.pkg").unwrap().id, "ps4");
        assert_eq!(system_from_path(r"C:\Roms\sg-1000\Game.bin").unwrap().id, "sg-1000");
        assert_eq!(detect("cue", r"C:\Roms\Atari Jaguar CD\Game.cue").id, "atarijaguarcd");
        assert!(is_known_extension("p8"));
        assert!(is_known_extension("pdx"));
        assert!(!is_known_extension("notarom"));
    }
}
