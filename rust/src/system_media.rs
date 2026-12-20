/// Local artwork loader for the systems home page and system details view.
///
/// Logos, backgrounds and device images ship next to `systems-info.json` under
/// `systems/`. Decoding and downscaling run on a few worker threads; textures
/// are uploaded on the UI thread and cached per path and [`MediaKind`].

use std::collections::{HashMap, VecDeque};
use std::path::{Path, PathBuf};
use std::sync::mpsc::{self, Receiver, Sender};

use eframe::egui;

const MAX_IN_FLIGHT: usize = 4;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum MediaKind {
    Logo,
    Background,
    Image,
}

impl MediaKind {
    /// Maximum decoded size kept on the GPU. Cards are ~208 px wide, so these
    /// bounds stay crisp on HiDPI without loading every original at full size.
    fn max_size(self) -> (u32, u32) {
        match self {
            MediaKind::Logo => (360, 140),
            MediaKind::Background => (840, 480),
            MediaKind::Image => (320, 320),
        }
    }
}

struct Entry {
    state: EntryState,
}

enum EntryState {
    Loading,
    Ready(egui::TextureHandle),
    Failed,
}

pub struct SystemMediaCache {
    entries: HashMap<(MediaKind, PathBuf), Entry>,
    queue: VecDeque<(MediaKind, PathBuf)>,
    in_flight: usize,
    sender: Option<Sender<((MediaKind, PathBuf), Option<egui::ColorImage>)>>,
    receiver: Option<Receiver<((MediaKind, PathBuf), Option<egui::ColorImage>)>>,
}

impl SystemMediaCache {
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
        while let Ok((key, image)) = receiver.try_recv() {
            self.in_flight = self.in_flight.saturating_sub(1);
            let state = match image {
                Some(image) => {
                    let (kind, path) = &key;
                    let texture = ctx.load_texture(
                        format!("system:{kind:?}:{}", path.display()),
                        image,
                        egui::TextureOptions::LINEAR,
                    );
                    EntryState::Ready(texture)
                }
                None => EntryState::Failed,
            };
            if let Some(entry) = self.entries.get_mut(&key) {
                entry.state = state;
            } else {
                self.entries.insert(key, Entry { state });
            }
        }
        self.pump(ctx);
        if self.in_flight > 0 {
            ctx.request_repaint_after(std::time::Duration::from_millis(120));
        }
    }

    fn pump(&mut self, ctx: &egui::Context) {
        let (Some(sender), Some(_)) = (&self.sender, &self.receiver) else {
            return;
        };
        while self.in_flight < MAX_IN_FLIGHT {
            let Some((kind, path)) = self.queue.pop_front() else {
                return;
            };
            self.in_flight += 1;
            let sender = sender.clone();
            let ctx = ctx.clone();
            let key = (kind, path.clone());
            std::thread::spawn(move || {
                let image = decode_image(&path, kind);
                let _ = sender.send((key, image));
                ctx.request_repaint();
            });
        }
    }

    /// Returns a texture when ready, queueing the decode on first use.
    pub fn texture(
        &mut self,
        ctx: &egui::Context,
        path: &Path,
        kind: MediaKind,
    ) -> Option<egui::TextureHandle> {
        let key = (kind, path.to_path_buf());
        match self.entries.get(&key) {
            Some(entry) => match &entry.state {
                EntryState::Ready(texture) => return Some(texture.clone()),
                EntryState::Loading => return None,
                EntryState::Failed => {
                    if !path.is_file() {
                        return None;
                    }
                    // The file appeared after the first attempt: retry.
                    self.entries.insert(
                        key.clone(),
                        Entry {
                            state: EntryState::Loading,
                        },
                    );
                    self.queue.push_back(key);
                    self.pump(ctx);
                    return None;
                }
            },
            None => {}
        }
        let state = if path.is_file() {
            self.queue.push_back(key.clone());
            EntryState::Loading
        } else {
            EntryState::Failed
        };
        self.entries.insert(key, Entry { state });
        self.pump(ctx);
        None
    }

    pub fn pending_count(&self) -> usize {
        self.queue.len() + self.in_flight
    }
}

impl Default for SystemMediaCache {
    fn default() -> Self {
        Self::new()
    }
}

fn decode_image(path: &Path, kind: MediaKind) -> Option<egui::ColorImage> {
    let decoded = image::open(path).ok()?;
    let (max_width, max_height) = kind.max_size();
    let thumb = if decoded.width() > max_width || decoded.height() > max_height {
        decoded.thumbnail(max_width, max_height)
    } else {
        decoded
    }
    .to_rgba8();
    let size = [thumb.width() as usize, thumb.height() as usize];
    Some(egui::ColorImage::from_rgba_unmultiplied(
        size,
        thumb.as_raw(),
    ))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn media_path(folder: &str, name: &str) -> PathBuf {
        Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("data")
            .join("systems")
            .join(folder)
            .join(name)
    }

    #[test]
    fn bundled_artwork_decodes_and_respects_bounds() {
        if !media_path("logos", "nes.png").is_file() {
            eprintln!("skipping: rust/data/systems is a release asset");
            return;
        }
        let logo = decode_image(&media_path("logos", "nes.png"), MediaKind::Logo)
            .expect("logo decodes");
        let (max_w, max_h) = MediaKind::Logo.max_size();
        assert!(logo.width() as u32 <= max_w && logo.height() as u32 <= max_h);

        let background =
            decode_image(&media_path("backgrounds", "nes.png"), MediaKind::Background)
                .expect("background decodes");
        let (max_w, max_h) = MediaKind::Background.max_size();
        assert!(background.width() as u32 <= max_w && background.height() as u32 <= max_h);

        let image = decode_image(&media_path("images", "nes.png"), MediaKind::Image)
            .expect("device image decodes");
        let (max_w, max_h) = MediaKind::Image.max_size();
        assert!(image.width() as u32 <= max_w && image.height() as u32 <= max_h);
    }

    #[test]
    fn missing_file_is_not_an_image() {
        assert!(decode_image(Path::new("does-not-exist.png"), MediaKind::Logo).is_none());
    }
}
