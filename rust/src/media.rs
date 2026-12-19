/// Expanded LaunchBox media for the classics game page.
///
/// Built from `assets/classics-media.js` by `tools/build-rust-media.mjs` and
/// keyed by the LaunchBox game id used in `classics.json`.

use std::collections::HashMap;
use std::path::PathBuf;

use serde::Deserialize;

#[derive(Clone, Debug, Default, Deserialize)]
pub struct MediaEntry {
    #[serde(default)]
    pub gameplay: Vec<String>,
    #[serde(default)]
    pub fanart: Vec<String>,
    #[serde(default)]
    pub banner: Vec<String>,
    #[serde(default, rename = "clearLogo")]
    pub clear_logo: Vec<String>,
    #[serde(default, rename = "boxFront")]
    pub box_front: Vec<String>,
}

impl MediaEntry {
    pub fn screenshot_urls(&self, limit: usize) -> Vec<String> {
        self.gameplay
            .iter()
            .take(limit)
            .map(|id| crate::classics::image_url(id))
            .collect()
    }

    pub fn fanart_urls(&self, limit: usize) -> Vec<String> {
        self.fanart
            .iter()
            .take(limit)
            .map(|id| crate::classics::image_url(id))
            .collect()
    }

    pub fn banner_url(&self) -> Option<String> {
        self.banner
            .first()
            .or_else(|| self.fanart.first())
            .map(|id| crate::classics::image_url(id))
    }

    pub fn cover_url(&self) -> Option<String> {
        self.box_front
            .first()
            .map(|id| crate::classics::image_url(id))
    }
}

#[derive(Default)]
pub struct MediaCatalog {
    entries: HashMap<String, MediaEntry>,
}

impl MediaCatalog {
    pub fn is_empty(&self) -> bool {
        self.entries.is_empty()
    }

    pub fn get(&self, game_id: &str) -> Option<&MediaEntry> {
        self.entries.get(game_id)
    }

    pub fn len(&self) -> usize {
        self.entries.len()
    }

    pub fn load(path: &std::path::Path) -> Result<Self, String> {
        let text = std::fs::read_to_string(path)
            .map_err(|error| format!("تعذّر قراءة الوسائط: {error}"))?;
        let entries: HashMap<String, MediaEntry> =
            serde_json::from_str(&text).map_err(|error| format!("وسائط غير صالحة: {error}"))?;
        Ok(Self { entries })
    }
}

/// Looks next to the executable first, then in the repository data folder.
pub fn default_path() -> PathBuf {
    if let Some(path) = std::env::var_os("ROM_SHELF_MEDIA") {
        return PathBuf::from(path);
    }
    let mut candidates = Vec::new();
    if let Ok(exe) = std::env::current_exe() {
        if let Some(directory) = exe.parent() {
            candidates.push(directory.join("data").join("classics-media.json"));
            candidates.push(directory.join("classics-media.json"));
        }
    }
    candidates.push(PathBuf::from("rust").join("data").join("classics-media.json"));
    candidates.push(PathBuf::from("data").join("classics-media.json"));
    candidates
        .iter()
        .find(|candidate| candidate.exists())
        .cloned()
        .unwrap_or_else(|| PathBuf::from("data").join("classics-media.json"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_media_entries() {
        let directory = std::env::temp_dir().join(format!("rom-shelf-media-{}", std::process::id()));
        std::fs::create_dir_all(&directory).unwrap();
        let path = directory.join("classics-media.json");
        std::fs::write(
            &path,
            r#"{"123":{"gameplay":["a.jpg","b.png"],"fanart":["f.jpg"],"banner":["ban.jpg"],"clearLogo":["logo.png"],"boxFront":["box.jpg"]}}"#,
        )
        .unwrap();
        let catalog = MediaCatalog::load(&path).expect("media");
        let entry = catalog.get("123").expect("entry");
        assert_eq!(entry.screenshot_urls(1), vec!["https://images.launchbox-app.com/a.jpg"]);
        assert_eq!(entry.fanart_urls(2).len(), 1);
        assert_eq!(
            entry.banner_url().as_deref(),
            Some("https://images.launchbox-app.com/ban.jpg")
        );
        assert_eq!(
            entry.cover_url().as_deref(),
            Some("https://images.launchbox-app.com/box.jpg")
        );
        let _ = std::fs::remove_dir_all(&directory);
    }
}
