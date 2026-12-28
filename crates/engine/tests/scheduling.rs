use fixture::Server;
use rangedesk_engine::*;
use std::{
    thread,
    time::{Duration, Instant},
};
#[test]
fn overnight() {
    let q = Queue {
        days: 1,
        start: 22 * 60,
        stop: 3 * 60,
        ..Default::default()
    };
    assert!(q.allows(0, 1320));
    assert!(q.allows(1, 179));
    assert!(!q.allows(1, 180));
    assert!(!q.allows(0, 120));
}
#[test]
fn manual_pause_survives() {
    let p = tempfile::tempdir().unwrap();
    let s = Server::start();
    let e = Engine::open(p.path(), |_| {}).unwrap();
    let mut prefs = e.preferences();
    prefs.queues.push(Queue {
        name: "Night".into(),
        enabled: false,
        ..Default::default()
    });
    e.configure(prefs.clone()).unwrap();
    let add = |url: &str| {
        e.add(Draft {
            folder: p.path().into(),
            url: format!("{}/{url}", s.base),
            queue: "Night".into(),
            ..Default::default()
        })
        .unwrap()
    };
    let a = add("slow1");
    let b = add("slow2");
    e.pause(&b.id).unwrap();
    prefs.queues[1].enabled = true;
    e.configure(prefs.clone()).unwrap();
    assert!(e.get(&a.id).unwrap().active());
    prefs.queues[1].days = 127;
    prefs.queues[1].start = 720;
    prefs.queues[1].stop = 721;
    e.configure(prefs.clone()).unwrap();
    e.tick_at(0, 721);
    prefs.queues[1].enabled = false;
    e.configure(prefs).unwrap();
    e.shutdown();
    drop(e);
    let e = Engine::open(p.path(), |_| {}).unwrap();
    assert_eq!(e.get(&a.id).unwrap().state, "queued");
    assert_eq!(e.get(&b.id).unwrap().state, "paused");
}
#[test]
fn bandwidth() {
    let p = tempfile::tempdir().unwrap();
    let s = Server::start();
    let e = Engine::open(p.path(), |_| {}).unwrap();
    let mut prefs = e.preferences();
    prefs.limits.maximum_speed = false;
    prefs.limits.kib = 1;
    e.configure(prefs).unwrap();
    let t = Instant::now();
    let j = e
        .add(Draft {
            folder: p.path().into(),
            url: format!("{}/tiny", s.base),
            ..Default::default()
        })
        .unwrap();
    while e.get(&j.id).unwrap().active() {
        thread::sleep(Duration::from_millis(20));
        assert!(t.elapsed().as_secs() < 8)
    }
    println!("1024 bytes at 1 KiB/s in {:?}", t.elapsed());
    assert!(t.elapsed() >= Duration::from_secs(1));
    assert!(j.target().exists());
    e.remove(&j.id, false).unwrap();
    assert!(j.target().exists());
    assert!(e.list().is_empty());
}
