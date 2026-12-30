use super::*;
use chrono::{Datelike, Local, Timelike};
use rusqlite::{OptionalExtension, params};
use std::{collections::HashMap, sync::atomic::Ordering};
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Queue {
    pub name: String,
    pub enabled: bool,
    pub capacity: usize,
    pub kib: u32,
    pub days: u8,
    pub start: u32,
    pub stop: u32,
}
impl Default for Queue {
    fn default() -> Self {
        Self {
            name: "Default".into(),
            enabled: true,
            capacity: 3,
            kib: 0,
            days: 0,
            start: 540,
            stop: 1020,
        }
    }
}
impl Queue {
    pub fn allows(&self, day: u32, minute: u32) -> bool {
        if !self.enabled {
            return false;
        }
        if self.days == 0 {
            return true;
        }
        let today = self.days & (1 << day) != 0;
        if self.start < self.stop {
            today && minute >= self.start && minute < self.stop
        } else {
            (today && minute >= self.start)
                || (self.days & (1 << ((day + 6) % 7)) != 0 && minute < self.stop)
        }
    }
}
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(default)]
pub struct Preferences {
    pub limits: Limits,
    pub queues: Vec<Queue>,
    pub folders: HashMap<String, String>,
    pub folder: String,
    pub theme: String,
    pub tray: bool,
    pub background: bool,
    pub notify: bool,
    pub browser: bool,
}
impl Default for Preferences {
    fn default() -> Self {
        Self {
            limits: Limits::default(),
            queues: vec![Queue::default()],
            folders: HashMap::new(),
            folder: String::new(),
            theme: "system".into(),
            tray: false,
            background: true,
            notify: false,
            browser: false,
        }
    }
}
impl Store {
    pub fn preferences(&self) -> Result<Preferences> {
        self.0
            .query_row("SELECT value FROM settings WHERE id=1", [], |r| {
                r.get::<_, String>(0)
            })
            .optional()
            .map_err(|_| "Cannot read preferences")?
            .map(|v| serde_json::from_str(&v).map_err(|_| "Invalid preferences".into()))
            .unwrap_or_else(|| Ok(Preferences::default()))
    }
    fn configure(&self, p: &Preferences) -> rusqlite::Result<()> {
        let tx = self.0.unchecked_transaction()?;
        tx.execute(
            "INSERT OR REPLACE INTO settings VALUES(1,?)",
            [serde_json::to_string(p).unwrap()],
        )?;
        tx.execute_batch("DELETE FROM queues; DELETE FROM categories;")?;
        for (i, q) in p.queues.iter().enumerate() {
            tx.execute(
                "INSERT INTO queues VALUES(?,?,?,?,?)",
                params![q.name, i, q.capacity, q.enabled, q.kib],
            )?;
            if q.days != 0 {
                tx.execute(
                    "INSERT INTO schedules VALUES(?,?,?,?)",
                    params![q.name, q.days, q.start, q.stop],
                )?;
            }
        }
        for (k, v) in &p.folders {
            tx.execute("INSERT INTO categories VALUES(?,?)", params![k, v])?;
        }
        tx.commit()
    }
}
impl Engine {
    pub fn preferences(&self) -> Preferences {
        self.prefs.lock().unwrap().clone()
    }
    pub fn configure(self: &Arc<Self>, p: Preferences) -> Result<()> {
        p.limits.validate()?;
        if p.queues.first().is_none_or(|q| q.name != "Default")
            || p.queues.len() > 100
            || p.queues.iter().any(|q| {
                q.name.trim().is_empty()
                    || q.name.len() > 80
                    || q.start >= 1440
                    || q.stop >= 1440
                    || q.days > 127
                    || q.capacity == 0
                    || q.capacity > 12
            })
        {
            return Err("Check queue names, times and limits.".into());
        }
        if self
            .list()
            .iter()
            .any(|j| !p.queues.iter().any(|q| q.name == j.queue))
        {
            return Err("Queue is in use.".into());
        }
        for folder in p.folders.values().chain([&p.folder]) {
            if !folder.is_empty()
                && (!Path::new(folder).is_absolute() || !Path::new(folder).is_dir())
            {
                return Err("Choose existing destination folders.".into());
            }
        }
        self.data
            .lock()
            .unwrap()
            .store
            .configure(&p)
            .map_err(|_| "Could not save. Use unique queue names.")?;
        self.set_limits(p.limits.clone())?;
        *self.prefs.lock().unwrap() = p;
        self.tick();
        Ok(())
    }
    pub fn tick(self: &Arc<Self>) {
        let t = Local::now();
        self.tick_at(
            t.weekday().num_days_from_monday(),
            t.hour() * 60 + t.minute(),
        )
    }
    pub fn tick_at(self: &Arc<Self>, day: u32, minute: u32) {
        let _dispatch = self.dispatch.lock().unwrap();
        if self.closing.load(Ordering::Acquire) {
            return;
        }
        let prefs = self.preferences();
        let mut jobs = self.list();
        let mut active = jobs.iter().filter(|j| j.active()).count();
        let mut counts = HashMap::new();
        for j in jobs.iter().filter(|j| j.active()) {
            *counts.entry(j.queue.clone()).or_insert(0usize) += 1;
            if !prefs
                .queues
                .iter()
                .any(|q| q.name == j.queue && q.allows(day, minute))
            {
                let _ = self.suspend(&j.id, true);
            }
        }
        jobs.sort_by_key(|j| (std::cmp::Reverse(j.priority), j.position, j.created));
        for j in jobs {
            if active >= self.limits().active {
                break;
            }
            if j.state != "queued" || j.held {
                continue;
            }
            let Some(q) = prefs
                .queues
                .iter()
                .find(|q| q.name == j.queue && q.allows(day, minute))
            else {
                continue;
            };
            let count = counts.entry(j.queue.clone()).or_default();
            if *count >= q.capacity {
                continue;
            }
            let fresh = self.edit(&j.id, |row| {
                if row.state != "queued" || row.held {
                    return Err("Queue changed".into());
                }
                if row.url.is_empty() {
                    row.state = "needs_action".into();
                    row.error = "Refresh this private URL.".into()
                } else {
                    row.attempt += 1;
                    row.state = "probing".into();
                    row.queue_kib = q.kib;
                }
                Ok(())
            });
            if let Ok(row) = fresh
                && row.state == "probing"
            {
                active += 1;
                *count += 1;
                self.launch(row)
            }
        }
    }
    pub fn reorder(&self, ids: Vec<String>) -> Result<()> {
        for (i, id) in ids.iter().enumerate() {
            self.edit(id, |j| {
                j.position = i as u64;
                Ok(())
            })?;
        }
        Ok(())
    }
    pub fn remove(&self, id: &str, delete: bool) -> Result<()> {
        let mut d = self.data.lock().unwrap();
        let j = d
            .jobs
            .iter()
            .find(|j| j.id == id)
            .ok_or("Unknown download")?;
        if j.active() {
            return Err("Stop this transfer first.".into());
        }
        if delete {
            let p = if j.state == "completed" {
                j.target()
            } else {
                j.partial()
            };
            if p.try_exists().map_err(disk)? {
                if p.symlink_metadata().map_err(disk)?.file_type().is_symlink()
                    || j.state == "completed" && transfer::hash(&p)? != j.hash
                {
                    return Err("The file changed. Review it in your file manager.".into());
                }
                fs::remove_file(p).map_err(disk)?;
            }
            j.clean_tracks();
        }
        d.store
            .0
            .execute("DELETE FROM downloads WHERE id=?", [id])
            .map_err(|_| "Cannot remove history entry")?;
        d.jobs.retain(|r| r.id != id);
        Ok(())
    }
}
