#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

//! ROM Shelf merged edition — Rust core + the original web interface.
//!
//! The web interface is served from `www/` by the embedded HTTP server in
//! [`rom_shelf::native_server`]. Scans, downloads, torrents and file access
//! run natively in Rust and are exposed to the web UI through a small
//! same-origin bridge (`assets/native-bridge.js`).

use std::path::PathBuf;
use std::time::Duration;

use tao::{
    dpi::LogicalSize,
    event::{Event, WindowEvent},
    event_loop::{ControlFlow, EventLoop},
    window::WindowBuilder,
};
use wry::{NewWindowResponse, WebViewBuilder};

const DEFAULT_PORT: u16 = 41731;

fn main() {
    let args: Vec<String> = std::env::args().collect();
    let mut www: Option<PathBuf> = None;
    let mut port: u16 = DEFAULT_PORT;
    let mut no_window = false;
    let mut url_file: Option<PathBuf> = None;
    let mut index = 0;
    while index < args.len() {
        match args[index].as_str() {
            "--www" => {
                if let Some(value) = args.get(index + 1) {
                    www = Some(PathBuf::from(value));
                }
                index += 1;
            }
            "--port" => {
                if let Some(value) = args.get(index + 1) {
                    port = value.parse().unwrap_or(DEFAULT_PORT);
                }
                index += 1;
            }
            "--no-window" => no_window = true,
            "--url-file" => {
                if let Some(value) = args.get(index + 1) {
                    url_file = Some(PathBuf::from(value));
                }
                index += 1;
            }
            "--help" | "-h" => {
                println!("ROM Shelf {} — merged Rust core + web interface", rom_shelf::APP_VERSION);
                println!("  --www <dir>      web interface folder (default: www next to the exe)");
                println!("  --port <port>    local server port (default {DEFAULT_PORT})");
                println!("  --no-window      run only the local server");
                println!("  --url-file <f>   write the server URL to a file");
                return;
            }
            _ => {}
        }
        index += 1;
    }

    let Some(www) = www.or_else(find_www) else {
        fail("لم يُعثر على واجهة الويب (مجلد www) بجانب التطبيق. أعد تثبيت الحزمة كاملة.");
    };
    let www = www
        .canonicalize()
        .unwrap_or(www);
    // A stable port keeps the WebView2 origin stable, so IndexedDB settings
    // and the library survive restarts. If it is busy, fall back to a free
    // port rather than refusing to start.
    let mut server = None;
    let mut last_error = String::new();
    for candidate in std::iter::once(port).chain(port.wrapping_add(1)..port.wrapping_add(12)) {
        match rom_shelf::native_server::start(www.clone(), candidate) {
            Ok(running) => {
                server = Some(running);
                break;
            }
            Err(error) => last_error = error,
        }
    }
    let Some(server) = server else {
        fail(&format!("تعذّر بدء الخادم المحلي: {last_error}"));
    };
    let url = server.url.clone();
    if let Some(path) = url_file {
        let _ = std::fs::write(&path, &url);
    }
    println!("ROM Shelf {} — {}", rom_shelf::APP_VERSION, url);
    if no_window {
        loop {
            std::thread::sleep(Duration::from_secs(3600));
        }
    }

    let event_loop = EventLoop::new();
    let window = WindowBuilder::new()
        .with_title(format!("ROM Shelf — {}", rom_shelf::APP_VERSION))
        .with_inner_size(LogicalSize::new(1400.0, 880.0))
        .with_min_inner_size(LogicalSize::new(880.0, 600.0))
        .build(&event_loop)
        .expect("failed to create the application window");

    // Keep WebView2's profile (IndexedDB, localStorage, service worker) in a
    // stable folder under %APPDATA% instead of next to the executable, so
    // moving the portable folder or updating the app keeps the library.
    let data_dir = std::env::var_os("APPDATA")
        .or_else(|| std::env::var_os("HOME"))
        .map(PathBuf::from)
        .unwrap_or_else(std::env::temp_dir)
        .join("RomShelf")
        .join("WebView2");
    let _ = std::fs::create_dir_all(&data_dir);
    let mut web_context = wry::WebContext::new(Some(data_dir));
    let _webview = WebViewBuilder::new_with_web_context(&mut web_context)
        .with_url(url)
        .with_new_window_req_handler(|url, _features| {
            open_external(&url);
            NewWindowResponse::Deny
        })
        .with_download_started_handler(|url, target| {
            let filename = url
                .split('/')
                .last()
                .unwrap_or("download")
                .split('?')
                .next()
                .unwrap_or("download")
                .trim();
            let filename = if filename.is_empty() { "download" } else { filename };
            let downloads = default_downloads_dir();
            let _ = std::fs::create_dir_all(&downloads);
            *target = downloads.join(filename);
            true
        })
        .build(&window)
        .expect("failed to create the WebView2 window; make sure WebView2 Runtime is installed");

    event_loop.run(move |event, _, control_flow| {
        *control_flow = ControlFlow::Wait;
        if let Event::WindowEvent {
            event: WindowEvent::CloseRequested,
            ..
        } = event
        {
            *control_flow = ControlFlow::Exit;
        }
    });
}

fn find_www() -> Option<PathBuf> {
    let mut candidates = Vec::new();
    if let Some(value) = std::env::var_os("ROM_SHELF_WWW") {
        candidates.push(PathBuf::from(value));
    }
    if let Ok(exe) = std::env::current_exe() {
        if let Some(folder) = exe.parent() {
            candidates.push(folder.join("www"));
            candidates.push(folder.join("build").join("www"));
            if let Some(parent) = folder.parent() {
                candidates.push(parent.join("www"));
                candidates.push(parent.join("build").join("www"));
            }
        }
    }
    if let Ok(cwd) = std::env::current_dir() {
        candidates.push(cwd.join("www"));
        candidates.push(cwd.join("build").join("www"));
        candidates.push(cwd.join("web").join("www"));
    }
    candidates.into_iter().find(|candidate| candidate.is_dir())
}

fn fail(message: &str) -> ! {
    eprintln!("{message}");
    #[cfg(target_os = "windows")]
    {
        let _ = std::process::Command::new("msg")
            .arg(std::env::var("USERNAME").unwrap_or_default())
            .arg(message)
            .spawn();
    }
    std::process::exit(1);
}

fn default_downloads_dir() -> PathBuf {
    std::env::var_os("USERPROFILE")
        .or_else(|| std::env::var_os("HOME"))
        .map(PathBuf::from)
        .unwrap_or_else(std::env::temp_dir)
        .join("Downloads")
        .join("ROM Shelf")
}

fn open_external(url: &str) {
    if !(url.starts_with("http://") || url.starts_with("https://")) {
        return;
    }
    #[cfg(target_os = "windows")]
    {
        let _ = std::process::Command::new("cmd")
            .args(["/C", "start", ""])
            .arg(url)
            .spawn();
    }
    #[cfg(target_os = "macos")]
    {
        let _ = std::process::Command::new("open").arg(url).spawn();
    }
    #[cfg(all(not(target_os = "windows"), not(target_os = "macos")))]
    {
        let _ = std::process::Command::new("xdg-open").arg(url).spawn();
    }
}
