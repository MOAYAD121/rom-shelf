use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::mpsc::{self, Receiver};
use std::time::{Duration, Instant};

use eframe::egui::{
    self, Align, Color32, CursorIcon, FontFamily, Layout, RichText, Stroke, StrokeKind,
};

use crate::classics::{self, ClassicsCatalog};
use crate::covers::CoverCache;
use crate::downloads::{DownloadManager, JobStatus};
use crate::media::MediaCatalog;
use crate::model::{APP_VERSION, GameItem, ItemKind, LibraryState, Root};
use crate::scan::{ScanOutcome, scan_root};
use crate::saves::{SaveHit, SaveKind};
use crate::saves;
use crate::sources;
use crate::store;
use crate::system_media::SystemMediaCache;
use crate::systems;
use crate::systems_info::{self, SystemCatalog};
use crate::torrents::{TorrentManager, TorrentStatus};

mod systems_view;
mod theme;
use theme::AppTheme;

#[derive(Clone, Copy, PartialEq, Eq)]
enum View {
    Dashboard,
    Classics,
    Library,
    Downloads,
    Settings,
}

#[derive(Clone, Copy, PartialEq, Eq)]
pub(crate) enum SystemTab {
    Info,
    Games,
    Hacks,
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum SortBy {
    Title,
    Size,
    Added,
    Oldest,
    System,
    Region,
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum ClassicSort {
    Popularity,
    Rating,
    Year,
    Title,
}

impl Default for ClassicSort {
    fn default() -> Self {
        ClassicSort::Popularity
    }
}

pub struct RomShelfApp {
    state: LibraryState,
    theme: AppTheme,
    view: View,
    query: String,
    system_filter: Option<String>,
    region_filter: String,
    kind_filter: Option<ItemKind>,
    favorites_only: bool,
    size_min: String,
    size_max: String,
    visible_count: usize,
    sort: SortBy,
    scanning: bool,
    scan_rx: Option<Receiver<Vec<ScanOutcome>>>,
    scan_done: std::sync::Arc<AtomicU64>,
    scan_total: usize,
    downloads: DownloadManager,
    torrents: TorrentManager,
    dl_url: String,
    dl_dir: String,
    toast: String,
    toast_at: Option<Instant>,
    classics: Option<ClassicsCatalog>,
    classics_rx: Option<Receiver<Result<ClassicsCatalog, String>>>,
    classics_loading: bool,
    classics_error: String,
    classics_query: String,
    classics_platforms: Vec<String>,
    classics_developer: String,
    classics_publisher: String,
    classics_sort: ClassicSort,
    classics_filtered: Vec<u32>,
    classics_filter_key: (String, Vec<String>, String, String, ClassicSort),
    classics_page: usize,
    classic_detail: Option<String>,
    systems_catalog: SystemCatalog,
    system_media: SystemMediaCache,
    system_open: Option<String>,
    system_tab: SystemTab,
    scroll_to_top: bool,
    covers: CoverCache,
    source_index: std::collections::HashMap<String, Vec<crate::sources::SourceItem>>,
    source_rx: Option<Receiver<(String, Result<Vec<crate::sources::SourceItem>, String>)>>,
    source_busy: Option<String>,
    classic_extra: Vec<crate::sources::SourceItem>,
    classic_extra_for: Option<String>,
    save_hits: std::collections::HashMap<String, Vec<SaveHit>>,
    save_busy: Option<String>,
    save_rx: Option<Receiver<(String, Result<Vec<SaveHit>, String>)>>,
    media: Option<MediaCatalog>,
    media_rx: Option<Receiver<Result<MediaCatalog, String>>>,
    ra_cache: std::collections::HashMap<String, crate::achievements::RaGameDetail>,
    ra_busy: Option<String>,
    ra_rx: Option<Receiver<(String, Result<crate::achievements::RaGameDetail, String>)>>,
    ra_test_rx: Option<Receiver<Result<String, String>>>,
}

impl RomShelfApp {
    pub fn new(cc: &eframe::CreationContext<'_>, state: LibraryState) -> Self {
        install_fonts(&cc.egui_ctx);
        let theme = AppTheme::from_setting(&state.settings.theme);
        theme::set_current(theme);
        theme::apply(&cc.egui_ctx, theme);
        let dl_dir = state
            .roots
            .first()
            .map(|root| root.path.clone())
            .unwrap_or_default();
        let (classics_sender, classics_rx) = mpsc::channel();
        std::thread::spawn(move || {
            let path = classics::default_path();
            let result = ClassicsCatalog::load(&path);
            let _ = classics_sender.send(result);
        });
        let mut source_index = std::collections::HashMap::new();
        for def in &state.sources {
            if let Some(items) = sources::load_cache(&def.id) {
                if !items.is_empty() {
                    source_index.insert(def.id.clone(), items);
                }
            }
        }
        let (media_sender, media_rx) = mpsc::channel();
        std::thread::spawn(move || {
            let path = crate::media::default_path();
            let result = MediaCatalog::load(&path);
            let _ = media_sender.send(result);
        });
        let app = Self {
            state,
            theme,
            view: View::Dashboard,
            query: String::new(),
            system_filter: None,
            region_filter: String::new(),
            kind_filter: None,
            favorites_only: false,
            size_min: String::new(),
            size_max: String::new(),
            visible_count: 60,
            sort: SortBy::Title,
            scanning: false,
            scan_rx: None,
            scan_done: std::sync::Arc::new(AtomicU64::new(0)),
            scan_total: 0,
            downloads: DownloadManager::new(),
            torrents: TorrentManager::new(),
            dl_url: String::new(),
            dl_dir,
            toast: String::new(),
            toast_at: None,
            classics: None,
            classics_rx: Some(classics_rx),
            classics_loading: true,
            classics_error: String::new(),
            classics_query: String::new(),
            classics_platforms: Vec::new(),
            classics_developer: String::new(),
            classics_publisher: String::new(),
            classics_sort: ClassicSort::Popularity,
            classics_filtered: Vec::new(),
            classics_filter_key: (String::new(), Vec::new(), String::new(), String::new(), ClassicSort::Popularity),
            classics_page: 0,
            classic_detail: None,
            systems_catalog: SystemCatalog::load(&systems_info::default_path()).unwrap_or_default(),
            system_media: SystemMediaCache::new(),
            system_open: None,
            system_tab: SystemTab::Info,
            scroll_to_top: false,
            covers: CoverCache::new(),
            source_index,
            source_rx: None,
            source_busy: None,
            classic_extra: Vec::new(),
            classic_extra_for: None,
            save_hits: std::collections::HashMap::new(),
            save_busy: None,
            save_rx: None,
            media: None,
            media_rx: Some(media_rx),
            ra_cache: std::collections::HashMap::new(),
            ra_busy: None,
            ra_rx: None,
            ra_test_rx: None,
        };
        app
    }

    fn tr(&self, ar: &'static str, en: &'static str) -> &'static str {
        match self.state.settings.locale.as_str() {
            "ar" => ar,
            "fr" | "es" => en,
            _ => en,
        }
    }

    fn tr4(&self, ar: &'static str, en: &'static str, fr: &'static str, es: &'static str) -> &'static str {
        match self.state.settings.locale.as_str() {
            "ar" => ar,
            "fr" => fr,
            "es" => es,
            _ => en,
        }
    }

    fn rtl(&self) -> bool {
        self.state.settings.locale == "ar"
    }

    fn notify(&mut self, message: impl Into<String>) {
        self.toast = message.into();
        self.toast_at = Some(Instant::now());
    }

    fn persist(&mut self) {
        if let Err(error) = store::save(&mut self.state) {
            self.notify(format!("تعذّر الحفظ: {error}"));
        }
    }

    fn start_scan(&mut self, roots: Vec<Root>) {
        if roots.is_empty() {
            self.notify(self.tr("أضف مجلدًا أولًا.", "Add a folder first."));
            return;
        }
        self.scan_total = roots.len();
        self.scan_done.store(0, Ordering::SeqCst);
        self.scanning = true;
        let (sender, receiver) = mpsc::channel();
        let done = self.scan_done.clone();
        std::thread::spawn(move || {
            let mut outcomes = Vec::new();
            for root in roots {
                outcomes.push(scan_root(&root));
                done.fetch_add(1, Ordering::SeqCst);
            }
            let _ = sender.send(outcomes);
        });
        self.scan_rx = Some(receiver);
    }

    fn poll_scan(&mut self, ctx: &egui::Context) {
        let Some(receiver) = &self.scan_rx else {
            return;
        };
        match receiver.try_recv() {
            Ok(outcomes) => {
                let scanned_ids: Vec<String> = outcomes.iter().map(|o| o.root_id.clone()).collect();
                let count: usize = outcomes.iter().map(|o| o.items.len()).sum();
                let errors: Vec<String> = outcomes.iter().flat_map(|o| o.errors.clone()).collect();
                let mut items = Vec::new();
                for outcome in outcomes {
                    items.extend(outcome.items);
                }
                self.state.merge_scan(items, &scanned_ids);
                self.scanning = false;
                self.scan_rx = None;
                self.persist();
                if errors.is_empty() {
                    self.notify(format!("{} {count}", self.tr("تمت الفهرسة:", "Indexed:")));
                } else {
                    self.notify(format!(
                        "{} {count} · {}",
                        self.tr("تمت الفهرسة:", "Indexed:"),
                        errors[0]
                    ));
                }
            }
            Err(mpsc::TryRecvError::Disconnected) => {
                self.scanning = false;
                self.scan_rx = None;
            }
            Err(mpsc::TryRecvError::Empty) => {
                ctx.request_repaint_after(Duration::from_millis(200));
            }
        }
    }

    fn poll_classics(&mut self, ctx: &egui::Context) {
        self.covers.poll(ctx);
        let Some(receiver) = &self.classics_rx else {
            return;
        };
        match receiver.try_recv() {
            Ok(Ok(catalog)) => {
                self.classics = Some(catalog);
                self.classics_rx = None;
                self.classics_loading = false;
                self.classics_error.clear();
                self.ensure_classic_filter();
            }
            Ok(Err(error)) => {
                self.classics_error = error;
                self.classics_rx = None;
                self.classics_loading = false;
            }
            Err(mpsc::TryRecvError::Disconnected) => {
                self.classics_rx = None;
                self.classics_loading = false;
            }
            Err(mpsc::TryRecvError::Empty) => {
                ctx.request_repaint_after(Duration::from_millis(250));
            }
        }
    }

    fn poll_sources(&mut self, ctx: &egui::Context) {
        let Some(receiver) = &self.source_rx else {
            return;
        };
        match receiver.try_recv() {
            Ok((id, result)) => {
                self.source_rx = None;
                self.source_busy = None;
                match result {
                    Ok(items) => {
                        if let Some(def) = self.state.sources.iter_mut().find(|def| def.id == id) {
                            def.item_count = items.len();
                            def.last_updated = crate::model::now_ms();
                            def.status = String::new();
                            def.enabled = true;
                        }
                        let _ = sources::save_cache(&id, &items);
                        self.source_index.insert(id, items);
                        self.persist();
                        self.classic_extra_for = None;
                        self.notify(self.tr("تم تحديث المصدر.", "Source refreshed."));
                    }
                    Err(error) => {
                        if let Some(def) = self.state.sources.iter_mut().find(|def| def.id == id) {
                            def.status = error.clone();
                        }
                        self.persist();
                        self.notify(format!("{} {error}", self.tr("فشل المصدر:", "Source failed:")));
                    }
                }
            }
            Err(mpsc::TryRecvError::Disconnected) => {
                self.source_rx = None;
                self.source_busy = None;
            }
            Err(mpsc::TryRecvError::Empty) => {
                ctx.request_repaint_after(Duration::from_millis(250));
            }
        }
    }

    fn refresh_source(&mut self, id: &str) {
        if self.source_busy.is_some() {
            self.notify(self.tr("انتظر انتهاء تحديث المصدر الحالي.", "Finish the current source first."));
            return;
        }
        let Some(def) = self.state.sources.iter().find(|def| def.id == id).cloned() else {
            return;
        };
        if let Some(stored) = self.state.sources.iter_mut().find(|entry| entry.id == id) {
            stored.status = "جارٍ التحميل…".to_string();
            stored.enabled = true;
        }
        self.persist();
        self.source_busy = Some(id.to_string());
        let (sender, receiver) = mpsc::channel();
        std::thread::spawn(move || {
            let result = sources::fetch(&def);
            let _ = sender.send((def.id.clone(), result));
        });
        self.source_rx = Some(receiver);
    }

    fn add_builtin_source(&mut self, def: crate::sources::SourceDef) {
        if self.state.sources.iter().any(|entry| entry.id == def.id) {
            return;
        }
        self.state.sources.push(def.clone());
        self.persist();
        self.refresh_source(&def.id);
    }

    fn remove_source(&mut self, id: &str) {
        self.state.sources.retain(|def| def.id != id);
        self.source_index.remove(id);
        self.classic_extra_for = None;
        self.persist();
    }

    fn matching_source_items(&self, game: &crate::classics::ClassicGame) -> Vec<crate::sources::SourceItem> {
        let catalog = self.classics.as_ref();
        let label = catalog
            .map(|catalog| catalog.platform_label(&game.platform))
            .unwrap_or_else(|| game.platform.clone());
        let mut out: Vec<crate::sources::SourceItem> = Vec::new();
        for def in &self.state.sources {
            if !def.enabled {
                continue;
            }
            let Some(items) = self.source_index.get(&def.id) else {
                continue;
            };
            let matches = sources::find_matches(
                items,
                &game.title,
                &game.alternates,
                &game.platform,
                &label,
                12,
            );
            out.extend(matches);
            if out.len() >= 30 {
                break;
            }
        }
        out
    }

    fn sources_section(&mut self, ui: &mut egui::Ui) {
        ui.add_space(14.0);
        ui.heading(self.tr("مصادر التحميل", "Download sources"));
        ui.label(
            RichText::new(self.tr(
                "أضف كتالوجات JSON/TSV عامة لتظهر روابطها في صفحة اللعبة.",
                "Add public JSON/TSV catalogs; their links appear on the game page.",
            ))
            .size(11.0)
            .color(theme::current().muted),
        );
        let builtins = sources::builtins();
        for builtin in builtins {
            let existing = self
                .state
                .sources
                .iter()
                .find(|def| def.id == builtin.id)
                .cloned();
            ui.horizontal(|ui| {
                ui.label(RichText::new(&builtin.name).strong());
                match &existing {
                    Some(def) => {
                        ui.label(
                            RichText::new(format!("{} {}", def.item_count, self.tr("عنصر", "items")))
                                .size(10.0)
                                .color(theme::current().muted),
                        );
                        if !def.status.is_empty() {
                            ui.label(
                                RichText::new(&def.status)
                                    .size(10.0)
                                    .color(theme::current().warning),
                            );
                        }
                        if self.source_busy.as_deref() == Some(def.id.as_str()) {
                            ui.spinner();
                        }
                        ui.with_layout(Layout::right_to_left(Align::Center), |ui| {
                            if ui.button(self.tr("إزالة", "Remove")).clicked() {
                                self.remove_source(&def.id);
                            }
                            let can_refresh = self.source_busy.is_none();
                            if ui
                                .add_enabled(
                                    can_refresh,
                                    egui::Button::new(self.tr("تحديث", "Refresh")),
                                )
                                .clicked()
                            {
                                self.refresh_source(&def.id);
                            }
                        });
                    }
                    None => {
                        ui.label(
                            RichText::new(&builtin.url)
                                .size(10.0)
                                .color(theme::current().subtle),
                        );
                        if ui.button(self.tr("إضافة", "Add")).clicked() {
                            self.add_builtin_source(builtin.clone());
                        }
                    }
                }
            });
        }
    }

    fn save_key(id: &str, kind: SaveKind) -> String {
        format!("{id}:{kind:?}")
    }

    fn poll_saves(&mut self, ctx: &egui::Context) {
        let Some(receiver) = &self.save_rx else {
            return;
        };
        match receiver.try_recv() {
            Ok((key, result)) => {
                self.save_rx = None;
                self.save_busy = None;
                match result {
                    Ok(hits) => {
                        self.save_hits.insert(key, hits);
                    }
                    Err(error) => {
                        self.notify(format!(
                            "{} {error}",
                            self.tr("بحث الحفظ:", "Save search:")
                        ));
                    }
                }
            }
            Err(mpsc::TryRecvError::Disconnected) => {
                self.save_rx = None;
                self.save_busy = None;
            }
            Err(mpsc::TryRecvError::Empty) => {
                ctx.request_repaint_after(Duration::from_millis(250));
            }
        }
    }

    fn search_saves(
        &mut self,
        ctx: &egui::Context,
        game: &crate::classics::ClassicGame,
        kind: SaveKind,
    ) {
        if self.save_busy.is_some() {
            self.notify(self.tr(
                "انتظر انتهاء البحث الحالي.",
                "Wait for the current search to finish.",
            ));
            return;
        }
        let key = Self::save_key(&game.id, kind);
        let title = game.title.clone();
        let alternates = game.alternates.clone();
        let platform = game.platform.clone();
        let (sender, receiver) = mpsc::channel();
        self.save_rx = Some(receiver);
        self.save_busy = Some(key.clone());
        let ctx = ctx.clone();
        std::thread::spawn(move || {
            let result = saves::search(&title, &alternates, &platform, kind);
            let _ = sender.send((key, result));
            ctx.request_repaint();
        });
    }

    fn start_save_download(&mut self, hit: &SaveHit) {
        let directory = self.download_dir().join("saves");
        let filename = if hit.title.is_empty() {
            None
        } else {
            Some(hit.title.as_str())
        };
        match self.downloads.start(&hit.url, &directory, filename) {
            Some(_) => {
                self.view = View::Downloads;
                self.notify(self.tr("بدأ تنزيل الحفظ.", "Save download started."));
            }
            None => self.notify(self.tr("رابط حفظ غير صالح.", "Invalid save URL.")),
        }
    }

    fn poll_media(&mut self, ctx: &egui::Context) {
        let Some(receiver) = self.media_rx.take() else {
            return;
        };
        match receiver.try_recv() {
            Ok(Ok(catalog)) => {
                self.media = Some(catalog);
            }
            Ok(Err(_)) => {
                // The media file is optional; the base covers still work.
            }
            Err(mpsc::TryRecvError::Disconnected) => {}
            Err(mpsc::TryRecvError::Empty) => {
                self.media_rx = Some(receiver);
                ctx.request_repaint_after(Duration::from_millis(250));
            }
        }
    }

    fn poll_ra(&mut self, ctx: &egui::Context) {
        if let Some(receiver) = self.ra_rx.take() {
            match receiver.try_recv() {
                Ok((key, result)) => {
                    self.ra_busy = None;
                    match result {
                        Ok(detail) => {
                            self.ra_cache.insert(key, detail);
                        }
                        Err(error) => {
                            self.notify(format!(
                                "{} {error}",
                                self.tr("RetroAchievements:", "RetroAchievements:")
                            ));
                        }
                    }
                }
                Err(mpsc::TryRecvError::Disconnected) => {
                    self.ra_busy = None;
                }
                Err(mpsc::TryRecvError::Empty) => {
                    self.ra_rx = Some(receiver);
                    ctx.request_repaint_after(Duration::from_millis(250));
                }
            }
        }
        if let Some(receiver) = self.ra_test_rx.take() {
            match receiver.try_recv() {
                Ok(result) => match result {
                    Ok(message) => self.notify(message),
                    Err(error) => self.notify(error),
                },
                Err(mpsc::TryRecvError::Disconnected) => {}
                Err(mpsc::TryRecvError::Empty) => {
                    self.ra_test_rx = Some(receiver);
                    ctx.request_repaint_after(Duration::from_millis(250));
                }
            }
        }
    }

    fn load_ra(&mut self, ctx: &egui::Context, game: &crate::classics::ClassicGame) {
        if self.ra_busy.is_some() {
            self.notify(self.tr(
                "انتظر انتهاء طلب RetroAchievements الحالي.",
                "Wait for the current RetroAchievements request.",
            ));
            return;
        }
        let user = self.state.settings.ra_user.clone();
        let key_secret = self.state.settings.ra_key.clone();
        if user.trim().is_empty() || key_secret.trim().is_empty() {
            self.notify(self.tr(
                "أضف اسم المستخدم ومفتاح API من الإعدادات أولًا.",
                "Add your user name and API key in Settings first.",
            ));
            return;
        }
        let platform_label = self
            .classics
            .as_ref()
            .map(|catalog| catalog.platform_label(&game.platform))
            .unwrap_or_else(|| game.platform.clone());
        let title = game.title.clone();
        let alternates = game.alternates.clone();
        let platform = game.platform.clone();
        let cache_key = game.id.clone();
        let (sender, receiver) = mpsc::channel();
        self.ra_rx = Some(receiver);
        self.ra_busy = Some(cache_key.clone());
        let ctx = ctx.clone();
        std::thread::spawn(move || {
            let result = crate::achievements::lookup(
                &title,
                &alternates,
                &platform,
                &platform_label,
                &user,
                &key_secret,
            );
            let _ = sender.send((cache_key, result));
            ctx.request_repaint();
        });
    }

    fn test_ra(&mut self, ctx: &egui::Context) {
        if self.ra_test_rx.is_some() {
            return;
        }
        let user = self.state.settings.ra_user.clone();
        let key_secret = self.state.settings.ra_key.clone();
        let (sender, receiver) = mpsc::channel();
        self.ra_test_rx = Some(receiver);
        let ctx = ctx.clone();
        std::thread::spawn(move || {
            let result = crate::achievements::fetch_console_games(3, &user, &key_secret)
                .map(|games| format!("{} {}", games.len(), "لعبة في كتالوج NES"))
                .map_err(|error| error);
            let _ = sender.send(result);
            ctx.request_repaint();
        });
    }

    fn ensure_classic_filter(&mut self) {
        let key = (
            self.classics_query.trim().to_lowercase(),
            self.classics_platforms.clone(),
            self.classics_developer.clone(),
            self.classics_publisher.clone(),
            self.classics_sort,
        );
        if self.classics_filter_key == key && !self.classics_filtered.is_empty() {
            return;
        }
        let Some(catalog) = &self.classics else {
            return;
        };
        let query = &key.0;
        let platforms = &key.1;
        let developer = key.2.as_str();
        let publisher = key.3.as_str();
        let mut filtered: Vec<u32> = catalog
            .games
            .iter()
            .enumerate()
            .filter(|(_, game)| classic_game_matches(game, query, platforms, developer, publisher))
            .map(|(index, _)| index as u32)
            .collect();
        let games = &catalog.games;
        match key.4 {
            ClassicSort::Popularity => filtered.sort_by(|a, b| {
                let left = &games[*a as usize];
                let right = &games[*b as usize];
                (right.votes.max(0) as f32 * right.rating)
                    .partial_cmp(&(left.votes.max(0) as f32 * left.rating))
                    .unwrap_or(std::cmp::Ordering::Equal)
                    .then_with(|| right.votes.cmp(&left.votes))
            }),
            ClassicSort::Rating => filtered.sort_by(|a, b| {
                let left = &games[*a as usize];
                let right = &games[*b as usize];
                right
                    .rating
                    .partial_cmp(&left.rating)
                    .unwrap_or(std::cmp::Ordering::Equal)
                    .then_with(|| right.votes.cmp(&left.votes))
            }),
            ClassicSort::Year => filtered.sort_by(|a, b| {
                games[*b as usize].year.cmp(&games[*a as usize].year)
            }),
            ClassicSort::Title => filtered.sort_by(|a, b| {
                games[*a as usize]
                    .title
                    .to_lowercase()
                    .cmp(&games[*b as usize].title.to_lowercase())
            }),
        }
        self.classics_filtered = filtered;
        self.classics_filter_key = key;
        self.classics_page = 0;
    }

    fn download_dir(&self) -> PathBuf {
        if !self.dl_dir.trim().is_empty() {
            return PathBuf::from(self.dl_dir.trim());
        }
        self.state
            .roots
            .first()
            .map(|root| PathBuf::from(&root.path))
            .unwrap_or_else(|| PathBuf::from("."))
    }

    fn start_torrent(&mut self, magnet: &str) {
        let directory = self.download_dir();
        match self.torrents.add(magnet, &directory) {
            Some(_) => {
                self.view = View::Downloads;
                self.notify(self.tr("أُضيف التورنت.", "Torrent added."));
            }
            None => self.notify(self.tr("رابط تورنت غير صالح.", "Invalid magnet link.")),
        }
    }

    fn start_classic_download(&mut self, uri: &str) {
        if uri.is_empty() {
            return;
        }
        if uri.starts_with("magnet:?") {
            self.start_torrent(uri);
            return;
        }
        let directory = self.download_dir();
        match self.downloads.start(uri, &directory, None) {
            Some(_) => {
                self.view = View::Downloads;
                self.notify(self.tr("بدأ التحميل.", "Download started."));
            }
            None => self.notify(self.tr("رابط غير صالح.", "Invalid URL.")),
        }
    }

    fn classic_card(&mut self, ui: &mut egui::Ui, index: u32) {
        let Some(catalog) = &self.classics else {
            return;
        };
        let Some(game) = catalog.games.get(index as usize) else {
            return;
        };
        let title = game.title.clone();
        let platform = catalog.platform_label(&game.platform);
        let year = game.year;
        let url = game.thumb_url();
        let id = game.id.clone();
        let ctx = ui.ctx().clone();
        let texture = self.covers.texture(&ctx, &url);
        let clicked = egui::Frame::new()
            .fill(theme::current().card)
            .stroke(Stroke::new(1.0, theme::current().border))
            .corner_radius(10.0)
            .inner_margin(egui::Margin::same(8))
            .show(ui, |ui| {
                ui.set_width(150.0);
                match &texture {
                    Some(texture) => {
                        let size = egui::vec2(134.0, 180.0);
                        ui.add(
                            egui::Image::new(egui::load::SizedTexture::new(texture.id(), size))
                                .maintain_aspect_ratio(true),
                        );
                    }
                    None => {
                        ui.add_sized(
                            [134.0, 180.0],
                            egui::Label::new(RichText::new("…").size(22.0).weak()),
                        );
                    }
                }
                ui.add(egui::Label::new(RichText::new(title).size(12.0)).truncate());
                ui.label(
                    RichText::new(format!(
                        "{} · {}",
                        platform,
                        if year > 0 { year.to_string() } else { "—".into() }
                    ))
                    .size(10.0)
                    .color(theme::current().muted),
                );
            })
            .response;
        if clicked.interact(egui::Sense::click()).clicked() {
            self.classic_detail = Some(id);
            self.classic_extra_for = None;
        }
    }

    fn classics_view(&mut self, ui: &mut egui::Ui) {
        self.ensure_classic_filter();
        let count = self.classics_filtered.len();
        page_title(
            ui,
            self.tr("الكلاسيكيات", "Classics"),
            self.tr(
                "أرشيف LaunchBox: غلاف ومعلومات وروابط تحميل لكل لعبة",
                "LaunchBox archive: cover, metadata and download links per game",
            ),
        );

        let all_label = self.tr("كل المنصات", "All platforms");
        let popularity_label = self.tr("الأشهر", "Popularity");
        let rating_label = self.tr("التقييم", "Rating");
        let year_label = self.tr("السنة", "Year");
        let title_sort_label = self.tr("الاسم", "Title");
        let developer_hint = self.tr("المطور…", "Developer…");
        let publisher_hint = self.tr("الناشر…", "Publisher…");
        let sort_label = match self.classics_sort {
            ClassicSort::Popularity => popularity_label,
            ClassicSort::Rating => rating_label,
            ClassicSort::Year => year_label,
            ClassicSort::Title => title_sort_label,
        };
        let mut platforms: Vec<(String, String, usize)> = self
            .classics
            .as_ref()
            .map(|catalog| {
                catalog
                    .platform_counts
                    .iter()
                    .map(|(id, count)| {
                        (id.clone(), catalog.platform_label(id), *count)
                    })
                    .collect()
            })
            .unwrap_or_default();

        ui.horizontal_wrapped(|ui| {
            let hint = self.tr("ابحث في 189 ألف لعبة…", "Search 189k games…");
            if ui
                .add(
                    egui::TextEdit::singleline(&mut self.classics_query)
                        .hint_text(hint)
                        .desired_width(280.0),
                )
                .changed()
            {
                self.classics_filtered.clear();
            }
            let platform_selected = if self.classics_platforms.is_empty() {
                all_label.to_string()
            } else {
                let catalog = self.classics.as_ref();
                self.classics_platforms
                    .iter()
                    .map(|id| {
                        catalog
                            .map(|catalog| catalog.platform_label(id))
                            .unwrap_or_else(|| id.clone())
                    })
                    .collect::<Vec<_>>()
                    .join(" · ")
            };
            egui::ComboBox::from_id_salt("classic-platform")
                .width(220.0)
                .selected_text(platform_selected)
                .show_ui(ui, |ui| {
                    egui::ScrollArea::vertical().max_height(320.0).show(ui, |ui| {
                        if ui
                            .selectable_label(self.classics_platforms.is_empty(), all_label)
                            .clicked()
                        {
                            self.classics_platforms.clear();
                        }
                        for (id, label, count) in &platforms {
                            let selected = self.classics_platforms.iter().any(|entry| entry == id);
                            if ui
                                .selectable_label(selected, format!("{label} ({count})"))
                                .clicked()
                            {
                                if selected {
                                    self.classics_platforms.retain(|entry| entry != id);
                                } else {
                                    self.classics_platforms.push(id.clone());
                                }
                            }
                        }
                    });
                });
            ui.add(
                egui::TextEdit::singleline(&mut self.classics_developer)
                    .hint_text(developer_hint)
                    .desired_width(130.0),
            );
            ui.add(
                egui::TextEdit::singleline(&mut self.classics_publisher)
                    .hint_text(publisher_hint)
                    .desired_width(130.0),
            );
            egui::ComboBox::from_id_salt("classic-sort")
                .selected_text(sort_label)
                .show_ui(ui, |ui| {
                    ui.selectable_value(
                        &mut self.classics_sort,
                        ClassicSort::Popularity,
                        popularity_label,
                    );
                    ui.selectable_value(
                        &mut self.classics_sort,
                        ClassicSort::Rating,
                        rating_label,
                    );
                    ui.selectable_value(
                        &mut self.classics_sort,
                        ClassicSort::Year,
                        year_label,
                    );
                    ui.selectable_value(
                        &mut self.classics_sort,
                        ClassicSort::Title,
                        title_sort_label,
                    );
                });
            ui.label(format!("{count} {}", self.tr("لعبة", "games")));
            let ready = self.covers.ready_count();
            let pending = self.covers.pending_count();
            if ready > 0 || pending > 0 || self.covers.failed_count() > 0 {
                ui.label(
                    RichText::new(format!(
                        "{} {ready} · {} {pending} · {} {}",
                        self.tr("أغلفة محمّلة", "covers"),
                        self.tr("قيد التحميل", "loading"),
                        self.tr("فشل", "failed"),
                        self.covers.failed_count()
                    ))
                    .size(10.0)
                    .color(theme::current().subtle),
                );
            }
        });

        if self.classics_loading {
            ui.add_space(16.0);
            ui.horizontal(|ui| {
                if self.state.settings.animations {
                    ui.spinner();
                }
                ui.label(self.tr(
                    "جارٍ تحميل كتالوج الكلاسيكيات (189,750 لعبة)…",
                    "Loading the classics catalog (189,750 games)…",
                ));
            });
        }
        if !self.classics_error.is_empty() {
            ui.add_space(12.0);
            ui.label(
                RichText::new(&self.classics_error)
                    .color(theme::current().danger),
            );
            ui.label(
                RichText::new(self.tr(
                    "لإصلاح ذلك: شغّل `node tools/build-rust-classics.mjs` ثم ضع classics.json في مجلد data بجانب الملف التنفيذي.",
                    "To fix: run `node tools/build-rust-classics.mjs`, then place classics.json in a data folder next to the executable.",
                ))
                .size(11.0)
                .color(theme::current().muted),
            );
        }

        if self.classics_filtered.is_empty() || self.classics.is_none() {
            platforms.clear();
            return;
        }

        let columns = ((ui.available_width() / 210.0).floor() as usize).clamp(2, 8);
        const PAGE_SIZE: usize = 60;
        let pages = self.classics_filtered.len().div_ceil(PAGE_SIZE);
        if self.classics_page >= pages {
            self.classics_page = pages.saturating_sub(1);
        }
        let start = self.classics_page * PAGE_SIZE;
        let end = (start + PAGE_SIZE).min(self.classics_filtered.len());
        let page_indices: Vec<u32> = self.classics_filtered[start..end].to_vec();

        ui.add_space(10.0);
        egui::Grid::new("classics-grid")
            .num_columns(columns)
            .spacing([10.0, 12.0])
            .show(ui, |ui| {
                for (position, index) in page_indices.iter().enumerate() {
                    self.classic_card(ui, *index);
                    if (position + 1) % columns == 0 {
                        ui.end_row();
                    }
                }
            });

        ui.add_space(14.0);
        let prev = self.tr("‹ السابق", "‹ Previous");
        let next = self.tr("التالي ›", "Next ›");
        ui.horizontal(|ui| {
            if ui
                .add_enabled(self.classics_page > 0, egui::Button::new(prev))
                .clicked()
            {
                self.classics_page = self.classics_page.saturating_sub(1);
            }
            ui.label(format!(
                "{} {} / {}",
                self.tr("صفحة", "Page"),
                self.classics_page + 1,
                pages
            ));
            if ui
                .add_enabled(self.classics_page + 1 < pages, egui::Button::new(next))
                .clicked()
            {
                self.classics_page += 1;
            }
        });
        platforms.clear();
    }

    fn classic_detail_window(&mut self, ctx: &egui::Context) {
        let Some(id) = self.classic_detail.clone() else {
            return;
        };
        let Some(game) = self
            .classics
            .as_ref()
            .and_then(|catalog| catalog.by_id(&id))
            .cloned()
        else {
            self.classic_detail = None;
            return;
        };
        let platform = self
            .classics
            .as_ref()
            .map(|catalog| catalog.platform_label(&game.platform))
            .unwrap_or_else(|| game.platform.clone());
        if self.classic_extra_for.as_deref() != Some(game.id.as_str()) {
            self.classic_extra = self.matching_source_items(&game);
            self.classic_extra_for = Some(game.id.clone());
        }
        let mut links: Vec<(String, String, String, String)> = Vec::new();
        let mut seen_links = std::collections::HashSet::new();
        for download in &game.downloads {
            if let Some(uri) = download.uris.first() {
                if seen_links.insert(uri.clone()) {
                    links.push((
                        if download.title.is_empty() {
                            uri.clone()
                        } else {
                            download.title.clone()
                        },
                        download.size.clone(),
                        download.source.clone(),
                        uri.clone(),
                    ));
                }
            }
        }
        for item in &self.classic_extra {
            if let Some(uri) = item.uris.first() {
                if seen_links.insert(uri.clone()) {
                    links.push((
                        item.title.clone(),
                        item.size.clone(),
                        item.source.clone(),
                        uri.clone(),
                    ));
                }
            }
        }
        let mut open = true;
        egui::Window::new(game.title.clone())
            .open(&mut open)
            .collapsible(false)
            .resizable(true)
            .default_width(820.0)
            .show(ctx, |ui| {
                ui.horizontal_top(|ui| {
                    let texture = self.covers.texture(ui.ctx(), &game.image_url());
                    match &texture {
                        Some(texture) => {
                            let size = egui::vec2(220.0, 300.0);
                            ui.add(
                                egui::Image::new(egui::load::SizedTexture::new(
                                    texture.id(),
                                    size,
                                ))
                                .maintain_aspect_ratio(true),
                            );
                        }
                        None => {
                            ui.add_sized(
                                [220.0, 300.0],
                                egui::Label::new(RichText::new("…").size(24.0).weak()),
                            );
                        }
                    }
                    ui.vertical(|ui| {
                        ui.label(RichText::new(&game.title).size(20.0).strong());
                        ui.label(
                            RichText::new(format!(
                                "{} · {} · {}",
                                platform,
                                if game.year > 0 { game.year.to_string() } else { "—".into() },
                                if !game.release_date.is_empty() {
                                    game.release_date.clone()
                                } else {
                                    "—".into()
                                }
                            ))
                            .size(11.0)
                            .color(theme::current().muted),
                        );
                        ui.add_space(4.0);
                        ui.horizontal(|ui| {
                            ui.label(
                                RichText::new(format!(
                                    "★ {:.1} ({} {})",
                                    game.rating,
                                    game.votes,
                                    self.tr("صوت", "votes")
                                ))
                                .size(11.0)
                                .color(theme::current().warning),
                            );
                        });
                        egui::Grid::new(("classic-meta", &game.id))
                            .num_columns(2)
                            .spacing([10.0, 2.0])
                            .show(ui, |ui| {
                                if !game.developer.is_empty() {
                                    ui.label(self.tr("المطوّر", "Developer"));
                                    ui.label(&game.developer);
                                    ui.end_row();
                                }
                                if !game.publisher.is_empty() {
                                    ui.label(self.tr("الناشر", "Publisher"));
                                    ui.label(&game.publisher);
                                    ui.end_row();
                                }
                                if !game.alternates.is_empty() {
                                    ui.label(self.tr("أسماء أخرى", "Also known as"));
                                    ui.label(game.alternates.join(" · "));
                                    ui.end_row();
                                }
                            });
                        if !game.overview.is_empty() {
                            ui.add_space(8.0);
                            egui::ScrollArea::vertical()
                                .id_salt(("overview", &game.id))
                                .max_height(150.0)
                                .auto_shrink([false, false])
                                .show(ui, |ui| {
                                    ui.label(RichText::new(&game.overview).size(12.0));
                                });
                        }
                    });
                });

                let media_entry = self
                    .media
                    .as_ref()
                    .and_then(|catalog| catalog.get(&game.id))
                    .cloned();
                if let Some(entry) = &media_entry {
                    if let Some(banner) = entry.banner_url() {
                        if let Some(texture) = self.covers.texture(ui.ctx(), &banner) {
                            let width = ui.available_width().min(820.0);
                            let size = egui::vec2(width, 170.0);
                            ui.add(egui::Image::new(egui::load::SizedTexture::new(
                                texture.id(),
                                size,
                            )));
                            ui.add_space(6.0);
                        }
                    }
                }
                let mut gallery: Vec<String> = media_entry
                    .as_ref()
                    .map(|entry| entry.screenshot_urls(4))
                    .unwrap_or_default();
                if gallery.is_empty() {
                    gallery = game
                        .screenshots
                        .iter()
                        .take(2)
                        .map(|id| crate::classics::image_url(id))
                        .collect();
                }
                if !gallery.is_empty() {
                    ui.add_space(8.0);
                    ui.horizontal(|ui| {
                        for url in &gallery {
                            if let Some(texture) = self.covers.texture(ui.ctx(), url) {
                                let size = egui::vec2(230.0, 130.0);
                                ui.add(
                                    egui::Image::new(egui::load::SizedTexture::new(
                                        texture.id(),
                                        size,
                                    ))
                                    .maintain_aspect_ratio(true),
                                );
                            }
                        }
                    });
                }

                ui.add_space(10.0);
                ui.separator();
                ui.label(
                    RichText::new(format!(
                        "{} ({})",
                        self.tr("روابط التحميل", "Download links"),
                        links.len()
                    ))
                    .strong(),
                );
                if links.is_empty() {
                    ui.label(
                        RichText::new(self.tr(
                            "لا روابط مضمّنة لهذه اللعبة. أضف مصدر تحميل من الإعدادات.",
                            "No embedded links for this game. Add a download source in Settings.",
                        ))
                        .size(11.0)
                        .color(theme::current().muted),
                    );
                }
                let mut start: Option<String> = None;
                let mut copy: Option<String> = None;
                for (title, size, source, uri) in &links {
                    ui.horizontal(|ui| {
                        ui.label(RichText::new(title).size(12.0));
                        ui.label(
                            RichText::new(size)
                                .size(10.0)
                                .color(theme::current().muted),
                        );
                        ui.label(RichText::new(source).size(10.0).color(accent()));
                        ui.with_layout(Layout::right_to_left(Align::Center), |ui| {
                            if ui.button(self.tr("نسخ", "Copy")).clicked() {
                                copy = Some(uri.clone());
                            }
                            let label = if uri.starts_with("magnet:?") {
                                self.tr("تورنت", "Torrent")
                            } else {
                                self.tr("تحميل", "Download")
                            };
                            if ui.button(label).clicked() {
                                start = Some(uri.clone());
                            }
                        });
                    });
                }
                if let Some(uri) = copy {
                    ui.ctx().copy_text(uri);
                    self.notify(self.tr("نُسخ الرابط.", "Link copied."));
                }
                if let Some(uri) = start {
                    self.start_classic_download(&uri);
                }

                ui.add_space(12.0);
                ui.separator();
                ui.label(
                    RichText::new(self.tr("الحفظ والأكواد", "Saves & cheats")).strong(),
                );
                ui.horizontal(|ui| {
                    if ui.button(self.tr("بحث عن حفظ", "Find saves")).clicked() {
                        self.search_saves(ui.ctx(), &game, SaveKind::Save);
                    }
                    if ui.button(self.tr("بحث عن أكواد", "Find cheats")).clicked() {
                        self.search_saves(ui.ctx(), &game, SaveKind::Cheat);
                    }
                    if self.save_busy.is_some() {
                        ui.spinner();
                        ui.label(
                            RichText::new(self.tr("جارٍ البحث…", "Searching…"))
                                .size(11.0)
                                .color(theme::current().muted),
                        );
                    }
                });
                let save_key = Self::save_key(&game.id, SaveKind::Save);
                let cheat_key = Self::save_key(&game.id, SaveKind::Cheat);
                let mut download: Option<SaveHit> = None;
                let mut copy: Option<String> = None;
                for (key, kind) in [
                    (&save_key, SaveKind::Save),
                    (&cheat_key, SaveKind::Cheat),
                ] {
                    let hits = self
                        .save_hits
                        .get(key)
                        .cloned()
                        .unwrap_or_default();
                    if hits.is_empty() {
                        continue;
                    }
                    ui.add_space(6.0);
                    let heading = match kind {
                        SaveKind::Save => self.tr("ملفات حفظ", "Save files"),
                        SaveKind::Cheat => self.tr("أكواد الغش", "Cheat codes"),
                    };
                    ui.label(
                        RichText::new(heading)
                            .size(12.0)
                            .color(theme::current().accent),
                    );
                    egui::ScrollArea::vertical()
                        .id_salt(key.clone())
                        .max_height(170.0)
                        .show(ui, |ui| {
                            for hit in &hits {
                                match kind {
                                    SaveKind::Save => {
                                        ui.horizontal(|ui| {
                                            ui.label(RichText::new(&hit.title).size(11.0));
                                            ui.label(
                                                RichText::new(&hit.description)
                                                    .size(10.0)
                                                    .color(theme::current().muted),
                                            );
                                            if hit.size > 0 {
                                                ui.label(
                                                    RichText::new(human_size(hit.size))
                                                        .size(10.0)
                                                        .color(theme::current().subtle),
                                                );
                                            }
                                            ui.with_layout(
                                                Layout::right_to_left(Align::Center),
                                                |ui| {
                                                    if ui
                                                        .button(self.tr("تنزيل", "Download"))
                                                        .clicked()
                                                    {
                                                        download = Some(hit.clone());
                                                    }
                                                },
                                            );
                                        });
                                    }
                                    SaveKind::Cheat => {
                                        ui.horizontal_top(|ui| {
                                            ui.vertical(|ui| {
                                                ui.label(
                                                    RichText::new(&hit.description)
                                                        .size(11.0)
                                                        .strong(),
                                                );
                                                ui.label(
                                                    RichText::new(&hit.code)
                                                        .size(10.0)
                                                        .monospace()
                                                        .color(theme::current().muted),
                                                );
                                            });
                                            ui.with_layout(
                                                Layout::right_to_left(Align::Min),
                                                |ui| {
                                                    if ui.button(self.tr("نسخ", "Copy")).clicked()
                                                    {
                                                        copy = Some(hit.code.clone());
                                                    }
                                                },
                                            );
                                        });
                                    }
                                }
                            }
                        });
                }
                if let Some(hit) = download {
                    self.start_save_download(&hit);
                }
                if let Some(code) = copy {
                    ui.ctx().copy_text(code);
                    self.notify(self.tr("نُسخ الكود.", "Code copied."));
                }

                ui.add_space(12.0);
                ui.separator();
                ui.label(
                    RichText::new(self.tr(
                        "إنجازات RetroAchievements",
                        "RetroAchievements achievements",
                    ))
                    .strong(),
                );
                let linked = !self.state.settings.ra_user.trim().is_empty()
                    && !self.state.settings.ra_key.trim().is_empty();
                if !linked {
                    ui.label(
                        RichText::new(self.tr(
                            "أضف اسم المستخدم ومفتاح API في الإعدادات لعرض الإنجازات.",
                            "Add your user name and API key in Settings to load achievements.",
                        ))
                        .size(11.0)
                        .color(theme::current().muted),
                    );
                } else {
                    ui.horizontal(|ui| {
                        if ui
                            .button(self.tr("جلب الإنجازات", "Load achievements"))
                            .clicked()
                        {
                            self.load_ra(ui.ctx(), &game);
                        }
                        if self.ra_busy.as_deref() == Some(game.id.as_str()) {
                            ui.spinner();
                            ui.label(
                                RichText::new(self.tr("جارٍ الجلب…", "Loading…"))
                                    .size(11.0)
                                    .color(theme::current().muted),
                            );
                        }
                    });
                    if let Some(detail) = self.ra_cache.get(&game.id).cloned() {
                        ui.label(
                            RichText::new(format!(
                                "{} / {} · {}",
                                detail.earned_count(),
                                detail.achievements.len(),
                                if detail.playtime.is_empty() {
                                    self.tr("بلا وقت لعب مسجّل", "No playtime recorded")
                                } else {
                                    self.tr("وقت اللعب مسجّل", "Playtime recorded")
                                }
                            ))
                            .size(11.0)
                            .color(theme::current().accent),
                        );
                        egui::ScrollArea::vertical()
                            .id_salt(("ra", &game.id))
                            .max_height(200.0)
                            .show(ui, |ui| {
                                for achievement in &detail.achievements {
                                    ui.horizontal_top(|ui| {
                                        ui.label(
                                            RichText::new(if achievement.earned { "✓" } else { "✗" })
                                                .size(13.0)
                                                .color(if achievement.earned {
                                                    theme::current().success
                                                } else {
                                                    theme::current().subtle
                                                }),
                                        );
                                        ui.vertical(|ui| {
                                            ui.horizontal(|ui| {
                                                ui.label(
                                                    RichText::new(&achievement.title)
                                                        .size(11.0)
                                                        .strong(),
                                                );
                                                ui.label(
                                                    RichText::new(format!(
                                                        "{} pts",
                                                        achievement.points
                                                    ))
                                                    .size(10.0)
                                                    .color(theme::current().warning),
                                                );
                                                if achievement.hardcore {
                                                    ui.label(
                                                        RichText::new("hardcore")
                                                            .size(9.0)
                                                            .color(theme::current().accent),
                                                    );
                                                }
                                            });
                                            if !achievement.description.is_empty() {
                                                ui.label(
                                                    RichText::new(&achievement.description)
                                                        .size(10.0)
                                                        .color(theme::current().muted),
                                                );
                                            }
                                        });
                                    });
                                }
                            });
                    }
                }
            });
        if !open {
            self.classic_detail = None;
        }
    }

    fn filtered_indices(&self) -> Vec<usize> {
        let query = self.query.trim().to_lowercase();
        let min = parse_size_mb(&self.size_min);
        let max = parse_size_mb(&self.size_max);
        let settings = &self.state.settings;
        let mut indices: Vec<usize> = self
            .state
            .items
            .iter()
            .enumerate()
            .filter(|(_, item)| {
                if let Some(system) = &self.system_filter {
                    if &item.system != system {
                        return false;
                    }
                }
                if !self.region_filter.is_empty()
                    && !item.region.eq_ignore_ascii_case(&self.region_filter)
                {
                    return false;
                }
                if let Some(kind) = self.kind_filter {
                    if item.kind != kind {
                        return false;
                    }
                }
                if self.favorites_only && !item.favorite {
                    return false;
                }
                if !settings.include_archives && item.is_archive {
                    return false;
                }
                if !settings.include_bios && item.kind == ItemKind::Bios {
                    return false;
                }
                if let Some(min_mb) = min {
                    if (item.size / (1024 * 1024)) < min_mb {
                        return false;
                    }
                }
                if let Some(max_mb) = max {
                    if (item.size / (1024 * 1024)) > max_mb {
                        return false;
                    }
                }
                if query.is_empty() {
                    return true;
                }
                item.title.to_lowercase().contains(&query)
                    || item.base_title.contains(&query)
                    || item.path.to_lowercase().contains(&query)
            })
            .map(|(index, _)| index)
            .collect();
        match self.sort {
            SortBy::Title => indices.sort_by(|a, b| {
                self.state.items[*a]
                    .title
                    .to_lowercase()
                    .cmp(&self.state.items[*b].title.to_lowercase())
            }),
            SortBy::Size => indices.sort_by(|a, b| self.state.items[*b].size.cmp(&self.state.items[*a].size)),
            SortBy::Added => indices.sort_by(|a, b| {
                self.state.items[*b]
                    .added_at
                    .cmp(&self.state.items[*a].added_at)
            }),
            SortBy::Oldest => indices.sort_by(|a, b| {
                self.state.items[*a]
                    .added_at
                    .cmp(&self.state.items[*b].added_at)
            }),
            SortBy::System => indices.sort_by(|a, b| {
                let left = systems::by_id(&self.state.items[*a].system);
                let right = systems::by_id(&self.state.items[*b].system);
                left.label_en.cmp(right.label_en)
            }),
            SortBy::Region => indices.sort_by(|a, b| self.state.items[*a].region.cmp(&self.state.items[*b].region)),
        }
        indices
    }

    fn open_path(&mut self, path: &Path) {
        if !path.exists() {
            self.notify(self.tr("الملف غير موجود.", "The file no longer exists."));
            return;
        }
        if let Err(error) = std::process::Command::new("explorer.exe").arg(path).spawn() {
            self.notify(format!("{error}"));
        }
    }

    fn add_root_dialog(&mut self) {
        let Some(folder) = rfd::FileDialog::new()
            .set_title(self.tr("اختر مجلد الرومات", "Choose a ROM folder"))
            .pick_folder()
        else {
            return;
        };
        let path = folder.to_string_lossy().to_string();
        let Some(root) = self.state.add_root(&path) else {
            self.notify(self.tr("هذا المجلد مضاف مسبقًا.", "That folder is already added."));
            return;
        };
        self.dl_dir = root.path.clone();
        self.persist();
        self.start_scan(vec![root]);
    }

    fn rescan_all(&mut self) {
        let roots = self.state.roots.clone();
        self.start_scan(roots);
    }

    fn remove_root(&mut self, id: &str) {
        self.state.remove_root(id);
        self.persist();
    }

    fn toggle_favorite(&mut self, id: &str) {
        if let Some(item) = self.state.items.iter_mut().find(|item| item.id == id) {
            item.favorite = !item.favorite;
        }
        self.persist();
    }

    fn sidebar(&mut self, root: &mut egui::Ui) {
        let subtitle = self.tr("رفّ ألعابك، مرتّب.", "Your shelf, sorted.");
        let dashboard = self.tr4("الرئيسية", "Dashboard", "Tableau de bord", "Inicio");
        let classics_label = self.tr4("الكلاسيكيات", "Classics", "Classiques", "Clásicos");
        let library = self.tr4("المكتبة", "Library", "Bibliothèque", "Biblioteca");
        let downloads = self.tr4("التحميلات", "Downloads", "Téléchargements", "Descargas");
        let settings = self.tr4("الإعدادات", "Settings", "Paramètres", "Ajustes");
        let local = self.tr("محلي بالكامل • بلا حسابات", "Fully local · no accounts");
        let compact = root.available_width() < 900.0;
        let sidebar_width = if compact { 76.0 } else { 228.0 };
        let icon_only = "";
        egui::Panel::left("sidebar")
            .exact_size(sidebar_width)
            .resizable(false)
            .frame(
                egui::Frame::new()
                    .fill(theme::current().sidebar)
                    .inner_margin(egui::Margin::symmetric(14, 16)),
            )
            .show(root, |ui| {
                ui.add_space(4.0);
                if !compact {
                    ui.label(RichText::new("ROM SHELF").size(20.0).strong().color(accent()));
                    ui.label(RichText::new(subtitle).size(12.0).color(theme::current().muted));
                } else {
                    ui.label(RichText::new("RS").size(18.0).strong().color(accent()));
                }
                ui.add_space(18.0);
                let (d, c, l, w, s) = if compact {
                    (icon_only, icon_only, icon_only, icon_only, icon_only)
                } else {
                    (dashboard, classics_label, library, downloads, settings)
                };
                let mut navigated = false;
                navigated |= nav_button(ui, &mut self.view, View::Dashboard, "⌂", d);
                navigated |= nav_button(ui, &mut self.view, View::Classics, "▤", c);
                navigated |= nav_button(ui, &mut self.view, View::Library, "▦", l);
                navigated |= nav_button(ui, &mut self.view, View::Downloads, "⬇", w);
                navigated |= nav_button(ui, &mut self.view, View::Settings, "⚙", s);
                if navigated {
                    // Leaving the systems home (or clicking Dashboard while a
                    // system is open) always returns to the systems grid.
                    self.system_open = None;
                }
                ui.with_layout(Layout::bottom_up(Align::Min), |ui| {
                    ui.add_space(6.0);
                    ui.label(
                        RichText::new(format!("Rust edition · v{APP_VERSION}"))
                            .size(11.0)
                            .color(theme::current().subtle),
                    );
                    ui.label(RichText::new(local).size(11.0).color(theme::current().subtle));
                });
            });
    }

    fn dashboard(&mut self, ui: &mut egui::Ui) {
        let stats = self.state.stats();
        page_title(
            ui,
            self.tr("الرئيسية", "Dashboard"),
            self.tr("نظرة سريعة على مكتبتك", "A quick look at your library"),
        );

        let files_label = self.tr("الملفات", "Files");
        let systems_label = self.tr("الأجهزة", "Systems");
        let favorites_label = self.tr("المفضلة", "Favourites");
        let size_label = self.tr("الحجم", "Size");
        ui.horizontal_wrapped(|ui| {
            stat_card(ui, files_label, &stats.items.to_string());
            stat_card(ui, systems_label, &stats.systems.to_string());
            stat_card(ui, favorites_label, &stats.favorites.to_string());
            stat_card(ui, size_label, &human_size(stats.total_bytes));
        });

        ui.add_space(16.0);
        ui.horizontal(|ui| {
            if ui.button(self.tr("إضافة مجلد", "Add folder")).clicked() {
                self.add_root_dialog();
            }
            if ui
                .add_enabled(!self.scanning, egui::Button::new(self.tr("إعادة مسح الكل", "Rescan all")))
                .clicked()
            {
                self.rescan_all();
            }
            if self.scanning {
                ui.spinner();
                ui.label(format!(
                    "{} {}/{}",
                    self.tr("جارٍ المسح…", "Scanning…"),
                    self.scan_done.load(Ordering::SeqCst),
                    self.scan_total
                ));
            }
        });

        ui.add_space(18.0);
        self.systems_home_section(ui);
        ui.add_space(18.0);
        ui.heading(self.tr("الأجهزة في المكتبة", "Systems in the library"));
        if stats.per_system.is_empty() {
            ui.label(
                RichText::new(self.tr(
                    "لا توجد ملفات بعد. أضف مجلد رومات وابدأ المسح.",
                    "No files yet. Add a ROM folder and scan it.",
                ))
                .color(theme::current().muted),
            );
        } else {
            let mut systems_sorted: Vec<(&String, &usize)> = stats.per_system.iter().collect();
            systems_sorted.sort_by(|a, b| b.1.cmp(a.1));
            let rtl = self.rtl();
            for (system_id, count) in systems_sorted.iter().take(12) {
                let info = systems::by_id(system_id);
                let ratio = **count as f32 / stats.items.max(1) as f32;
                ui.horizontal(|ui| {
                    ui.label(RichText::new(if rtl { info.label_ar } else { info.label_en }).strong());
                    ui.add(
                        egui::ProgressBar::new(ratio)
                            .desired_width(240.0)
                            .fill(Color32::from_rgb(info.color.0, info.color.1, info.color.2)),
                    );
                    ui.label(format!("{count}"));
                });
            }
        }

        ui.add_space(18.0);
        ui.heading(self.tr("أحدث الإضافات", "Recently added"));
        let mut recent: Vec<&GameItem> = self.state.items.iter().collect();
        recent.sort_by(|a, b| b.added_at.cmp(&a.added_at));
        if recent.is_empty() {
            ui.label(RichText::new("—").color(theme::current().subtle));
        } else {
            let rtl = self.rtl();
            for item in recent.into_iter().take(6) {
                let info = systems::by_id(&item.system);
                ui.horizontal(|ui| {
                    ui.label(
                        RichText::new(if rtl { info.label_ar } else { info.label_en })
                            .size(11.0)
                            .color(Color32::from_rgb(info.color.0, info.color.1, info.color.2)),
                    );
                    ui.label(&item.title);
                    ui.label(
                        RichText::new(human_size(item.size))
                            .size(11.0)
                            .color(theme::current().subtle),
                    );
                });
            }
        }
    }

    fn library(&mut self, ui: &mut egui::Ui) {
        page_title(
            ui,
            self.tr("المكتبة", "Library"),
            self.tr("كل ملفات الرومات في مجلداتك", "Every ROM file in your folders"),
        );

        let all_label = self.tr("كل الأجهزة", "All systems");
        let any_label = self.tr("الكل", "All");
        let title_label = self.tr("الاسم", "Title");
        let size_label = self.tr("الحجم", "Size");
        let added_label = self.tr("الأحدث", "Newest");
        let oldest_label = self.tr("الأقدم", "Oldest");
        let system_label = self.tr("الجهاز", "System");
        let region_label = self.tr("المنطقة", "Region");
        let search_label = self.tr("بحث", "Search");
        let hint = self.tr("اسم اللعبة أو المسار…", "Game title or path…");
        let favorites_label = self.tr("المفضلة فقط", "Favorites only");
        let size_from_label = self.tr("الحجم من", "Size from");
        let size_to_label = self.tr("إلى (MB)", "to (MB)");
        let grid_label = self.tr("شبكة", "Grid");
        let list_label = self.tr("قائمة", "List");
        let clear_label = self.tr("مسح الفلاتر", "Clear filters");
        let more_label = self.tr("عرض المزيد", "Show more");
        let rtl = self.rtl();
        let mut system_counts: Vec<(String, usize)> = self
            .state
            .stats()
            .per_system
            .into_iter()
            .collect();
        system_counts.sort_by(|a, b| b.1.cmp(&a.1));

        ui.horizontal_wrapped(|ui| {
            ui.label(search_label);
            ui.add(
                egui::TextEdit::singleline(&mut self.query)
                    .hint_text(hint)
                    .desired_width(220.0),
            );
            egui::ComboBox::from_id_salt("system-filter")
                .selected_text(match &self.system_filter {
                    Some(id) => {
                        let info = systems::by_id(id);
                        if rtl { info.label_ar } else { info.label_en }.to_string()
                    }
                    None => all_label.to_string(),
                })
                .show_ui(ui, |ui| {
                    ui.selectable_value(&mut self.system_filter, None, all_label);
                    for (id, count) in &system_counts {
                        let info = systems::by_id(id);
                        let label = format!(
                            "{} ({count})",
                            if rtl { info.label_ar } else { info.label_en }
                        );
                        ui.selectable_value(&mut self.system_filter, Some(id.clone()), label);
                    }
                });
            let mut region = self.region_filter.clone();
            egui::ComboBox::from_id_salt("region-filter")
                .selected_text(if region.is_empty() { any_label.to_string() } else { region.clone() })
                .show_ui(ui, |ui| {
                    ui.selectable_value(&mut region, String::new(), any_label);
                    for value in ["USA", "Europe", "Japan", "World", "Asia"] {
                        ui.selectable_value(&mut region, value.to_string(), value);
                    }
                });
            if region != self.region_filter {
                self.region_filter = region;
            }
            let mut kind = self.kind_filter;
            egui::ComboBox::from_id_salt("kind-filter")
                .selected_text(match kind {
                    Some(value) => kind_label(value, rtl).to_string(),
                    None => any_label.to_string(),
                })
                .show_ui(ui, |ui| {
                    ui.selectable_value(&mut kind, None, any_label);
                    for value in [ItemKind::Game, ItemKind::Update, ItemKind::Dlc, ItemKind::Hack, ItemKind::Bios, ItemKind::Archive] {
                        ui.selectable_value(&mut kind, Some(value), kind_label(value, rtl));
                    }
                });
            self.kind_filter = kind;
            ui.checkbox(&mut self.favorites_only, favorites_label);
        });

        ui.horizontal_wrapped(|ui| {
            ui.label(size_from_label);
            ui.add(egui::TextEdit::singleline(&mut self.size_min).desired_width(70.0));
            ui.label(size_to_label);
            ui.add(egui::TextEdit::singleline(&mut self.size_max).desired_width(70.0));
            egui::ComboBox::from_id_salt("sort")
                .selected_text(match self.sort {
                    SortBy::Title => title_label,
                    SortBy::Size => size_label,
                    SortBy::Added => added_label,
                    SortBy::Oldest => oldest_label,
                    SortBy::System => system_label,
                    SortBy::Region => region_label,
                })
                .show_ui(ui, |ui| {
                    ui.selectable_value(&mut self.sort, SortBy::Title, title_label);
                    ui.selectable_value(&mut self.sort, SortBy::Size, size_label);
                    ui.selectable_value(&mut self.sort, SortBy::Added, added_label);
                    ui.selectable_value(&mut self.sort, SortBy::Oldest, oldest_label);
                    ui.selectable_value(&mut self.sort, SortBy::System, system_label);
                    ui.selectable_value(&mut self.sort, SortBy::Region, region_label);
                });
            ui.radio_value(&mut self.state.settings.layout, "grid".to_string(), grid_label);
            if ui.radio_value(&mut self.state.settings.layout, "list".to_string(), list_label).changed() {
                self.persist();
            }
            if ui.button(clear_label).clicked() {
                self.query.clear();
                self.system_filter = None;
                self.region_filter.clear();
                self.kind_filter = None;
                self.favorites_only = false;
                self.size_min.clear();
                self.size_max.clear();
            }
            ui.label(format!("{} {}", self.state.items.len(), self.tr("ملف", "files")));
        });

        ui.add_space(10.0);
        let indices = self.filtered_indices();
        if indices.is_empty() {
            ui.label(
                RichText::new(self.tr(
                    "لا نتائج. عدّل البحث أو أضف مجلدًا.",
                    "No results. Change the search or add a folder.",
                ))
                .color(theme::current().muted),
            );
            return;
        }
        let shown = indices.len().min(self.visible_count);
        if self.state.settings.layout == "grid" {
            let width = ui.available_width();
            let columns = ((width / 230.0).floor() as usize).clamp(1, 8);
            egui::ScrollArea::vertical().auto_shrink([false, false]).show(ui, |ui| {
                for chunk in indices[..shown].chunks(columns) {
                    ui.horizontal(|ui| {
                        for index in chunk {
                            ui.allocate_ui(egui::vec2((width / columns as f32) - 8.0, 62.0), |ui| {
                                self.item_row(ui, *index);
                            });
                        }
                    });
                }
            });
        } else {
            egui::ScrollArea::vertical()
                .auto_shrink([false, false])
                .show_rows(ui, 56.0, shown, |ui, rows| {
                    for position in rows {
                        if let Some(index) = indices.get(position) {
                            self.item_row(ui, *index);
                        }
                    }
                });
        }
        if shown < indices.len() && ui.button(more_label).clicked() {
            self.visible_count += 60;
        }
    }

    fn item_row(&mut self, ui: &mut egui::Ui, index: usize) {
        let Some(item) = self.state.items.get(index).cloned() else {
            return;
        };
        let info = systems::by_id(&item.system);
        let rtl = self.rtl();
        let full_path = self
            .state
            .roots
            .iter()
            .find(|root| root.id == item.root_id)
            .map(|root| Path::new(&root.path).join(&item.path))
            .unwrap_or_else(|| PathBuf::from(&item.path));
        let mut toggle = false;

        egui::Frame::new()
            .fill(theme::current().card)
            .stroke(Stroke::new(1.0, theme::current().border))
            .corner_radius(10.0)
            .inner_margin(egui::Margin::symmetric(12, 8))
            .show(ui, |ui| {
                ui.horizontal(|ui| {
                    if ui
                        .button(if item.favorite { "★" } else { "☆" })
                        .on_hover_text(self.tr("مفضلة", "Favourite"))
                        .clicked()
                    {
                        toggle = true;
                    }
                    ui.label(
                        RichText::new(if rtl { info.label_ar } else { info.label_en })
                            .size(11.0)
                            .color(Color32::from_rgb(info.color.0, info.color.1, info.color.2)),
                    );
                    ui.label(RichText::new(&item.title).size(14.0));
                    ui.with_layout(Layout::right_to_left(Align::Center), |ui| {
                        if ui.button(self.tr("فتح", "Open")).clicked() {
                            self.open_path(&full_path);
                        }
                        if ui
                            .button("↗")
                            .on_hover_text(self.tr("إظهار في المجلد", "Show in folder"))
                            .clicked()
                        {
                            self.open_path(full_path.parent().unwrap_or(&full_path));
                        }
                        ui.label(
                            RichText::new(human_size(item.size))
                                .size(11.0)
                                .color(theme::current().muted),
                        );
                        if !item.region.is_empty() {
                            ui.label(
                                RichText::new(&item.region)
                                    .size(11.0)
                                    .color(theme::current().muted),
                            );
                        }
                        if item.kind != ItemKind::Game {
                            ui.label(
                                RichText::new(kind_label(item.kind, rtl))
                                    .size(11.0)
                                    .color(theme::current().warning),
                            );
                        }
                    });
                });
            });
        ui.add_space(4.0);
        if toggle {
            self.toggle_favorite(&item.id);
        }
    }

    fn downloads(&mut self, ui: &mut egui::Ui) {
        let total_downloads = self.downloads.views().len() + self.torrents.views().len();
        page_title(
            ui,
            &format!("{} ({})", self.tr("التحميلات", "Downloads"), total_downloads),
            self.tr("تنزيل ملفات إلى مجلد المكتبة", "Download files into your library folder"),
        );

        ui.horizontal(|ui| {
            ui.label(self.tr("الرابط", "URL"));
            ui.add(
                egui::TextEdit::singleline(&mut self.dl_url)
                    .hint_text("https://example.com/game.zip")
                    .desired_width(420.0),
            );
        });
        ui.horizontal(|ui| {
            ui.label(self.tr("المجلد", "Folder"));
            let folder_hint = self.tr("مسار مجلد الحفظ", "Destination folder");
            ui.add(
                egui::TextEdit::singleline(&mut self.dl_dir)
                    .hint_text(folder_hint)
                    .desired_width(420.0),
            );
            if ui.button(self.tr("اختيار", "Browse")).clicked() {
                if let Some(folder) = rfd::FileDialog::new().pick_folder() {
                    self.dl_dir = folder.to_string_lossy().to_string();
                }
            }
            if ui
                .add_enabled(
                    !self.dl_url.trim().is_empty(),
                    egui::Button::new(self.tr("بدء التحميل", "Start download")),
                )
                .clicked()
            {
                let directory = if self.dl_dir.trim().is_empty() {
                    self.state
                        .roots
                        .first()
                        .map(|root| PathBuf::from(&root.path))
                        .unwrap_or_else(|| PathBuf::from("."))
                } else {
                    PathBuf::from(self.dl_dir.trim())
                };
                let url = self.dl_url.trim().to_string();
                if url.starts_with("magnet:?") {
                    match self.torrents.add(&url, &directory) {
                        Some(_) => {
                            self.notify(self.tr("أُضيف التورنت.", "Torrent added."));
                            self.dl_url.clear();
                        }
                        None => self.notify(self.tr("رابط تورنت غير صالح.", "Invalid magnet link.")),
                    }
                } else {
                    match self.downloads.start(&url, &directory, None) {
                        Some(_) => {
                            self.notify(self.tr("بدأ التحميل.", "Download started."));
                            self.dl_url.clear();
                        }
                        None => self.notify(self.tr("رابط غير صالح.", "Invalid URL.")),
                    }
                }
            }
        });

        ui.add_space(14.0);
        let jobs = self.downloads.views();
        if jobs.is_empty() {
            ui.label(
                RichText::new(self.tr("لا تحميلات بعد.", "No downloads yet."))
                    .color(theme::current().muted),
            );
            return;
        }
        if self.state.settings.animations && jobs.iter().any(|job| job.status.is_active()) {
            ui.ctx().request_repaint_after(Duration::from_millis(200));
        }

        let rtl = self.rtl();
        let cancel_label = self.tr("إلغاء", "Cancel");
        let open_label = self.tr("فتح", "Open");
        let mut cancel_id: Option<String> = None;
        let mut remove_id: Option<String> = None;
        let mut open_file: Option<String> = None;
        for job in &jobs {
            egui::Frame::new()
                .fill(theme::current().card)
                .stroke(Stroke::new(1.0, theme::current().border))
                .corner_radius(10.0)
                .inner_margin(egui::Margin::symmetric(12, 8))
                .show(ui, |ui| {
                    ui.horizontal(|ui| {
                        ui.label(RichText::new(&job.filename).strong());
                        ui.label(
                            RichText::new(status_label(job.status, rtl))
                                .size(11.0)
                                .color(status_color(job.status)),
                        );
                        ui.with_layout(Layout::right_to_left(Align::Center), |ui| {
                            if job.status.is_active() {
                                if ui.button(cancel_label).clicked() {
                                    cancel_id = Some(job.id.clone());
                                }
                            } else {
                                if job.status == JobStatus::Done && !job.finished_path.is_empty() {
                                    if ui.button(open_label).clicked() {
                                        open_file = Some(job.finished_path.clone());
                                    }
                                }
                                if ui.button("✕").clicked() {
                                    remove_id = Some(job.id.clone());
                                }
                            }
                        });
                    });
                    let ratio = if job.total > 0 {
                        (job.downloaded as f64 / job.total as f64) as f32
                    } else {
                        0.0
                    };
                    ui.add(
                        egui::ProgressBar::new(ratio.clamp(0.0, 1.0))
                            .desired_width(ui.available_width())
                            .text(format!(
                                "{} / {} · {}/s",
                                human_size(job.downloaded),
                                if job.total > 0 { human_size(job.total) } else { "?".to_string() },
                                human_size(job.speed_bps)
                            )),
                    );
                    if !job.error.is_empty() {
                        ui.label(
                            RichText::new(&job.error)
                                .size(11.0)
                                .color(theme::current().danger),
                        );
                    }
                });
            ui.add_space(6.0);
        }
        if let Some(id) = cancel_id {
            self.downloads.cancel(&id);
        }
        if let Some(id) = remove_id {
            self.downloads.remove(&id);
        }
        if let Some(path) = open_file {
            self.open_path(Path::new(&path));
        }

        // BitTorrent jobs share the same list, with a small type badge.
        let torrent_jobs = self.torrents.views();
        if !torrent_jobs.is_empty() {
            if self.state.settings.animations && torrent_jobs.iter().any(|job| job.status.is_active()) {
                ui.ctx().request_repaint_after(Duration::from_millis(250));
            }
            let cancel_label = self.tr("إلغاء", "Cancel");
            let open_label = self.tr("فتح المجلد", "Open folder");
            let torrent_label = self.tr("تورنت", "Torrent");
            let mut cancel_id: Option<String> = None;
            let mut remove_id: Option<String> = None;
            let mut open_dir: Option<String> = None;
            for job in &torrent_jobs {
                egui::Frame::new()
                    .fill(theme::current().card)
                    .stroke(Stroke::new(1.0, theme::current().border))
                    .corner_radius(10.0)
                    .inner_margin(egui::Margin::symmetric(12, 8))
                    .show(ui, |ui| {
                        ui.horizontal(|ui| {
                            ui.label(RichText::new(torrent_label).small().color(theme::current().accent));
                            ui.label(RichText::new(&job.name).strong());
                            ui.label(
                                RichText::new(torrent_status_label(job.status, rtl))
                                    .size(11.0)
                                    .color(torrent_status_color(job.status)),
                            );
                            ui.with_layout(Layout::right_to_left(Align::Center), |ui| {
                                if job.status.is_active() {
                                    if ui.button(cancel_label).clicked() {
                                        cancel_id = Some(job.id.clone());
                                    }
                                } else {
                                    if ui.button("✕").clicked() {
                                        remove_id = Some(job.id.clone());
                                    }
                                    if ui.button(open_label).clicked() {
                                        open_dir = Some(job.output.clone());
                                    }
                                }
                            });
                        });
                        let ratio = if job.total > 0 {
                            (job.downloaded as f64 / job.total as f64) as f32
                        } else {
                            0.0
                        };
                        ui.add(
                            egui::ProgressBar::new(ratio.clamp(0.0, 1.0))
                                .desired_width(ui.available_width())
                                .text(format!(
                                    "{} / {} · {}/s",
                                    human_size(job.downloaded),
                                    if job.total > 0 {
                                        human_size(job.total)
                                    } else {
                                        "?".to_string()
                                    },
                                    human_size(job.speed_bps)
                                )),
                        );
                        if !job.error.is_empty() {
                            ui.label(
                                RichText::new(&job.error)
                                    .size(11.0)
                                    .color(theme::current().danger),
                            );
                        }
                    });
                ui.add_space(6.0);
            }
            if let Some(id) = cancel_id {
                self.torrents.cancel(&id);
            }
            if let Some(id) = remove_id {
                self.torrents.remove(&id);
            }
            if let Some(directory) = open_dir {
                self.open_path(Path::new(&directory));
            }
        }
    }

    fn settings(&mut self, ui: &mut egui::Ui) {
        page_title(
            ui,
            self.tr("الإعدادات", "Settings"),
            self.tr("المجلدات والمظهر والبيانات", "Folders, appearance and data"),
        );

        ui.heading(self.tr("المجلدات", "Folders"));
        if self.state.roots.is_empty() {
            ui.label(RichText::new(self.tr("لا مجلدات بعد.", "No folders yet.")).color(theme::current().muted));
        }
        let mut remove: Option<String> = None;
        for root in &self.state.roots {
            ui.horizontal(|ui| {
                ui.label(RichText::new(&root.name).strong());
                ui.label(RichText::new(&root.path).size(11.0).color(theme::current().muted));
                ui.with_layout(Layout::right_to_left(Align::Center), |ui| {
                    if ui.button(self.tr("إزالة", "Remove")).clicked() {
                        remove = Some(root.id.clone());
                    }
                });
            });
        }
        if let Some(id) = remove {
            self.remove_root(&id);
        }
        ui.horizontal(|ui| {
            if ui.button(self.tr("إضافة مجلد", "Add folder")).clicked() {
                self.add_root_dialog();
            }
            if ui
                .add_enabled(!self.scanning, egui::Button::new(self.tr("إعادة المسح", "Rescan")))
                .clicked()
            {
                self.rescan_all();
            }
            if self.scanning {
                ui.spinner();
            }
        });

        ui.add_space(14.0);
        ui.heading(self.tr("المظهر", "Appearance"));
        let rtl = self.rtl();
        let animations_label = self.tr("الأنميشنات", "Animations");
        let sound_label = self.tr("أصوات الواجهة", "Interface sounds");
        let archives_label = self.tr("تضمين الأرشيفات", "Include archives");
        let bios_label = self.tr("تضمين BIOS", "Include BIOS");
        let volume_label = self.tr("مستوى الصوت", "Volume");
        let design_label = self.tr("التصميم", "Design");
        for preset in AppTheme::ALL {
            let selected = self.theme == preset;
            let look = theme::spec(preset);
            let response = egui::Frame::new()
                .fill(look.card)
                .stroke(Stroke::new(
                    if selected { 2.0 } else { 1.0 },
                    if selected { look.accent } else { look.border },
                ))
                .corner_radius(look.card_radius)
                .inner_margin(egui::Margin::symmetric(12, 8))
                .show(ui, |ui| {
                    ui.set_width(ui.available_width());
                    ui.horizontal(|ui| {
                        let (swatch, _) =
                            ui.allocate_exact_size(egui::vec2(48.0, 32.0), egui::Sense::hover());
                        ui.painter().rect_filled(swatch, 6.0, look.bg);
                        ui.painter().rect_filled(
                            swatch.shrink2(egui::vec2(12.0, 7.0)),
                            4.0,
                            look.accent,
                        );
                        ui.vertical(|ui| {
                            ui.label(RichText::new(preset.name(rtl)).strong());
                            ui.label(
                                RichText::new(preset.description(rtl))
                                    .size(10.0)
                                    .color(look.muted),
                            );
                        });
                        if selected {
                            ui.with_layout(Layout::right_to_left(Align::Center), |ui| {
                                ui.label(RichText::new("✓").size(16.0).color(look.accent));
                            });
                        }
                    });
                })
                .response;
            if response.interact(egui::Sense::click()).clicked() && !selected {
                self.theme = preset;
                self.state.settings.theme = preset.id().to_string();
                theme::set_current(preset);
                theme::apply(ui.ctx(), preset);
                self.persist();
            }
            ui.add_space(6.0);
        }
        ui.add_space(8.0);
        ui.heading(self.tr("الواجهة", "Interface"));
        ui.horizontal_wrapped(|ui| {
            let mut locale = self.state.settings.locale.clone();
            let before = locale.clone();
            ui.radio_value(&mut locale, "ar".to_string(), "العربية");
            ui.radio_value(&mut locale, "en".to_string(), "English");
            ui.radio_value(&mut locale, "fr".to_string(), "Français");
            ui.radio_value(&mut locale, "es".to_string(), "Español");
            if locale != before {
                self.state.settings.locale = locale;
                self.persist();
            }
        });
        ui.horizontal_wrapped(|ui| {
            let mut design = self.state.settings.design.clone();
            let before = design.clone();
            ui.label(design_label);
            for (id, label) in [("m3", "Material 3"), ("win11", "Windows 11"), ("glass", "Liquid Glass")] {
                ui.radio_value(&mut design, id.to_string(), label);
            }
            if design != before {
                self.state.settings.design = design;
                self.persist();
            }
            if ui.checkbox(&mut self.state.settings.animations, animations_label).changed() {
                self.persist();
            }
            if ui.checkbox(&mut self.state.settings.sound, sound_label).changed() {
                self.persist();
            }
        });
        ui.horizontal(|ui| {
            ui.label(volume_label);
            if ui.add(egui::Slider::new(&mut self.state.settings.sound_volume, 0.0..=1.0)).changed() {
                self.persist();
            }
        });
        ui.horizontal_wrapped(|ui| {
            let mut region = self.state.settings.preferred_region.clone();
            let before = region.clone();
            ui.label(self.tr("المنطقة المفضلة", "Preferred region"));
            egui::ComboBox::from_id_salt("preferred-region")
                .selected_text(region.clone())
                .show_ui(ui, |ui| {
                    for value in ["USA", "Europe", "Japan", "World", "Asia"] {
                        ui.selectable_value(&mut region, value.to_string(), value);
                    }
                });
            if region != before {
                self.state.settings.preferred_region = region;
                self.persist();
            }
            let mut unit = self.state.settings.size_unit.clone();
            let before_unit = unit.clone();
            ui.label(self.tr("وحدة الحجم", "Size unit"));
            egui::ComboBox::from_id_salt("size-unit")
                .selected_text(unit.clone())
                .show_ui(ui, |ui| {
                    for value in ["auto", "mb", "gb"] {
                        ui.selectable_value(&mut unit, value.to_string(), value);
                    }
                });
            if unit != before_unit {
                self.state.settings.size_unit = unit;
                self.persist();
            }
            if ui.checkbox(&mut self.state.settings.include_archives, archives_label).changed() {
                self.persist();
            }
            if ui.checkbox(&mut self.state.settings.include_bios, bios_label).changed() {
                self.persist();
            }
        });

        ui.add_space(14.0);
        ui.heading(self.tr("البيانات", "Data"));
        ui.label(
            RichText::new(format!(
                "{} {}",
                self.tr("ملف الحالة:", "State file:"),
                store::state_path().to_string_lossy()
            ))
            .size(11.0)
            .color(theme::current().muted),
        );
        ui.label(
            RichText::new(format!("ROM Shelf {APP_VERSION} — Rust edition"))
                .size(11.0)
                .color(theme::current().muted),
        );
        if ui.button(self.tr("حفظ الآن", "Save now")).clicked() {
            self.persist();
            self.notify(self.tr("تم الحفظ.", "Saved."));
        }

        self.sources_section(ui);

        ui.add_space(16.0);
        ui.heading(self.tr("RetroAchievements", "RetroAchievements"));
        ui.label(
            RichText::new(self.tr(
                "أدخل اسم المستخدم ومفتاح API من retroachievements.org لعرض إنجازات كل لعبة.",
                "Enter your user name and web API key from retroachievements.org to see achievements.",
            ))
            .size(11.0)
            .color(theme::current().muted),
        );
        ui.horizontal(|ui| {
            ui.label(self.tr("المستخدم", "User"));
            ui.add(
                egui::TextEdit::singleline(&mut self.state.settings.ra_user)
                    .hint_text("Player")
                    .desired_width(180.0),
            );
        });
        ui.horizontal(|ui| {
            ui.label(self.tr("مفتاح API", "API key"));
            ui.add(
                egui::TextEdit::singleline(&mut self.state.settings.ra_key)
                    .password(true)
                    .hint_text("xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx")
                    .desired_width(260.0),
            );
            if ui.button(self.tr("حفظ", "Save")).clicked() {
                self.persist();
                self.notify(self.tr("حُفظت بيانات RetroAchievements.", "RetroAchievements saved."));
            }
            if ui
                .add_enabled(
                    self.ra_test_rx.is_none(),
                    egui::Button::new(self.tr("اختبار الاتصال", "Test connection")),
                )
                .clicked()
            {
                self.test_ra(ui.ctx());
            }
            if self.ra_test_rx.is_some() {
                ui.spinner();
            }
        });
        ui.hyperlink_to(
            self.tr("افتح إعدادات RetroAchievements", "Open RetroAchievements settings"),
            "https://retroachievements.org/settings",
        );
    }
}

impl eframe::App for RomShelfApp {
    fn ui(&mut self, root: &mut egui::Ui, _frame: &mut eframe::Frame) {
        let ctx = root.ctx().clone();
        theme::paint_backdrop(root, &theme::current());
        self.poll_scan(&ctx);
        self.poll_classics(&ctx);
        self.poll_sources(&ctx);
        self.poll_saves(&ctx);
        self.poll_media(&ctx);
        self.system_media.poll(&ctx);
        self.poll_ra(&ctx);
        self.sidebar(root);

        let top_title: String = if self.view == View::Dashboard {
            if let Some(profile) = self
                .system_open
                .as_deref()
                .and_then(|id| self.systems_catalog.by_id(id))
            {
                profile.display_name(self.rtl())
            } else {
                self.tr("الرئيسية", "Dashboard").to_string()
            }
        } else {
            match self.view {
                View::Dashboard => self.tr("الرئيسية", "Dashboard"),
                View::Classics => self.tr("الكلاسيكيات", "Classics"),
                View::Library => self.tr("المكتبة", "Library"),
                View::Downloads => self.tr("التحميلات", "Downloads"),
                View::Settings => self.tr("الإعدادات", "Settings"),
            }
            .to_string()
        };
        let theme_label = self.tr("الثيم", "Theme");
        let current_theme = self.theme;
        let rtl = self.rtl();
        let files_unit = self.tr("ملف", "files");
        let active_label = self.tr("تحميل نشط", "active downloads");

        let look = theme::current();
        let central_fill = if look.theme == AppTheme::LiquidGlass {
            Color32::TRANSPARENT
        } else {
            look.bg
        };
        egui::Frame::new()
            .fill(Color32::TRANSPARENT)
            .show(root, |root| {
                egui::Panel::top("topbar")
                    .exact_size(52.0)
                    .frame(
                        egui::Frame::new()
                            .fill(theme::current().panel)
                            .inner_margin(egui::Margin::symmetric(18, 8)),
                    )
                    .show(root, |ui| {
                        ui.horizontal(|ui| {
                            ui.label(
                                RichText::new(format!("ROM SHELF / {APP_VERSION}"))
                                    .size(11.0)
                                    .color(accent()),
                            );
                            ui.separator();
                            ui.label(RichText::new(top_title).size(17.0).strong());
                            ui.with_layout(Layout::right_to_left(Align::Center), |ui| {
                                if theme_button(ui, theme_label, current_theme.name(rtl), rtl) {
                                    let next = self.theme.next();
                                    self.theme = next;
                                    self.state.settings.theme = next.id().to_string();
                                    theme::set_current(next);
                                    theme::apply(&ctx, next);
                                    self.persist();
                                }
                                if ui.button(self.tr4(
                                    "ملء الشاشة",
                                    "Full screen",
                                    "Plein écran",
                                    "Pantalla completa",
                                )).clicked() {
                                    ctx.send_viewport_cmd(egui::ViewportCommand::Fullscreen(true));
                                }
                                if self.scanning {
                                    ui.spinner();
                                }
                            });
                        });
                    });

                egui::Panel::bottom("status")
                    .exact_size(30.0)
                    .frame(
                        egui::Frame::new()
                            .fill(theme::current().panel)
                            .inner_margin(egui::Margin::symmetric(18, 4)),
                    )
                    .show(root, |ui| {
                        ui.horizontal(|ui| {
                            let active = self
                                .downloads
                                .views()
                                .iter()
                                .filter(|job| job.status.is_active())
                                .count()
                                + self
                                    .torrents
                                    .views()
                                    .iter()
                                    .filter(|job| job.status.is_active())
                                    .count();
                            ui.label(
                                RichText::new(format!(
                                    "{} {files_unit} · {active} {active_label}",
                                    self.state.items.len()
                                ))
                                .size(11.0)
                                .color(theme::current().muted),
                            );
                            ui.with_layout(Layout::right_to_left(Align::Center), |ui| {
                                if self
                                    .toast_at
                                    .is_some_and(|at| at.elapsed() < Duration::from_secs(6))
                                {
                                    ui.label(RichText::new(&self.toast).size(11.0).color(accent()));
                                }
                            });
                        });
                    });

                egui::CentralPanel::default()
                    .frame(
                        egui::Frame::new()
                            .fill(central_fill)
                            .inner_margin(egui::Margin::symmetric(22, 18)),
                    )
                    .show(root, |ui| {
                        let mut scroll = egui::ScrollArea::vertical().auto_shrink([false, false]);
                        if self.scroll_to_top {
                            self.scroll_to_top = false;
                            scroll = scroll.vertical_scroll_offset(0.0);
                        }
                        scroll.show(ui, |ui| match self.view {
                            View::Dashboard => {
                                if let Some(id) = self.system_open.clone() {
                                    self.system_page(ui, &id);
                                } else {
                                    self.dashboard(ui);
                                }
                            }
                            View::Classics => self.classics_view(ui),
                            View::Library => self.library(ui),
                            View::Downloads => self.downloads(ui),
                            View::Settings => self.settings(ui),
                        });
                    });
            });
        self.classic_detail_window(&ctx);
    }
}


fn nav_button(ui: &mut egui::Ui, current: &mut View, view: View, icon: &str, label: &str) -> bool {
    let selected = *current == view;
    let text = RichText::new(format!("{icon}  {label}")).size(14.0);
    let response = ui.add_sized(
        [ui.available_width(), 38.0],
        egui::Button::new(text)
            .fill(if selected {
                Color32::from_rgb(38, 46, 62)
            } else {
                Color32::TRANSPARENT
            })
            .stroke(Stroke::NONE)
            .corner_radius(9.0),
    );
    if response.clicked() {
        *current = view;
        return true;
    }
    false
}

/// Theme switcher in the top bar. Drawn as two separate text runs (label and
/// theme name) because egui has no bidi pass: a single Arabic-first run would
/// reverse Latin letters such as "Material".
fn theme_button(ui: &mut egui::Ui, label: &str, name: &str, rtl: bool) -> bool {
    let look = theme::current();
    let font = egui::FontId::proportional(look.body_size);
    let label_galley = ui
        .painter()
        .layout_no_wrap(label.to_string(), font.clone(), look.text);
    let name_galley = ui
        .painter()
        .layout_no_wrap(name.to_string(), font, look.text);
    let gap = 6.0;
    let pad_x = 12.0;
    let width = label_galley.size().x + gap + name_galley.size().x + pad_x * 2.0;
    let (rect, response) = ui.allocate_exact_size(
        egui::vec2(width, look.button_height),
        egui::Sense::click(),
    );
    let response = response.on_hover_cursor(CursorIcon::PointingHand);
    let visual = ui.style().interact(&response).clone();
    let text_color = visual.text_color();
    let painter = ui.painter();
    painter.rect(
        rect,
        visual.corner_radius,
        visual.weak_bg_fill,
        visual.bg_stroke,
        StrokeKind::Inside,
    );
    let center_y = rect.center().y;
    if rtl {
        let label_x = rect.right() - pad_x - label_galley.size().x;
        let name_x = label_x - gap - name_galley.size().x;
        painter.galley(
            egui::pos2(label_x, center_y - label_galley.size().y * 0.5),
            label_galley,
            text_color,
        );
        painter.galley(
            egui::pos2(name_x, center_y - name_galley.size().y * 0.5),
            name_galley,
            text_color,
        );
    } else {
        let label_x = rect.left() + pad_x;
        let name_x = label_x + label_galley.size().x + gap;
        painter.galley(
            egui::pos2(label_x, center_y - label_galley.size().y * 0.5),
            label_galley,
            text_color,
        );
        painter.galley(
            egui::pos2(name_x, center_y - name_galley.size().y * 0.5),
            name_galley,
            text_color,
        );
    }
    response.clicked()
}

fn page_title(ui: &mut egui::Ui, title: &str, subtitle: &str) {
    let look = theme::current();
    ui.add_space(4.0);
    ui.label(RichText::new(title).size(look.page_title_size).strong());
    ui.label(
        RichText::new(subtitle)
            .size((look.body_size - 1.0).max(10.0))
            .color(look.muted),
    );
    ui.add_space(14.0);
}

fn stat_card(ui: &mut egui::Ui, label: &str, value: &str) {
    egui::Frame::new()
        .fill(theme::current().card)
        .stroke(Stroke::new(1.0, theme::current().border))
        .corner_radius(12.0)
        .inner_margin(egui::Margin::symmetric(16, 12))
        .show(ui, |ui| {
            ui.set_min_width(150.0);
            ui.label(RichText::new(value).size(22.0).strong());
            ui.label(RichText::new(label).size(11.0).color(theme::current().muted));
        });
}

fn kind_label(kind: ItemKind, rtl: bool) -> &'static str {
    match (kind, rtl) {
        (ItemKind::Game, true) => "لعبة",
        (ItemKind::Game, false) => "Game",
        (ItemKind::Update, true) => "تحديث",
        (ItemKind::Update, false) => "Update",
        (ItemKind::Dlc, true) => "إضافة",
        (ItemKind::Dlc, false) => "DLC",
        (ItemKind::Hack, true) => "هاك",
        (ItemKind::Hack, false) => "Hack",
        (ItemKind::Homebrew, _) => "homebrew",
        (ItemKind::Bios, _) => "BIOS",
        (ItemKind::Patch, true) => "تصحيح",
        (ItemKind::Patch, false) => "Patch",
        (ItemKind::Archive, true) => "أرشيف",
        (ItemKind::Archive, false) => "Archive",
        (ItemKind::Unknown, true) => "غير معروف",
        (ItemKind::Unknown, false) => "Unknown",
    }
}

fn status_label(status: JobStatus, rtl: bool) -> &'static str {
    match (status, rtl) {
        (JobStatus::Queued, true) => "في الانتظار",
        (JobStatus::Queued, false) => "Queued",
        (JobStatus::Running, true) => "جارٍ التحميل",
        (JobStatus::Running, false) => "Downloading",
        (JobStatus::Done, true) => "اكتمل",
        (JobStatus::Done, false) => "Done",
        (JobStatus::Failed, true) => "فشل",
        (JobStatus::Failed, false) => "Failed",
        (JobStatus::Cancelled, true) => "ملغى",
        (JobStatus::Cancelled, false) => "Cancelled",
    }
}

fn torrent_status_label(status: TorrentStatus, rtl: bool) -> &'static str {
    match (status, rtl) {
        (TorrentStatus::Queued, true) => "في الانتظار",
        (TorrentStatus::Queued, false) => "Queued",
        (TorrentStatus::Downloading, true) => "جارٍ التحميل",
        (TorrentStatus::Downloading, false) => "Downloading",
        (TorrentStatus::Paused, true) => "متوقف مؤقتًا",
        (TorrentStatus::Paused, false) => "Paused",
        (TorrentStatus::Completed, true) => "اكتمل",
        (TorrentStatus::Completed, false) => "Completed",
        (TorrentStatus::Failed, true) => "فشل",
        (TorrentStatus::Failed, false) => "Failed",
        (TorrentStatus::Cancelled, true) => "ملغى",
        (TorrentStatus::Cancelled, false) => "Cancelled",
    }
}

fn torrent_status_color(status: TorrentStatus) -> Color32 {
    match status {
        TorrentStatus::Completed => theme::current().success,
        TorrentStatus::Failed => theme::current().danger,
        TorrentStatus::Cancelled => theme::current().muted,
        _ => theme::current().muted,
    }
}

fn status_color(status: JobStatus) -> Color32 {
    match status {
        JobStatus::Done => theme::current().success,
        JobStatus::Failed => theme::current().danger,
        JobStatus::Cancelled => theme::current().muted,
        _ => theme::current().muted,
    }
}

fn accent() -> Color32 {
    theme::current().accent
}

pub fn human_size(bytes: u64) -> String {
    const UNITS: [&str; 5] = ["B", "KB", "MB", "GB", "TB"];
    let mut value = bytes as f64;
    let mut index = 0;
    while value >= 1024.0 && index + 1 < UNITS.len() {
        value /= 1024.0;
        index += 1;
    }
    if index == 0 {
        format!("{bytes} {}", UNITS[0])
    } else {
        format!("{value:.1} {}", UNITS[index])
    }
}

/// Parses a short size filter like "500MB" or "1.5GB" into megabytes.
fn parse_size_mb(value: &str) -> Option<u64> {
    let text = value.trim();
    if text.is_empty() {
        return None;
    }
    let split = text.find(|c: char| c.is_alphabetic()).unwrap_or(text.len());
    let amount: f64 = text[..split].trim().parse().ok()?;
    let unit = text[split..].trim().to_ascii_uppercase();
    let multiplier = if unit.starts_with("GB") {
        1024.0
    } else if unit.starts_with("TB") {
        1024.0 * 1024.0
    } else {
        1.0
    };
    Some((amount * multiplier).max(0.0) as u64)
}

fn install_fonts(ctx: &egui::Context) {
    let mut fonts = egui::FontDefinitions::default();
    fonts.font_data.insert(
        "vazirmatn".to_owned(),
        std::sync::Arc::new(egui::FontData::from_static(include_bytes!(
            "../../assets/Vazirmatn-Regular.ttf"
        ))),
    );
    fonts
        .families
        .entry(FontFamily::Proportional)
        .or_default()
        .insert(0, "vazirmatn".to_owned());
    fonts
        .families
        .entry(FontFamily::Monospace)
        .or_default()
        .push("vazirmatn".to_owned());
    ctx.set_fonts(fonts);
}

fn classic_game_matches(
    game: &classics::ClassicGame,
    query: &str,
    platforms: &[String],
    developer: &str,
    publisher: &str,
) -> bool {
    if !platforms.is_empty() && !platforms.iter().any(|id| id == &game.platform) {
        return false;
    }
    if !developer.is_empty() && !game.developer.to_lowercase().contains(&developer.to_lowercase()) {
        return false;
    }
    if !publisher.is_empty() && !game.publisher.to_lowercase().contains(&publisher.to_lowercase()) {
        return false;
    }
    query.is_empty() || game.search.contains(query)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn classic_game(title: &str, platform: &str, developer: &str, publisher: &str) -> classics::ClassicGame {
        classics::ClassicGame {
            id: format!("{platform}-{title}"),
            title: title.to_string(),
            platform: platform.to_string(),
            year: 2000,
            overview: String::new(),
            developer: developer.to_string(),
            publisher: publisher.to_string(),
            cover: String::new(),
            clear_logo: String::new(),
            screenshots: Vec::new(),
            fanart: Vec::new(),
            rating: 0.0,
            votes: 0,
            release_date: String::new(),
            alternates: Vec::new(),
            downloads: Vec::new(),
            search: title.to_lowercase(),
        }
    }

    #[test]
    fn multi_platform_filter_matches_every_selected_platform() {
        let ngpc = classic_game("SNK vs. Capcom", "ngpc", "SNK", "SNK");
        let ngp = classic_game("Neo Mystery Bonus", "ngp", "SNK", "SNK");
        let other = classic_game("Super Mario", "nes", "Nintendo", "Nintendo");
        let platforms = vec!["ngpc".to_string(), "ngp".to_string()];
        assert!(classic_game_matches(&ngpc, "", &platforms, "", ""));
        assert!(classic_game_matches(&ngp, "", &platforms, "", ""));
        assert!(!classic_game_matches(&other, "", &platforms, "", ""));
        // An empty selection means "all platforms".
        assert!(classic_game_matches(&other, "", &[], "", ""));
    }

    #[test]
    fn classic_filters_combine_platform_developer_publisher_and_query() {
        let game = classic_game("Metal Slug", "ngpc", "SNK", "SNK Playmore");
        let platforms = vec!["ngpc".to_string()];
        assert!(classic_game_matches(&game, "metal", &platforms, "snk", "playmore"));
        assert!(!classic_game_matches(&game, "sonic", &platforms, "snk", "playmore"));
        assert!(!classic_game_matches(&game, "metal", &platforms, "capcom", ""));
        assert!(!classic_game_matches(&game, "metal", &platforms, "", "nintendo"));
        assert!(!classic_game_matches(&game, "metal", &["ngp".to_string()], "", ""));
    }

    #[test]
    fn human_size_matches_units() {
        assert_eq!(human_size(0), "0 B");
        assert_eq!(human_size(1024), "1.0 KB");
        assert_eq!(human_size(1024 * 1024 * 3 / 2), "1.5 MB");
        assert_eq!(human_size(1024 * 1024 * 1024), "1.0 GB");
    }
}
