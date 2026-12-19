use rom_shelf::classics::{self, ClassicsCatalog};
use rom_shelf::model::{APP_VERSION, Root, now_ms};
use rom_shelf::{covers, scan, store, systems};

fn main() -> eframe::Result<()> {
    let args: Vec<String> = std::env::args().collect();

    if args.iter().any(|argument| argument == "--version" || argument == "-V") {
        println!("ROM Shelf {APP_VERSION} (Rust edition)");
        return Ok(());
    }

    if let Some(position) = args.iter().position(|argument| argument == "--scan") {
        let Some(path) = args.get(position + 1) else {
            eprintln!("usage: rom-shelf --scan <folder>");
            return Ok(());
        };
        let root = Root {
            id: "cli-scan".to_string(),
            path: path.to_string(),
            name: path.rsplit(['\\', '/']).next().unwrap_or(path).to_string(),
            added_at: now_ms(),
        };
        let outcome = scan::scan_root(&root);
        println!(
            "{} files, {} ROM items, {} errors",
            outcome.files_seen,
            outcome.items.len(),
            outcome.errors.len()
        );
        for item in outcome.items.iter().take(20) {
            println!(
                "  {:<12} {:<40} {:>10} {}",
                systems::by_id(&item.system).id,
                item.title,
                item.size,
                item.path
            );
        }
        return Ok(());
    }

    if let Some(position) = args.iter().position(|argument| argument == "--index") {
        let Some(path) = args.get(position + 1) else {
            eprintln!("usage: rom-shelf --index <folder>");
            return Ok(());
        };
        let mut state = store::load();
        let root = match state.add_root(path) {
            Some(root) => root,
            None => {
                let normalized = rom_shelf::model::normalize_root_path(path);
                match state.roots.iter().find(|root| root.path == normalized) {
                    Some(existing) => existing.clone(),
                    None => {
                        eprintln!("تعذّر إضافة المجلد: {path}");
                        return Ok(());
                    }
                }
            }
        };
        let outcome = scan::scan_root(&root);
        let count = outcome.items.len();
        state.merge_scan(outcome.items, std::slice::from_ref(&root.id));
        if let Err(error) = store::save(&mut state) {
            eprintln!("تعذّر حفظ الحالة: {error}");
            return Ok(());
        }
        println!(
            "indexed {} items into {} (state: {})",
            count,
            root.path,
            store::state_path().to_string_lossy()
        );
        return Ok(());
    }

    if let Some(position) = args.iter().position(|argument| argument == "--classic") {
        let Some(query) = args.get(position + 1) else {
            eprintln!("usage: rom-shelf --classic <title>");
            return Ok(());
        };
        let path = classics::default_path();
        match ClassicsCatalog::load(&path) {
            Ok(catalog) => {
                let query = query.trim().to_lowercase();
                println!(
                    "catalog: {} games, {} platforms ({})",
                    catalog.games.len(),
                    catalog.platforms.len(),
                    path.display()
                );
                let mut shown = 0;
                for game in &catalog.games {
                    if !query.is_empty() && !game.search.contains(&query) {
                        continue;
                    }
                    println!(
                        "- {} | {} | {} | rating {:.1} | {} links",
                        game.title,
                        catalog.platform_label(&game.platform),
                        game.year,
                        game.rating,
                        game.downloads.len()
                    );
                    if let Some(download) = game.downloads.first() {
                        println!("    {} — {}", download.title, download.primary_uri());
                    }
                    shown += 1;
                    if shown >= 10 {
                        break;
                    }
                }
                println!("matches shown: {shown}");
            }
            Err(error) => eprintln!("{error}"),
        }
        return Ok(());
    }

    if let Some(position) = args.iter().position(|argument| argument == "--cover") {
        let Some(value) = args.get(position + 1) else {
            eprintln!("usage: rom-shelf --cover <image-id-or-url>");
            return Ok(());
        };
        let url = if value.starts_with("http") {
            value.clone()
        } else {
            classics::image_url(value)
        };
        match covers::probe(&url) {
            Some((width, height)) => println!("cover {width}x{height} from {url}"),
            None => {
                eprintln!("تعذّر تحميل الغلاف: {url}");
                std::process::exit(1);
            }
        }
        return Ok(());
    }

    if let Some(position) = args.iter().position(|argument| argument == "--torrent") {
        let Some(magnet) = args.get(position + 1) else {
            eprintln!("usage: rom-shelf --torrent <magnet> [--dir <folder>] [--timeout <seconds>]");
            return Ok(());
        };
        let directory = args
            .iter()
            .position(|argument| argument == "--dir")
            .and_then(|index| args.get(index + 1))
            .map(std::path::PathBuf::from)
            .unwrap_or_else(std::env::temp_dir);
        let timeout = args
            .iter()
            .position(|argument| argument == "--timeout")
            .and_then(|index| args.get(index + 1))
            .and_then(|value| value.parse::<u64>().ok())
            .unwrap_or(120);
        let manager = rom_shelf::torrents::TorrentManager::new();
        if manager.add(magnet, &directory).is_none() {
            eprintln!("رابط تورنت غير صالح");
            std::process::exit(1);
        }
        let started = std::time::Instant::now();
        let mut last_line = String::new();
        loop {
            let views = manager.views();
            if let Some(view) = views.first() {
                let line = format!(
                    "[{:?}] {:.1}% {}/{} · {}/s{}",
                    view.status,
                    view.percent(),
                    view.downloaded,
                    view.total,
                    view.speed_bps,
                    if view.error.is_empty() {
                        String::new()
                    } else {
                        format!(" · {}", view.error)
                    }
                );
                if line != last_line {
                    println!("{line}");
                    last_line = line;
                }
                match view.status {
                    rom_shelf::torrents::TorrentStatus::Completed => {
                        println!("completed in {}: {}", view.output, view.total);
                        return Ok(());
                    }
                    rom_shelf::torrents::TorrentStatus::Failed => {
                        eprintln!("فشل التورنت: {}", view.error);
                        std::process::exit(1);
                    }
                    rom_shelf::torrents::TorrentStatus::Cancelled => {
                        eprintln!("أُلغي التورنت");
                        std::process::exit(1);
                    }
                    _ => {}
                }
            }
            if started.elapsed() > std::time::Duration::from_secs(timeout) {
                eprintln!("انتهت المهلة دون إكمال التورنت");
                std::process::exit(1);
            }
            std::thread::sleep(std::time::Duration::from_millis(500));
        }
    }

    if let Some(position) = args.iter().position(|argument| argument == "--source") {
        let (Some(url), Some(title)) = (args.get(position + 1), args.get(position + 2)) else {
            eprintln!("usage: rom-shelf --source <url> <game-title>");
            return Ok(());
        };
        let def = rom_shelf::sources::new_def("Probe", url);
        match rom_shelf::sources::fetch(&def) {
            Ok(items) => {
                println!("source items: {}", items.len());
                let matches = rom_shelf::sources::find_matches(&items, title, &[], "", "", 8);
                for item in &matches {
                    println!(
                        "- {} | {} | {} | {}",
                        item.title,
                        item.platform,
                        item.size,
                        item.uris.first().cloned().unwrap_or_default()
                    );
                }
                println!("matches: {}", matches.len());
            }
            Err(error) => eprintln!("{error}"),
        }
        return Ok(());
    }

    if let Some(position) = args.iter().position(|argument| argument == "--saves") {
        let Some(title) = args.get(position + 1) else {
            eprintln!("usage: rom-shelf --saves <title> [--cheats]");
            return Ok(());
        };
        let kind = if args.iter().any(|argument| argument == "--cheats") {
            rom_shelf::saves::SaveKind::Cheat
        } else {
            rom_shelf::saves::SaveKind::Save
        };
        match rom_shelf::saves::search(title, &[], "", kind) {
            Ok(hits) => {
                println!("hits: {}", hits.len());
                for hit in &hits {
                    if hit.kind == rom_shelf::saves::SaveKind::Cheat {
                        println!(
                            "- {} | {} | {}",
                            hit.title, hit.description, hit.code
                        );
                    } else {
                        println!(
                            "- {} | {} | {} | {}",
                            hit.source, hit.title, hit.size, hit.url
                        );
                    }
                }
            }
            Err(error) => eprintln!("{error}"),
        }
        return Ok(());
    }

    if let Some(position) = args.iter().position(|argument| argument == "--media") {
        let Some(query) = args.get(position + 1) else {
            eprintln!("usage: rom-shelf --media <title>");
            return Ok(());
        };
        let catalog = match ClassicsCatalog::load(&classics::default_path()) {
            Ok(catalog) => catalog,
            Err(error) => {
                eprintln!("{error}");
                return Ok(());
            }
        };
        let media = match rom_shelf::media::MediaCatalog::load(&rom_shelf::media::default_path()) {
            Ok(media) => media,
            Err(error) => {
                eprintln!("{error}");
                return Ok(());
            }
        };
        let needle = query.trim().to_lowercase();
        let mut shown = 0;
        for game in &catalog.games {
            if !game.title.to_lowercase().contains(&needle) {
                continue;
            }
            match media.get(&game.id) {
                Some(entry) => println!(
                    "{} | id {} | shots {} | fanart {} | banner {:?}",
                    game.title,
                    game.id,
                    entry.gameplay.len(),
                    entry.fanart.len(),
                    entry.banner.first()
                ),
                None => println!("{} | id {} | no expanded media", game.title, game.id),
            }
            shown += 1;
            if shown >= 8 {
                break;
            }
        }
        println!("media entries: {}, matches: {shown}", media.len());
        return Ok(());
    }

    if args.iter().any(|argument| argument == "--stats") {
        let state = store::load();
        let stats = state.stats();
        println!("ROM Shelf {APP_VERSION} — Rust edition");
        println!("state: {}", store::state_path().to_string_lossy());
        println!(
            "roots={} items={} systems={} favorites={} archives={} bytes={}",
            state.roots.len(),
            stats.items,
            stats.systems,
            stats.favorites,
            stats.archives,
            stats.total_bytes
        );
        return Ok(());
    }

    let state = store::load();
    let options = eframe::NativeOptions {
        viewport: eframe::egui::ViewportBuilder::default()
            .with_inner_size([1440.0, 900.0])
            .with_min_inner_size([720.0, 480.0])
            .with_title(format!("ROM Shelf — {APP_VERSION}")),
        ..Default::default()
    };
    eframe::run_native(
        "ROM Shelf",
        options,
        Box::new(move |cc| Ok(Box::new(rom_shelf::ui::RomShelfApp::new(cc, state)))),
    )
}
