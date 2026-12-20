//! ROM Shelf — Rust core (1.1.0).
//!
//! The library logic (roots, scanning, filename metadata, persistence and HTTP
//! downloads) lives in this crate. The merged desktop binary
//! (`rom-shelf-unified`) serves the web UI through [`native_server`]; the
//! legacy egui view in [`ui`] is kept for the old `rom-shelf` binary.

pub mod achievements;
pub mod classics;
pub mod covers;
pub mod downloads;
pub mod media;
pub mod model;
pub mod naming;
pub mod scan;
pub mod saves;
pub mod sources;
pub mod store;
pub mod system_media;
pub mod systems;
pub mod systems_info;
pub mod torrents;
pub mod ui;

pub use model::APP_VERSION;

pub mod native_server;
