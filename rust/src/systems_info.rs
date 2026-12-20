/// System catalogue used by the systems home page and the system detail view.
///
/// The web edition ships `assets/data/systems-info.js` plus logos, backgrounds
/// and device images under `assets/systems/`. The Rust edition uses the compact
/// JSON generated from those same files by `tools/build-rust-systems.py`:
/// `rust/data/systems-info.json` and `rust/data/systems/{logos,backgrounds,images}`.
///
/// System ids in the Rust library (`ps1`, `gamecube`, ...) do not always match
/// the web catalogue ids (`psx`, `gc`, ...); [`catalog_id`] and [`rust_id`]
/// translate between the two.

use std::collections::HashMap;
use std::path::{Path, PathBuf};

use serde::Deserialize;

use crate::systems;

#[derive(Clone, Debug, Deserialize)]
pub struct SystemProfile {
    pub id: String,
    #[serde(default)]
    pub name: String,
    #[serde(default)]
    pub ar: String,
    #[serde(default)]
    pub short: String,
    #[serde(default)]
    pub color: String,
    #[serde(default)]
    pub family: String,
    #[serde(default)]
    pub manufacturer: String,
    #[serde(default)]
    pub year: String,
    #[serde(default)]
    pub date: String,
    #[serde(default)]
    pub hardware: String,
    #[serde(default)]
    pub description: String,
    #[serde(default)]
    pub descriptions: HashMap<String, String>,
    #[serde(default)]
    pub logo: String,
    #[serde(default)]
    pub background: String,
    #[serde(default)]
    pub image: String,
    #[serde(default)]
    pub wiki: String,
    #[serde(default)]
    pub source: String,
    #[serde(default)]
    pub catalog: u32,
    #[serde(default, rename = "classicPlatforms")]
    pub classic_platforms: Vec<String>,
}

impl SystemProfile {
    /// Accent color as RGB, falling back to the web edition's `#7aa2ff`.
    pub fn color_rgb(&self) -> (u8, u8, u8) {
        parse_hex_color(&self.color).unwrap_or((122, 162, 255))
    }

    /// Label to show for the current locale. Arabic comes from the catalogue,
    /// other locales prefer the full Rust system name when one exists.
    pub fn display_name(&self, arabic: bool) -> String {
        if arabic && !self.ar.trim().is_empty() {
            return self.ar.clone();
        }
        if let Some(rust_id) = rust_id(&self.id) {
            let info = systems::by_id(rust_id);
            if info.id != systems::UNKNOWN.id && !info.label_en.is_empty() {
                return info.label_en.to_string();
            }
        }
        if !self.name.trim().is_empty() {
            self.name.clone()
        } else {
            self.short.clone()
        }
    }

    /// Description in the requested locale, falling back to English and then
    /// to whatever the catalogue shipped in the legacy `description` field.
    pub fn description_for(&self, locale: &str) -> &str {
        self.descriptions
            .get(locale)
            .filter(|value| !value.trim().is_empty())
            .or_else(|| self.descriptions.get("en").filter(|value| !value.trim().is_empty()))
            .map(String::as_str)
            .unwrap_or(self.description.as_str())
    }

    /// Short wordmark used when a logo file is missing or still loading.
    pub fn wordmark(&self) -> String {
        if !self.short.trim().is_empty() {
            self.short.clone()
        } else {
            let fallback = self.display_name(false);
            if fallback.is_empty() {
                self.id.clone()
            } else {
                fallback
            }
        }
    }
}

pub fn parse_hex_color(value: &str) -> Option<(u8, u8, u8)> {
    let hex = value.trim().trim_start_matches('#');
    if hex.len() == 3 {
        let r = u8::from_str_radix(&hex[0..1], 16).ok()?;
        let g = u8::from_str_radix(&hex[1..2], 16).ok()?;
        let b = u8::from_str_radix(&hex[2..3], 16).ok()?;
        return Some((r * 17, g * 17, b * 17));
    }
    if hex.len() != 6 {
        return None;
    }
    let r = u8::from_str_radix(&hex[0..2], 16).ok()?;
    let g = u8::from_str_radix(&hex[2..4], 16).ok()?;
    let b = u8::from_str_radix(&hex[4..6], 16).ok()?;
    Some((r, g, b))
}

/// Rust library id → web catalogue id for the systems whose ids differ.
pub const RUST_TO_CATALOG: &[(&str, &str)] = &[
    ("gamecube", "gc"),
    ("ps1", "psx"),
    ("psvita", "vita"),
    ("genesis", "megadrive"),
    ("sms", "mastersystem"),
    ("gg", "gamegear"),
    ("ws", "wonderswan"),
];

/// Translates a Rust library system id into the web catalogue id.
pub fn catalog_id(rust_id: &str) -> &str {
    RUST_TO_CATALOG
        .iter()
        .find(|(rust, _)| *rust == rust_id)
        .map(|(_, catalog)| *catalog)
        .unwrap_or(rust_id)
}

/// Translates a web catalogue id back into a Rust library system id, if the
/// Rust library knows that system.
pub fn rust_id(catalog_id: &str) -> Option<&'static str> {
    if let Some((rust, _)) = RUST_TO_CATALOG
        .iter()
        .find(|(_, catalog)| *catalog == catalog_id)
    {
        return Some(*rust);
    }
    systems::all()
        .find(|system| system.id == catalog_id)
        .map(|system| system.id)
}

#[derive(Clone, Debug, Default)]
pub struct SystemCatalog {
    profiles: Vec<SystemProfile>,
    index: HashMap<String, usize>,
    base_dir: PathBuf,
}

impl SystemCatalog {
    pub fn load(path: &Path) -> Result<Self, String> {
        let text = std::fs::read_to_string(path)
            .map_err(|error| format!("failed to read {}: {error}", path.display()))?;
        let profiles: Vec<SystemProfile> = serde_json::from_str(&text)
            .map_err(|error| format!("invalid system catalogue {}: {error}", path.display()))?;
        if profiles.is_empty() {
            return Err(format!("system catalogue {} is empty", path.display()));
        }
        let base_dir = path
            .parent()
            .map(Path::to_path_buf)
            .unwrap_or_else(|| PathBuf::from("."));
        Ok(Self::from_profiles(profiles, base_dir))
    }

    pub fn from_profiles(profiles: Vec<SystemProfile>, base_dir: PathBuf) -> Self {
        let index = profiles
            .iter()
            .enumerate()
            .map(|(position, profile)| (profile.id.clone(), position))
            .collect();
        Self {
            profiles,
            index,
            base_dir,
        }
    }

    pub fn profiles(&self) -> &[SystemProfile] {
        &self.profiles
    }

    pub fn by_id(&self, catalog_id: &str) -> Option<&SystemProfile> {
        self.index
            .get(catalog_id)
            .and_then(|position| self.profiles.get(*position))
    }

    pub fn by_rust_id(&self, rust_id: &str) -> Option<&SystemProfile> {
        self.by_id(catalog_id(rust_id))
    }

    /// Resolves a relative media path from the catalogue against the folder
    /// holding `systems-info.json`. Returns `None` for empty or missing files.
    pub fn media_path(&self, relative: &str) -> Option<PathBuf> {
        if relative.trim().is_empty() {
            return None;
        }
        let path = self.base_dir.join(relative);
        path.is_file().then_some(path)
    }
}

pub fn default_path() -> PathBuf {
    if let Some(path) = std::env::var_os("ROM_SHELF_SYSTEMS_INFO") {
        return PathBuf::from(path);
    }
    let mut candidates: Vec<PathBuf> = Vec::new();
    if let Ok(exe) = std::env::current_exe() {
        if let Some(directory) = exe.parent() {
            candidates.push(directory.join("data").join("systems-info.json"));
            candidates.push(directory.join("systems-info.json"));
        }
    }
    candidates.push(PathBuf::from("rust").join("data").join("systems-info.json"));
    candidates.push(PathBuf::from("data").join("systems-info.json"));
    candidates
        .iter()
        .find(|candidate| candidate.exists())
        .cloned()
        .unwrap_or_else(|| PathBuf::from("data").join("systems-info.json"))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn catalogue() -> SystemCatalog {
        let path = Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("data")
            .join("systems-info.json");
        SystemCatalog::load(&path).expect("systems catalogue loads")
    }

    /// Large catalog/media files ship with release archives, not with the git
    /// checkout. Tests that depend on them return early when they are absent.
    fn fixture_available() -> bool {
        Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("data")
            .join("systems-info.json")
            .is_file()
    }

    #[test]
    fn catalogue_covers_every_system_on_both_sides() {
        if !fixture_available() {
            eprintln!("skipping: rust/data/systems-info.json is a release asset");
            return;
        }
        let catalog = catalogue();
        assert!(catalog.profiles().len() >= 180, "expanded ES-DE catalogue");
        assert_eq!(catalog.profiles().len(), systems::all().count());
        for profile in catalog.profiles() {
            let rust = rust_id(&profile.id)
                .unwrap_or_else(|| panic!("catalogue id {} has no Rust system", profile.id));
            assert_ne!(systems::by_id(rust).id, systems::UNKNOWN.id);
        }
        for system in systems::all() {
            let profile = catalog
                .by_rust_id(system.id)
                .unwrap_or_else(|| panic!("Rust system {} is missing from the catalogue", system.id));
            assert_eq!(catalog_id(system.id), profile.id);
        }
    }

    #[test]
    fn id_map_round_trips_the_renamed_systems() {
        assert_eq!(catalog_id("ps1"), "psx");
        assert_eq!(catalog_id("gamecube"), "gc");
        assert_eq!(catalog_id("genesis"), "megadrive");
        assert_eq!(catalog_id("sms"), "mastersystem");
        assert_eq!(catalog_id("gg"), "gamegear");
        assert_eq!(catalog_id("psvita"), "vita");
        assert_eq!(catalog_id("ws"), "wonderswan");
        assert_eq!(rust_id("psx"), Some("ps1"));
        assert_eq!(rust_id("gc"), Some("gamecube"));
        assert_eq!(rust_id("megadrive"), Some("genesis"));
        assert_eq!(rust_id("mastersystem"), Some("sms"));
        assert_eq!(rust_id("gamegear"), Some("gg"));
        assert_eq!(rust_id("vita"), Some("psvita"));
        assert_eq!(rust_id("wonderswan"), Some("ws"));
        assert_eq!(rust_id("nes"), Some("nes"));
        assert_eq!(rust_id("not-a-system"), None);
    }

    #[test]
    fn every_profile_has_local_media_and_info() {
        if !fixture_available() {
            eprintln!("skipping: rust/data/systems-info.json is a release asset");
            return;
        }
        let catalog = catalogue();
        for profile in catalog.profiles() {
            assert!(!profile.description.trim().is_empty(), "{} description", profile.id);
            for locale in ["ar", "fr", "es", "en"] {
                assert!(
                    !profile.description_for(locale).trim().is_empty(),
                    "{} {locale} description",
                    profile.id
                );
            }
            assert!(!profile.ar.trim().is_empty(), "{} arabic label", profile.id);
            assert!(!profile.manufacturer.trim().is_empty(), "{} manufacturer", profile.id);
            assert!(!profile.year.trim().is_empty(), "{} year", profile.id);
            assert!(parse_hex_color(&profile.color).is_some(), "{} color", profile.id);
            for (kind, relative) in [
                ("logo", &profile.logo),
                ("background", &profile.background),
                ("image", &profile.image),
            ] {
                let path = catalog.media_path(relative);
                assert!(path.is_some(), "{} {} missing: {}", profile.id, kind, relative);
                assert!(
                    path.unwrap().ends_with(Path::new(&format!("{}.png", profile.id))),
                    "{} {} file name",
                    profile.id,
                    kind
                );
            }
        }
    }

    #[test]
    fn multi_platform_systems_keep_every_classic_platform() {
        if !fixture_available() {
            eprintln!("skipping: rust/data/systems-info.json is a release asset");
            return;
        }
        let catalog = catalogue();
        let expected: &[(&str, &[&str])] = &[
            ("ngp", &["ngpc", "ngp"]),
            ("wonderswan", &["wonderswancolor", "wonderswan"]),
            ("msx", &["msx", "msx2"]),
            ("dos", &["pc", "dos"]),
        ];
        for (id, platforms) in expected {
            let profile = catalog.by_id(id).unwrap_or_else(|| panic!("{id} profile"));
            assert_eq!(
                profile.classic_platforms,
                platforms.iter().map(|value| value.to_string()).collect::<Vec<_>>(),
                "{id} classic platforms"
            );
        }
        let extra: &[(&str, &str)] = &[
            ("megadrive", "sega"),
            ("ps4", "ps4"),
            ("xboxone", "xboxone"),
            ("n64dd", "nintendo64dd"),
            ("supervision", "watarasupervision"),
        ];
        for (id, platform) in extra {
            let profile = catalog.by_id(id).unwrap_or_else(|| panic!("{id} profile"));
            assert!(
                profile.classic_platforms.iter().any(|value| value == platform),
                "{id} classic platforms should include {platform}: {:?}",
                profile.classic_platforms
            );
        }
        let multi = catalog
            .profiles()
            .iter()
            .filter(|profile| profile.classic_platforms.len() > 1)
            .count();
        assert!(multi >= expected.len());
    }

    #[test]
    fn color_parser_accepts_with_and_without_hash() {
        assert_eq!(parse_hex_color("#c43d41"), Some((196, 61, 65)));
        assert_eq!(parse_hex_color("c43d41"), Some((196, 61, 65)));
        assert_eq!(parse_hex_color("#fff"), Some((255, 255, 255)));
        assert_eq!(parse_hex_color(""), None);
        assert_eq!(parse_hex_color("nope"), None);
    }
}
