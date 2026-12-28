use fixture::{SIZE, Server};
use rangedesk_engine::*;
use std::{
    fs,
    path::Path,
    process::Command,
    sync::{Arc, atomic::Ordering::SeqCst},
    thread,
    time::{Duration, Instant},
};
const SHA: &str = "aa670d72978731485c77ffc77ff7d6a95564669f1063cf03a535d8b78a827375";
fn add(e: &Arc<Engine>, root: &Path, url: String) -> Job {
    e.add(Draft {
        url,
        folder: root.into(),
        ..Default::default()
    })
    .unwrap()
}
fn wait(e: &Engine, f: impl Fn(&Job) -> bool) -> Job {
    let t = Instant::now();
    loop {
        if let Some(j) = e.list().first() {
            if f(j) {
                return j.clone();
            }
            assert!(t.elapsed().as_secs() < 22, "{j:?}");
        }
        thread::sleep(Duration::from_millis(4));
    }
}
#[test]
fn child_transfer() {
    if let Ok(url) = std::env::var("FIXTURE_CHILD_URL") {
        let p = std::env::current_dir().unwrap();
        let e = Engine::open(&p, |j| {
            if j.ranges.len() == 2 {
                fs::write("checkpoint", b"8 MiB").unwrap();
                thread::sleep(Duration::from_secs(30))
            }
        })
        .unwrap();
        e.set_limits(Limits {
            maximum_speed: false,
            workers: 1,
            ..Default::default()
        })
        .unwrap();
        add(&e, &p, url);
        thread::sleep(Duration::from_secs(30))
    }
}
#[test]
fn process_recovery() {
    let s = Server::start();
    let temp = tempfile::tempdir().unwrap();
    let p = temp.path();
    let mut child = Command::new(std::env::current_exe().unwrap())
        .args(["--exact", "child_transfer"])
        .env("FIXTURE_CHILD_URL", format!("{}/stable", s.base))
        .current_dir(p)
        .spawn()
        .unwrap();
    let t = Instant::now();
    while !p.join("checkpoint").is_file() && t.elapsed().as_secs() < 12 {
        thread::sleep(Duration::from_millis(10))
    }
    child.kill().unwrap();
    child.wait().unwrap();
    assert!(p.join("checkpoint").exists());
    s.log.lock().unwrap().clear();
    let e = Engine::open(p, |_| {}).unwrap();
    let j = wait(&e, |j| !j.active());
    assert_eq!(j.hash, SHA, "{j:?}");
    let mut log = s.log.lock().unwrap().clone();
    println!("Recovery requests: {log:?}");
    assert_eq!(log.len(), 7);
    log[1..].sort_by_key(|r| {
        r.split("bytes=")
            .nth(1)
            .unwrap()
            .split('-')
            .next()
            .unwrap()
            .parse::<u64>()
            .unwrap()
    });
    assert!(log[0].contains("bytes=0-0"));
    assert!(log[1].contains("bytes=8388608-12582911 \"fixture-0\""));
    for (i, r) in log.iter().skip(1).enumerate() {
        assert!(r.contains(&format!("bytes={}-", (i + 2) * 4194304)))
    }
    let bytes = fs::read(j.target()).unwrap();
    assert_eq!(bytes.len() as u64, SIZE);
    assert!(
        bytes
            .iter()
            .enumerate()
            .all(|(i, &b)| b == fixture::pattern(i as u64))
    );
}
#[test]
fn replacement() {
    let s = Server::start();
    let temp = tempfile::tempdir().unwrap();
    let p = temp.path();
    let e = Engine::open(p, |_| {}).unwrap();
    e.set_limits(Limits {
        maximum_speed: false,
        workers: 1,
        ..Default::default()
    })
    .unwrap();
    let a = add(&e, p, format!("{}/slow", s.base));
    wait(&e, |j| j.ranges.len() == 2);
    e.pause(&a.id).unwrap();
    let j = wait(&e, |j| j.state == "paused");
    assert_eq!(j.ranges.len(), 2);
    s.version.store(1, SeqCst);
    e.resume(&j.id, None, false).unwrap();
    let j = wait(&e, |j| !j.active());
    assert!(j.stale);
    assert!(!j.target().exists());
    e.resume(&j.id, None, true).unwrap();
    let j = wait(&e, |j| !j.active());
    assert_eq!(j.state, "completed");
    assert_ne!(j.hash, SHA);
    assert!(
        fs::read(j.target())
            .unwrap()
            .iter()
            .enumerate()
            .all(|(i, &b)| b == fixture::pattern(i as u64).wrapping_add(1))
    );
}
#[test]
fn fallbacks() {
    for (path, size) in [
        ("empty", 0),
        ("tiny", 1024),
        ("unknown", 1024),
        ("redirect", 1024),
        ("busy", 1024),
        ("ignore", SIZE),
        ("weak", SIZE),
    ] {
        let s = Server::start();
        let temp = tempfile::tempdir().unwrap();
        let p = temp.path();
        let e = Engine::open(p, |_| {}).unwrap();
        let start = Instant::now();
        add(&e, p, format!("{}/{path}", s.base));
        let j = wait(&e, |j| !j.active());
        assert_eq!(j.state, "completed", "{j:?}");
        assert_eq!(j.target().metadata().unwrap().len(), size);
        if size == SIZE {
            assert_eq!(j.hash, SHA)
        }
        if path == "busy" {
            assert!(start.elapsed() >= Duration::from_secs(1))
        }
        if path == "ignore" {
            assert_eq!(s.log.lock().unwrap().len(), 1)
        }
    }
}
#[test]
fn safety() {
    let s = Server::start();
    let temp = tempfile::tempdir().unwrap();
    let p = temp.path();
    let e = Engine::open(p, |_| {}).unwrap();
    for path in ["416", "invalid"] {
        add(&e, p, format!("{}/{path}", s.base));
        let j = wait(&e, |j| !j.active());
        assert!(!j.target().exists())
    }
    assert!(validate("file:///tmp/x").is_err());
    assert!(validate("http://bob:p@foo").is_err());
    fs::write(p.join("tiny"), "original").unwrap();
    let j = add(&e, p, format!("{}/tiny?secret=HIDDEN", s.base));
    assert_eq!(j.name, "tiny (1)");
    let j = wait(&e, |j| !j.active());
    assert_eq!(j.state, "completed");
    assert!(!serde_json::to_string(&j).unwrap().contains("HIDDEN"));
    assert_eq!(fs::read_to_string(p.join("tiny")).unwrap(), "original");
}
#[test]
fn parallelism() {
    for workers in [1, 2, 4] {
        let s = Server::start();
        let temp = tempfile::tempdir().unwrap();
        let p = temp.path();
        let e = Engine::open(p, |_| {}).unwrap();
        e.set_limits(Limits {
            maximum_speed: false,
            workers,
            ..Default::default()
        })
        .unwrap();
        let start = Instant::now();
        add(&e, p, format!("{}/bench", s.base));
        let j = wait(&e, |j| !j.active());
        let peak = s.peak.load(SeqCst);
        println!(
            "Workers {workers}, peak {peak}, {:?}, SHA {}",
            start.elapsed(),
            j.hash
        );
        assert_eq!(j.hash, SHA, "{j:?}");
        assert_eq!(peak, workers)
    }
}
#[test]
fn host_budget() {
    let s = Server::start();
    let temp = tempfile::tempdir().unwrap();
    let p = temp.path();
    let e = Engine::open(p, |_| {}).unwrap();
    e.set_limits(Limits {
        per_host: 2,
        ..Default::default()
    })
    .unwrap();
    for n in 0..2 {
        add(&e, p, format!("{}/job{n}", s.base));
    }
    let start = Instant::now();
    while e.list().iter().any(Job::active) {
        assert!(start.elapsed().as_secs() < 12);
        thread::sleep(Duration::from_millis(10))
    }
    assert!(e.list().iter().all(|j| j.hash == SHA));
    assert!(s.peak.load(SeqCst) <= 2)
}
#[test]
fn malformed_stream_never_publishes() {
    let s = Server::start();
    let p = tempfile::tempdir().unwrap();
    let e = Engine::open(p.path(), |_| {}).unwrap();
    let a = add(&e, p.path(), format!("{}/truncate", s.base));
    wait(&e, |r| r.state == "retry_wait");
    e.cancel(&a.id).unwrap();
    let row = wait(&e, |r| r.state == "canceled");
    assert!(row.ranges.is_empty());
    assert!(!row.target().exists());
    let b = e
        .add(Draft {
            url: format!("{}/tiny", s.base),
            folder: p.path().into(),
            expected: "0".repeat(64),
            ..Default::default()
        })
        .unwrap();
    wait(&e, |r| {
        r.state == "needs_action" && r.stale && r.error.contains("SHA-256 mismatch")
    });
    assert!(!b.target().exists());
    assert!(b.partial().is_file());
}
#[test]
fn cancel_race_does_not_revive() {
    let s = Server::start();
    let p = tempfile::tempdir().unwrap();
    let e = Engine::open(p.path(), |_| {}).unwrap();
    for delay in [0, 25, 2, 71, 120] {
        let a = add(&e, p.path(), format!("{}/slow{delay}", s.base));
        thread::sleep(Duration::from_millis(delay));
        e.cancel(&a.id).unwrap();
        wait(&e, |r| r.state == "canceled");
        assert!(!a.target().exists());
    }
    e.shutdown();
    assert!(e.list().iter().all(|r| r.state == "canceled"));
}
#[test]
fn storage_failure_never_claims_completion() {
    let s = Server::start();
    let p = tempfile::tempdir().unwrap();
    let e = Engine::open(p.path(), |_| {}).unwrap();
    let db = rusqlite::Connection::open(p.path().join("history.sqlite")).unwrap();
    db.execute_batch("CREATE TRIGGER simulate_full BEFORE UPDATE ON downloads WHEN NEW.state IN ('downloading','failed') BEGIN SELECT RAISE(ABORT, 'database or disk is full'); END;").unwrap();
    let a = add(&e, p.path(), format!("{}/tiny", s.base));
    wait(&e, |j| j.state == "needs_action");
    assert!(!a.target().exists());
    e.shutdown();
}
#[test]
fn interrupted_publication_reconciles() {
    let s = Server::start();
    let p = tempfile::tempdir().unwrap();
    let e = Engine::open(p.path(), |_| {}).unwrap();
    add(&e, p.path(), format!("{}/tiny", s.base));
    wait(&e, |j| j.state == "completed");
    e.shutdown();
    drop(e);
    let db = rusqlite::Connection::open(p.path().join("history.sqlite")).unwrap();
    db.execute("UPDATE downloads SET state='finalizing',snapshot=json_set(snapshot,'$.state','finalizing')",[]).unwrap();
    drop(db);
    let count = s.log.lock().unwrap().len();
    let e = Engine::open(p.path(), |_| {}).unwrap();
    assert_eq!(e.list()[0].state, "completed");
    assert_eq!(s.log.lock().unwrap().len(), count);
}
#[test]
fn javascript_contract() {
    let contract = include_str!("../../../apps/desktop/src/api.ts");
    let job = serde_json::to_value(Job::default()).unwrap();
    let js = contract
        .split_once("export interface Job {")
        .unwrap()
        .1
        .split('}')
        .next()
        .unwrap();
    for line in js.lines().map(str::trim).filter(|v| !v.is_empty()) {
        let key = line.split_once(':').unwrap().0;
        assert!(job.get(key).is_some(), "missing {key}");
    }
    assert!(job.get("url").is_none());
    assert!(job.get("protected").is_none());
    let mut high: Job = serde_json::from_value(job).unwrap();
    high.bytes = u64::MAX.to_string();
    high.size = Some(u64::MAX.to_string());
    high.ranges = vec![(1 << 62, (1 << 62) + 1)];
    let value = serde_json::to_value(high).unwrap();
    assert_eq!(value["ranges"][0][1], "4611686018427387905");
    assert!(value["bytes"].is_string() && value["size"].is_string());
}
#[test]
fn progress_window_reports_actual_ranges_and_can_lift_a_running_limit() {
    let server = Server::start();
    let dir = tempfile::tempdir().unwrap();
    let engine = Engine::open(dir.path(), |_| {}).unwrap();
    engine
        .set_limits(Limits {
            maximum_speed: false,
            workers: 4,
            ..Default::default()
        })
        .unwrap();
    let j = engine
        .add(Draft {
            url: format!("{}/slow", server.base),
            folder: dir.path().into(),
            kib: 1,
            ..Default::default()
        })
        .unwrap();
    wait(&engine, |j| j.state == "downloading");
    thread::sleep(Duration::from_millis(300));
    assert_eq!(engine.get(&j.id).unwrap().bytes, "0");
    engine.set_file_limit(&j.id, 0).unwrap();
    let live = wait(&engine, |j| {
        j.connections.len() == 4 && j.connections.iter().all(|c| c.speed > 0)
    });
    let mut spans = live
        .connections
        .iter()
        .map(|c| {
            let (a, pos, end) = (
                c.start.parse::<u64>().unwrap(),
                c.cursor.parse::<u64>().unwrap(),
                c.end.as_ref().unwrap().parse::<u64>().unwrap(),
            );
            assert!(a < pos && pos <= end);
            (a, end)
        })
        .collect::<Vec<_>>();
    spans.sort_unstable();
    assert!(spans.windows(2).all(|s| s[0].1 <= s[1].0));
    assert!(
        serde_json::to_value(&live)
            .unwrap()
            .get("connections")
            .is_none()
    );
    engine.pause(&j.id).unwrap();
    let paused = wait(&engine, |j| j.state == "paused");
    assert!(paused.connections.is_empty());
    engine.resume(&j.id, None, false).unwrap();
    let done = wait(&engine, |j| j.state == "completed");
    assert!(done.connections.is_empty());
    assert_eq!(done.hash, SHA);
    assert!(engine.set_file_limit(&j.id, 10).is_err());
}
#[test]
fn large_file_speed_comparison() {
    const LARGE_SHA: &str = "ede6bbf0730f21c948a341c7f839a239eae47f2e4a8655982b5c07069dc2874f";
    for (maximum_speed, workers) in [(false, 4), (true, 4), (true, 16)] {
        let server = Server::start_with_first_wave(workers);
        let dir = tempfile::tempdir().unwrap();
        let engine = Engine::open(dir.path(), |_| {}).unwrap();
        engine
            .set_limits(Limits {
                maximum_speed,
                workers,
                per_host: workers,
                ..Default::default()
            })
            .unwrap();
        let start = Instant::now();
        add(&engine, dir.path(), format!("{}/large", server.base));
        let job = wait(&engine, |j| !j.active());
        let elapsed = start.elapsed();
        let requests = server.log.lock().unwrap().len() - 1;
        let peak = server.peak.load(SeqCst);
        println!(
            "Maximum speed {maximum_speed}: 128 MiB in {elapsed:?}, {requests} body requests, peak {peak}, SHA {}",
            job.hash
        );
        assert_eq!(job.hash, LARGE_SHA, "{job:?}");
        assert_eq!(
            job.ranges.iter().map(|&(a, b)| b - a).sum::<u64>(),
            4 * SIZE
        );
        assert_eq!(peak, workers);
        if !maximum_speed {
            assert_eq!(requests, 32);
        }
    }
}
#[test]
fn maximum_speed_bypasses_stored_caps_and_survives_restart() {
    let server = Server::start();
    let dir = tempfile::tempdir().unwrap();
    let engine = Engine::open(dir.path(), |_| {}).unwrap();
    let mut prefs = engine.preferences();
    assert!(prefs.limits.maximum_speed);
    prefs.limits.maximum_speed = false;
    prefs.limits.workers = 1;
    prefs.limits.kib = 1;
    prefs.queues[0].kib = 1;
    engine.configure(prefs.clone()).unwrap();
    let j = engine
        .add(Draft {
            url: format!("{}/slow", server.base),
            folder: dir.path().into(),
            kib: 1,
            ..Default::default()
        })
        .unwrap();
    wait(&engine, |j| j.state == "downloading");
    thread::sleep(Duration::from_millis(300));
    assert_eq!(engine.get(&j.id).unwrap().bytes, "0");
    prefs.limits.maximum_speed = true;
    engine.configure(prefs).unwrap();
    let active = wait(&engine, |j| j.connections.len() == 8 && j.speed > 1024);
    assert_eq!(active.kib, 1);
    assert!(engine.set_file_limit(&j.id, 2).is_err());
    engine.pause(&j.id).unwrap();
    wait(&engine, |j| j.state == "paused");
    engine.shutdown();
    drop(engine);
    let reopened = Engine::open(dir.path(), |_| {}).unwrap();
    assert!(reopened.limits().maximum_speed);
    assert_eq!(reopened.limits().kib, 1);
    assert_eq!(reopened.preferences().queues[0].kib, 1);
    reopened.resume(&j.id, None, false).unwrap();
    assert_eq!(wait(&reopened, |j| !j.active()).hash, SHA);
}
#[test]
fn previous_settings_default_to_maximum_speed() {
    let old: Preferences = serde_json::from_str(r#"{"limits":{"kib":64,"workers":1}}"#).unwrap();
    assert!(old.limits.maximum_speed);
    assert_eq!(old.limits.kib, 64);
}
#[test]
fn expired_link_resumes_only_missing_ranges_with_pinned_digest() {
    let server = Server::start();
    let dir = tempfile::tempdir().unwrap();
    let engine = Engine::open(dir.path(), |_| {}).unwrap();
    engine
        .set_limits(Limits {
            maximum_speed: false,
            workers: 1,
            ..Default::default()
        })
        .unwrap();
    let initial = engine
        .add(Draft {
            url: format!("{}/expiring?token=old", server.base),
            folder: dir.path().into(),
            expected: SHA.into(),
            ..Default::default()
        })
        .unwrap();
    let stopped = wait(&engine, |j| j.state == "needs_action");
    assert!(stopped.error.contains("403"));
    assert_eq!(stopped.bytes, "8388608");
    assert_eq!(stopped.ranges.len(), 2);
    server.log.lock().unwrap().clear();
    engine
        .resume(
            &initial.id,
            Some(format!("{}/fresh?token=fresh", server.base)),
            false,
        )
        .unwrap();
    let done = wait(&engine, |j| !j.active());
    assert_eq!(done.hash, SHA);
    assert_eq!(done.generation, stopped.generation);
    let log = server.log.lock().unwrap();
    assert_eq!(log.len(), 7);
    assert!(log[0].contains("bytes=0-0"));
    assert!(log[1].contains("bytes=8388608-12582911"));
    assert!(!serde_json::to_string(&done).unwrap().contains("token="));
}
#[test]
fn refreshed_link_checks_saved_bytes_without_a_digest() {
    let server = Server::start();
    let dir = tempfile::tempdir().unwrap();
    let engine = Engine::open(dir.path(), |_| {}).unwrap();
    engine
        .set_limits(Limits {
            maximum_speed: false,
            workers: 1,
            requests: 1,
            ..Default::default()
        })
        .unwrap();
    let j = add(&engine, dir.path(), format!("{}/expiring", server.base));
    let old = wait(&engine, |r| r.state == "needs_action");
    let saved = fs::read(old.partial()).unwrap();
    for path in ["collision", "ignore", "weak"] {
        engine
            .resume(&j.id, Some(format!("{}/{path}", server.base)), false)
            .unwrap();
        let blocked = wait(&engine, |r| !r.active());
        assert!(blocked.stale);
        assert_eq!(old.ranges, blocked.ranges);
        assert_eq!(fs::read(blocked.partial()).unwrap(), saved);
        assert!(!blocked.target().exists());
    }
    engine
        .resume(&j.id, Some(format!("{}/fresh", server.base)), false)
        .unwrap();
    let done = wait(&engine, |j| !j.active());
    assert_eq!(done.hash, SHA);
    assert_eq!(done.generation, old.generation);
    assert_eq!(done.ranges.len(), 8);
}
#[test]
fn upgrade_connection_defaults_once() {
    let p = tempfile::tempdir().unwrap();
    let engine = Engine::open(p.path(), |_| {}).unwrap();
    assert_eq!(engine.limits().workers, 16);
    assert!(
        engine
            .set_limits(Limits {
                workers: 17,
                ..Default::default()
            })
            .is_err()
    );
    let mut pref = engine.preferences();
    pref.limits.requests = 12;
    pref.limits.per_host = 4;
    engine.configure(pref.clone()).unwrap();
    drop(engine);
    let db = rusqlite::Connection::open(p.path().join("history.sqlite")).unwrap();
    db.execute_batch("PRAGMA user_version=3;").unwrap();
    drop(db);
    let engine = Engine::open(p.path(), |_| {}).unwrap();
    assert_eq!(engine.limits().per_host, 16);
    assert_eq!(engine.limits().requests, 32);
    engine.configure(pref).unwrap();
    drop(engine);
    assert_eq!(Engine::open(p.path(), |_| {}).unwrap().limits().per_host, 4);
}
