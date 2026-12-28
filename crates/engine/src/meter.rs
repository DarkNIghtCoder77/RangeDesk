use super::*;
use crate::limits::MAX_WORKERS;
use std::{collections::VecDeque, time::Instant};

/// A point-in-time view of the range assigned to one live HTTP request.
/// Offsets are decimal strings at the webview boundary, including offsets above 2^53.
#[derive(Clone, Debug, Serialize)]
pub struct Connection {
    pub slot: usize,
    pub start: String,
    pub cursor: String,
    pub end: Option<String>,
    pub speed: u64,
}

struct Request {
    start: u64,
    cursor: u64,
    end: Option<u64>,
}

#[derive(Default)]
struct Worker {
    request: Option<Request>,
    recent: u64,
    speed: u64,
}

pub(super) struct Meter {
    pub base: u64,
    tick: Instant,
    samples: VecDeque<(Duration, [u64; MAX_WORKERS])>,
    workers: [Worker; MAX_WORKERS],
}
impl Meter {
    pub fn new(base: u64) -> Self {
        Self {
            base,
            samples: VecDeque::new(),
            tick: Instant::now(),
            workers: Default::default(),
        }
    }
    pub fn begin(&mut self, slot: usize, start: u64, end: Option<u64>) {
        self.workers[slot].request = Some(Request {
            start,
            cursor: start,
            end,
        });
    }
    pub fn end(&mut self, slot: usize) {
        self.workers[slot].request = None;
    }
    fn connections(&self) -> Vec<Connection> {
        self.workers
            .iter()
            .enumerate()
            .filter_map(|(index, w)| {
                let r = w.request.as_ref()?;
                Some(Connection {
                    slot: index + 1,
                    start: r.start.to_string(),
                    cursor: r.cursor.to_string(),
                    end: r.end.map(|v| v.to_string()),
                    speed: w.speed,
                })
            })
            .collect()
    }
    pub fn add(&mut self, e: &Engine, j: &Job, slot: usize, n: u64) -> Result<()> {
        let worker = &mut self.workers[slot];
        let req = worker.request.as_mut().ok_or("Missing connection")?;
        req.cursor += n;
        worker.recent += n;
        self.base += n;
        let elapsed = self.tick.elapsed();
        if elapsed < Duration::from_millis(250) {
            return Ok(());
        }
        // Requests take turns at the limiter. A short rolling window keeps
        // rates readable even if a slot did not receive bytes in this tick.
        let counts = std::array::from_fn(|i| std::mem::take(&mut self.workers[i].recent));
        self.samples.push_back((elapsed, counts));
        let mut duration: Duration = self.samples.iter().map(|s| s.0).sum();
        while let Some((oldest, _)) = self.samples.front() {
            if duration - *oldest < Duration::from_secs(2) {
                break;
            }
            duration -= *oldest;
            self.samples.pop_front();
        }
        let mut total_speed = 0;
        for (i, worker) in self.workers.iter_mut().enumerate() {
            let bytes: u64 = self.samples.iter().map(|s| s.1[i]).sum();
            worker.speed = (bytes as f64 / duration.as_secs_f64()) as u64;
            total_speed += worker.speed;
        }
        e.update_job(&j.id, false, |row| {
            if row.state != "downloading" || row.attempt != j.attempt {
                return Err("Stopped".into());
            }
            row.bytes = self.base.to_string();
            row.speed = total_speed;
            row.connections = self.connections();
            Ok(())
        })?;
        self.tick = Instant::now();
        Ok(())
    }
}
