/// In-app BitTorrent downloads through librqbit.
///
/// The session lives on a dedicated thread with its own Tokio runtime; the UI
/// only sees plain [`TorrentView`] snapshots.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::mpsc::{self, Sender};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use librqbit::api::{Api, TorrentIdOrHash};
use librqbit::{AddTorrent, AddTorrentOptions, Session};

use crate::model::now_ms;

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum TorrentStatus {
    #[default]
    Queued,
    Downloading,
    Paused,
    Completed,
    Failed,
    Cancelled,
}

impl TorrentStatus {
    pub fn is_active(self) -> bool {
        matches!(self, TorrentStatus::Queued | TorrentStatus::Downloading)
    }
}

#[derive(Clone, Debug, Default)]
pub struct TorrentView {
    pub id: String,
    pub name: String,
    pub status: TorrentStatus,
    pub downloaded: u64,
    pub total: u64,
    pub speed_bps: u64,
    pub peers: u32,
    pub seeds: u32,
    pub error: String,
    pub output: String,
}

impl TorrentView {
    pub fn percent(&self) -> f32 {
        if self.total == 0 {
            return 0.0;
        }
        ((self.downloaded as f64 / self.total as f64) * 100.0).min(100.0) as f32
    }
}

enum Command {
    Add {
        id: String,
        magnet: String,
        directory: PathBuf,
    },
    AddBytes {
        id: String,
        bytes: Vec<u8>,
        directory: PathBuf,
        fallback_name: String,
    },
    Pause {
        id: String,
    },
    Resume {
        id: String,
    },
    Cancel {
        id: String,
    },
}

#[derive(Clone)]
pub struct TorrentManager {
    jobs: Arc<Mutex<Vec<TorrentView>>>,
    commands: Sender<Command>,
    counter: Arc<AtomicU64>,
}

impl Default for TorrentManager {
    fn default() -> Self {
        Self::new()
    }
}

impl TorrentManager {
    pub fn new() -> Self {
        let (commands, receiver) = mpsc::channel();
        let jobs = Arc::new(Mutex::new(Vec::new()));
        let worker_jobs = jobs.clone();
        std::thread::spawn(move || worker(receiver, worker_jobs));
        Self {
            jobs,
            commands,
            counter: Arc::new(AtomicU64::new(0)),
        }
    }

    pub fn add(&self, magnet: &str, directory: &Path) -> Option<String> {
        let magnet = magnet.trim();
        if !magnet.starts_with("magnet:?") {
            return None;
        }
        let id = format!(
            "torrent-{}-{}",
            now_ms(),
            self.counter.fetch_add(1, Ordering::Relaxed)
        );
        if let Ok(mut jobs) = self.jobs.lock() {
            jobs.insert(
                0,
                TorrentView {
                    id: id.clone(),
                    name: magnet_name(magnet),
                    status: TorrentStatus::Queued,
                    output: directory.to_string_lossy().to_string(),
                    ..Default::default()
                },
            );
        }
        let _ = self.commands.send(Command::Add {
            id: id.clone(),
            magnet: magnet.to_string(),
            directory: directory.to_path_buf(),
        });
        Some(id)
    }

    pub fn cancel(&self, id: &str) {
        let _ = self.commands.send(Command::Cancel {
            id: id.to_string(),
        });
        if let Ok(mut jobs) = self.jobs.lock() {
            if let Some(job) = jobs.iter_mut().find(|job| job.id == id) {
                job.status = TorrentStatus::Cancelled;
                job.speed_bps = 0;
            }
        }
    }

    /// Adds a `.torrent` file supplied as raw bytes (for `.torrent` URLs).
    pub fn add_bytes(
        &self,
        bytes: Vec<u8>,
        directory: &Path,
        fallback_name: &str,
    ) -> Option<String> {
        if bytes.is_empty() {
            return None;
        }
        let id = format!(
            "torrent-{}-{}",
            now_ms(),
            self.counter.fetch_add(1, Ordering::Relaxed)
        );
        if let Ok(mut jobs) = self.jobs.lock() {
            jobs.insert(
                0,
                TorrentView {
                    id: id.clone(),
                    name: fallback_name.to_string(),
                    status: TorrentStatus::Queued,
                    output: directory.to_string_lossy().to_string(),
                    ..Default::default()
                },
            );
        }
        let _ = self.commands.send(Command::AddBytes {
            id: id.clone(),
            bytes,
            directory: directory.to_path_buf(),
            fallback_name: fallback_name.to_string(),
        });
        Some(id)
    }

    pub fn pause(&self, id: &str) {
        let _ = self.commands.send(Command::Pause {
            id: id.to_string(),
        });
        if let Ok(mut jobs) = self.jobs.lock() {
            if let Some(job) = jobs.iter_mut().find(|job| job.id == id) {
                if job.status.is_active() {
                    job.status = TorrentStatus::Paused;
                    job.speed_bps = 0;
                }
            }
        }
    }

    pub fn resume(&self, id: &str) {
        let _ = self.commands.send(Command::Resume {
            id: id.to_string(),
        });
        if let Ok(mut jobs) = self.jobs.lock() {
            if let Some(job) = jobs.iter_mut().find(|job| job.id == id) {
                if job.status == TorrentStatus::Paused {
                    job.status = TorrentStatus::Downloading;
                }
            }
        }
    }

    pub fn remove(&self, id: &str) {
        if let Ok(mut jobs) = self.jobs.lock() {
            jobs.retain(|job| job.id != id);
        }
    }

    pub fn views(&self) -> Vec<TorrentView> {
        self.jobs.lock().map(|jobs| jobs.clone()).unwrap_or_default()
    }

    pub fn clear_finished(&self) {
        if let Ok(mut jobs) = self.jobs.lock() {
            jobs.retain(|job| job.status.is_active());
        }
    }
}

/// Extracts a readable name from a magnet link (`dn=` parameter).
fn magnet_name(magnet: &str) -> String {
    for part in magnet.split('&') {
        if let Some(value) = part.strip_prefix("dn=") {
            return percent_decode(value);
        }
    }
    "torrent".to_string()
}

fn percent_decode(input: &str) -> String {
    let bytes = input.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut index = 0;
    while index < bytes.len() {
        if bytes[index] == b'+' {
            out.push(b' ');
            index += 1;
            continue;
        }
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

fn update(jobs: &Arc<Mutex<Vec<TorrentView>>>, id: &str, change: impl FnOnce(&mut TorrentView)) {
    if let Ok(mut jobs) = jobs.lock() {
        if let Some(job) = jobs.iter_mut().find(|job| job.id == id) {
            change(job);
        }
    }
}

fn worker(receiver: mpsc::Receiver<Command>, jobs: Arc<Mutex<Vec<TorrentView>>>) {
    let runtime = match tokio::runtime::Builder::new_multi_thread()
        .enable_all()
        .build()
    {
        Ok(runtime) => runtime,
        Err(error) => {
            mark_all_failed(&jobs, format!("تعذّر بدء محرك التورنت: {error}"));
            return;
        }
    };
    // librqbit announces 4240 when no announce port is configured, which would
    // make us unreachable. Reserve a free port and announce that same port.
    let port = std::net::TcpListener::bind(("0.0.0.0", 0))
        .ok()
        .and_then(|listener| listener.local_addr().ok())
        .map(|address| address.port())
        .unwrap_or(0);
    let listen_addr = format!("0.0.0.0:{port}").parse().unwrap_or_else(|_| {
        "0.0.0.0:0"
            .parse()
            .expect("static socket address is valid")
    });
    let announce_port = if port == 0 { None } else { Some(port) };
    let session = match runtime.block_on(Session::new_with_opts(
        dirs_fallback(),
        librqbit::SessionOptions {
            listen: Some(librqbit::ListenerOptions {
                listen_addr,
                announce_port,
                ipv4_only: true,
                ..Default::default()
            }),
            // No persistent DHT state: it avoids a lock shared by every app
            // instance while still giving us a normal DHT node.
            dht: Some(librqbit::DhtSessionConfig {
                persistence: None,
                ..Default::default()
            }),
            ..Default::default()
        },
    )) {
        Ok(session) => session,
        Err(error) => {
            mark_all_failed(&jobs, format!("تعذّر بدء جلسة التورنت: {error}"));
            return;
        }
    };
    let api = Api::new(session, None);

    let mut session_ids: HashMap<String, usize> = HashMap::new();
    let mut speed_window: HashMap<String, (u64, Instant)> = HashMap::new();

    loop {
        while let Ok(command) = receiver.try_recv() {
            match command {
                Command::Add {
                    id,
                    magnet,
                    directory,
                } => {
                    let options = AddTorrentOptions {
                        paused: false,
                        overwrite: true,
                        output_folder: Some(directory.to_string_lossy().to_string()),
                        ..Default::default()
                    };
                    let result = runtime.block_on(async {
                        api.api_add_torrent(AddTorrent::from_url(&magnet), Some(options))
                            .await
                    });
                    match result {
                        Ok(response) => {
                            let name = response
                                .details
                                .name
                                .clone()
                                .filter(|name| !name.is_empty())
                                .unwrap_or_else(|| magnet_name(&magnet));
                            let details_id = response.details.id;
                            update(&jobs, &id, |view| {
                                view.name = name;
                                view.output = response.output_folder.clone();
                                view.status = if response.details.stats.as_ref().is_some_and(|stats| stats.finished) {
                                    TorrentStatus::Completed
                                } else {
                                    TorrentStatus::Downloading
                                };
                            });
                            if let Some(session_id) = details_id {
                                session_ids.insert(id, session_id);
                            }
                        }
                        Err(error) => update(&jobs, &id, |view| {
                            view.status = TorrentStatus::Failed;
                            view.error = format!("{error}");
                        }),
                    }
                }
                Command::AddBytes {
                    id,
                    bytes,
                    directory,
                    fallback_name,
                } => {
                    let options = AddTorrentOptions {
                        paused: false,
                        overwrite: true,
                        output_folder: Some(directory.to_string_lossy().to_string()),
                        ..Default::default()
                    };
                    let result = runtime.block_on(async {
                        api.api_add_torrent(
                            AddTorrent::TorrentFileBytes(bytes::Bytes::from(bytes)),
                            Some(options),
                        )
                        .await
                    });
                    match result {
                        Ok(response) => {
                            let name = response
                                .details
                                .name
                                .clone()
                                .filter(|name| !name.is_empty())
                                .unwrap_or(fallback_name);
                            let details_id = response.details.id;
                            update(&jobs, &id, |view| {
                                view.name = name;
                                view.output = response.output_folder.clone();
                                view.status = if response.details.stats.as_ref().is_some_and(|stats| stats.finished) {
                                    TorrentStatus::Completed
                                } else {
                                    TorrentStatus::Downloading
                                };
                            });
                            if let Some(session_id) = details_id {
                                session_ids.insert(id, session_id);
                            }
                        }
                        Err(error) => update(&jobs, &id, |view| {
                            view.status = TorrentStatus::Failed;
                            view.error = format!("{error}");
                        }),
                    }
                }
                Command::Pause { id } => {
                    if let Some(session_id) = session_ids.get(&id).copied() {
                        let _ = runtime.block_on(async {
                            api.api_torrent_action_pause(TorrentIdOrHash::Id(session_id))
                                .await
                        });
                    }
                    update(&jobs, &id, |view| {
                        if view.status.is_active() {
                            view.status = TorrentStatus::Paused;
                            view.speed_bps = 0;
                        }
                    });
                }
                Command::Resume { id } => {
                    if let Some(session_id) = session_ids.get(&id).copied() {
                        let _ = runtime.block_on(async {
                            api.api_torrent_action_start(TorrentIdOrHash::Id(session_id))
                                .await
                        });
                    }
                    update(&jobs, &id, |view| {
                        if view.status == TorrentStatus::Paused {
                            view.status = TorrentStatus::Downloading;
                        }
                    });
                }
                Command::Cancel { id } => {
                    if let Some(session_id) = session_ids.remove(&id) {
                        let _ = runtime.block_on(async {
                            api.api_torrent_action_delete(TorrentIdOrHash::Id(session_id))
                                .await
                        });
                    }
                    update(&jobs, &id, |view| {
                        view.status = TorrentStatus::Cancelled;
                        view.speed_bps = 0;
                    });
                }
            }
        }

        let list = api.api_torrent_list_ext(librqbit::api::ApiTorrentListOpts { with_stats: true });
        let mut finished_ids: Vec<String> = Vec::new();
        for (view_id, session_id) in session_ids.iter() {
            let Some(torrent) = list
                .torrents
                .iter()
                .find(|torrent| torrent.id == Some(*session_id))
            else {
                continue;
            };
            let Some(stats) = torrent.stats.as_ref() else {
                continue;
            };
            let now = Instant::now();
            let previous = speed_window.insert(view_id.clone(), (stats.progress_bytes, now));
            let speed = previous
                .map(|(bytes, at)| {
                    let seconds = now.duration_since(at).as_secs_f64().max(0.001);
                    ((stats.progress_bytes.saturating_sub(bytes)) as f64 / seconds) as u64
                })
                .unwrap_or(0);
            let finished = stats.finished;
            let error = stats.error.clone();
            let live_peers = stats.live.as_ref().map(|live| {
                (
                    live.snapshot.peer_stats.live,
                    live.snapshot.peer_stats.live_seeders,
                )
            });
            update(&jobs, view_id, |view| {
                view.downloaded = stats.progress_bytes;
                view.total = stats.total_bytes;
                if let Some((peers, seeds)) = live_peers {
                    view.peers = peers;
                    view.seeds = seeds;
                } else if finished {
                    view.peers = 0;
                    view.seeds = 0;
                }
                view.speed_bps = if finished || view.status == TorrentStatus::Paused {
                    0
                } else {
                    speed
                };
                if finished {
                    view.status = TorrentStatus::Completed;
                } else if let Some(error) = error {
                    view.status = TorrentStatus::Failed;
                    view.error = error;
                }
            });
            if finished {
                finished_ids.push(view_id.clone());
            }
        }
        for view_id in finished_ids {
            session_ids.remove(&view_id);
        }

        std::thread::sleep(Duration::from_millis(500));
    }
}

fn mark_all_failed(jobs: &Arc<Mutex<Vec<TorrentView>>>, message: String) {
    if let Ok(mut jobs) = jobs.lock() {
        for job in jobs.iter_mut() {
            job.status = TorrentStatus::Failed;
            job.error = message.clone();
        }
    }
}

fn dirs_fallback() -> PathBuf {
    let base = std::env::var_os("APPDATA")
        .map(PathBuf::from)
        .or_else(|| std::env::var_os("HOME").map(PathBuf::from))
        .unwrap_or_else(std::env::temp_dir);
    base.join("RomShelf").join("torrents")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn magnet_name_is_decoded() {
        let magnet = "magnet:?xt=urn:btih:abc&dn=My%20Game%20%28USA%29&tr=http";
        assert_eq!(magnet_name(magnet), "My Game (USA)");
    }

    #[test]
    fn rejects_non_magnet_input() {
        let manager = TorrentManager::new();
        assert!(manager.add("https://example.test/file.zip", Path::new(".")).is_none());
        assert!(manager.views().is_empty());
    }
}
