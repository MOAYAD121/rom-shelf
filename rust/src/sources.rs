/// Download catalog sources: fetch a public JSON/TSV catalog, normalize it and
/// match its rows to the game opened in the Classics page.
///
/// The native app can fetch these URLs directly (no CORS), which is why the
/// Rust edition does not need the bundled snapshots the web edition ships.

use std::time::Duration;

use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::model::now_ms;
use crate::naming::normalize_title;

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
pub struct SourceDef {
    pub id: String,
    pub name: String,
    pub url: String,
    pub platform: String,
    pub enabled: bool,
    pub item_count: usize,
    pub last_updated: u64,
    pub status: String,
}

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
pub struct SourceItem {
    pub title: String,
    pub key: String,
    pub platform: String,
    pub uris: Vec<String>,
    pub size: String,
    pub source: String,
    pub updated: String,
}

pub const RUTRACKER_URL: &str = "https://hydralinks.cloud/sources/roms-portugues.json";
pub const SAKURA_URL: &str = "https://sakurashop.st/shop.json";

pub fn builtins() -> Vec<SourceDef> {
    let catalog = |name: &str, url: &str| SourceDef {
        id: format!("builtin:{url}"),
        name: name.to_string(),
        url: url.to_string(),
        platform: String::new(),
        enabled: false,
        item_count: 0,
        last_updated: 0,
        status: String::new(),
    };
    vec![
        catalog("Redump", "https://wkeynhk.online/redump.json"),
        catalog("No-Intro", "https://wkeynhk.online/no-intro.json"),
        catalog("Rutracker Consoles", RUTRACKER_URL),
        catalog("Sakura Shop", SAKURA_URL),
        catalog("Redump PS", "https://wkeynhk.online/rt_ps.json"),
        catalog(
            "NoPayStation",
            "https://nopaystation.com/tsv/PSX_GAMES.tsv",
        ),
        catalog("MarioCube", "https://repo.mariocube.com/Wii/"),
        catalog(
            "Internet Archive",
            "https://archive.org/advancedsearch.php?q=mediatype%3Asoftware%20AND%20games&fl%5B%5D=identifier&fl%5B%5D=title&rows=40&page=1&output=json",
        ),
    ]
}

/// Refreshes one source and returns its normalized rows.
pub fn fetch(source: &SourceDef) -> Result<Vec<SourceItem>, String> {
    let client = reqwest::blocking::Client::builder()
        .user_agent(concat!("ROM Shelf/", env!("CARGO_PKG_VERSION")))
        .timeout(Duration::from_secs(180))
        .build()
        .map_err(|error| format!("تعذّر بدء HTTP: {error}"))?;
    let response = client
        .get(&source.url)
        .send()
        .map_err(|error| format!("تعذّر الوصول إلى المصدر: {error}"))?;
    if !response.status().is_success() {
        return Err(format!("HTTP {}", response.status().as_u16()));
    }
    let text = response
        .text()
        .map_err(|error| format!("تعذّر قراءة الاستجابة: {error}"))?;

    let items = if source.url.contains("sakurashop") {
        parse_sakura(&text, &source.name)?
    } else if source.url.contains(".tsv") {
        parse_tsv(&text, &source.name)?
    } else if source.url.contains("archive.org") {
        parse_internet_archive(&text, &source.name)?
    } else if source.url.contains("mariocube") {
        parse_directory(&text, &source.name, &source.url)?
    } else {
        parse_json_catalog(&text, &source.name)?
    };
    if items.is_empty() {
        return Err("لم يُعثر على عناصر قابلة للتحميل في المصدر".to_string());
    }
    Ok(items)
}

fn parse_json_catalog(text: &str, source_name: &str) -> Result<Vec<SourceItem>, String> {
    let value: Value =
        serde_json::from_str(text).map_err(|error| format!("JSON غير صالح: {error}"))?;
    let Some(rows) = extract_rows(&value) else {
        return Ok(Vec::new());
    };
    Ok(rows
        .iter()
        .filter_map(|row| hydra_item(row, source_name))
        .collect())
}

fn extract_rows(value: &Value) -> Option<Vec<&Value>> {
    if let Some(array) = value.as_array() {
        return Some(array.iter().collect());
    }
    let object = value.as_object()?;
    const KEYS: &[&str] = &[
        "items", "data", "results", "games", "roms", "downloads", "list", "catalog", "entries",
        "files", "docs", "rows", "records", "torrents",
    ];
    for key in KEYS {
        if let Some(array) = object.get(*key).and_then(Value::as_array) {
            return Some(array.iter().collect());
        }
        if let Some(inner) = object.get(*key).and_then(Value::as_object) {
            for nested in ["items", "docs", "files"] {
                if let Some(array) = inner.get(nested).and_then(Value::as_array) {
                    return Some(array.iter().collect());
                }
            }
        }
    }
    // Some catalogs are maps of id -> row.
    let values: Vec<&Value> = object
        .values()
        .filter(|entry| entry.is_object())
        .collect();
    if !values.is_empty()
        && values
            .iter()
            .all(|entry| string_field(entry, &["title", "name"]).is_some())
    {
        return Some(values);
    }
    None
}

fn string_field(value: &Value, keys: &[&str]) -> Option<String> {
    let object = value.as_object()?;
    for key in keys {
        if let Some(text) = object.get(*key).and_then(Value::as_str) {
            let trimmed = text.trim();
            if !trimmed.is_empty() {
                return Some(trimmed.to_string());
            }
        }
        if let Some(number) = object.get(*key).and_then(Value::as_number) {
            return Some(number.to_string());
        }
    }
    None
}

fn uri_list(value: &Value, keys: &[&str]) -> Vec<String> {
    let Some(object) = value.as_object() else {
        return Vec::new();
    };
    let mut out: Vec<String> = Vec::new();
    for key in keys {
        let Some(entry) = object.get(*key) else {
            continue;
        };
        match entry {
            Value::String(text) => {
                for part in text.split(['\n', ',', ' ']) {
                    let part = part.trim();
                    if (part.starts_with("http") || part.starts_with("magnet:")) && !part.is_empty()
                    {
                        out.push(part.to_string());
                    }
                }
            }
            Value::Array(list) => {
                for value in list {
                    if let Some(text) = value.as_str() {
                        let text = text.trim();
                        if !text.is_empty() {
                            out.push(text.to_string());
                        }
                    } else if let Some(url) = value
                        .as_object()
                        .and_then(|map| map.get("url").or_else(|| map.get("uri")))
                        .and_then(Value::as_str)
                    {
                        out.push(url.trim().to_string());
                    }
                }
            }
            _ => {}
        }
        if !out.is_empty() {
            break;
        }
    }
    out.retain(|uri| uri.starts_with("http") || uri.starts_with("magnet:"));
    out.dedup();
    out
}

fn hydra_item(row: &Value, source_name: &str) -> Option<SourceItem> {
    let title = string_field(row, &["title", "name", "game", "fileName", "file"])?;
    let uris = uri_list(row, &["uris", "urls", "links", "magnets", "uri", "url", "link", "magnet"]);
    if uris.is_empty() {
        return None;
    }
    let platform = string_field(row, &["platform", "system", "console", "platformName"])
        .unwrap_or_default();
    let key = crate::naming::parse(&title).base_title;
    Some(SourceItem {
        key: if key.is_empty() { normalize_title(&title) } else { key },
        title,
        platform,
        uris,
        size: string_field(row, &["fileSize", "size", "sizeStr", "size_str", "file_size"])
            .unwrap_or_default(),
        source: source_name.to_string(),
        updated: string_field(row, &["uploadDate", "date", "updatedAt", "addedAt"])
            .unwrap_or_default(),
    })
}

/// Sakura Shop publishes `{ "files": [ { "url": "files/.../Game [ID][US][v0].nsz", "size": 9 } ] }`.
fn parse_sakura(text: &str, source_name: &str) -> Result<Vec<SourceItem>, String> {
    let value: Value =
        serde_json::from_str(text).map_err(|error| format!("JSON غير صالح: {error}"))?;
    let files = value
        .get("files")
        .and_then(Value::as_array)
        .or_else(|| value.as_array())
        .ok_or_else(|| "ملف Sakura بلا قائمة files".to_string())?;
    let mut items = Vec::new();
    let mut seen = std::collections::HashSet::new();
    for file in files {
        let Some(raw) = file.get("url").and_then(Value::as_str) else {
            continue;
        };
        let local = raw.split('#').next().unwrap_or(raw);
        let Some(name) = local.rsplit('/').next() else {
            continue;
        };
        let decoded = percent_decode(name);
        let lower = decoded.to_ascii_lowercase();
        if ![".nsp", ".nsz", ".xci", ".xcz", ".nca"]
            .iter()
            .any(|extension| lower.ends_with(extension))
        {
            continue;
        }
        let title = sakura_title(&decoded);
        if title.is_empty() {
            continue;
        }
        let uri = if local.starts_with("http") {
            local.to_string()
        } else {
            format!("https://sakurashop.st/{local}")
        };
        if !seen.insert(uri.clone()) {
            continue;
        }
        let size = file
            .get("size")
            .and_then(Value::as_u64)
            .map(human_size)
            .unwrap_or_default();
        items.push(SourceItem {
            key: normalize_title(&title),
            title,
            platform: "switch".to_string(),
            uris: vec![uri],
            size,
            source: source_name.to_string(),
            updated: String::new(),
        });
    }
    Ok(items)
}

fn sakura_title(name: &str) -> String {
    let stem = name.rsplit_once('.').map(|(stem, _)| stem).unwrap_or(name);
    let mut out = String::with_capacity(stem.len());
    let mut bracket = false;
    for ch in stem.chars() {
        match ch {
            '[' => bracket = true,
            ']' => bracket = false,
            _ if bracket => {}
            _ => out.push(ch),
        }
    }
    // Drop release-site tags such as "(nsw2u.com)".
    while let (Some(open), Some(close)) = (out.rfind('('), out.rfind(')')) {
        if close == out.len() - 1 {
            let inner = &out[open + 1..close];
            let site = inner.contains('.')
                || inner.to_ascii_lowercase().contains("nsw2u")
                || inner.to_ascii_lowercase().contains("nxbrew");
            if site {
                out.truncate(open);
                continue;
            }
        }
        break;
    }
    out.split_whitespace().collect::<Vec<_>>().join(" ")
}

fn human_size(bytes: u64) -> String {
    const UNITS: [&str; 5] = ["B", "KB", "MB", "GB", "TB"];
    let mut value = bytes as f64;
    let mut index = 0;
    while value >= 1024.0 && index + 1 < UNITS.len() {
        value /= 1024.0;
        index += 1;
    }
    if index == 0 {
        format!("{bytes} B")
    } else {
        format!("{value:.2} {}", UNITS[index])
    }
}

fn percent_decode(input: &str) -> String {
    let bytes = input.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut index = 0;
    while index < bytes.len() {
        if bytes[index] == b'%' && index + 2 < bytes.len() {
            if let Ok(text) = std::str::from_utf8(&bytes[index + 1..index + 3]) {
                if let Ok(value) = u8::from_str_radix(text, 16) {
                    out.push(value);
                    index += 3;
                    continue;
                }
            }
        }
        out.push(bytes[index]);
        index += 1;
    }
    String::from_utf8_lossy(&out).to_string()
}

/// NoPayStation TSV: `Title ID  Region  Name  PKG direct link  ...`.
fn parse_tsv(text: &str, source_name: &str) -> Result<Vec<SourceItem>, String> {
    let mut lines = text.lines();
    let header = lines.next().ok_or_else(|| "ملف TSV فارغ".to_string())?;
    let columns: Vec<String> = header.split('\t').map(|part| part.trim().to_lowercase()).collect();
    let index_of = |names: &[&str]| -> Option<usize> {
        columns
            .iter()
            .position(|column| names.iter().any(|name| column == name))
    };
    let name_index = index_of(&["name", "title"]).ok_or_else(|| "TSV بلا عمود Name".to_string())?;
    let link_index = index_of(&["pkg direct link", "pkg direct link (http)", "link", "url"])
        .ok_or_else(|| "TSV بلا عمود رابط".to_string())?;
    let size_index = index_of(&["file size", "size"]);
    let mut items = Vec::new();
    for line in lines {
        let fields: Vec<&str> = line.split('\t').collect();
        if fields.len() <= name_index.max(link_index) {
            continue;
        }
        let title = fields[name_index].trim();
        let uri = fields[link_index].trim();
        if title.is_empty() || !uri.starts_with("http") {
            continue;
        }
        items.push(SourceItem {
            key: normalize_title(title),
            title: title.to_string(),
            platform: "ps1".to_string(),
            uris: vec![uri.to_string()],
            size: size_index
                .and_then(|index| fields.get(index))
                .map(|value| human_size(value.trim().parse::<u64>().unwrap_or(0)))
                .unwrap_or_default(),
            source: source_name.to_string(),
            updated: String::new(),
        });
    }
    Ok(items)
}

/// Internet Archive advanced search: one row per identifier.
fn parse_internet_archive(text: &str, source_name: &str) -> Result<Vec<SourceItem>, String> {
    let value: Value =
        serde_json::from_str(text).map_err(|error| format!("JSON غير صالح: {error}"))?;
    let docs = value
        .get("response")
        .and_then(|response| response.get("docs"))
        .and_then(Value::as_array)
        .ok_or_else(|| "استجابة Internet Archive بلا docs".to_string())?;
    let mut items = Vec::new();
    for doc in docs {
        let Some(identifier) = doc.get("identifier").and_then(Value::as_str) else {
            continue;
        };
        let title = doc
            .get("title")
            .and_then(Value::as_str)
            .unwrap_or(identifier)
            .to_string();
        items.push(SourceItem {
            key: normalize_title(&title),
            title,
            platform: String::new(),
            uris: vec![format!("https://archive.org/details/{identifier}")],
            size: String::new(),
            source: source_name.to_string(),
            updated: String::new(),
        });
    }
    Ok(items)
}

/// MarioCube returns an HTML directory listing.
fn parse_directory(text: &str, source_name: &str, base: &str) -> Result<Vec<SourceItem>, String> {
    let mut items = Vec::new();
    let mut rest = text;
    while let Some(index) = rest.find("href=\"") {
        rest = &rest[index + 6..];
        let Some(end) = rest.find('"') else {
            break;
        };
        let href = &rest[..end];
        if href.starts_with("http") || href.ends_with('/') || href.starts_with('?') {
            continue;
        }
        let uri = format!(
            "{}/{}",
            base.trim_end_matches('/'),
            href.trim_start_matches('/')
        );
        let title = percent_decode(href);
        if !title.is_empty() {
            items.push(SourceItem {
                key: normalize_title(&title),
                title,
                platform: String::new(),
                uris: vec![uri],
                size: String::new(),
                source: source_name.to_string(),
                updated: String::new(),
            });
        }
        if items.len() >= 500 {
            break;
        }
    }
    Ok(items)
}

fn platform_label(id: &str) -> &'static str {
    match id.to_ascii_lowercase().as_str() {
        "nes" => "nintendo entertainment system",
        "snes" => "super nintendo",
        "n64" => "nintendo 64",
        "gc" | "gamecube" => "gamecube",
        "wii" => "wii",
        "wiiu" => "wii u",
        "switch" | "ns" | "ns2" => "switch",
        "gb" => "game boy",
        "gbc" => "game boy color",
        "gba" => "game boy advance",
        "nds" | "ds" => "nintendo ds",
        "3ds" => "3ds",
        "ps1" | "psx" => "playstation",
        "ps2" => "playstation 2",
        "ps3" => "playstation 3",
        "ps4" => "playstation 4",
        "ps5" => "playstation 5",
        "psp" => "playstation portable",
        "psvita" | "vita" => "playstation vita",
        "genesis" | "md" | "megadrive" => "genesis",
        "sms" => "master system",
        "gg" | "gamegear" => "game gear",
        "saturn" => "saturn",
        "dreamcast" => "dreamcast",
        "pce" | "turbografx" => "turbografx",
        "ngp" | "neogeopocket" => "neo geo pocket",
        "ws" | "wonderswan" => "wonderswan",
        "atari2600" => "atari 2600",
        "atari7800" => "atari 7800",
        "lynx" => "lynx",
        "jaguar" => "jaguar",
        "c64" => "commodore 64",
        "amiga" => "amiga",
        _ => "",
    }
}

fn platform_matches(source_platform: &str, classic_id: &str, classic_label: &str) -> bool {
    if source_platform.trim().is_empty() {
        return true;
    }
    let source = normalize_title(platform_label(source_platform));
    let label = normalize_title(classic_label);
    let id = normalize_title(classic_id);
    if source.is_empty() {
        return true;
    }
    label.contains(&source)
        || source.contains(&label)
        || id == normalize_title(source_platform)
        || id.contains(&normalize_title(source_platform))
}

fn title_matches(item_key: &str, target: &str, alternates: &[String]) -> bool {
    if item_key == target || alternates.iter().any(|alternate| alternate == item_key) {
        return true;
    }
    let item_tokens: Vec<&str> = item_key.split_whitespace().collect();
    let contains = |a: &str, b: &str| {
        if a.len() < 4 || b.len() < 4 {
            return false;
        }
        if a.contains(b) {
            // The row may add words the game title does not have, but a sequel
            // number or a release marker means a different game.
            let extra: Vec<&str> = a
                .split_whitespace()
                .filter(|word| !b.split_whitespace().any(|known| known == *word))
                .collect();
            !extra.is_empty()
                && extra
                    .iter()
                    .all(|word| !word.chars().any(|ch| ch.is_ascii_digit()))
        } else if b.contains(a) {
            a.split_whitespace().count() >= 2
        } else {
            false
        }
    };
    if contains(item_key, target) || alternates.iter().any(|alternate| contains(item_key, alternate)) {
        return true;
    }
    // A row whose title is an abbreviation of the game is accepted only when
    // at least two words match ("Zelda Tears of the Kingdom").
    item_tokens.len() >= 2 && target.contains(item_key)
}

/// Finds rows that belong to one classic game.
pub fn find_matches(
    items: &[SourceItem],
    title: &str,
    alternates: &[String],
    platform_id: &str,
    platform_label_text: &str,
    limit: usize,
) -> Vec<SourceItem> {
    let target = normalize_title(title);
    let alternates: Vec<String> = alternates
        .iter()
        .map(|alternate| normalize_title(alternate))
        .filter(|alternate| !alternate.is_empty())
        .collect();
    let mut out = Vec::new();
    let mut seen = std::collections::HashSet::new();
    for item in items {
        if !platform_matches(&item.platform, platform_id, platform_label_text) {
            continue;
        }
        if !title_matches(&item.key, &target, &alternates) {
            continue;
        }
        if let Some(uri) = item.uris.first() {
            if !seen.insert(uri.clone()) {
                continue;
            }
        }
        out.push(item.clone());
        if out.len() >= limit {
            break;
        }
    }
    out
}

pub fn new_def(name: &str, url: &str) -> SourceDef {
    SourceDef {
        id: format!("builtin:{url}"),
        name: name.to_string(),
        url: url.to_string(),
        platform: String::new(),
        enabled: true,
        item_count: 0,
        last_updated: now_ms(),
        status: "في الانتظار".to_string(),
    }
}

/// Cache location for the normalized rows of one source, so a restart does
/// not have to refetch a multi-megabyte catalog.
pub fn cache_path(id: &str) -> std::path::PathBuf {
    use std::hash::{Hash, Hasher};
    let mut hasher = std::collections::hash_map::DefaultHasher::new();
    id.hash(&mut hasher);
    let name = format!("{:016x}.json", hasher.finish());
    let base = std::env::var_os("APPDATA")
        .map(std::path::PathBuf::from)
        .or_else(|| std::env::var_os("HOME").map(std::path::PathBuf::from))
        .unwrap_or_else(std::env::temp_dir);
    base.join("RomShelf").join("sources").join(name)
}

pub fn save_cache(id: &str, items: &[SourceItem]) -> Result<(), String> {
    let path = cache_path(id);
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent).map_err(|error| format!("{error}"))?;
    }
    let text = serde_json::to_string(items).map_err(|error| format!("{error}"))?;
    let temporary = path.with_extension("json.tmp");
    std::fs::write(&temporary, text).map_err(|error| format!("{error}"))?;
    std::fs::rename(&temporary, &path).map_err(|error| format!("{error}"))?;
    Ok(())
}

pub fn load_cache(id: &str) -> Option<Vec<SourceItem>> {
    let text = std::fs::read_to_string(cache_path(id)).ok()?;
    serde_json::from_str(&text).ok()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn hydra_catalog_is_parsed() {
        let text = r#"{"name":"Redump","downloads":[
          {"title":"Game (USA)","uris":["https://example.test/game.zip"],"fileSize":"1.2 GB","platform":"ps2"}
        ]}"#;
        let items = parse_json_catalog(text, "Redump").expect("parse");
        assert_eq!(items.len(), 1);
        assert_eq!(items[0].title, "Game (USA)");
        assert_eq!(items[0].platform, "ps2");
        assert_eq!(items[0].size, "1.2 GB");
        assert_eq!(items[0].key, "game");
    }

    #[test]
    fn sakura_files_become_switch_items() {
        let text = r#"{"files":[
          {"url":"files/M/Mario%20Kart/Mario%20Kart%208%20Deluxe%20%5B0100152000022000%5D%5BUS%5D%5Bv0%5D.nsz","size":1048576}
        ]}"#;
        let items = parse_sakura(text, "Sakura Shop").expect("parse");
        assert_eq!(items.len(), 1);
        assert_eq!(items[0].title, "Mario Kart 8 Deluxe");
        assert_eq!(items[0].platform, "switch");
        assert!(items[0].uris[0].starts_with("https://sakurashop.st/files/"));
        assert_eq!(items[0].size, "1.00 MB");
    }

    #[test]
    fn nps_tsv_is_parsed() {
        let text = "Title ID\tRegion\tName\tPKG Direct Link\tFile Size\nNPUF30001\tJP\tGaiaSeed\thttp://x/y.pkg\t66720144\n";
        let items = parse_tsv(text, "NoPayStation").expect("parse");
        assert_eq!(items.len(), 1);
        assert_eq!(items[0].title, "GaiaSeed");
        assert_eq!(items[0].uris[0], "http://x/y.pkg");
        assert_eq!(items[0].platform, "ps1");
    }

    #[test]
    fn matching_respects_platform_and_title() {
        let items = vec![
            SourceItem {
                title: "Super Mario World (USA)".into(),
                key: "super mario world".into(),
                platform: "snes".into(),
                uris: vec!["https://x/a.zip".into()],
                ..Default::default()
            },
            SourceItem {
                title: "Super Mario World 2".into(),
                key: "super mario world 2".into(),
                platform: "snes".into(),
                uris: vec!["https://x/b.zip".into()],
                ..Default::default()
            },
        ];
        let matches = find_matches(
            &items,
            "Super Mario World",
            &[],
            "snes",
            "Super Nintendo",
            10,
        );
        assert_eq!(matches.len(), 1);
        assert_eq!(matches[0].uris[0], "https://x/a.zip");
    }

    #[test]
    fn platform_labels_match_short_source_ids() {
        assert!(platform_matches("ps2", "sonyplaystation2", "Sony Playstation 2"));
        assert!(platform_matches("switch", "switch", "Nintendo Switch"));
        assert!(!platform_matches("ps2", "snes", "Super Nintendo"));
    }

    #[test]
    fn directory_listing_is_parsed() {
        let html = r#"<a href="file.zip">x</a><a href="sub/">dir</a>"#;
        let items = parse_directory(html, "MarioCube", "https://repo.mariocube.com/Wii").unwrap();
        assert_eq!(items.len(), 1);
        assert_eq!(items[0].uris[0], "https://repo.mariocube.com/Wii/file.zip");
    }
}
