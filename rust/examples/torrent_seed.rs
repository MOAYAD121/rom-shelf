/// Runs a local seeder that announces to the local tracker started by
/// `download-engine/tracker-only.mjs`, so the app's magnet path can be tested
/// end to end over real tracker discovery.
///
/// Run: cargo run --release --example torrent_seed
use std::path::PathBuf;

use librqbit::{CreateTorrentOptions, ListenerOptions, Session, SessionOptions};

#[tokio::main(flavor = "multi_thread", worker_threads = 2)]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    let directory = PathBuf::from(r"E:\torrent-seed-test");
    std::fs::create_dir_all(&directory)?;
    let file = directory.join("rom-test.bin");
    let bytes: Vec<u8> = (0..2 * 1024 * 1024).map(|index| (index % 251) as u8).collect();
    std::fs::write(&file, &bytes)?;

    let session = Session::new_with_opts(
        directory.clone(),
        SessionOptions {
            listen: Some(ListenerOptions {
                listen_addr: "127.0.0.1:9400".parse()?,
                announce_port: Some(9400),
                ipv4_only: true,
                ..Default::default()
            }),
            ..Default::default()
        },
    )
    .await?;
    let (result, _handle) = session
        .create_and_serve_torrent(
            &file,
            CreateTorrentOptions {
                name: Some("rom-test.bin"),
                trackers: vec!["http://127.0.0.1:9003/announce".to_string()],
                piece_length: None,
            },
        )
        .await?;
    println!("MAGNET={}", result.as_magnet());
    println!("ADDR={:?}", session.listen_addr());
    loop {
        tokio::time::sleep(std::time::Duration::from_secs(3600)).await;
    }
}
