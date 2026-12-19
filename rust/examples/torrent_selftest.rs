/// End-to-end check of the embedded torrent engine without the network:
/// seeds a local file and downloads it through a magnet link over TCP.
///
/// Run: cargo run --release --example torrent_selftest
use std::path::PathBuf;

use librqbit::{
    AddTorrent, AddTorrentOptions, CreateTorrentOptions, ListenerOptions, Session, SessionOptions,
};

#[tokio::main(flavor = "multi_thread", worker_threads = 2)]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    let base = PathBuf::from(r"E:\torrent-selftest");
    let seed_dir = base.join("seed");
    let download_dir = base.join("download");
    let _ = std::fs::remove_dir_all(&base);
    std::fs::create_dir_all(&seed_dir)?;
    std::fs::create_dir_all(&download_dir)?;

    let file = seed_dir.join("rom-test.bin");
    let bytes: Vec<u8> = (0..2 * 1024 * 1024).map(|index| (index % 251) as u8).collect();
    std::fs::write(&file, &bytes)?;

    let seeder = Session::new_with_opts(
        seed_dir.clone(),
        SessionOptions {
            listen: Some(ListenerOptions {
                listen_addr: "127.0.0.1:0".parse()?,
                ipv4_only: true,
                ..Default::default()
            }),
            ..Default::default()
        },
    )
    .await?;
    let (result, _seed_handle) = seeder
        .create_and_serve_torrent(
            &file,
            CreateTorrentOptions {
                name: Some("rom-test.bin"),
                trackers: Vec::new(),
                piece_length: None,
            },
        )
        .await?;
    let address = seeder
        .listen_addr()
        .ok_or("seeder has no listen address")?;
    println!("seeder listening on {address}");

    let magnet = result.as_magnet().to_string();
    println!("magnet: {magnet}");

    let downloader = Session::new(download_dir.clone()).await?;
    let options = AddTorrentOptions {
        paused: false,
        overwrite: true,
        output_folder: Some(download_dir.to_string_lossy().to_string()),
        initial_peers: Some(vec![address]),
        ..Default::default()
    };
    let response = downloader
        .add_torrent(AddTorrent::from_url(&magnet), Some(options))
        .await?;
    let handle = response.into_handle().ok_or("no torrent handle")?;
    handle.wait_until_completed().await?;

    let downloaded = download_dir.join("rom-test.bin");
    let actual = std::fs::read(&downloaded)?;
    if actual != bytes {
        return Err(format!(
            "payload mismatch: expected {} bytes, got {}",
            bytes.len(),
            actual.len()
        )
        .into());
    }
    println!(
        "torrent download completed: {} bytes verified at {}",
        actual.len(),
        downloaded.display()
    );
    Ok(())
}
