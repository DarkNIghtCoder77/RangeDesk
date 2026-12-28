//! Test driver for an isolated Windows Sandbox guest only.
use rangedesk_engine::{Draft, Engine, Job};
use rusqlite::Connection;
use sha2::{Digest, Sha256};
use std::{
    env, fs,
    io::Write,
    path::PathBuf,
    process::Command,
    thread,
    time::{Duration, Instant},
};
fn main() {
    assert_eq!(
        env::var("USERNAME").unwrap().to_lowercase(),
        "wdagutilityaccount"
    );
    let log = PathBuf::from(r"C:\TestOutput\installed.txt");
    let record = |s: &str| {
        writeln!(
            fs::OpenOptions::new()
                .create(true)
                .append(true)
                .open(&log)
                .unwrap(),
            "{s}"
        )
        .unwrap()
    };
    let failure = log.clone();
    std::panic::set_hook(Box::new(move |p| {
        let _ = writeln!(
            fs::OpenOptions::new()
                .create(true)
                .append(true)
                .open(&failure)
                .unwrap(),
            "FAIL {p}"
        );
    }));
    record("RangeDesk installed application test");
    let app = PathBuf::from(r"C:\RangeDeskTest\rangedesk.exe");
    assert!(!app.exists());
    let dest = PathBuf::from(env::var_os("USERPROFILE").unwrap()).join("Downloads");
    fs::create_dir_all(&dest).unwrap();
    let root = PathBuf::from(env::var_os("LOCALAPPDATA").unwrap()).join("org.rangedesk.desktop");
    let db = root.join("history.sqlite");
    assert!(!db.exists(), "use a clean guest");
    let mut setup = Command::new(r"C:\TestInput\setup.exe")
        .args(["/S", r"/D=C:\RangeDeskTest"])
        .spawn()
        .unwrap();
    let wait = |check: &mut dyn FnMut() -> bool| {
        let t = Instant::now();
        while !check() {
            assert!(t.elapsed().as_secs() < 40, "timeout");
            thread::sleep(Duration::from_millis(50))
        }
    };
    wait(&mut || setup.try_wait().unwrap().is_some());
    assert!(
        setup.wait().unwrap().success() && app.exists(),
        "installation failed"
    );
    for name in [
        "rangedesk-host.exe",
        "video-helper/python.exe",
        "video-helper/python314._pth",
        "video-helper/video.py",
        "video-helper/ffmpeg.exe",
        "video-helper/discover.py",
        "Chrome-setup.html",
        "video-helper/yt-dlp.zip",
        "video-helper/certifi/cacert.pem",
        "chrome-extension/manifest.json",
        "chrome-extension/overlay.js",
        "chrome-extension/media.js",
        "chrome-extension/sources.js",
        "chrome-extension/sources.html",
        "chrome-extension/sources.css",
        "chrome-extension/popup.html",
    ] {
        assert!(
            app.parent().unwrap().join(name).is_file(),
            "Missing NSIS resource {name}"
        );
    }
    record("NSIS install OK");
    record("Bundled Chrome extension and host OK");
    let server = fixture::Server::start();
    let engine = Engine::open(&root, |_| {}).unwrap();
    let mut prefs = engine.preferences();
    prefs.limits.maximum_speed = false;
    prefs.limits.workers = 1;
    engine.configure(prefs).unwrap();
    let job = engine
        .add(Draft {
            folder: dest,
            url: format!("{}/slow.bin", server.base),
            later: true,
            ..Default::default()
        })
        .unwrap();
    drop(engine);
    let conn = Connection::open(&db).unwrap();
    conn.execute(
        "UPDATE downloads SET snapshot=json_set(snapshot,'$.held',json('false'))",
        [],
    )
    .unwrap();
    let snapshot = || -> Job {
        let json: String = conn
            .query_row("SELECT snapshot FROM downloads", [], |r| r.get(0))
            .unwrap();
        serde_json::from_str(&json).unwrap()
    };
    let mut first = Command::new(&app).spawn().unwrap();
    wait(&mut || snapshot().ranges.len() >= 2);
    first.kill().unwrap();
    first.wait().unwrap();
    let done = snapshot().ranges;
    let start = done.last().unwrap().1;
    assert!(start < fixture::SIZE);
    record(&format!(
        "First app process killed with {start} bytes durable"
    ));
    thread::sleep(Duration::from_millis(500));
    server.log.lock().unwrap().clear();
    // Emulate a previous install whose user had limited all three levels.
    // The newly installed app should resume at full speed with that legacy history.
    conn.execute(
        "UPDATE settings SET value=json_remove(json_set(value,'$.limits.kib',1,'$.queues[0].kib',1),'$.limits.maximum_speed') WHERE id=1",
        [],
    ).unwrap();
    conn.execute(
        "UPDATE downloads SET snapshot=json_set(snapshot,'$.kib',1)",
        [],
    )
    .unwrap();
    let mut second = Command::new(&app).spawn().unwrap();
    wait(&mut || snapshot().state == "completed");
    let requests = server.log.lock().unwrap().clone();
    record(&format!("After restart {requests:?}"));
    assert!(requests[0].contains("bytes=0-0"));
    let mut resumed = requests[1..]
        .iter()
        .map(|r| {
            let (a, b) = r
                .split_whitespace()
                .nth(1)
                .unwrap()
                .strip_prefix("bytes=")
                .unwrap()
                .split_once('-')
                .unwrap();
            (a.parse::<u64>().unwrap(), b.parse::<u64>().unwrap() + 1)
        })
        .collect::<Vec<_>>();
    resumed.sort_unstable();
    let mut cursor = start;
    for (a, b) in resumed {
        assert_eq!(cursor, a);
        assert!(a < b);
        cursor = b;
    }
    assert_eq!(cursor, fixture::SIZE);
    let peak = server.peak.load(std::sync::atomic::Ordering::SeqCst);
    assert_eq!(peak, requests.len() - 1);
    record(&format!(
        "Maximum speed restored {peak} parallel requests despite legacy caps of 1 KiB/s"
    ));
    let expected = "aa670d72978731485c77ffc77ff7d6a95564669f1063cf03a535d8b78a827375";
    let verify = || {
        assert_eq!(
            format!("{:x}", Sha256::digest(fs::read(job.target()).unwrap())),
            expected
        )
    };
    verify();
    record("Resume and SHA-256 OK");
    second.kill().unwrap();
    second.wait().unwrap();
    drop(conn);
    let uninstaller = app.with_file_name("uninstall.exe");
    assert!(uninstaller.exists());
    let mut child = Command::new(uninstaller).arg("/S").spawn().unwrap();
    wait(&mut || child.try_wait().unwrap().is_some() && !app.exists());
    verify();
    record("PASS uninstall preserved Downloads file and SHA-256");
}
