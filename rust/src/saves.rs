/// Public save-file and cheat-code search.
///
/// The web edition scrapes several repositories through GitHub's API. The Rust
/// edition does the same for the repositories that expose a stable tree, with
/// an on-disk cache so GitHub's unauthenticated rate limit is not exhausted.

use std::collections::{BTreeMap, HashSet};
use std::path::PathBuf;
use std::time::{Duration, SystemTime};

use serde::{Deserialize, Serialize};

use unicode_normalization::UnicodeNormalization;

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
pub enum SaveKind {
    #[default]
    Save,
    Cheat,
}

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
pub struct SaveHit {
    pub kind: SaveKind,
    pub source: String,
    pub title: String,
    pub url: String,
    pub size: u64,
    pub description: String,
    pub code: String,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
struct TreeEntry {
    path: String,
    #[serde(rename = "type")]
    kind: String,
    #[serde(default)]
    size: u64,
}

#[derive(Deserialize)]
struct TreeResponse {
    #[serde(default)]
    tree: Vec<TreeEntry>,
    #[serde(default)]
    truncated: bool,
}

struct Repo {
    source: &'static str,
    repo: &'static str,
    branch: &'static str,
    raw_base: &'static str,
    prefix: Option<&'static str>,
    suffix: Option<&'static str>,
}

static APOLLO: Repo = Repo {
    source: "Apollo Saves",
    repo: "bucanero/apollo-saves",
    branch: "master",
    raw_base: "https://raw.githubusercontent.com/bucanero/apollo-saves/master/",
    prefix: None,
    suffix: None,
};

static RETROPIE: Repo = Repo {
    source: "RetroPie Saves",
    repo: "madmodder123/retropie_saves",
    branch: "master",
    raw_base: "https://raw.githubusercontent.com/madmodder123/retropie_saves/master/",
    prefix: None,
    suffix: None,
};

static MEMCARD: Repo = Repo {
    source: "MemCard Pro Packs",
    repo: "Pezz82/MemCard-Pro-Packs",
    branch: "main",
    raw_base: "https://raw.githubusercontent.com/Pezz82/MemCard-Pro-Packs/main/",
    prefix: None,
    suffix: None,
};

static LIBRETRO_CHEATS: Repo = Repo {
    source: "Libretro Cheats",
    repo: "libretro/libretro-database",
    branch: "master",
    raw_base: "https://raw.githubusercontent.com/libretro/libretro-database/master/",
    prefix: Some("cht/"),
    suffix: Some(".cht"),
};

const SAVE_EXTENSIONS: &[&str] = &[
    ".zip", ".7z", ".rar", ".psu", ".cbs", ".ps2", ".mcr", ".mcd", ".sav", ".srm", ".gci", ".max",
    ".dct", ".xps", ".sps",
];

const SAVE_REPOS: &[&Repo] = &[&APOLLO, &RETROPIE, &MEMCARD];
const CHEAT_REPOS: &[&Repo] = &[&LIBRETRO_CHEATS];

/// Searches the public repositories for a game title.
pub fn search(
    title: &str,
    alternates: &[String],
    platform: &str,
    want: SaveKind,
) -> Result<Vec<SaveHit>, String> {
    let candidates = candidate_keys(title, alternates);
    if candidates.is_empty() {
        return Err("عنوان غير صالح للبحث".to_string());
    }
    let repos = if want == SaveKind::Cheat {
        CHEAT_REPOS
    } else {
        SAVE_REPOS
    };
    let mut hits = Vec::new();
    let mut errors: Vec<String> = Vec::new();
    let mut seen: HashSet<String> = HashSet::new();

    for repo in repos {
        let tree = match load_tree(repo) {
            Ok(tree) => tree,
            Err(error) => {
                errors.push(format!("{}: {error}", repo.source));
                continue;
            }
        };
        let mut matched: Vec<&TreeEntry> = tree
            .iter()
            .filter(|entry| entry.kind == "blob")
            .filter(|entry| path_matches(&entry.path, repo, &candidates))
            .collect();
        matched.sort_by_key(|entry| entry.path.len());
        matched.truncate(if want == SaveKind::Cheat { 3 } else { 12 });

        for entry in matched {
            let url = format!("{}{}", repo.raw_base, encode_path(&entry.path));
            match want {
                SaveKind::Cheat => {
                    let text = match fetch_text(&url) {
                        Ok(text) => text,
                        Err(error) => {
                            errors.push(format!("{}: {error}", entry.path));
                            continue;
                        }
                    };
                    let file_title = entry
                        .path
                        .rsplit('/')
                        .next()
                        .unwrap_or(&entry.path)
                        .trim_end_matches(".cht")
                        .to_string();
                    for (description, code) in parse_cht(&text) {
                        let key = format!("{file_title}|{description}|{code}");
                        if !seen.insert(key) {
                            continue;
                        }
                        hits.push(SaveHit {
                            kind: SaveKind::Cheat,
                            source: repo.source.to_string(),
                            title: file_title.clone(),
                            url: url.clone(),
                            size: 0,
                            description,
                            code,
                        });
                        if hits.len() >= 40 {
                            return Ok(hits);
                        }
                    }
                }
                SaveKind::Save => {
                    let key = url.clone();
                    if !seen.insert(key) {
                        continue;
                    }
                    let filename = entry
                        .path
                        .rsplit('/')
                        .next()
                        .unwrap_or(&entry.path)
                        .to_string();
                    let folder = entry
                        .path
                        .split('/')
                        .rev()
                        .nth(1)
                        .unwrap_or("")
                        .to_string();
                    hits.push(SaveHit {
                        kind: SaveKind::Save,
                        source: repo.source.to_string(),
                        title: filename,
                        url,
                        size: entry.size,
                        description: if folder.is_empty() {
                            repo.source.to_string()
                        } else {
                            format!("{} · {}", repo.source, folder)
                        },
                        code: String::new(),
                    });
                    if hits.len() >= 12 {
                        return Ok(hits);
                    }
                }
            }
        }
    }

    let _ = platform;
    if hits.is_empty() && !errors.is_empty() {
        return Err(errors.join(" · "));
    }
    Ok(hits)
}

/// Normalizes one title into a key: lowercase letters/digits, `&` -> `and`,
/// and accented letters folded to their base form.
pub fn normalize(value: &str) -> String {
    let folded: String = value
        .nfd()
        .filter(|ch| !unicode_normalization::char::is_combining_mark(*ch))
        .collect();
    let mut text = String::with_capacity(folded.len());
    for ch in folded.chars() {
        if ch == '&' {
            text.push_str(" and ");
        } else if ch.is_alphanumeric() {
            text.extend(ch.to_lowercase());
        } else {
            text.push(' ');
        }
    }
    text.split_whitespace().collect::<Vec<_>>().join(" ")
}

/// Removes extensions and bracketed region/revision noise.
pub fn clean_name(value: &str) -> String {
    let mut text = value.trim().to_string();
    if let Some((stem, extension)) = text.rsplit_once('.') {
        if extension.len() <= 5 && extension.chars().all(|ch| ch.is_ascii_alphanumeric()) {
            text = stem.to_string();
        }
    }
    // Drop (...) and [...] groups; they carry regions, revisions and dumps.
    let mut out = String::with_capacity(text.len());
    let mut depth = 0i32;
    for ch in text.chars() {
        match ch {
            '(' | '[' => depth += 1,
            ')' | ']' => depth = (depth - 1).max(0),
            _ if depth > 0 => {}
            _ => out.push(ch),
        }
    }
    out.replace('-', " ").replace('_', " ")
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
}

fn candidate_keys(title: &str, alternates: &[String]) -> HashSet<String> {
    let mut keys = HashSet::new();
    let mut push = |value: &str| {
        let cleaned = clean_name(value);
        let key = normalize(&cleaned);
        if key.len() >= 4 && !key.chars().all(|ch| ch.is_ascii_digit()) {
            keys.insert(key);
        }
    };
    push(title);
    for alternate in alternates {
        push(alternate);
    }
    keys
}

fn path_matches(path: &str, repo: &Repo, candidates: &HashSet<String>) -> bool {
    if let Some(prefix) = repo.prefix {
        if !path.starts_with(prefix) {
            return false;
        }
    }
    if let Some(suffix) = repo.suffix {
        if !path.to_lowercase().ends_with(suffix) {
            return false;
        }
    } else if !SAVE_EXTENSIONS
        .iter()
        .any(|extension| path.to_lowercase().ends_with(extension))
    {
        return false;
    }
    for segment in path.split('/') {
        let cleaned = clean_name(segment);
        if cleaned.is_empty() {
            continue;
        }
        let key = normalize(&cleaned);
        if candidates.contains(&key) {
            return true;
        }
        // Folder names often add a platform prefix: "SNES - Super Mario World".
        if let Some((_, tail)) = key.rsplit_once(" - ") {
            if candidates.contains(tail) {
                return true;
            }
        }
    }
    false
}

fn parse_cht(text: &str) -> Vec<(String, String)> {
    let mut descriptions: BTreeMap<String, String> = BTreeMap::new();
    let mut codes: BTreeMap<String, String> = BTreeMap::new();
    for line in text.lines() {
        let line = line.trim();
        if line.is_empty() || line.starts_with('#') {
            continue;
        }
        let Some((key, value)) = line.split_once('=') else {
            continue;
        };
        let key = key.trim().to_lowercase();
        let value = value.trim().trim_matches('"').to_string();
        let Some((prefix, field)) = key.rsplit_once('_') else {
            continue;
        };
        let index = prefix.strip_prefix("cheat").unwrap_or(prefix).to_string();
        match field {
            "desc" => {
                descriptions.insert(index, value);
            }
            "code" => {
                codes.insert(index, value);
            }
            _ => {}
        }
    }
    let mut out = Vec::new();
    for (index, code) in codes {
        if code.is_empty() {
            continue;
        }
        let description = descriptions
            .get(&index)
            .cloned()
            .unwrap_or_else(|| format!("Cheat {index}"));
        out.push((description, code));
    }
    out
}

fn fetch_text(url: &str) -> Result<String, String> {
    let response = client()
        .get(url)
        .send()
        .map_err(|error| format!("{error}"))?;
    if !response.status().is_success() {
        return Err(format!("HTTP {}", response.status().as_u16()));
    }
    response.text().map_err(|error| format!("{error}"))
}

fn client() -> &'static reqwest::blocking::Client {
    static CLIENT: std::sync::OnceLock<reqwest::blocking::Client> = std::sync::OnceLock::new();
    CLIENT.get_or_init(|| {
        reqwest::blocking::Client::builder()
            .user_agent(concat!("ROM Shelf/", env!("CARGO_PKG_VERSION")))
            .timeout(Duration::from_secs(30))
            .build()
            .unwrap_or_else(|_| reqwest::blocking::Client::new())
    })
}

fn load_tree(repo: &Repo) -> Result<Vec<TreeEntry>, String> {
    let cache = cache_file(repo);
    if let Ok(metadata) = std::fs::metadata(&cache) {
        if let Ok(modified) = metadata.modified() {
            if SystemTime::now()
                .duration_since(modified)
                .map(|age| age < Duration::from_secs(24 * 3600))
                .unwrap_or(false)
            {
                if let Ok(text) = std::fs::read_to_string(&cache) {
                    if let Ok(entries) = serde_json::from_str::<Vec<TreeEntry>>(&text) {
                        if !entries.is_empty() {
                            return Ok(entries);
                        }
                    }
                }
            }
        }
    }

    let url = format!(
        "https://api.github.com/repos/{}/git/trees/{}?recursive=1",
        repo.repo, repo.branch
    );
    let response = client()
        .get(&url)
        .header("Accept", "application/vnd.github+json")
        .send()
        .map_err(|error| format!("{error}"))?;
    if !response.status().is_success() {
        let status = response.status().as_u16();
        return Err(if status == 403 || status == 429 {
            "تجاوز حد GitHub، حاول لاحقًا".to_string()
        } else {
            format!("HTTP {status}")
        });
    }
    let body = response.text().map_err(|error| format!("{error}"))?;
    let parsed: TreeResponse = serde_json::from_str(&body).map_err(|error| format!("{error}"))?;
    let entries: Vec<TreeEntry> = parsed
        .tree
        .into_iter()
        .filter(|entry| entry.kind == "blob")
        .collect();
    if entries.is_empty() {
        return Err("الشجرة فارغة".to_string());
    }
    if let Some(parent) = cache.parent() {
        let _ = std::fs::create_dir_all(parent);
    }
    if let Ok(text) = serde_json::to_string(&entries) {
        let _ = std::fs::write(&cache, text);
    }
    if parsed.truncated {
        return Ok(entries);
    }
    Ok(entries)
}

fn cache_file(repo: &Repo) -> PathBuf {
    use std::hash::{Hash, Hasher};
    let mut hasher = std::collections::hash_map::DefaultHasher::new();
    repo.repo.hash(&mut hasher);
    repo.branch.hash(&mut hasher);
    let base = std::env::var_os("APPDATA")
        .map(PathBuf::from)
        .or_else(|| std::env::var_os("HOME").map(PathBuf::from))
        .unwrap_or_else(std::env::temp_dir);
    base.join("RomShelf")
        .join("save-cache")
        .join(format!("{:016x}.json", hasher.finish()))
}

fn encode_path(path: &str) -> String {
    let mut out = String::with_capacity(path.len() + 16);
    for byte in path.bytes() {
        match byte {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' | b'/' => {
                out.push(byte as char)
            }
            _ => out.push_str(&format!("%{byte:02X}")),
        }
    }
    out
}

/// Filename-safe title used by the UI when a hit has no filename.
pub fn safe_filename(value: &str) -> String {
    let cleaned: String = value
        .chars()
        .map(|ch| {
            if ch.is_alphanumeric() || matches!(ch, '.' | '-' | '_' | ' ' | '(' | ')') {
                ch
            } else {
                '_'
            }
        })
        .collect();
    cleaned.trim().to_string()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn normalizes_titles() {
        assert_eq!(normalize("Super Mario World (USA)"), "super mario world usa");
        assert_eq!(normalize("Pokémon & Friends"), "pokemon and friends");
        assert_eq!(normalize("  A---B  "), "a b");
    }

    #[test]
    fn cleans_bracket_noise() {
        assert_eq!(clean_name("Super Mario World (USA) (Rev 1).srm"), "Super Mario World");
        assert_eq!(clean_name("Game [b].zip"), "Game");
    }

    #[test]
    fn matches_path_segments() {
        let candidates = candidate_keys("Super Mario World", &[]);
        assert!(path_matches(
            "saves/snes/Super Mario World (USA)/save.srm",
            &APOLLO,
            &candidates
        ));
        assert!(path_matches(
            "cht/Nintendo - Super Nintendo Entertainment System/Super Mario World.cht",
            &LIBRETRO_CHEATS,
            &candidates
        ));
        assert!(!path_matches(
            "saves/snes/Super Mario World 2/save.srm",
            &APOLLO,
            &candidates
        ));
        assert!(!path_matches(
            "saves/snes/Other Game/save.srm",
            &APOLLO,
            &candidates
        ));
    }

    #[test]
    fn parses_retroarch_cheats() {
        let text = r#"
cheat0_desc = "Infinite Lives"
cheat0_code = "AAAA-BBBB"
cheat1_desc = "Max Coins"
cheat1_code = "CCCC-DDDD"
"#;
        let cheats = parse_cht(text);
        assert_eq!(cheats.len(), 2);
        assert_eq!(cheats[0].0, "Infinite Lives");
        assert_eq!(cheats[0].1, "AAAA-BBBB");
        assert_eq!(cheats[1].1, "CCCC-DDDD");
    }

    #[test]
    fn encodes_raw_paths() {
        assert_eq!(
            encode_path("saves/Game (USA) [b]/file one.srm"),
            "saves/Game%20%28USA%29%20%5Bb%5D/file%20one.srm"
        );
    }

    #[test]
    fn rejects_generic_titles() {
        let candidates = candidate_keys("1", &[]);
        assert!(candidates.is_empty());
    }
}
