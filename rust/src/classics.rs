/// Classics catalog: the LaunchBox games database that powers the Classics
/// view and the game details window.
///
/// The web edition parses a 57 MB JavaScript literal at startup. The Rust
/// edition ships the compact `data/classics.json` produced by
/// `tools/build-rust-classics.mjs` (same games, only the fields the UI needs).

use std::collections::HashMap;
use std::path::{Path, PathBuf};

use serde::Deserialize;

#[derive(Clone, Debug, Deserialize)]
pub struct ClassicDownload {
    #[serde(rename = "t")]
    pub title: String,
    #[serde(rename = "u")]
    pub uris: Vec<String>,
    #[serde(rename = "s")]
    pub size: String,
    #[serde(rename = "n")]
    pub source: String,
}

impl ClassicDownload {
    pub fn is_magnet(&self) -> bool {
        self.uris.iter().any(|uri| uri.starts_with("magnet:?"))
    }

    pub fn primary_uri(&self) -> &str {
        self.uris.first().map(String::as_str).unwrap_or("")
    }
}

#[derive(Clone, Debug)]
pub struct ClassicGame {
    pub id: String,
    pub title: String,
    pub platform: String,
    pub year: i64,
    pub overview: String,
    pub developer: String,
    pub publisher: String,
    pub cover: String,
    pub clear_logo: String,
    pub screenshots: Vec<String>,
    pub fanart: Vec<String>,
    pub rating: f32,
    pub votes: i64,
    pub release_date: String,
    pub alternates: Vec<String>,
    pub downloads: Vec<ClassicDownload>,
    /// Lower-cased title + alternates, used by the search box.
    pub search: String,
}

impl ClassicGame {
    pub fn image_url(&self) -> String {
        image_url(&self.cover)
    }

    /// Small cover for the grid. The public wsrv.nl resizer turns the ~550 KB
    /// LaunchBox original into a ~25 KB JPEG, which keeps pagination fast.
    pub fn thumb_url(&self) -> String {
        if self.cover.is_empty() {
            return String::new();
        }
        let original = self.image_url();
        format!(
            "https://wsrv.nl/?url={}&w=320&h=448&fit=cover&output=jpg&q=80",
            percent_encode(&original)
        )
    }

    pub fn screenshot_url(&self) -> Option<String> {
        self.screenshots.first().map(|id| image_url(id))
    }

    pub fn fanart_url(&self) -> Option<String> {
        self.fanart.first().map(|id| image_url(id))
    }
}

fn percent_encode(input: &str) -> String {
    let mut out = String::with_capacity(input.len() + 32);
    for byte in input.bytes() {
        match byte {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                out.push(byte as char)
            }
            _ => out.push_str(&format!("%{byte:02X}")),
        }
    }
    out
}

pub fn image_url(id: &str) -> String {
    if id.is_empty() {
        return String::new();
    }
    if id.starts_with("http://") || id.starts_with("https://") {
        return id.to_string();
    }
    format!("https://images.launchbox-app.com/{id}")
}

#[derive(Deserialize)]
struct RawDownload {
    #[serde(rename = "t")]
    t: String,
    #[serde(rename = "u")]
    u: Vec<String>,
    #[serde(rename = "s")]
    s: String,
    #[serde(rename = "n")]
    n: String,
}

#[derive(Deserialize)]
struct RawGame(
    String,        // id
    String,        // title
    String,        // platform
    i64,           // year
    String,        // overview
    String,        // developer
    String,        // publisher
    String,        // cover
    String,        // clear logo
    Vec<String>,   // screenshots
    Vec<String>,   // fanart
    f32,           // rating
    i64,           // votes
    String,        // release date
    Vec<String>,   // alternates
    Vec<RawDownload>,
);

#[derive(Deserialize)]
struct RawCatalog {
    #[serde(rename = "generatedAt")]
    generated_at: String,
    platforms: HashMap<String, String>,
    games: Vec<RawGame>,
}

#[derive(Default)]
pub struct ClassicsCatalog {
    pub generated_at: String,
    pub platforms: HashMap<String, String>,
    pub games: Vec<ClassicGame>,
    pub platform_counts: Vec<(String, usize)>,
}

impl ClassicsCatalog {
    pub fn is_empty(&self) -> bool {
        self.games.is_empty()
    }

    pub fn platform_label(&self, id: &str) -> String {
        self.platforms
            .get(id)
            .cloned()
            .unwrap_or_else(|| id.to_string())
    }

    pub fn load(path: &Path) -> Result<Self, String> {
        let text = std::fs::read_to_string(path)
            .map_err(|error| format!("تعذّر قراءة {}: {error}", path.display()))?;
        let raw: RawCatalog = serde_json::from_str(&text)
            .map_err(|error| format!("ملف الكلاسيكيات غير صالح: {error}"))?;
        drop(text);

        let mut games = Vec::with_capacity(raw.games.len());
        for row in raw.games {
            let RawGame(
                id,
                title,
                platform,
                year,
                overview,
                developer,
                publisher,
                cover,
                clear_logo,
                screenshots,
                fanart,
                rating,
                votes,
                release_date,
                alternates,
                downloads,
            ) = row;
            let mut search = title.to_lowercase();
            for alternate in &alternates {
                search.push(' ');
                search.push_str(&alternate.to_lowercase());
            }
            games.push(ClassicGame {
                id,
                title,
                platform,
                year,
                overview,
                developer,
                publisher,
                cover,
                clear_logo,
                screenshots,
                fanart,
                rating,
                votes,
                release_date,
                alternates,
                downloads: downloads
                    .into_iter()
                    .map(|entry| ClassicDownload {
                        title: entry.t,
                        uris: entry.u,
                        size: entry.s,
                        source: entry.n,
                    })
                    .collect(),
                search,
            });
        }

        let mut counts: HashMap<String, usize> = HashMap::new();
        for game in &games {
            *counts.entry(game.platform.clone()).or_insert(0) += 1;
        }
        let mut platform_counts: Vec<(String, usize)> = counts.into_iter().collect();
        platform_counts.sort_by(|a, b| b.1.cmp(&a.1));

        Ok(Self {
            generated_at: raw.generated_at,
            platforms: raw.platforms,
            games,
            platform_counts,
        })
    }

    /// Looks up one game by its LaunchBox id.
    pub fn by_id(&self, id: &str) -> Option<&ClassicGame> {
        self.games.iter().find(|game| game.id == id)
    }
}

/// Chooses where the catalog JSON lives: next to the executable for releases,
/// or inside the repository while developing.
pub fn default_path() -> PathBuf {
    if let Some(path) = std::env::var_os("ROM_SHELF_CLASSICS") {
        return PathBuf::from(path);
    }
    let mut candidates: Vec<PathBuf> = Vec::new();
    if let Ok(exe) = std::env::current_exe() {
        if let Some(directory) = exe.parent() {
            candidates.push(directory.join("data").join("classics.json"));
            candidates.push(directory.join("classics.json"));
        }
    }
    candidates.push(PathBuf::from("rust").join("data").join("classics.json"));
    candidates.push(PathBuf::from("data").join("classics.json"));
    candidates
        .iter()
        .find(|candidate| candidate.exists())
        .cloned()
        .unwrap_or_else(|| PathBuf::from("data").join("classics.json"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_a_compact_catalog() {
        let directory = std::env::temp_dir().join(format!(
            "rom-shelf-rust-classics-{}",
            std::process::id()
        ));
        std::fs::create_dir_all(&directory).unwrap();
        let path = directory.join("classics.json");
        std::fs::write(
            &path,
            r#"{
              "generatedAt": "2026-01-01",
              "platforms": {"snes": "Super Nintendo", "nes": "Nintendo"},
              "games": [
                ["1", "Super Mario World", "snes", 1991, "Classic", "Nintendo", "Nintendo",
                 "cover.jpg", "", [], [], 9.5, 100, "1991-11-21", ["SMW"],
                 [{"t":"SMW [NSZ]","u":["magnet:?xt=urn:btih:abc"],"s":"4.3 GB","n":"Rutracker"}]]
              ]
            }"#,
        )
        .unwrap();
        let catalog = ClassicsCatalog::load(&path).expect("catalog");
        assert_eq!(catalog.games.len(), 1);
        let game = &catalog.games[0];
        assert_eq!(game.title, "Super Mario World");
        assert_eq!(catalog.platform_label("snes"), "Super Nintendo");
        assert!(game.search.contains("smw"));
        assert_eq!(game.downloads.len(), 1);
        assert!(game.downloads[0].is_magnet());
        assert_eq!(
            game.image_url(),
            "https://images.launchbox-app.com/cover.jpg"
        );
        assert_eq!(
            game.thumb_url(),
            "https://wsrv.nl/?url=https%3A%2F%2Fimages.launchbox-app.com%2Fcover.jpg&w=320&h=448&fit=cover&output=jpg&q=80"
        );
        assert_eq!(catalog.platform_counts[0].1, 1);
        let _ = std::fs::remove_dir_all(&directory);
    }

    #[test]
    fn image_ids_and_urls_are_normalized() {
        assert_eq!(image_url(""), "");
        assert_eq!(
            image_url("https://example.test/a.jpg"),
            "https://example.test/a.jpg"
        );
        assert_eq!(
            image_url("a.jpg"),
            "https://images.launchbox-app.com/a.jpg"
        );
    }
}
