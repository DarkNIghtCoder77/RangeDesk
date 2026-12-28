//! Deterministic, loopback-only download source.
use std::{
    io::{BufRead, BufReader, Write},
    net::{TcpListener, TcpStream},
    sync::{
        Arc, Mutex,
        atomic::{AtomicUsize, Ordering::SeqCst},
    },
    thread,
    time::{Duration, Instant},
};
pub const SIZE: u64 = 32 * 1024 * 1024;
pub fn pattern(n: u64) -> u8 {
    ((n * 31 + n / 251 + n / 65536) % 256) as u8
}
#[derive(Clone, Default)]
pub struct Server {
    pub base: String,
    pub log: Arc<Mutex<Vec<String>>>,
    pub version: Arc<AtomicUsize>,
    pub peak: Arc<AtomicUsize>,
    active: Arc<AtomicUsize>,
    first_wave: usize,
}
impl Server {
    pub fn start() -> Self {
        Self::start_with_first_wave(0)
    }
    /// Hold the first body responses until the requested concurrency is visible.
    /// The one-byte probe must return immediately so the client can start workers.
    pub fn start_with_first_wave(first_wave: usize) -> Self {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let s = Self {
            base: format!("http://{}", listener.local_addr().unwrap()),
            first_wave,
            ..Default::default()
        };
        let state = s.clone();
        thread::spawn(move || {
            for socket in listener.incoming().flatten() {
                let c = state.clone();
                thread::spawn(move || {
                    let _ = serve(socket, c);
                });
            }
        });
        s
    }
}
struct Count(Arc<AtomicUsize>);
impl Drop for Count {
    fn drop(&mut self) {
        self.0.fetch_sub(1, SeqCst);
    }
}
fn serve(mut socket: TcpStream, state: Server) -> std::io::Result<()> {
    let mut reader = BufReader::new(socket.try_clone()?);
    let mut line = String::new();
    reader.read_line(&mut line)?;
    let path = line.split_whitespace().nth(1).unwrap_or("/").to_owned();
    let mut range = String::new();
    let mut validator = String::new();
    for h in reader.lines().map_while(Result::ok) {
        if h.is_empty() {
            break;
        }
        if let Some((k, v)) = h.split_once(": ") {
            match k.to_lowercase().as_str() {
                "range" => range = v.into(),
                "if-range" => validator = v.into(),
                _ => {}
            }
        }
    }
    let first = {
        let mut log = state.log.lock().unwrap();
        let first = log.is_empty();
        log.push(format!("{path} {range} {validator}"));
        first
    };
    let reply =
        |code: &str| format!("HTTP/1.1 {code}\r\nContent-Length: 0\r\nConnection: close\r\n\r\n");
    if path.starts_with("/redirect") {
        return socket.write_all(reply("302 Found\r\nLocation: /tiny").as_bytes());
    }
    if path.starts_with("/busy") && first {
        return socket.write_all(reply("429 Too Many Requests\r\nRetry-After: 1").as_bytes());
    }
    let size = if path.starts_with("/large") {
        // A repeatable large-file comparison with a fixed request delay.
        thread::sleep(Duration::from_millis(50));
        4 * SIZE
    } else if path.starts_with("/empty") {
        0
    } else if path.starts_with("/tiny")
        || path.starts_with("/redirect")
        || path.starts_with("/unknown")
        || path.starts_with("/busy")
    {
        1024
    } else {
        SIZE
    };
    let version = state.version.load(SeqCst);
    let etag = format!(
        "{}\"fixture-{version}\"",
        if path.starts_with("/weak") { "W/" } else { "" }
    );
    let ranged = !range.is_empty()
        && !path.starts_with("/ignore")
        && !path.starts_with("/unknown")
        && (validator.is_empty() || validator == etag);
    if ranged && (size == 0 || path.starts_with("/416")) {
        return socket.write_all(
            reply(&format!(
                "416 Range Not Satisfiable\r\nContent-Range: bytes */{size}"
            ))
            .as_bytes(),
        );
    }
    let (start, end) = if ranged {
        let (a, b) = range
            .trim_start_matches("bytes=")
            .split_once('-')
            .unwrap_or(("0", "0"));
        (
            a.parse().unwrap_or(0),
            b.parse::<u64>().unwrap_or(0).saturating_add(1).min(size),
        )
    } else {
        (0, size)
    };
    if path.starts_with("/expiring") && start >= 8 * 1024 * 1024 {
        return socket.write_all(reply("403 Forbidden").as_bytes());
    }
    let status = if ranged {
        format!(
            "206 Partial Content\r\nContent-Range: bytes {}-{}/{size}",
            if path.starts_with("/invalid") {
                1
            } else {
                start
            },
            end - 1
        )
    } else {
        "200 OK".into()
    };
    let len = if path.starts_with("/unknown") {
        String::new()
    } else {
        format!("Content-Length: {}\r\n", end.saturating_sub(start))
    };
    let body_request = if end - start > 1 {
        state
            .peak
            .fetch_max(state.active.fetch_add(1, SeqCst) + 1, SeqCst);
        Some(Count(state.active.clone()))
    } else {
        None
    };
    // A fast first worker may otherwise finish before the OS schedules the last one.
    // Bound the wait so a client regression fails the peak check instead of hanging.
    if body_request.is_some() && state.peak.load(SeqCst) < state.first_wave {
        let deadline = Instant::now() + Duration::from_secs(3);
        while state.peak.load(SeqCst) < state.first_wave && Instant::now() < deadline {
            thread::sleep(Duration::from_millis(2));
        }
    }
    write!(
        socket,
        "HTTP/1.1 {status}\r\nETag: {etag}\r\n{len}Connection: close\r\n\r\n"
    )?;
    let mut data = [0; 65536];
    let mut pos = start;
    while pos < end {
        let count = (end - pos).min(data.len() as u64) as usize;
        for (i, x) in data[..count].iter_mut().enumerate() {
            *x = pattern(pos + i as u64).wrapping_add(version as u8);
            if path.starts_with("/collision") && pos + i as u64 == 5 * 1024 * 1024 {
                *x ^= 1;
            }
        }
        socket.write_all(&data[..count])?;
        pos += count as u64;
        if path.starts_with("/truncate") {
            break;
        }
        if path.starts_with("/slow") {
            thread::sleep(Duration::from_millis(9))
        }
    }
    Ok(())
}
