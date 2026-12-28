//! Opt-in real HTTPS check against publicly available protocol documentation.
use rangedesk_engine::{Draft, Engine};
use std::{
    thread,
    time::{Duration, Instant},
};
fn main() {
    let expected = std::env::args()
        .nth(1)
        .expect("Provide an independently computed SHA-256 of RFC 9110");
    let temp = tempfile::tempdir().unwrap();
    let engine = Engine::open(temp.path(), |_| {}).unwrap();
    let initial = engine
        .add(Draft {
            url: "https://www.rfc-editor.org/rfc/rfc9110.txt".into(),
            folder: temp.path().into(),
            expected,
            ..Default::default()
        })
        .unwrap();
    let start = Instant::now();
    loop {
        let row = engine.get(&initial.id).unwrap();
        if row.state == "completed" {
            println!("HTTPS verified {} bytes, SHA-256 {}", row.bytes, row.hash);
            break;
        }
        assert!(
            row.active() && start.elapsed() < Duration::from_secs(50),
            "HTTPS check failed in state {}. {}",
            row.state,
            row.error
        );
        thread::sleep(Duration::from_millis(50))
    }
    engine.shutdown()
}
