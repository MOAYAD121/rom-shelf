//! Local HTTP server for the merged edition.
//!
//! The web UI (the same HTML/CSS/JS used by the PWA and Electron builds) is
//! served from `www/` next to the executable, while the heavy work — recursive
//! library scans, HTTP downloads, BitTorrent, file access — runs natively in
//! this Rust process. A random per-launch token protects the API on localhost.

use std::fs::{self, File};
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;

use serde_json::{json, Value};
use tiny_http::{Header, Method, Response, Server, StatusCode};

use crate::downloads::DownloadManager;
use crate::model::APP_VERSION;
use crate::torrents::{TorrentManager, TorrentStatus};
use crate::systems;

/// Content-Security-Policy for every page the local host serves. Scripts are
/// restricted to the bundled app, images/media may come from HTTPS providers,
/// and the YouTube player stays the only allowed frame source.
const CONTENT_SECURITY_POLICY: &str = "default-src 'self'; script-src 'self' https://www.youtube.com https://www.youtube-nocookie.com; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https:; media-src 'self' blob: https:; frame-src https://www.youtube.com https://www.youtube-nocookie.com; connect-src 'self' https: wss: ws: blob:; font-src 'self' data:; worker-src 'self'; manifest-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'";

#[derive(Clone)]
pub struct NativeState {
    www: PathBuf,
    token: String,
    /// Host header values this loopback server accepts. Rejecting other Host
    /// values blocks DNS-rebinding attacks that resolve an attacker domain to
    /// 127.0.0.1 and then talk to this port with their own host name.
    allowed_hosts: Vec<String>,
    downloads: DownloadManager,
    torrents: TorrentManager,
}

#[derive(Clone, Debug, serde::Serialize)]
struct ScannedFile {
    path: String,
    filename: String,
    size: u64,
    modified: u64,
}

pub struct RunningServer {
    pub url: String,
    pub token: String,
    pub state: NativeState,
}

/// Starts the HTTP server on `127.0.0.1`. `port == 0` picks a free port.
pub fn start(www: PathBuf, port: u16) -> Result<RunningServer, String> {
    if !www.is_dir() {
        return Err(format!(
            "web interface folder not found: {}",
            www.display()
        ));
    }
    let server = Server::http(("127.0.0.1", port))
        .map_err(|error| format!("failed to start local server: {error}"))?;
    let actual_port = server
        .server_addr()
        .to_ip()
        .map(|address| address.port())
        .ok_or_else(|| "local server did not expose an IP address".to_string())?;
    let token = random_token();
    let state = NativeState {
        www,
        token: token.clone(),
        allowed_hosts: vec![
            format!("127.0.0.1:{actual_port}"),
            format!("localhost:{actual_port}"),
            format!("[::1]:{actual_port}"),
        ],
        downloads: DownloadManager::new(),
        torrents: TorrentManager::new(),
    };
    let loop_state = state.clone();
    std::thread::Builder::new()
        .name("rom-shelf-http".into())
        .spawn(move || {
            for request in server.incoming_requests() {
                let request_state = loop_state.clone();
                std::thread::spawn(move || {
                    let _ = handle_request(request, request_state);
                });
            }
        })
        .map_err(|error| format!("failed to start HTTP thread: {error}"))?;
    Ok(RunningServer {
        url: format!("http://127.0.0.1:{actual_port}/"),
        token,
        state,
    })
}

fn random_token() -> String {
    let mut bytes = [0u8; 16];
    let _ = getrandom::getrandom(&mut bytes);
    bytes.iter().map(|byte| format!("{byte:02x}")).collect()
}

fn header(name: &str, value: &str) -> Header {
    Header::from_bytes(name.as_bytes(), value.as_bytes())
        .expect("static header names and ASCII values are valid")
}

fn content_type_for(path: &Path) -> &'static str {
    match path
        .extension()
        .and_then(|ext| ext.to_str())
        .map(|ext| ext.to_ascii_lowercase())
        .as_deref()
    {
        Some("html") => "text/html; charset=utf-8",
        Some("js") | Some("mjs") => "application/javascript; charset=utf-8",
        Some("css") => "text/css; charset=utf-8",
        Some("json") | Some("webmanifest") => "application/json; charset=utf-8",
        Some("svg") => "image/svg+xml",
        Some("png") => "image/png",
        Some("jpg") | Some("jpeg") => "image/jpeg",
        Some("webp") => "image/webp",
        Some("ico") => "image/x-icon",
        Some("woff2") => "font/woff2",
        Some("woff") => "font/woff",
        Some("ttf") => "font/ttf",
        _ => "application/octet-stream",
    }
}

fn percent_decode(input: &str) -> String {
    let bytes = input.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut index = 0;
    while index < bytes.len() {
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

fn query_value(query: &str, key: &str) -> Option<String> {
    for part in query.split('&') {
        let (name, value) = part.split_once('=').unwrap_or((part, ""));
        if name == key {
            return Some(percent_decode(value));
        }
    }
    None
}

fn json_response(value: Value, status: u16) -> Response<std::io::Cursor<Vec<u8>>> {
    let body = serde_json::to_vec(&value).unwrap_or_else(|_| b"{}".to_vec());
    Response::from_data(body)
        .with_status_code(StatusCode(status))
        .with_header(header("Content-Type", "application/json; charset=utf-8"))
        .with_header(header("Cache-Control", "no-store"))
        .with_header(header("X-Content-Type-Options", "nosniff"))
        .with_header(header("Referrer-Policy", "no-referrer"))
}

fn error_response(message: &str, status: u16) -> Response<std::io::Cursor<Vec<u8>>> {
    json_response(json!({ "error": message }), status)
}

/// Constant-time byte comparison so token checks do not leak matching prefixes.
fn constant_time_eq(left: &str, right: &str) -> bool {
    let a = left.as_bytes();
    let b = right.as_bytes();
    let mut diff = a.len() ^ b.len();
    let max = a.len().max(b.len());
    for index in 0..max {
        let x = a.get(index).copied().unwrap_or(0);
        let y = b.get(index).copied().unwrap_or(0);
        diff |= (x ^ y) as usize;
    }
    diff == 0
}

fn host_is_allowed(host: &str, allowed_hosts: &[String]) -> bool {
    let host = host.trim();
    allowed_hosts
        .iter()
        .any(|allowed| allowed.eq_ignore_ascii_case(host))
}

/// A request is same-origin when its Host header is one of our loopback
/// authorities and, if an Origin header is present, it equals `http://<Host>`.
fn request_is_same_origin(
    host: Option<&str>,
    origin: Option<&str>,
    fetch_site: Option<&str>,
    allowed_hosts: &[String],
) -> bool {
    let Some(host) = host.map(str::trim).filter(|value| !value.is_empty()) else {
        return false;
    };
    if !host_is_allowed(host, allowed_hosts) {
        return false;
    }
    if let Some(site) = fetch_site.map(str::trim) {
        if site.eq_ignore_ascii_case("cross-site") {
            return false;
        }
    }
    match origin.map(str::trim).filter(|value| !value.is_empty()) {
        Some(origin) => origin.eq_ignore_ascii_case(&format!("http://{host}")),
        None => true,
    }
}

fn header_value(request: &tiny_http::Request, name: &'static str) -> Option<String> {
    request
        .headers()
        .iter()
        .find(|candidate| candidate.field.equiv(name))
        .map(|candidate| candidate.value.as_str().to_string())
}

fn has_valid_token(request: &tiny_http::Request, token: &str) -> bool {
    request.headers().iter().any(|candidate| {
        candidate.field.equiv("x-romshelf-token")
            && constant_time_eq(candidate.value.as_str(), token)
    })
}


fn read_json_body(request: &mut tiny_http::Request) -> Result<Value, String> {
    let mut body = String::new();
    request
        .as_reader()
        .read_to_string(&mut body)
        .map_err(|error| format!("failed to read request: {error}"))?;
    if body.trim().is_empty() {
        return Ok(json!({}));
    }
    serde_json::from_str(&body).map_err(|error| format!("invalid JSON body: {error}"))
}

fn launchbox_root() -> PathBuf {
    std::env::var_os("LAUNCHBOX_DIR")
        .filter(|value| !value.is_empty())
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from(r"E:\LaunchBox"))
}

/// `fs::canonicalize` adds the `\\?\` verbatim prefix on Windows. Strip it
/// before handing paths to the web UI (the Rust fs layer accepts both forms,
/// but the plain form is what users see and what existing roots store).
fn display_path(path: &Path) -> String {
    let text = path.to_string_lossy().to_string();
    if let Some(rest) = text.strip_prefix(r"\\?\UNC\") {
        return format!(r"\\{}", rest);
    }
    text.strip_prefix(r"\\?\").map(str::to_string).unwrap_or(text)
}

fn launchbox_media_dir(kind: &str) -> Option<PathBuf> {
    let root = launchbox_root();
    match kind {
        "logo" => Some(
            root.join("Images")
                .join("Media Packs")
                .join("Platform Clear Logos")
                .join("Nostalgic Platform Clear Logos")
                .join("Platforms"),
        ),
        "icon" => Some(
            root.join("Images")
                .join("Media Packs")
                .join("Platform Icons")
                .join("Nostalgic Platform Icons")
                .join("Platforms"),
        ),
        _ => None,
    }
}

fn launchbox_media_response(query: &str) -> Option<ApiResponse> {
    let kind = query_value(query, "kind")?;
    let file_name = query_value(query, "file")?;
    if file_name.is_empty()
        || file_name.contains('/')
        || file_name.contains('\\')
        || file_name.contains(':')
        || file_name.contains("..")
    {
        return None;
    }
    let directory = launchbox_media_dir(&kind)?;
    let base = fs::canonicalize(&directory).ok()?;
    let candidate = directory.join(&file_name);
    let resolved = fs::canonicalize(&candidate).ok()?;
    if !resolved.starts_with(&base) || !resolved.is_file() {
        return None;
    }
    let file = File::open(&resolved).ok()?;
    Some(ApiResponse::File(
        Response::from_file(file)
            .with_header(header("Content-Type", content_type_for(&resolved)))
            .with_header(header("Cache-Control", "public, max-age=3600"))
            .with_header(header("X-Content-Type-Options", "nosniff")),
    ))
}

fn handle_request(
    mut request: tiny_http::Request,
    state: NativeState,
) -> Result<(), Box<dyn std::error::Error + Send + Sync>> {
    let method = request.method().clone();
    let raw_url = request.url().to_string();
    let (path, query) = raw_url.split_once('?').unwrap_or((&raw_url, ""));
    let path = path.to_string();

    // Same-origin gate: rejects DNS-rebinding (foreign Host), cross-site
    // navigations/subresources and foreign Origin headers before any handler
    // runs. The per-launch token is only the second line of defence.
    let host = header_value(&request, "host");
    let origin = header_value(&request, "origin");
    let fetch_site = header_value(&request, "sec-fetch-site");
    if !request_is_same_origin(
        host.as_deref(),
        origin.as_deref(),
        fetch_site.as_deref(),
        &state.allowed_hosts,
    ) {
        request.respond(error_response("forbidden", 403))?;
        return Ok(());
    }

    if path == "/assets/native-config.js" && method == Method::Get {
        let program_dir = state
            .www
            .parent()
            .map(Path::to_path_buf)
            .unwrap_or_else(|| state.www.clone());
        let games_dir = program_dir.join("games");
        let config = json!({
            "available": true,
            "token": state.token,
            "version": APP_VERSION,
            "programDir": display_path(&program_dir),
            "gamesDir": display_path(&games_dir)
        });
        let script = format!("window.ROM_SHELF_NATIVE = {config};\n");
        let response = Response::from_string(script)
            .with_header(header("Content-Type", "application/javascript; charset=utf-8"))
            .with_header(header("Cache-Control", "no-store"))
            .with_header(header("X-Content-Type-Options", "nosniff"))
            .with_header(header("Referrer-Policy", "no-referrer"));
        request.respond(response)?;
        return Ok(());
    }

    // Local LaunchBox media (clear logos / platform icons). `<img>` requests
    // cannot send the native token header, so this one read-only endpoint also
    // accepts the per-launch token as a query parameter.
    if path == "/api/native/launchbox-media" && method == Method::Get {
        let query_token = query_value(query, "token").unwrap_or_default();
        if !has_valid_token(&request, &state.token) && !constant_time_eq(&query_token, &state.token) {
            request.respond(error_response("forbidden", 403))?;
            return Ok(());
        }
        let Some(response) = launchbox_media_response(query) else {
            request.respond(error_response("not found", 404))?;
            return Ok(());
        };
        match response {
            ApiResponse::Json(value, status) => request.respond(json_response(value, status))?,
            ApiResponse::File(response) => request.respond(response)?,
        }
        return Ok(());
    }

    if path.starts_with("/api/") {
        if !has_valid_token(&request, &state.token) {
            request.respond(error_response("forbidden", 403))?;
            return Ok(());
        }
        let Some(response) = handle_api(&mut request, &method, &path, query, &state) else {
            request.respond(error_response("not found", 404))?;
            return Ok(());
        };
        match response {
            ApiResponse::Json(value, status) => request.respond(json_response(value, status))?,
            ApiResponse::File(response) => request.respond(response)?,
        }
        return Ok(());
    }

    if method != Method::Get && method != Method::Head {
        request.respond(error_response("method not allowed", 405))?;
        return Ok(());
    }
    let relative = percent_decode(path.trim_start_matches('/'));
    let fallback = relative.is_empty();
    let relative = if fallback { "index.html".to_string() } else { relative };
    if relative.starts_with('/')
        || relative.starts_with('\\')
        || relative.contains(':')
        || relative.split('/').any(|part| part == "..")
    {
        request.respond(error_response("forbidden", 403))?;
        return Ok(());
    }
    let candidate = state.www.join(relative.replace('/', std::path::MAIN_SEPARATOR_STR));
    let base = fs::canonicalize(&state.www).unwrap_or_else(|_| state.www.clone());
    let resolved = fs::canonicalize(&candidate).unwrap_or_else(|_| candidate.clone());
    if !resolved.starts_with(&base) || !candidate.is_file() {
        request.respond(error_response("not found", 404))?;
        return Ok(());
    }
    let file = File::open(&candidate)?;
    let no_cache = candidate
        .file_name()
        .and_then(|name| name.to_str())
        .is_some_and(|name| name == "index.html" || name == "sw.js" || name == "native-config.js");
    let response = Response::from_file(file)
        .with_header(header("Content-Type", content_type_for(&candidate)))
        .with_header(header(
            "Cache-Control",
            if no_cache { "no-store" } else { "public, max-age=3600" },
        ))
        .with_header(header("Content-Security-Policy", CONTENT_SECURITY_POLICY))
        .with_header(header(
            "Permissions-Policy",
            "camera=(), microphone=(), geolocation=()",
        ))
        .with_header(header("Referrer-Policy", "no-referrer"))
        .with_header(header("X-Frame-Options", "DENY"))
        .with_header(header("X-Content-Type-Options", "nosniff"));
    request.respond(response)?;
    Ok(())
}

enum ApiResponse {
    Json(Value, u16),
    File(Response<File>),
}

fn handle_api(
    request: &mut tiny_http::Request,
    method: &Method,
    path: &str,
    query: &str,
    state: &NativeState,
) -> Option<ApiResponse> {
    if *method == Method::Get && path == "/api/native/status" {
        return Some(ApiResponse::Json(
            json!({
                "ok": true,
                "version": APP_VERSION,
                "platform": std::env::consts::OS,
                "capabilities": ["pick-folder", "scan", "downloads", "torrents", "open", "file", "list-folders", "launchbox-media"]
            }),
            200,
        ));
    }
    if *method == Method::Post && path == "/api/native/pick-folder" {
        let result = rfd::FileDialog::new().pick_folder();
        let value = match result {
            Some(folder) => json!({
                "path": folder.to_string_lossy(),
                "name": folder.file_name().map(|name| name.to_string_lossy().to_string()).unwrap_or_default(),
            }),
            None => json!({ "cancelled": true }),
        };
        return Some(ApiResponse::Json(value, 200));
    }
    if *method == Method::Post && path == "/api/native/write-file" {
        let Some(target) = query_value(query, "path") else {
            return Some(ApiResponse::Json(json!({ "error": "missing path" }), 400));
        };
        let overwrite = query_value(query, "overwrite").as_deref() == Some("1");
        let mut bytes = Vec::new();
        if let Err(error) = request.as_reader().read_to_end(&mut bytes) {
            return Some(ApiResponse::Json(
                json!({ "error": format!("failed to read body: {error}") }),
                400,
            ));
        }
        let target = PathBuf::from(&target);
        let final_path = unique_target(&target, overwrite);
        if let Some(parent) = final_path.parent() {
            if let Err(error) = fs::create_dir_all(parent) {
                return Some(ApiResponse::Json(
                    json!({ "error": format!("failed to create folder: {error}") }),
                    400,
                ));
            }
        }
        return match fs::write(&final_path, &bytes) {
            Ok(()) => Some(ApiResponse::Json(
                json!({ "path": final_path.to_string_lossy(), "size": bytes.len() }),
                200,
            )),
            Err(error) => Some(ApiResponse::Json(
                json!({ "error": format!("failed to write file: {error}") }),
                400,
            )),
        };
    }
    if *method == Method::Post && path == "/api/native/extract" {
        let body = read_json_body(request).ok()?;
        let archive = body.get("path").and_then(Value::as_str).unwrap_or("").trim();
        let destination = body.get("destination").and_then(Value::as_str).unwrap_or("").trim();
        let overwrite = body.get("overwrite").and_then(Value::as_bool).unwrap_or(false);
        if archive.is_empty() || destination.is_empty() {
            return Some(ApiResponse::Json(
                json!({ "error": "missing path or destination" }),
                400,
            ));
        }
        return match extract_archive(Path::new(archive), Path::new(destination), overwrite) {
            Ok(result) => Some(ApiResponse::Json(result, 200)),
            Err(error) => Some(ApiResponse::Json(json!({ "error": error }), 400)),
        };
    }
    if *method == Method::Post && path == "/api/native/scan" {
        let body = read_json_body(request).ok()?;
        let root = body.get("path").and_then(Value::as_str).unwrap_or("").trim();
        if root.is_empty() {
            return Some(ApiResponse::Json(json!({ "error": "missing path" }), 400));
        }
        return match scan_native(Path::new(root)) {
            Ok(files) => Some(ApiResponse::Json(
                json!({ "files": files, "count": files.len() }),
                200,
            )),
            Err(error) => Some(ApiResponse::Json(json!({ "error": error }), 400)),
        };
    }
    if *method == Method::Post && path == "/api/native/list-folders" {
        let body = read_json_body(request).ok()?;
        let root = body.get("path").and_then(Value::as_str).unwrap_or("").trim();
        if root.is_empty() {
            return Some(ApiResponse::Json(json!({ "error": "missing path" }), 400));
        }
        return match list_subfolders(Path::new(root)) {
            Ok(folders) => Some(ApiResponse::Json(json!({ "folders": folders }), 200)),
            Err(error) => Some(ApiResponse::Json(json!({ "error": error }), 400)),
        };
    }
    if *method == Method::Post && path == "/api/native/open" {
        let body = read_json_body(request).ok()?;
        let target = body.get("path").and_then(Value::as_str).unwrap_or("").trim();
        if target.is_empty() {
            return Some(ApiResponse::Json(json!({ "error": "missing path" }), 400));
        }
        return match open_path(Path::new(target)) {
            Ok(()) => Some(ApiResponse::Json(json!({ "ok": true }), 200)),
            Err(error) => Some(ApiResponse::Json(json!({ "error": error }), 400)),
        };
    }
    if *method == Method::Get && path == "/api/native/file" {
        let Some(target) = query_value(query, "path") else {
            return Some(ApiResponse::Json(json!({ "error": "missing path" }), 400));
        };
        let target = PathBuf::from(target);
        if !target.is_file() {
            return Some(ApiResponse::Json(json!({ "error": "file not found" }), 404));
        }
        return match File::open(&target) {
            Ok(file) => Some(ApiResponse::File(
                Response::from_file(file)
                    .with_header(header("Content-Type", content_type_for(&target)))
                    .with_header(header("Cache-Control", "no-store")),
            )),
            Err(error) => Some(ApiResponse::Json(
                json!({ "error": format!("failed to open file: {error}") }),
                500,
            )),
        };
    }
    if *method == Method::Post && path == "/api/native/download/start" {
        let body = read_json_body(request).ok()?;
        let url = body.get("url").and_then(Value::as_str).unwrap_or("").trim();
        let directory = body.get("directory").and_then(Value::as_str).unwrap_or("").trim();
        let filename = body.get("filename").and_then(Value::as_str).unwrap_or("").trim();
        if !(url.starts_with("http://") || url.starts_with("https://")) {
            return Some(ApiResponse::Json(json!({ "error": "unsupported URL" }), 400));
        }
        if directory.is_empty() {
            return Some(ApiResponse::Json(json!({ "error": "missing directory" }), 400));
        }
        let _ = fs::create_dir_all(directory);
        let filename = if filename.is_empty() { None } else { Some(filename) };
        return match state.downloads.start(url, Path::new(directory), filename) {
            Some(id) => Some(ApiResponse::Json(json!({ "id": id }), 200)),
            None => Some(ApiResponse::Json(json!({ "error": "failed to start download" }), 400)),
        };
    }
    if *method == Method::Get && path == "/api/native/download/list" {
        let jobs: Vec<Value> = state
            .downloads
            .views()
            .iter()
            .map(|view| {
                json!({
                    "id": view.id,
                    "url": view.url,
                    "filename": view.filename,
                    "directory": view.directory,
                    "status": view.status.as_str(),
                    "downloaded": view.downloaded,
                    "total": view.total,
                    "speed_bps": view.speed_bps,
                    "error": view.error,
                    "finished_path": view.finished_path,
                    "percent": view.percent(),
                })
            })
            .collect();
        return Some(ApiResponse::Json(json!({ "jobs": jobs }), 200));
    }
    if *method == Method::Post && path == "/api/native/download/cancel" {
        let body = read_json_body(request).ok()?;
        if let Some(id) = body.get("id").and_then(Value::as_str) {
            state.downloads.cancel(id);
        }
        return Some(ApiResponse::Json(json!({ "ok": true }), 200));
    }
    if *method == Method::Post && path == "/api/native/download/remove" {
        let body = read_json_body(request).ok()?;
        if let Some(id) = body.get("id").and_then(Value::as_str) {
            state.downloads.remove(id);
        }
        return Some(ApiResponse::Json(json!({ "ok": true }), 200));
    }
    if *method == Method::Post && path == "/api/native/download/clear-finished" {
        state.downloads.clear_finished();
        return Some(ApiResponse::Json(json!({ "ok": true }), 200));
    }
    if *method == Method::Post && path == "/api/native/torrent/start" {
        let body = read_json_body(request).ok()?;
        let directory = body.get("directory").and_then(Value::as_str).unwrap_or("").trim();
        if directory.is_empty() {
            return Some(ApiResponse::Json(json!({ "error": "missing directory" }), 400));
        }
        let directory = Path::new(directory);
        let _ = fs::create_dir_all(directory);
        if let Some(magnet) = body.get("magnet").and_then(Value::as_str) {
            if !magnet.starts_with("magnet:?") {
                return Some(ApiResponse::Json(json!({ "error": "unsupported magnet" }), 400));
            }
            return match state.torrents.add(magnet, directory) {
                Some(id) => Some(ApiResponse::Json(json!({ "id": id }), 200)),
                None => Some(ApiResponse::Json(json!({ "error": "failed to add torrent" }), 400)),
            };
        }
        if let Some(url) = body.get("torrent_url").and_then(Value::as_str) {
            if !(url.starts_with("http://") || url.starts_with("https://")) {
                return Some(ApiResponse::Json(json!({ "error": "unsupported torrent URL" }), 400));
            }
            let client = reqwest::blocking::Client::builder()
                .user_agent(concat!("ROM Shelf/", env!("CARGO_PKG_VERSION")))
                .timeout(std::time::Duration::from_secs(40))
                .build();
            let result = client.and_then(|client| client.get(url).send().and_then(|response| response.error_for_status()))
                .and_then(|response| response.bytes().map(|bytes| bytes.to_vec()));
            return match result {
                Ok(bytes) => {
                    let fallback = url
                        .split('/')
                        .last()
                        .unwrap_or("torrent")
                        .split('?')
                        .next()
                        .unwrap_or("torrent");
                    match state.torrents.add_bytes(bytes, directory, fallback) {
                        Some(id) => Some(ApiResponse::Json(json!({ "id": id }), 200)),
                        None => Some(ApiResponse::Json(json!({ "error": "empty torrent file" }), 400)),
                    }
                }
                Err(error) => Some(ApiResponse::Json(
                    json!({ "error": format!("failed to fetch torrent: {error}") }),
                    400,
                )),
            };
        }
        return Some(ApiResponse::Json(json!({ "error": "missing magnet or torrent_url" }), 400));
    }
    if *method == Method::Get && path == "/api/native/torrent/list" {
        let jobs: Vec<Value> = state
            .torrents
            .views()
            .iter()
            .map(|view| {
                json!({
                    "id": view.id,
                    "name": view.name,
                    "status": torrent_status_str(view.status),
                    "downloaded": view.downloaded,
                    "total": view.total,
                    "speed_bps": view.speed_bps,
                    "peers": view.peers,
                    "seeds": view.seeds,
                    "error": view.error,
                    "output": view.output,
                    "percent": view.percent(),
                })
            })
            .collect();
        return Some(ApiResponse::Json(json!({ "jobs": jobs }), 200));
    }
    if *method == Method::Post
        && (path == "/api/native/torrent/pause"
            || path == "/api/native/torrent/resume"
            || path == "/api/native/torrent/cancel"
            || path == "/api/native/torrent/remove")
    {
        let body = read_json_body(request).ok()?;
        if let Some(id) = body.get("id").and_then(Value::as_str) {
            match path {
                "/api/native/torrent/pause" => state.torrents.pause(id),
                "/api/native/torrent/resume" => state.torrents.resume(id),
                "/api/native/torrent/cancel" => state.torrents.cancel(id),
                _ => state.torrents.remove(id),
            }
        }
        return Some(ApiResponse::Json(json!({ "ok": true }), 200));
    }
    None
}

fn torrent_status_str(status: TorrentStatus) -> &'static str {
    match status {
        TorrentStatus::Queued => "queued",
        TorrentStatus::Downloading => "downloading",
        TorrentStatus::Paused => "paused",
        TorrentStatus::Completed => "done",
        TorrentStatus::Failed => "error",
        TorrentStatus::Cancelled => "cancelled",
    }
}

fn unique_target(path: &Path, overwrite: bool) -> PathBuf {
    if overwrite || !path.exists() {
        return path.to_path_buf();
    }
    let parent = path.parent().map(Path::to_path_buf).unwrap_or_default();
    let stem = path
        .file_stem()
        .map(|value| value.to_string_lossy().to_string())
        .unwrap_or_else(|| "file".to_string());
    let extension = path
        .extension()
        .map(|value| format!(".{}", value.to_string_lossy()))
        .unwrap_or_default();
    for counter in 2..1000 {
        let candidate = parent.join(format!("{stem} ({counter}){extension}"));
        if !candidate.exists() {
            return candidate;
        }
    }
    parent.join(format!("{stem}-{}{extension}", crate::model::now_ms()))
}

fn extract_archive(archive: &Path, destination: &Path, overwrite: bool) -> Result<Value, String> {
    if !archive.is_file() {
        return Err(format!("archive not found: {}", archive.display()));
    }
    fs::create_dir_all(destination).map_err(|error| format!("failed to create folder: {error}"))?;
    let filename = archive
        .file_name()
        .map(|value| value.to_string_lossy().to_lowercase())
        .unwrap_or_default();
    if filename.ends_with(".zip") {
        let file = File::open(archive).map_err(|error| format!("failed to open archive: {error}"))?;
        let mut zip =
            zip::ZipArchive::new(file).map_err(|error| format!("not a valid ZIP archive: {error}"))?;
        let mut extracted = 0u64;
        let mut skipped = 0u64;
        let mut errors: Vec<String> = Vec::new();
        for index in 0..zip.len() {
            let mut entry = match zip.by_index(index) {
                Ok(entry) => entry,
                Err(error) => {
                    errors.push(error.to_string());
                    continue;
                }
            };
            if entry.is_dir() {
                continue;
            }
            let Some(relative) = entry.enclosed_name().map(|path| path.to_path_buf()) else {
                errors.push(format!("unsafe path: {}", entry.name()));
                continue;
            };
            let target = destination.join(&relative);
            if target.exists() && !overwrite {
                skipped += 1;
                continue;
            }
            if let Some(parent) = target.parent() {
                if let Err(error) = fs::create_dir_all(parent) {
                    errors.push(format!("{}: {error}", relative.display()));
                    continue;
                }
            }
            match File::create(&target) {
                Ok(mut output) => {
                    if let Err(error) = std::io::copy(&mut entry, &mut output) {
                        errors.push(format!("{}: {error}", relative.display()));
                    } else {
                        extracted += 1;
                    }
                }
                Err(error) => errors.push(format!("{}: {error}", relative.display())),
            }
        }
        return Ok(json!({
            "extracted": extracted,
            "skipped": skipped,
            "errors": errors,
            "destination": destination.to_string_lossy(),
        }));
    }
    if filename.ends_with(".gz") {
        let input = File::open(archive).map_err(|error| format!("failed to open archive: {error}"))?;
        let mut decoder = flate2::read::GzDecoder::new(input);
        let stem = archive
            .file_stem()
            .map(|value| value.to_string_lossy().to_string())
            .unwrap_or_else(|| "extracted".to_string());
        let target = destination.join(stem);
        if target.exists() && !overwrite {
            return Ok(json!({
                "extracted": 0,
                "skipped": 1,
                "errors": [],
                "destination": destination.to_string_lossy(),
            }));
        }
        let mut output =
            File::create(&target).map_err(|error| format!("failed to create file: {error}"))?;
        std::io::copy(&mut decoder, &mut output).map_err(|error| format!("gzip error: {error}"))?;
        return Ok(json!({
            "extracted": 1,
            "skipped": 0,
            "errors": [],
            "destination": destination.to_string_lossy(),
        }));
    }
    Err("unsupported archive format".to_string())
}

fn scan_native(root: &Path) -> Result<Vec<ScannedFile>, String> {
    if !root.is_dir() {
        return Err(format!("folder not found: {}", root.display()));
    }
    let files = std::sync::Arc::new(std::sync::Mutex::new(Vec::<ScannedFile>::new()));
    let sink = files.clone();
    // Mirror the web scanner's folder filter so metadata folders are skipped.
    for entry in walkdir::WalkDir::new(root)
        .follow_links(false)
        .max_depth(10)
        .into_iter()
        .filter_entry(|entry| {
            if entry.depth() == 0 {
                return true;
            }
            let name = entry.file_name().to_string_lossy().to_lowercase();
            if name.starts_with('.') {
                return false;
            }
            if entry.file_type().is_dir() && is_media_dir(&name) {
                return false;
            }
            true
        })
        .filter_map(Result::ok)
    {
        if !entry.file_type().is_file() {
            continue;
        }
        let filename = entry.file_name().to_string_lossy().to_string();
        if !is_native_game_file(&filename) {
            continue;
        }
        let Ok(metadata) = entry.metadata() else {
            continue;
        };
        let relative = entry
            .path()
            .strip_prefix(root)
            .map(|path| {
                path.components()
                    .map(|part| part.as_os_str().to_string_lossy().to_string())
                    .collect::<Vec<_>>()
                    .join("/")
            })
            .unwrap_or_default();
        let modified = metadata
            .modified()
            .ok()
            .and_then(|time| time.duration_since(UNIX_EPOCH).ok())
            .map(|duration| duration.as_millis() as u64)
            .unwrap_or(0);
        if let Ok(mut list) = sink.lock() {
            list.push(ScannedFile {
                path: relative,
                filename,
                size: metadata.len(),
                modified,
            });
        }
    }
    let mut list = files.lock().map(|list| list.clone()).unwrap_or_default();
    list.sort_by(|left, right| left.path.to_lowercase().cmp(&right.path.to_lowercase()));
    Ok(list)
}

fn is_media_dir(name: &str) -> bool {
    matches!(
        name,
        "media"
            | "images"
            | "image"
            | "videos"
            | "video"
            | "manuals"
            | "manual"
            | "downloaded_images"
            | "downloaded_videos"
            | "miximages"
            | "marquees"
            | "wheel"
            | "wheels"
            | "fanart"
            | "screenshots"
            | "screenshot"
            | "covers"
            | "boxart"
            | "box2d"
            | "box3d"
            | "snap"
            | "titles"
            | "banners"
            | "artwork"
            | "thumbnails"
            | "thumbs"
            | "cheats"
            | "patches"
            | "carts"
            | "gamelist.xml"
            | "$recycle.bin"
            | "system volume information"
            | "node_modules"
            | "git"
            | "svn"
            | "__macosx"
    )
}

fn is_native_game_file(name: &str) -> bool {
    let lower = name.to_lowercase();
    if lower.ends_with(".p8.png") {
        return true;
    }
    let Some(ext) = lower.rsplit_once('.').map(|(_, ext)| ext) else {
        return false;
    };
    if matches!(
        ext,
        "sav" | "srm" | "state" | "mcr" | "mcd" | "mrx" | "sra" | "sps" | "dat" | "psv" | "gci"
            | "gcs" | "sav1" | "sav2" | "sav3" | "srm1" | "cht" | "cheat" | "cheats"
    ) {
        return true;
    }
    systems::is_known_extension(ext) || systems::is_archive_ext(ext)
}

fn list_subfolders(root: &Path) -> Result<Vec<String>, String> {
    let mut names = Vec::new();
    for entry in fs::read_dir(root).map_err(|error| format!("failed to read folder: {error}"))? {
        let entry = entry.map_err(|error| error.to_string())?;
        let name = entry.file_name().to_string_lossy().to_string();
        if name.starts_with('.') {
            continue;
        }
        if entry.file_type().map(|kind| kind.is_dir()).unwrap_or(false) {
            names.push(name);
        }
    }
    names.sort_by_key(|name| name.to_lowercase());
    Ok(names)
}

fn open_path(path: &Path) -> Result<(), String> {
    if !path.exists() {
        return Err(format!("path not found: {}", path.display()));
    }
    #[cfg(target_os = "windows")]
    {
        let status = if path.is_dir() {
            std::process::Command::new("explorer").arg(path).spawn()
        } else {
            let target = path.to_string_lossy().to_string();
            std::process::Command::new("cmd")
                .args(["/C", "start", ""])
                .arg(target)
                .spawn()
        };
        status
            .map(|_| ())
            .map_err(|error| format!("failed to open path: {error}"))
    }
    #[cfg(not(target_os = "windows"))]
    {
        let program = if cfg!(target_os = "macos") { "open" } else { "xdg-open" };
        std::process::Command::new(program)
            .arg(path)
            .spawn()
            .map(|_| ())
            .map_err(|error| format!("failed to open path: {error}"))
    }
}

#[allow(dead_code)]
fn unused_job_status_helper() {
    // Kept to make sure the status string mapping elsewhere stays in sync.
    let _ = crate::downloads::JobStatus::Done.as_str();
}

impl NativeState {
    pub fn base_url(&self) -> String {
        // The token page is served from the same origin; this helper is used
        // only by tests/tools that need the path of the web folder.
        self.www.to_string_lossy().to_string()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn scratch(name: &str) -> PathBuf {
        let path = std::env::temp_dir().join(format!("rom-shelf-native-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&path);
        fs::create_dir_all(&path).unwrap();
        path
    }

    #[test]
    fn native_scan_filters_games_and_skips_media_folders() {
        let root = scratch("scan");
        fs::create_dir_all(root.join("snes")).unwrap();
        fs::create_dir_all(root.join("media")).unwrap();
        fs::create_dir_all(root.join("saves")).unwrap();
        fs::create_dir_all(root.join(".hidden")).unwrap();
        fs::write(root.join("snes").join("Game (USA).sfc"), b"rom").unwrap();
        fs::write(root.join("saves").join("game.srm"), b"save").unwrap();
        fs::write(root.join("media").join("cover.png"), b"art").unwrap();
        fs::write(root.join("notes.txt"), b"text").unwrap();
        fs::write(root.join(".hidden").join("hidden.nes"), b"rom").unwrap();

        let files = scan_native(&root).expect("scan");
        let paths: Vec<&str> = files.iter().map(|file| file.path.as_str()).collect();
        assert!(paths.contains(&"snes/Game (USA).sfc"));
        assert!(paths.contains(&"saves/game.srm"));
        assert!(!paths.iter().any(|path| path.starts_with("media/")));
        assert!(!paths.iter().any(|path| path.ends_with("notes.txt")));
        assert!(!paths.iter().any(|path| path.contains(".hidden")));
        assert_eq!(files.len(), 2);
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn unique_target_renames_existing_files() {
        let root = scratch("unique");
        let target = root.join("game.zip");
        fs::write(&target, b"first").unwrap();
        assert_eq!(unique_target(&target, true), target);
        assert_eq!(unique_target(&target, false), root.join("game (2).zip"));
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn native_game_file_filter_accepts_roms_saves_and_cheats() {
        assert!(is_native_game_file("Game (USA).sfc"));
        assert!(is_native_game_file("game.srm"));
        assert!(is_native_game_file("cheats.cht"));
        assert!(is_native_game_file("cart.p8.png"));
        assert!(!is_native_game_file("notes.txt"));
        assert!(!is_native_game_file("cover.jpg"));
    }

    #[test]
    fn token_comparison_is_exact() {
        assert!(constant_time_eq("abc123", "abc123"));
        assert!(!constant_time_eq("abc123", "abc124"));
        assert!(!constant_time_eq("abc", "abc123"));
        assert!(!constant_time_eq("", "abc"));
    }

    #[test]
    fn same_origin_gate_blocks_dns_rebinding_and_cross_site() {
        let allowed = vec!["127.0.0.1:41731".to_string(), "localhost:41731".to_string()];
        // Normal same-origin desktop requests (WebView / <img> / fetch).
        assert!(request_is_same_origin(Some("127.0.0.1:41731"), None, None, &allowed));
        assert!(request_is_same_origin(
            Some("127.0.0.1:41731"),
            Some("http://127.0.0.1:41731"),
            Some("same-origin"),
            &allowed
        ));
        assert!(request_is_same_origin(Some("localhost:41731"), Some("http://localhost:41731"), None, &allowed));
        // DNS rebinding: attacker host name resolves to 127.0.0.1.
        assert!(!request_is_same_origin(Some("evil.example:41731"), None, None, &allowed));
        assert!(!request_is_same_origin(Some("evil.example"), Some("http://evil.example"), None, &allowed));
        // Foreign Origin even with a valid Host header.
        assert!(!request_is_same_origin(
            Some("127.0.0.1:41731"),
            Some("https://evil.example"),
            None,
            &allowed
        ));
        // Cross-site navigation / subresource.
        assert!(!request_is_same_origin(
            Some("127.0.0.1:41731"),
            None,
            Some("cross-site"),
            &allowed
        ));
        // Missing Host is rejected.
        assert!(!request_is_same_origin(None, None, None, &allowed));
    }
}
