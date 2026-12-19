/// HTTP download manager: one background thread per job, resumable through
/// HTTP `Range`, progress shared with the UI through a mutex.

use std::fs::{self, File, OpenOptions};
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};

use crate::model::now_ms;

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum JobStatus {
    #[default]
    Queued,
    Running,
    Done,
    Failed,
    Cancelled,
}

impl JobStatus {
    pub fn as_str(self) -> &'static str {
        match self {
            JobStatus::Queued => "queued",
            JobStatus::Running => "running",
            JobStatus::Done => "done",
            JobStatus::Failed => "failed",
            JobStatus::Cancelled => "cancelled",
        }
    }

    pub fn is_active(self) -> bool {
        matches!(self, JobStatus::Queued | JobStatus::Running)
    }
}

#[derive(Clone, Debug, Default)]
pub struct JobView {
    pub id: String,
    pub url: String,
    pub filename: String,
    pub directory: String,
    pub status: JobStatus,
    pub downloaded: u64,
    pub total: u64,
    pub speed_bps: u64,
    pub error: String,
    pub finished_path: String,
}

impl JobView {
    pub fn percent(&self) -> f32 {
        if self.total == 0 {
            return 0.0;
        }
        ((self.downloaded as f64 / self.total as f64) * 100.0).min(100.0) as f32
    }
}

struct Job {
    view: JobView,
    cancel: Arc<AtomicBool>,
}

#[derive(Clone, Default)]
pub struct DownloadManager {
    jobs: Arc<Mutex<Vec<Job>>>,
    counter: Arc<AtomicU64>,
}

impl DownloadManager {
    pub fn new() -> Self {
        Self::default()
    }

    /// Starts a download and returns its id.
    pub fn start(&self, url: &str, directory: &Path, filename: Option<&str>) -> Option<String> {
        let url = url.trim();
        if url.is_empty() {
            return None;
        }
        let id = format!(
            "dl-{}-{}",
            now_ms(),
            self.counter.fetch_add(1, Ordering::Relaxed)
        );
        let filename = filename
            .map(sanitize_filename)
            .filter(|name| !name.is_empty())
            .unwrap_or_else(|| filename_from_url(url));
        let cancel = Arc::new(AtomicBool::new(false));
        let view = JobView {
            id: id.clone(),
            url: url.to_string(),
            filename: filename.clone(),
            directory: directory.to_string_lossy().to_string(),
            status: JobStatus::Queued,
            ..Default::default()
        };
        if let Ok(mut jobs) = self.jobs.lock() {
            jobs.insert(0, Job { view, cancel: cancel.clone() });
        }

        let jobs_handle = self.jobs.clone();
        let id_for_thread = id.clone();
        let directory = directory.to_path_buf();
        let url = url.to_string();
        std::thread::spawn(move || {
            run_download(jobs_handle, id_for_thread, url, directory, filename, cancel);
        });
        Some(id)
    }

    pub fn cancel(&self, id: &str) {
        if let Ok(jobs) = self.jobs.lock() {
            if let Some(job) = jobs.iter().find(|job| job.view.id == id) {
                job.cancel.store(true, Ordering::SeqCst);
            }
        }
    }

    pub fn views(&self) -> Vec<JobView> {
        self.jobs
            .lock()
            .map(|jobs| jobs.iter().map(|job| job.view.clone()).collect())
            .unwrap_or_default()
    }

    pub fn clear_finished(&self) {
        if let Ok(mut jobs) = self.jobs.lock() {
            jobs.retain(|job| job.view.status.is_active());
        }
    }

    pub fn remove(&self, id: &str) {
        if let Ok(mut jobs) = self.jobs.lock() {
            jobs.retain(|job| job.view.id != id);
        }
    }
}

fn update_job(jobs: &Arc<Mutex<Vec<Job>>>, id: &str, update: impl FnOnce(&mut JobView)) {
    if let Ok(mut jobs) = jobs.lock() {
        if let Some(job) = jobs.iter_mut().find(|job| job.view.id == id) {
            update(&mut job.view);
        }
    }
}

fn run_download(
    jobs: Arc<Mutex<Vec<Job>>>,
    id: String,
    url: String,
    directory: PathBuf,
    filename: String,
    cancel: Arc<AtomicBool>,
) {
    if let Err(error) = fs::create_dir_all(&directory) {
        fail(&jobs, &id, format!("تعذّر إنشاء المجلد: {error}"));
        return;
    }
    let final_path = unique_path(&directory, &filename);
    let part_path = directory.join(format!(".{}.part", filename));

    let offset = fs::metadata(&part_path).map(|meta| meta.len()).unwrap_or(0);
    let client = match reqwest::blocking::Client::builder()
        .user_agent(concat!("ROM Shelf/", env!("CARGO_PKG_VERSION")))
        .connect_timeout(Duration::from_secs(20))
        .build()
    {
        Ok(client) => client,
        Err(error) => {
            fail(&jobs, &id, format!("تعذّر بدء عميل HTTP: {error}"));
            return;
        }
    };

    let mut request = client.get(&url);
    if offset > 0 {
        request = request.header(reqwest::header::RANGE, format!("bytes={offset}-"));
    }
    let response = match request.send() {
        Ok(response) => response,
        Err(error) => {
            fail(&jobs, &id, format!("فشل الاتصال: {error}"));
            return;
        }
    };
    if !response.status().is_success() {
        fail(&jobs, &id, format!("HTTP {}", response.status().as_u16()));
        return;
    }
    let status = response.status();
    let resumed = status.as_u16() == 206;
    let start_offset = if resumed { offset } else { 0 };
    let total = response
        .content_length()
        .map(|length| length + start_offset)
        .unwrap_or(0);
    if !resumed && offset > 0 {
        // The server ignored the range request; restart from zero.
        let _ = fs::remove_file(&part_path);
    }

    let mut file = match if resumed {
        OpenOptions::new().append(true).create(true).open(&part_path)
    } else {
        File::create(&part_path)
    } {
        Ok(file) => file,
        Err(error) => {
            fail(&jobs, &id, format!("تعذّر فتح الملف: {error}"));
            return;
        }
    };
    update_job(&jobs, &id, |view| {
        view.status = JobStatus::Running;
        view.downloaded = start_offset;
        view.total = total;
    });

    let mut downloaded = start_offset;
    let mut buffer = vec![0u8; 64 * 1024];
    let started = Instant::now();
    let mut window_at = started;
    let mut window_bytes: u64 = 0;
    let mut response = response;
    loop {
        if cancel.load(Ordering::SeqCst) {
            let _ = file.flush();
            update_job(&jobs, &id, |view| {
                view.status = JobStatus::Cancelled;
                view.speed_bps = 0;
            });
            return;
        }
        match response.read(&mut buffer) {
            Ok(0) => break,
            Ok(read) => {
                if let Err(error) = file.write_all(&buffer[..read]) {
                    fail(&jobs, &id, format!("تعذّر الكتابة: {error}"));
                    return;
                }
                downloaded += read as u64;
                window_bytes += read as u64;
                let now = Instant::now();
                if now.duration_since(window_at) >= Duration::from_millis(200) {
                    let elapsed = now.duration_since(window_at).as_secs_f64().max(0.001);
                    let speed = (window_bytes as f64 / elapsed) as u64;
                    window_at = now;
                    window_bytes = 0;
                    update_job(&jobs, &id, |view| {
                        view.downloaded = downloaded;
                        view.speed_bps = speed;
                        if total > 0 {
                            view.total = total;
                        }
                    });
                }
            }
            Err(error) => {
                fail(&jobs, &id, format!("انقطع التحميل: {error}"));
                return;
            }
        }
    }
    let _ = file.flush();
    drop(file);
    if let Err(error) = fs::rename(&part_path, &final_path) {
        fail(&jobs, &id, format!("تعذّر إنهاء الملف: {error}"));
        return;
    }
    update_job(&jobs, &id, |view| {
        view.status = JobStatus::Done;
        view.downloaded = downloaded;
        view.total = downloaded.max(total);
        view.speed_bps = 0;
        view.finished_path = final_path.to_string_lossy().to_string();
    });
    let _ = started;
}

fn fail(jobs: &Arc<Mutex<Vec<Job>>>, id: &str, message: String) {
    update_job(jobs, id, |view| {
        view.status = JobStatus::Failed;
        view.error = message;
        view.speed_bps = 0;
    });
}

/// Picks `name`, `name (2)`, `name (3)` … so an existing file is never erased.
pub fn unique_path(directory: &Path, filename: &str) -> PathBuf {
    let candidate = directory.join(filename);
    if !candidate.exists() {
        return candidate;
    }
    let (stem, ext) = split_extension(filename);
    for index in 2..1000 {
        let name = if ext.is_empty() {
            format!("{stem} ({index})")
        } else {
            format!("{stem} ({index}).{ext}")
        };
        let path = directory.join(name);
        if !path.exists() {
            return path;
        }
    }
    directory.join(format!("{stem}-{}.{}", now_ms(), ext))
}

pub fn split_extension(filename: &str) -> (String, String) {
    match filename.rfind('.') {
        Some(dot) if dot > 0 && dot + 1 < filename.len() => {
            (filename[..dot].to_string(), filename[dot + 1..].to_string())
        }
        _ => (filename.to_string(), String::new()),
    }
}

pub fn sanitize_filename(name: &str) -> String {
    let replaced: String = name
        .chars()
        .map(|ch| match ch {
            '<' | '>' | ':' | '"' | '|' | '?' | '*' | '\\' | '/' => '_',
            ch if (ch as u32) < 0x20 => '_',
            ch => ch,
        })
        .collect();
    let trimmed = replaced.trim().trim_matches('.').trim();
    let mut limited: String = trimmed.chars().take(180).collect();
    if limited.is_empty() {
        limited = "download".to_string();
    }
    limited
}

pub fn filename_from_url(url: &str) -> String {
    let without_query = url.split(['?', '#']).next().unwrap_or(url);
    let last = without_query.rsplit('/').next().unwrap_or("");
    let decoded = percent_decode(last);
    let cleaned = sanitize_filename(&decoded);
    if cleaned.is_empty() || cleaned == "." || cleaned == ".." {
        "download".to_string()
    } else {
        cleaned
    }
}

fn percent_decode(input: &str) -> String {
    let bytes = input.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut index = 0;
    while index < bytes.len() {
        if bytes[index] == b'%' && index + 2 < bytes.len() {
            let hex = std::str::from_utf8(&bytes[index + 1..index + 3]).ok();
            if let Some(value) = hex.and_then(|text| u8::from_str_radix(text, 16).ok()) {
                out.push(value);
                index += 3;
                continue;
            }
        }
        out.push(bytes[index]);
        index += 1;
    }
    String::from_utf8_lossy(&out).to_string()
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs::File;

    #[test]
    fn filename_comes_from_the_url_and_is_decoded() {
        assert_eq!(
            filename_from_url("https://example.test/files/My%20Game%20(USA).zip?token=1"),
            "My Game (USA).zip"
        );
        assert_eq!(filename_from_url("https://example.test/"), "download");
    }

    #[test]
    fn sanitize_removes_invalid_windows_characters() {
        assert_eq!(sanitize_filename("a:b*c?.zip"), "a_b_c_.zip");
        assert_eq!(sanitize_filename("   "), "download");
    }

    #[test]
    fn unique_path_never_overwrites() {
        let dir = std::env::temp_dir().join(format!("rom-shelf-rust-dl-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        File::create(dir.join("game.zip")).unwrap();
        assert_eq!(unique_path(&dir, "game.zip").file_name().unwrap(), "game (2).zip");
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn split_extension_handles_dotfiles_and_missing_extensions() {
        assert_eq!(split_extension("game.zip"), ("game".into(), "zip".into()));
        assert_eq!(split_extension("game"), ("game".into(), String::new()));
        assert_eq!(split_extension(".hidden"), (".hidden".into(), String::new()));
    }

    #[test]
    fn cancelling_unknown_job_is_harmless() {
        let manager = DownloadManager::new();
        manager.cancel("nope");
        assert!(manager.views().is_empty());
    }
}
