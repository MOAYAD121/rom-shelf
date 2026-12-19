//! ROM Shelf — Rust edition 8.0.0.
//!
//! The library logic (roots, scanning, filename metadata, persistence and HTTP
//! downloads) lives in this crate; [`ui`] renders it with egui/eframe.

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
