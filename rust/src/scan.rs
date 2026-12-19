/// Filesystem scanning: walks the added roots and turns ROM files into library
/// items with their system, title and metadata.

use std::path::Path;

use walkdir::{DirEntry, WalkDir};

use crate::model::{GameItem, ItemKind, Root, now_ms};
use crate::naming;
use crate::systems;

#[derive(Clone, Debug, Default)]
pub struct ScanOutcome {
    pub root_id: String,
    pub items: Vec<GameItem>,
    pub errors: Vec<String>,
    pub files_seen: usize,
}

fn is_hidden(entry: &DirEntry) -> bool {
    let name = entry.file_name().to_string_lossy();
    name.starts_with('.')
        || name.eq_ignore_ascii_case("$RECYCLE.BIN")
        || name.eq_ignore_ascii_case("System Volume Information")
        || name.eq_ignore_ascii_case("node_modules")
}

fn extension_of(path: &Path) -> String {
    path.extension()
        .map(|ext| ext.to_string_lossy().to_ascii_lowercase())
        .unwrap_or_default()
}

fn looks_like_rom(ext: &str) -> bool {
    !ext.is_empty()
        && (systems::is_known_extension(ext) || systems::ARCHIVE_EXTS.contains(&ext))
}

fn relative_path(root: &Path, path: &Path) -> String {
    path.strip_prefix(root)
        .map(|relative| relative.to_string_lossy().replace('\\', "/"))
        .unwrap_or_else(|_| path.to_string_lossy().replace('\\', "/"))
}

/// Scans one root. `existing_favourites` keeps user favourites by full path.
pub fn scan_root(root: &Root) -> ScanOutcome {
    let mut outcome = ScanOutcome {
        root_id: root.id.clone(),
        ..Default::default()
    };
    let base = Path::new(&root.path);
    if !base.exists() {
        outcome
            .errors
            .push(format!("المجلد غير موجود: {}", root.path));
        return outcome;
    }
    let walker = WalkDir::new(base)
        .follow_links(false)
        .into_iter()
        .filter_entry(|entry| !is_hidden(entry));
    for entry in walker {
        let entry = match entry {
            Ok(entry) => entry,
            Err(error) => {
                outcome.errors.push(error.to_string());
                continue;
            }
        };
        if !entry.file_type().is_file() {
            continue;
        }
        outcome.files_seen += 1;
        let path = entry.path();
        let ext = extension_of(path);
        if !looks_like_rom(&ext) {
            continue;
        }
        let filename = path
            .file_name()
            .map(|name| name.to_string_lossy().to_string())
            .unwrap_or_default();
        if filename.is_empty() {
            continue;
        }
        let relative = relative_path(base, path);
        let full_path = path.to_string_lossy().to_string();
        let parsed = naming::parse(&filename);
        let system = systems::detect(&ext, &full_path);
        let is_archive = systems::is_archive_ext(&ext);
        let title = if parsed.title.trim().is_empty() {
            filename
                .rsplit_once('.')
                .map(|(stem, _)| stem.to_string())
                .unwrap_or_else(|| filename.clone())
        } else {
            parsed.title.clone()
        };
        let mut kind = parsed.kind;
        if kind == ItemKind::Game && is_archive && system.id == "unknown" {
            kind = ItemKind::Archive;
        }
        let size = entry.metadata().map(|meta| meta.len()).unwrap_or(0);
        outcome.items.push(GameItem {
            id: format!("{}|{}", root.id, relative),
            root_id: root.id.clone(),
            path: relative,
            filename,
            ext,
            system: system.id.to_string(),
            base_title: parsed.base_title.clone(),
            title,
            region: parsed.region.clone(),
            regions: parsed.regions.clone(),
            revision: parsed.revision.clone(),
            disc: parsed.disc,
            version: parsed.version.clone(),
            kind,
            size,
            is_archive,
            favorite: false,
            added_at: now_ms(),
        });
    }
    outcome
        .items
        .sort_by(|a, b| a.title.to_lowercase().cmp(&b.title.to_lowercase()));
    outcome
}

pub fn scan_roots(roots: &[Root]) -> Vec<ScanOutcome> {
    roots.iter().map(scan_root).collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use std::io::Write;

    fn temp_root(name: &str) -> std::path::PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "rom-shelf-rust-scan-{}-{}",
            std::process::id(),
            name
        ));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).expect("create temp root");
        dir
    }

    #[test]
    fn scan_finds_roms_with_metadata_and_skips_other_files() {
        let dir = temp_root("basic");
        fs::create_dir_all(dir.join("SNES")).unwrap();
        fs::write(dir.join("SNES").join("Super Mario World (USA) (Rev 1).sfc"), b"x").unwrap();
        fs::write(dir.join("notes.txt"), b"hello").unwrap();
        fs::write(dir.join("SNES").join(".hidden.sfc"), b"hidden").unwrap();

        let root = Root {
            id: "r1".into(),
            path: dir.to_string_lossy().to_string(),
            name: "test".into(),
            added_at: 0,
        };
        let outcome = scan_root(&root);
        assert_eq!(outcome.items.len(), 1, "only the ROM is indexed");
        let item = &outcome.items[0];
        assert_eq!(item.title, "Super Mario World");
        assert_eq!(item.region, "USA");
        assert_eq!(item.revision, "Rev 1");
        assert_eq!(item.system, "snes");
        assert_eq!(item.size, 1);
        assert_eq!(item.path, "SNES/Super Mario World (USA) (Rev 1).sfc");

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn scan_uses_folder_hints_for_ambiguous_extensions() {
        let dir = temp_root("hints");
        fs::create_dir_all(dir.join("PS2")).unwrap();
        let mut file = fs::File::create(dir.join("PS2").join("Shadow of the Colossus (USA).iso")).unwrap();
        file.write_all(b"iso").unwrap();

        let root = Root {
            id: "r2".into(),
            path: dir.to_string_lossy().to_string(),
            name: "test".into(),
            added_at: 0,
        };
        let outcome = scan_root(&root);
        assert_eq!(outcome.items.len(), 1);
        assert_eq!(outcome.items[0].system, "ps2");
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn missing_root_reports_an_error_instead_of_panicking() {
        let root = Root {
            id: "missing".into(),
            path: std::env::temp_dir()
                .join("rom-shelf-rust-does-not-exist")
                .to_string_lossy()
                .to_string(),
            name: "missing".into(),
            added_at: 0,
        };
        let outcome = scan_root(&root);
        assert!(outcome.items.is_empty());
        assert_eq!(outcome.errors.len(), 1);
    }
}
