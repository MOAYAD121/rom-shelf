/// Persistence: the library lives in a single JSON document under
/// `%APPDATA%\RomShelf\state.json`.

use std::fs;
use std::path::{Path, PathBuf};

use crate::model::{APP_VERSION, STATE_VERSION, LibraryState, now_ms};

pub fn state_dir() -> PathBuf {
    let base = std::env::var_os("APPDATA")
        .map(PathBuf::from)
        .or_else(|| std::env::var_os("HOME").map(PathBuf::from))
        .unwrap_or_else(|| PathBuf::from("."));
    base.join("RomShelf")
}

pub fn state_path() -> PathBuf {
    state_dir().join("state.json")
}

/// Loads the state, falling back to a fresh library on any error.
pub fn load() -> LibraryState {
    load_from(&state_path()).unwrap_or_else(|_| LibraryState::default())
}

pub fn load_from(path: &Path) -> std::io::Result<LibraryState> {
    let text = fs::read_to_string(path)?;
    let mut state: LibraryState = serde_json::from_str(&text)
        .map_err(|error| std::io::Error::new(std::io::ErrorKind::InvalidData, error))?;
    state.schema = STATE_VERSION;
    state.app_version = APP_VERSION.to_string();
    Ok(state)
}

/// Writes the state atomically (temporary file + rename).
pub fn save(state: &mut LibraryState) -> std::io::Result<()> {
    state.saved_at = now_ms();
    save_to(&state_path(), state)
}

pub fn save_to(path: &Path, state: &LibraryState) -> std::io::Result<()> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)?;
    }
    let text = serde_json::to_string_pretty(state)
        .map_err(|error| std::io::Error::new(std::io::ErrorKind::InvalidData, error))?;
    let temporary = path.with_extension("json.tmp");
    fs::write(&temporary, text)?;
    fs::rename(&temporary, path)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::model::{GameItem, Root};

    #[test]
    fn save_and_load_roundtrip() {
        let dir = std::env::temp_dir().join(format!("rom-shelf-rust-store-{}", std::process::id()));
        let path = dir.join("state.json");
        let mut state = LibraryState::default();
        state.add_root(r"C:\Roms\NES");
        state.items.push(GameItem {
            id: "x".into(),
            title: "Game".into(),
            ..Default::default()
        });

        save_to(&path, &state).expect("save");
        let loaded = load_from(&path).expect("load");
        assert_eq!(loaded.roots.len(), 1);
        assert_eq!(loaded.items.len(), 1);
        assert_eq!(loaded.items[0].title, "Game");
        assert_eq!(loaded.app_version, crate::model::APP_VERSION);

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn corrupt_state_falls_back_to_default() {
        let dir = std::env::temp_dir().join(format!("rom-shelf-rust-corrupt-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("state.json");
        std::fs::write(&path, b"{not json").unwrap();
        assert!(load_from(&path).is_err());
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn root_roundtrip_keeps_the_name() {
        let mut state = LibraryState::default();
        let root = state.add_root(r"C:\Roms\SNES").unwrap();
        assert_eq!(root.name, "SNES");
        let _: Root = root;
    }
}
