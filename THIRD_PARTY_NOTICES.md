# Third-party notices

ROM Shelf is released under the MIT License (see `LICENSE`). It also bundles or
depends on the following third-party components, each under its own license:

| Component | Where | License |
| --- | --- | --- |
| Vazirmatn font | `rust/assets/Vazirmatn-Regular.ttf` (OFL text in `rust/assets/OFL.txt`) | SIL Open Font License 1.1 |
| WebTorrent (browser bundle) | `assets/webtorrent.bundle.js` | MIT |
| Rust crates (`eframe`, `wry`, `tao`, `tiny_http`, `reqwest`, `librqbit`, `zip`, `flate2`, `image`, `walkdir`, `rfd`, `serde`, `tokio`, `getrandom`, `unicode-normalization`, `bytes`) | `rust/Cargo.toml` | MIT / Apache-2.0 (see each crate) |
| Capacitor (Android shell build tooling) | `build/android-app/` | MIT |

Metadata and artwork shown in the app are fetched at runtime from their
respective providers (SteamGridDB, TheGamesDB, LaunchBox, Libretro Thumbnails,
RetroAchievements and community catalogs). Their content remains the property
of its owners and is not redistributed by this repository.

Historical experimental folders (`ui/`, `download-engine/`, `assets/vendor/`)
were removed in 1.1.0; their licenses were MIT-compatible (shadcn/ui, Skiper
UI, threeui, WebTorrent, React, Tailwind CSS, esbuild, undici, basic-ftp).
