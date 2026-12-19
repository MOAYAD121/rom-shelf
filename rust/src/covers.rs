/// Remote artwork loader for the Classics catalog.
///
/// Covers come from `images.launchbox-app.com`; they are downloaded and decoded
/// on a small pool of worker threads and uploaded to egui textures on the UI
/// thread. Limiting in-flight downloads keeps the CDN from throttling us.

use std::collections::{HashMap, VecDeque};
use std::sync::mpsc::{self, Receiver, Sender};
use std::sync::OnceLock;

use eframe::egui;

const MAX_IN_FLIGHT: usize = 6;

enum Entry {
    Loading,
    Ready(egui::TextureHandle),
    Failed,
}

#[derive(Default)]
pub struct CoverCache {
    entries: HashMap<String, Entry>,
    queue: VecDeque<String>,
    in_flight: usize,
    sender: Option<Sender<(String, Option<egui::ColorImage>)>>,
    receiver: Option<Receiver<(String, Option<egui::ColorImage>)>>,
}

fn client() -> &'static reqwest::blocking::Client {
    static CLIENT: OnceLock<reqwest::blocking::Client> = OnceLock::new();
    CLIENT.get_or_init(|| {
        reqwest::blocking::Client::builder()
            .user_agent(concat!("ROM Shelf/", env!("CARGO_PKG_VERSION")))
            .timeout(std::time::Duration::from_secs(25))
            .build()
            .unwrap_or_else(|_| reqwest::blocking::Client::new())
    })
}

impl CoverCache {
    pub fn new() -> Self {
        let (sender, receiver) = mpsc::channel();
        Self {
            entries: HashMap::new(),
            queue: VecDeque::new(),
            in_flight: 0,
            sender: Some(sender),
            receiver: Some(receiver),
        }
    }

    pub fn poll(&mut self, ctx: &egui::Context) {
        let Some(receiver) = &self.receiver else {
            return;
        };
        while let Ok((url, image)) = receiver.try_recv() {
            self.in_flight = self.in_flight.saturating_sub(1);
            match image {
                Some(image) => {
                    let texture = ctx.load_texture(
                        format!("cover:{url}"),
                        image,
                        egui::TextureOptions::LINEAR,
                    );
                    self.entries.insert(url, Entry::Ready(texture));
                }
                None => {
                    self.entries.insert(url, Entry::Failed);
                }
            }
        }
        self.pump(ctx);
        if self.in_flight > 0 {
            ctx.request_repaint_after(std::time::Duration::from_millis(200));
        }
    }

    fn pump(&mut self, ctx: &egui::Context) {
        let (Some(sender), Some(_)) = (&self.sender, &self.receiver) else {
            return;
        };
        while self.in_flight < MAX_IN_FLIGHT {
            let Some(url) = self.queue.pop_front() else {
                return;
            };
            self.in_flight += 1;
            let sender = sender.clone();
            let ctx = ctx.clone();
            std::thread::spawn(move || {
                let image = download_image(&url);
                let _ = sender.send((url, image));
                ctx.request_repaint();
            });
        }
    }

    /// Returns a texture when ready, requesting the download on first use.
    pub fn texture(&mut self, ctx: &egui::Context, url: &str) -> Option<egui::TextureHandle> {
        if url.is_empty() {
            return None;
        }
        match self.entries.get(url) {
            Some(Entry::Ready(texture)) => return Some(texture.clone()),
            Some(Entry::Loading) | Some(Entry::Failed) => return None,
            None => {}
        }
        self.entries.insert(url.to_string(), Entry::Loading);
        if url.starts_with("http") {
            self.queue.push_back(url.to_string());
            self.pump(ctx);
        } else {
            self.entries.insert(url.to_string(), Entry::Failed);
        }
        None
    }

    pub fn ready_count(&self) -> usize {
        self.entries
            .values()
            .filter(|entry| matches!(entry, Entry::Ready(_)))
            .count()
    }

    pub fn failed_count(&self) -> usize {
        self.entries
            .values()
            .filter(|entry| matches!(entry, Entry::Failed))
            .count()
    }

    pub fn pending_count(&self) -> usize {
        self.queue.len() + self.in_flight
    }

    pub fn clear(&mut self) {
        self.entries.clear();
        self.queue.clear();
    }
}

fn download_image(url: &str) -> Option<egui::ColorImage> {
    let response = client().get(url).send().ok()?;
    if !response.status().is_success() {
        return None;
    }
    let bytes = response.bytes().ok()?;
    let decoded = image::load_from_memory(&bytes).ok()?;
    // Covers are shown at ~150 px wide; 320 px keeps them sharp on HiDPI.
    let thumb = decoded.thumbnail(320, 448).to_rgba8();
    let size = [thumb.width() as usize, thumb.height() as usize];
    Some(egui::ColorImage::from_rgba_unmultiplied(
        size,
        thumb.as_raw(),
    ))
}

/// Downloads and decodes one image, returning its pixel size. Used by the
/// `--cover` CLI probe and tests.
pub fn probe(url: &str) -> Option<(usize, usize)> {
    download_image(url).map(|image| (image.width(), image.height()))
}
