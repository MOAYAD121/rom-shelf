use std::collections::BTreeMap;
use std::time::{SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};

/// Version of the Rust edition of ROM Shelf.
pub const APP_VERSION: &str = "2.0.1";
/// On-disk state schema version.
pub const STATE_VERSION: u32 = 1;

pub fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_millis() as u64)
        .unwrap_or(0)
}

/// A folder the user added to the library.
#[derive(Clone, Debug, Default, Serialize, Deserialize, PartialEq, Eq)]
pub struct Root {
    pub id: String,
    pub path: String,
    pub name: String,
    pub added_at: u64,
}

/// What kind of file this entry is, inferred from its name.
#[derive(Clone, Copy, Debug, Default, Serialize, Deserialize, PartialEq, Eq, PartialOrd, Ord)]
#[serde(rename_all = "lowercase")]
pub enum ItemKind {
    #[default]
    Game,
    Update,
    Dlc,
    Hack,
    Homebrew,
    Bios,
    Patch,
    Archive,
    Unknown,
}

impl ItemKind {
    pub fn as_str(self) -> &'static str {
        match self {
            ItemKind::Game => "game",
            ItemKind::Update => "update",
            ItemKind::Dlc => "dlc",
            ItemKind::Hack => "hack",
            ItemKind::Homebrew => "homebrew",
            ItemKind::Bios => "bios",
            ItemKind::Patch => "patch",
            ItemKind::Archive => "archive",
            ItemKind::Unknown => "unknown",
        }
    }
}

/// One ROM file in the library.
#[derive(Clone, Debug, Default, Serialize, Deserialize, PartialEq, Eq)]
pub struct GameItem {
    pub id: String,
    pub root_id: String,
    pub path: String,
    pub filename: String,
    pub ext: String,
    pub system: String,
    pub title: String,
    pub base_title: String,
    pub region: String,
    pub regions: Vec<String>,
    pub revision: String,
    pub disc: u32,
    pub version: String,
    pub kind: ItemKind,
    pub size: u64,
    pub is_archive: bool,
    pub favorite: bool,
    pub added_at: u64,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
pub struct Settings {
    pub theme: String,
    pub locale: String,
    pub accent: String,
    #[serde(default = "default_string")]
    pub design: String,
    #[serde(default)]
    pub animations: bool,
    #[serde(default)]
    pub sound: bool,
    #[serde(default = "default_volume")]
    pub sound_volume: f32,
    #[serde(default = "default_string")]
    pub layout: String,
    #[serde(default = "default_region")]
    pub preferred_region: String,
    #[serde(default = "default_auto")]
    pub size_unit: String,
    #[serde(default)]
    pub include_archives: bool,
    #[serde(default)]
    pub include_bios: bool,
    #[serde(default)]
    pub ra_user: String,
    #[serde(default)]
    pub ra_key: String,
}

fn default_string() -> String { "m3".into() }
fn default_volume() -> f32 { 0.5 }
fn default_region() -> String { "USA".into() }
fn default_auto() -> String { "auto".into() }

impl Default for Settings {
    fn default() -> Self {
        Self {
            theme: "romshelf".into(),
            locale: "ar".into(),
            accent: "blue".into(),
            design: default_string(),
            animations: true,
            sound: true,
            sound_volume: default_volume(),
            layout: "grid".into(),
            preferred_region: default_region(),
            size_unit: default_auto(),
            include_archives: true,
            include_bios: true,
            ra_user: String::new(),
            ra_key: String::new(),
        }
    }
}

/// Everything persisted between launches.
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct LibraryState {
    pub schema: u32,
    pub app_version: String,
    pub settings: Settings,
    pub roots: Vec<Root>,
    pub items: Vec<GameItem>,
    #[serde(default)]
    pub sources: Vec<crate::sources::SourceDef>,
    pub saved_at: u64,
}

impl Default for LibraryState {
    fn default() -> Self {
        Self {
            schema: STATE_VERSION,
            app_version: APP_VERSION.into(),
            settings: Settings::default(),
            roots: Vec::new(),
            items: Vec::new(),
            sources: Vec::new(),
            saved_at: now_ms(),
        }
    }
}

/// Aggregated numbers shown on the dashboard.
#[derive(Clone, Debug, Default)]
pub struct Stats {
    pub items: usize,
    pub systems: usize,
    pub favorites: usize,
    pub archives: usize,
    pub total_bytes: u64,
    pub per_system: BTreeMap<String, usize>,
}

impl LibraryState {
    pub fn stats(&self) -> Stats {
        let mut stats = Stats {
            items: self.items.len(),
            ..Default::default()
        };
        for item in &self.items {
            if item.favorite {
                stats.favorites += 1;
            }
            if item.is_archive {
                stats.archives += 1;
            }
            stats.total_bytes = stats.total_bytes.saturating_add(item.size);
            *stats.per_system.entry(item.system.clone()).or_insert(0) += 1;
        }
        stats.systems = stats.per_system.len();
        stats
    }

    /// Adds a root, deduplicating by canonical path.
    pub fn add_root(&mut self, path: &str) -> Option<Root> {
        let normalized = normalize_root_path(path);
        if normalized.is_empty() || self.roots.iter().any(|root| root.path == normalized) {
            return None;
        }
        let name = PathName::of(&normalized);
        let root = Root {
            id: format!("root-{}-{}", now_ms(), self.roots.len()),
            path: normalized,
            name,
            added_at: now_ms(),
        };
        self.roots.push(root.clone());
        Some(root)
    }

    pub fn remove_root(&mut self, id: &str) {
        self.roots.retain(|root| root.id != id);
        self.items.retain(|item| item.root_id != id);
    }

    /// Replaces the items of the given roots while keeping favourites and the
    /// original "added at" timestamps for paths that stayed in place.
    pub fn merge_scan(&mut self, refreshed: Vec<GameItem>, scanned_roots: &[String]) {
        let previous: BTreeMap<String, GameItem> = self
            .items
            .iter()
            .filter(|item| scanned_roots.iter().any(|id| id == &item.root_id))
            .map(|item| (item.path.clone(), item.clone()))
            .collect();
        self.items
            .retain(|item| !scanned_roots.iter().any(|id| id == &item.root_id));
        for mut item in refreshed {
            if let Some(old) = previous.get(&item.path) {
                item.favorite = old.favorite;
                item.added_at = if old.added_at > 0 { old.added_at } else { item.added_at };
            }
            self.items.push(item);
        }
        self.items.sort_by(|a, b| a.title.to_lowercase().cmp(&b.title.to_lowercase()));
    }
}

pub struct PathName;

impl PathName {
    pub fn of(path: &str) -> String {
        let trimmed = path.trim_end_matches(['\\', '/']);
        let name = trimmed
            .rsplit(['\\', '/'])
            .next()
            .unwrap_or(trimmed)
            .trim();
        if name.is_empty() || name == trimmed {
            trimmed.to_string()
        } else {
            name.to_string()
        }
    }
}

/// Canonicalizes a user-entered folder when possible, otherwise trims it.
pub fn normalize_root_path(path: &str) -> String {
    let trimmed = path.trim();
    if trimmed.is_empty() {
        return String::new();
    }
    match std::fs::canonicalize(trimmed) {
        Ok(canonical) => {
            let text = canonical.to_string_lossy().to_string();
            text.strip_prefix(r"\\?\").map(str::to_string).unwrap_or(text)
        }
        Err(_) => trimmed.trim_end_matches(['\\', '/']).to_string(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn add_root_deduplicates_and_names_from_path() {
        let mut state = LibraryState::default();
        let root = state.add_root(r"C:\Roms\SNES").expect("root added");
        assert_eq!(root.name, "SNES");
        assert!(state.add_root(r"C:\Roms\SNES").is_none());
    }

    #[test]
    fn merge_scan_keeps_favourites_and_removes_missing_files() {
        let mut state = LibraryState::default();
        state.add_root(r"C:\Roms\NES");
        let root_id = state.roots[0].id.clone();
        let mut old = GameItem {
            id: format!("{root_id}|old"),
            root_id: root_id.clone(),
            path: "old.nes".into(),
            title: "Old".into(),
            favorite: true,
            added_at: 5,
            ..Default::default()
        };
        old.size = 10;
        state.items.push(old);

        state.merge_scan(
            vec![GameItem {
                id: format!("{root_id}|old"),
                root_id: root_id.clone(),
                path: "old.nes".into(),
                title: "Old".into(),
                size: 20,
                ..Default::default()
            }],
            std::slice::from_ref(&root_id),
        );
        assert_eq!(state.items.len(), 1);
        assert_eq!(state.items[0].size, 20);
        assert!(state.items[0].favorite, "favourite survives a rescan");
        assert_eq!(state.items[0].added_at, 5);
    }
}
