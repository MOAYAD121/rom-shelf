/// Filename parsing: turns `Game (USA) (Rev 1) (Disc 2) [v1.0].zip` into a
/// title, its region set, revision/disc/version and item kind.

use crate::model::ItemKind;

#[derive(Clone, Debug, Default)]
pub struct ParsedName {
    pub title: String,
    pub base_title: String,
    pub regions: Vec<String>,
    pub region: String,
    pub revision: String,
    pub disc: u32,
    pub version: String,
    pub kind: ItemKind,
}

const REGIONS: &[(&str, &str)] = &[
    ("usa", "USA"),
    ("us", "USA"),
    ("america", "USA"),
    ("europe", "Europe"),
    ("eur", "Europe"),
    ("eu", "Europe"),
    ("japan", "Japan"),
    ("jpn", "Japan"),
    ("jp", "Japan"),
    ("world", "World"),
    ("worldwide", "World"),
    ("korea", "Korea"),
    ("kr", "Korea"),
    ("china", "China"),
    ("cn", "China"),
    ("taiwan", "Taiwan"),
    ("tw", "Taiwan"),
    ("brazil", "Brazil"),
    ("br", "Brazil"),
    ("germany", "Germany"),
    ("de", "Germany"),
    ("france", "France"),
    ("fr", "France"),
    ("spain", "Spain"),
    ("es", "Spain"),
    ("italy", "Italy"),
    ("it", "Italy"),
    ("australia", "Australia"),
    ("au", "Australia"),
    ("canada", "Canada"),
    ("ca", "Canada"),
    ("netherlands", "Netherlands"),
    ("nl", "Netherlands"),
    ("russia", "Russia"),
    ("ru", "Russia"),
    ("asia", "Asia"),
];

const LANGUAGES: &[&str] = &[
    "en", "fr", "de", "es", "it", "ja", "ko", "zh", "pt", "nl", "sv", "fi", "da", "no", "pl", "ru",
    "tr", "ar", "he", "cs", "el", "hu", "ro", "th", "vi", "id",
];

const VARIANT_WORDS: &[&str] = &[
    "beta", "proto", "prototype", "demo", "sample", "trial", "kiosk", "debug", "test", "unlicensed",
    "aftermarket", "virtual console", "classic mini", "switch online",
];

pub fn normalize_title(title: &str) -> String {
    let mut out = String::with_capacity(title.len());
    let mut space = false;
    for ch in title.chars() {
        if ch.is_alphanumeric() {
            for lower in ch.to_lowercase() {
                out.push(lower);
            }
            space = false;
        } else if !space && !out.is_empty() {
            out.push(' ');
            space = true;
        }
    }
    let trimmed = out.trim();
    trimmed.strip_prefix("the ").unwrap_or(trimmed).to_string()
}

fn is_region_token(token: &str) -> Option<&'static str> {
    let token = token.trim().to_ascii_lowercase();
    REGIONS
        .iter()
        .find(|(key, _)| *key == token)
        .map(|(_, label)| *label)
}

fn is_language_list(token: &str) -> bool {
    let parts: Vec<String> = token
        .split([',', '/', '-'])
        .map(|part| part.trim().to_ascii_lowercase())
        .filter(|part| !part.is_empty())
        .collect();
    !parts.is_empty() && parts.iter().all(|part| LANGUAGES.contains(&part.as_str()))
}

/// True when a parenthesised/bracketed group is release metadata, not a title.
fn is_metadata(token: &str) -> bool {
    let lower = token.trim().to_ascii_lowercase();
    if lower.is_empty() {
        return true;
    }
    if is_region_token(&lower).is_some() || is_language_list(&lower) {
        return true;
    }
    if lower.starts_with('v') && lower[1..].chars().next().is_some_and(|c| c.is_ascii_digit()) {
        return true;
    }
    if lower.chars().all(|c| c.is_ascii_digit()) {
        return true;
    }
    if lower.starts_with("rev") || lower.starts_with("revision") || lower.starts_with("ver") {
        return true;
    }
    if lower.starts_with("disc")
        || lower.starts_with("disk")
        || lower.starts_with("cd ")
        || lower.starts_with("dvd")
        || lower.starts_with("side")
    {
        return true;
    }
    let words: Vec<&str> = lower
        .split(|c: char| !c.is_ascii_alphanumeric())
        .filter(|part| !part.is_empty())
        .collect();
    if words.is_empty() {
        return true;
    }
    words.iter().all(|word| {
        VARIANT_WORDS.iter().any(|known| known == word)
            || matches!(
                *word,
                "update" | "dlc" | "hack" | "homebrew" | "bios" | "patch" | "base" | "rev"
            )
            || word.chars().all(|c| c.is_ascii_digit())
    })
}

fn region_from_groups(groups: &[String]) -> Vec<String> {
    let mut regions = Vec::new();
    for group in groups {
        // `(En,Fr,De)` is a language list, not three regions. Language codes
        // are written in mixed case; region tags are upper case or full names.
        if is_language_list(group) && group.chars().any(|ch| ch.is_ascii_lowercase()) {
            continue;
        }
        for part in group.split([',', '/']) {
            if let Some(region) = is_region_token(part) {
                if !regions.iter().any(|existing| existing == region) {
                    regions.push(region.to_string());
                }
            }
        }
    }
    regions
}

fn first_group_number(groups: &[String], prefixes: &[&str]) -> Option<u32> {
    for group in groups {
        let lower = group.to_ascii_lowercase();
        for prefix in prefixes {
            if let Some(rest) = lower.strip_prefix(prefix) {
                let digits: String = rest.chars().filter(|c| c.is_ascii_digit()).collect();
                if let Ok(value) = digits.parse() {
                    return Some(value);
                }
            }
        }
    }
    None
}

fn version_from(name: &str) -> String {
    // `[v131072]` or `(v1.4.0)` anywhere in the file name.
    let bytes: Vec<char> = name.chars().collect();
    for (index, ch) in bytes.iter().enumerate() {
        if (*ch == 'v' || *ch == 'V') && index > 0 {
            let prev = bytes[index - 1];
            if prev != '[' && prev != '(' && prev != ' ' && prev != '-' && prev != '_' {
                continue;
            }
            let digits: String = bytes[index + 1..]
                .iter()
                .take_while(|c| c.is_ascii_digit() || **c == '.')
                .collect();
            if !digits.is_empty() {
                return digits;
            }
        }
    }
    String::new()
}

fn classify(text: &str) -> ItemKind {
    let lower = text.to_ascii_lowercase();
    let words: Vec<&str> = lower
        .split(|c: char| !c.is_ascii_alphanumeric())
        .filter(|part| !part.is_empty())
        .collect();
    if words.iter().any(|word| *word == "update") {
        return ItemKind::Update;
    }
    if words.iter().any(|word| *word == "dlc") {
        return ItemKind::Dlc;
    }
    if words.iter().any(|word| *word == "hack") {
        return ItemKind::Hack;
    }
    if words.iter().any(|word| *word == "homebrew") {
        return ItemKind::Homebrew;
    }
    if words.iter().any(|word| *word == "bios") {
        return ItemKind::Bios;
    }
    if words.iter().any(|word| *word == "patch") {
        return ItemKind::Patch;
    }
    ItemKind::Game
}

/// Parses one file name (a full path is accepted too).
pub fn parse(name: &str) -> ParsedName {
    let file = name
        .rsplit(['\\', '/'])
        .next()
        .unwrap_or(name)
        .trim()
        .to_string();
    let stem = match file.rfind('.') {
        Some(dot) if dot > 0 => &file[..dot],
        _ => file.as_str(),
    };

    let mut groups: Vec<String> = Vec::new();
    let mut kept: Vec<String> = Vec::new();
    let mut buffer = String::new();
    let mut bracket = false;
    let mut paren = false;
    for ch in stem.chars() {
        match ch {
            '[' => {
                bracket = true;
                buffer.clear();
            }
            ']' => {
                if bracket {
                    groups.push(buffer.trim().to_string());
                }
                bracket = false;
                buffer.clear();
            }
            '(' => {
                paren = true;
                buffer.clear();
            }
            ')' => {
                if paren {
                    let token = buffer.trim().to_string();
                    groups.push(token.clone());
                    if !is_metadata(&token) {
                        kept.push(token);
                    }
                }
                paren = false;
                buffer.clear();
            }
            _ if bracket || paren => buffer.push(ch),
            _ => kept.push(ch.to_string()),
        }
    }
    if bracket || paren {
        // Unbalanced group: keep the text rather than losing the title.
        kept.push(buffer);
    }

    let title = kept
        .join("")
        .replace('_', " ")
        .replace('.', " ")
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ");
    let title = title.trim().to_string();

    let regions = region_from_groups(&groups);
    let revision = groups
        .iter()
        .find(|group| {
            let lower = group.to_ascii_lowercase();
            lower.starts_with("rev") || lower.starts_with("revision")
        })
        .cloned()
        .unwrap_or_default();
    let disc = first_group_number(&groups, &["disc ", "disc", "disk ", "disk", "cd ", "cd"]).unwrap_or(0);
    let version = {
        let parsed = version_from(stem);
        if parsed.is_empty() {
            groups
                .iter()
                .find(|group| {
                    let lower = group.to_ascii_lowercase();
                    lower.starts_with('v')
                        && lower[1..].chars().next().is_some_and(|c| c.is_ascii_digit())
                })
                .map(|group| group.trim_start_matches(['v', 'V']).to_string())
                .unwrap_or_default()
        } else {
            parsed
        }
    };

    let kind = classify(&format!("{} {}", stem, groups.join(" ")));
    ParsedName {
        base_title: normalize_title(&title),
        title,
        region: regions.first().cloned().unwrap_or_default(),
        regions,
        revision,
        disc,
        version,
        kind,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn strips_regions_revisions_and_discs() {
        let parsed = parse(r"C:\Roms\SNES\Super Mario World (USA) (Rev 1) (Disc 2).sfc");
        assert_eq!(parsed.title, "Super Mario World");
        assert_eq!(parsed.base_title, "super mario world");
        assert_eq!(parsed.region, "USA");
        assert_eq!(parsed.revision, "Rev 1");
        assert_eq!(parsed.disc, 2);
        assert_eq!(parsed.kind, ItemKind::Game);
    }

    #[test]
    fn keeps_title_words_outside_metadata_groups() {
        let parsed = parse("The Legend of Zelda - Tears of the Kingdom (Europe) [0100F2C0115B6000][v0].nsp");
        assert_eq!(parsed.title, "The Legend of Zelda - Tears of the Kingdom");
        assert_eq!(parsed.region, "Europe");
        assert_eq!(parsed.version, "0");
    }

    #[test]
    fn detects_dlc_updates_and_hacks() {
        assert_eq!(parse("Game (Update 1.2).zip").kind, ItemKind::Update);
        assert_eq!(parse("Game (DLC) Pack.zip").kind, ItemKind::Dlc);
        assert_eq!(parse("Game (Hack).nes").kind, ItemKind::Hack);
        assert_eq!(parse("Game (Homebrew).gba").kind, ItemKind::Homebrew);
    }

    #[test]
    fn language_groups_are_metadata_but_edition_names_are_not() {
        let parsed = parse("Game (En,Fr,De) (Deluxe Edition) (USA).iso");
        assert_eq!(parsed.title, "Game Deluxe Edition");
        assert_eq!(parsed.region, "USA");
    }

    #[test]
    fn normalizes_punctuation_and_leading_article() {
        assert_eq!(normalize_title("The Witcher 3: Wild Hunt"), "witcher 3 wild hunt");
        assert_eq!(normalize_title("Spider-Man"), "spider man");
    }

    #[test]
    fn handles_arabic_titles() {
        let parsed = parse("لعبة عربية (USA).nes");
        assert!(parsed.title.contains("لعبة"));
    }
}
