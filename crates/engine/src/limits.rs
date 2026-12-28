use super::*;
use std::{collections::HashMap, time::Instant};
pub const MAX_WORKERS: usize = 16;
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(default)]
pub struct Limits {
    pub maximum_speed: bool,
    pub workers: usize,
    pub requests: usize,
    pub per_host: usize,
    pub active: usize,
    pub kib: u32,
}
impl Default for Limits {
    fn default() -> Self {
        Self {
            maximum_speed: true,
            workers: MAX_WORKERS,
            requests: 32,
            per_host: MAX_WORKERS,
            active: 3,
            kib: 0,
        }
    }
}
impl Limits {
    pub fn validate(&self) -> Result<()> {
        if !(1..=MAX_WORKERS).contains(&self.workers)
            || !(1..=32).contains(&self.requests)
            || !(1..=16).contains(&self.per_host)
            || !(1..=12).contains(&self.active)
        {
            return Err("Choose valid transfer limits.".into());
        }
        Ok(())
    }
}
#[derive(Default)]
pub struct Pool {
    active: Mutex<HashMap<String, usize>>,
    clock: Mutex<HashMap<String, Instant>>,
}
pub struct Permit<'a> {
    pool: &'a Pool,
    host: String,
}
impl Drop for Permit<'_> {
    fn drop(&mut self) {
        let mut hosts = self.pool.active.lock().unwrap();
        let count = hosts.get_mut(&self.host).unwrap();
        *count -= 1;
        if *count == 0 {
            hosts.remove(&self.host);
        }
    }
}
impl Engine {
    pub fn limits(&self) -> Limits {
        self.limits.lock().unwrap().clone()
    }
    pub fn set_limits(&self, v: Limits) -> Result<()> {
        v.validate()?;
        let mut limits = self.limits.lock().unwrap();
        if limits.maximum_speed != v.maximum_speed {
            // A previous slow slot must never delay a newly uncapped transfer.
            self.pool.clock.lock().unwrap().clear();
        }
        *limits = v;
        Ok(())
    }
    pub(crate) fn permit(&self, j: &Job) -> Result<Permit<'_>> {
        loop {
            self.running(j)?;
            let limits = self.limits();
            {
                let mut hosts = self.pool.active.lock().unwrap();
                if hosts.values().sum::<usize>() < limits.requests
                    && *hosts.get(&j.host).unwrap_or(&0) < limits.per_host
                {
                    *hosts.entry(j.host.clone()).or_default() += 1;
                    return Ok(Permit {
                        pool: &self.pool,
                        host: j.host.clone(),
                    });
                }
            }
            thread::sleep(Duration::from_millis(10));
        }
    }
    pub fn set_file_limit(&self, id: &str, kib: u32) -> Result<Job> {
        if kib != 0 && self.limits().maximum_speed {
            return Err("Turn off Maximum speed in Settings → Limits first.".into());
        }
        let job = self.edit(id, |job| {
            if matches!(
                job.state.as_str(),
                "canceled" | "completed" | "finalizing" | "verifying"
            ) {
                return Err("This transfer is no longer receiving data.".into());
            }
            job.kib = kib;
            Ok(())
        })?;
        self.pool.clock.lock().unwrap().remove(id);
        Ok(job)
    }

    fn file_rate(&self, j: &Job) -> Result<u32> {
        self.data
            .lock()
            .unwrap()
            .jobs
            .iter()
            .find(|row| row.id == j.id && row.attempt == j.attempt)
            .map(|row| row.kib)
            .ok_or("Obsolete transfer".into())
    }
    pub(crate) fn pace(&self, j: &Job, count: usize) -> Result<()> {
        let limits = self.limits();
        if limits.maximum_speed {
            return Ok(());
        }
        let rate = limits.kib;
        let file_rate = self.file_rate(j)?;
        if rate == 0 && file_rate == 0 && j.queue_kib == 0 {
            return Ok(());
        }
        let (shared, individual) = {
            let mut clock = self.pool.clock.lock().unwrap();
            let mut deadline = Instant::now();
            let mut individual = deadline;
            let queue = format!("queue:{}", j.queue);
            for (key, kib) in [
                ("", rate),
                (j.id.as_str(), file_rate),
                (queue.as_str(), j.queue_kib),
            ] {
                if kib != 0 {
                    let slot = clock.entry(key.into()).or_insert_with(Instant::now);
                    *slot = (*slot).max(Instant::now())
                        + Duration::from_secs_f64(count as f64 / (1024. * kib as f64));
                    if key == j.id {
                        individual = *slot
                    } else {
                        deadline = deadline.max(*slot)
                    }
                }
            }
            (deadline, individual)
        };
        let mut deadline = shared.max(individual);
        while let Some(left) = deadline.checked_duration_since(Instant::now()) {
            self.running(j)?;
            if self.limits().maximum_speed {
                return Ok(());
            }
            if self.file_rate(j)? != file_rate {
                deadline = shared;
            }
            thread::sleep(left.min(Duration::from_millis(50)))
        }
        Ok(())
    }
}
