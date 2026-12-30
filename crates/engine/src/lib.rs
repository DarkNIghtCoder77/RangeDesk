//! One coordinator owns all state. Blocking work only runs on worker threads.
mod compatibility;
mod names;
pub use compatibility::repair_video;
mod scheduler;
pub use scheduler::{Preferences, Queue};
mod limits;
mod meter;
pub use meter::Connection;
mod ranges;
pub use limits::Limits;
mod mp4;
mod platform;
mod storage;
mod transfer;
mod webm;
use reqwest::{Client, Url};
use serde::{Deserialize, Serialize};
use std::{
    fs,
    path::{Path, PathBuf},
    sync::{Arc, Mutex},
    thread,
    time::{Duration, SystemTime, UNIX_EPOCH},
};
use storage::Store;
use tokio::runtime::Runtime;
use uuid::Uuid;
pub type Result<T> = std::result::Result<T, String>;
type Notify = Arc<dyn Fn(&Job) + Send + Sync>;
#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct Job {
    pub id: String,
    pub name: String,
    pub folder: PathBuf,
    pub host: String,
    pub state: String,
    pub size: Option<String>,
    pub bytes: String,
    pub speed: u64,
    #[serde(skip)]
    pub connections: Vec<Connection>,
    pub created: u64,
    pub error: String,
    pub expected: String,
    pub hash: String,
    pub attempt: u32,
    pub seq: u64,
    pub custom: bool,
    #[serde(with = "ranges::wire")]
    pub ranges: Vec<ranges::Span>,
    pub generation: u32,
    pub etag: String,
    pub resource: String,
    pub retry_at: u64,
    pub retries: u32,
    pub stale: bool,
    pub refresh_pending: bool,
    pub queue: String,
    pub category: String,
    pub priority: u8,
    pub position: u64,
    pub held: bool,
    pub scheduled: bool,
    pub queue_kib: u32,
    pub request_id: String,
    pub kib: u32,
    #[serde(skip)]
    url: String,
    #[serde(skip)]
    audio_url: String,
    #[serde(skip)]
    youtube_id: String,
    pub youtube_refreshes: u32,
    pub youtube_status: u16,
    pub resumed_bytes: String,
    pub paired: bool,
    pub stream_height: Option<u32>,
    pub stream_done: usize,
    pub stream_total: usize,
    pub audio_only: bool,
    pub source_webm: bool,
    pub track_sizes: [u64; 2],
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    track_hashes: Vec<String>,
    #[serde(skip)]
    protected: Option<String>,
}
impl Job {
    pub fn target(&self) -> PathBuf {
        self.folder.join(&self.name)
    }
    pub fn partial(&self) -> PathBuf {
        self.folder.join(format!(".rangedesk-{}.part", self.id))
    }
    fn track_path(&self, i: usize) -> PathBuf {
        self.folder.join(format!(
            ".rangedesk-{}.{}.part",
            self.id,
            ["video", "audio"][i]
        ))
    }
    fn clean_tracks(&self) {
        if (!self.paired && self.stream_height.is_none()) || Uuid::parse_str(&self.id).is_err() {
            return;
        }
        for i in 0..2 {
            let p = self.track_path(i);
            if p.symlink_metadata().is_ok_and(|m| m.file_type().is_file()) {
                let _ = fs::remove_file(p);
            }
        }
    }
    fn saved_bytes(&self) -> u64 {
        self.ranges.iter().map(|(a, b)| b.saturating_sub(*a)).sum()
    }
    pub fn active(&self) -> bool {
        matches!(
            self.state.as_str(),
            "probing"
                | "downloading"
                | "verifying"
                | "finalizing"
                | "canceling"
                | "pausing"
                | "retry_wait"
        )
    }
}
#[derive(Deserialize, Default, Clone)]
#[serde(default)]
pub struct Draft {
    pub stream_height: Option<u32>,
    pub youtube_id: String,
    pub audio_only: bool,
    pub audio_url: String,
    pub url: String,
    pub folder: PathBuf,
    pub name: String,
    pub expected: String,
    pub kib: u32,
    pub queue: String,
    pub category: String,
    pub priority: u8,
    pub later: bool,
    pub request_id: String,
}
pub fn validate(s: &str) -> Result<Url> {
    let mut u = Url::parse(s.trim()).map_err(|_| "Enter a valid HTTP or HTTPS link.")?;
    if !matches!(u.scheme(), "http" | "https")
        || u.host().is_none()
        || !u.username().is_empty()
        || u.password().is_some()
    {
        return Err("Use HTTP or HTTPS without embedded credentials.".into());
    }
    u.set_fragment(None);
    Ok(u)
}
fn disk(e: std::io::Error) -> String {
    format!("File operation failed ({e}). Check space and folder permissions.")
}
pub fn now() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as u64
}
struct Data {
    store: Store,
    jobs: Vec<Job>,
}
pub struct Engine {
    data: Mutex<Data>,
    notify: Notify,
    client: Client,
    rt: Runtime,
    pool: limits::Pool,
    limits: Mutex<Limits>,
    prefs: Mutex<Preferences>,
    dispatch: Mutex<()>,
    closing: std::sync::atomic::AtomicBool,
}
impl Engine {
    pub fn background_status(&self) -> (usize, u64) {
        self.data
            .lock()
            .unwrap()
            .jobs
            .iter()
            .filter(|j| j.active() || (j.state == "queued" && !j.held))
            .fold((0, 0), |(count, rate), j| {
                (count + 1, rate.saturating_add(j.speed))
            })
    }
    pub fn has_background_work(&self) -> bool {
        self.background_status().0 > 0
    }
    pub fn open(root: &Path, notify: impl Fn(&Job) + Send + Sync + 'static) -> Result<Arc<Self>> {
        fs::create_dir_all(root).map_err(disk)?;
        let store = Store::open(&root.join("history.sqlite"))?;
        let mut jobs = store.load()?;
        let prefs = store.preferences()?;
        for j in &mut jobs {
            if j.queue.is_empty() {
                j.queue = "Default".into()
            }
            if j.active() {
                if j.state == "finalizing"
                    && j.target().is_file()
                    && !j.hash.is_empty()
                    && transfer::hash(&j.target())? == j.hash
                {
                    j.state = "completed".into();
                    j.clean_tracks();
                } else if j.state == "canceling" {
                    j.state = "canceled".into()
                } else if j.state == "pausing" {
                    j.state = if j.scheduled { "queued" } else { "paused" }.into()
                } else if j.url.is_empty() {
                    j.state = "needs_action".into();
                    j.error = "Re-enter the private link.".into()
                } else {
                    j.state = "queued".into()
                }
                if j.paired && j.state != "completed" {
                    j.bytes = j.saved_bytes().to_string();
                }
                j.seq += 1;
                j.speed = 0;
                store.save(j)?
            }
        }
        let client = Client::builder()
            .https_only(false)
            .referer(false)
            .redirect(reqwest::redirect::Policy::custom(|a| {
                if a.previous().len() >= 8
                    || validate(a.url().as_str()).is_err()
                    || a.previous()
                        .last()
                        .is_some_and(|u| u.scheme() == "https" && a.url().scheme() == "http")
                {
                    a.error("Unsafe redirect")
                } else {
                    a.follow()
                }
            }))
            .connect_timeout(Duration::from_secs(10))
            .read_timeout(Duration::from_secs(20))
            .build()
            .map_err(|_| "HTTP initialization failed")?;
        let e = Arc::new(Self {
            pool: Default::default(),
            limits: Mutex::new(prefs.limits.clone()),
            prefs: Mutex::new(prefs),
            dispatch: Default::default(),
            closing: Default::default(),
            data: Mutex::new(Data { store, jobs }),
            client,
            rt: tokio::runtime::Builder::new_multi_thread()
                .worker_threads(2)
                .enable_all()
                .build()
                .map_err(disk)?,
            notify: Arc::new(notify),
        });
        e.tick();
        Ok(e)
    }
    fn running(&self, j: &Job) -> Result<()> {
        let d = self.data.lock().unwrap();
        if d.jobs.iter().any(|r| {
            r.id == j.id
                && r.attempt == j.attempt
                && matches!(
                    r.state.as_str(),
                    "probing" | "downloading" | "retry_wait" | "verifying"
                )
        }) {
            Ok(())
        } else {
            Err("Stopped".into())
        }
    }
    pub fn list(&self) -> Vec<Job> {
        self.data.lock().unwrap().jobs.clone()
    }
    pub fn get(&self, id: &str) -> Result<Job> {
        self.data
            .lock()
            .unwrap()
            .jobs
            .iter()
            .find(|j| j.id == id)
            .cloned()
            .ok_or("Download no longer exists.".into())
    }
    fn edit(&self, id: &str, f: impl FnOnce(&mut Job) -> Result<()>) -> Result<Job> {
        self.update_job(id, true, f)
    }
    // Live meter samples are ephemeral. Only state changes and durable
    // checkpoints need a synchronous SQLite commit.
    fn update_job(
        &self,
        id: &str,
        persist: bool,
        f: impl FnOnce(&mut Job) -> Result<()>,
    ) -> Result<Job> {
        let mut d = self.data.lock().unwrap();
        let i = d
            .jobs
            .iter()
            .position(|j| j.id == id)
            .ok_or("Unknown download")?;
        let mut j = d.jobs[i].clone();
        f(&mut j)?;
        if j.state != "downloading" {
            j.connections.clear();
        }
        j.seq += 1;
        if persist {
            d.store.save(&j)?;
        }
        d.jobs[i] = j.clone();
        drop(d);
        (self.notify)(&j);
        Ok(j)
    }
    pub async fn inspect_link(&self, raw: &str) -> Option<(Option<String>, Option<String>)> {
        let url = validate(raw).ok()?;
        let res = self
            .client
            .head(url)
            .timeout(Duration::from_secs(6))
            .header("Accept-Encoding", "identity")
            .send()
            .await
            .ok()?;
        if res.status() != 200
            || res
                .headers()
                .get("content-type")
                .and_then(|v| v.to_str().ok())
                .is_some_and(|v| v.starts_with("text/html"))
        {
            return None;
        }
        let len = res
            .headers()
            .get("content-length")
            .and_then(|s| s.to_str().ok())
            .and_then(|v| v.parse::<u64>().ok())
            .map(|n| n.to_string());
        let name = res
            .headers()
            .get("content-disposition")
            .and_then(|v| v.to_str().ok())
            .and_then(names::disposition);
        Some((len, name))
    }
    pub fn add(self: &Arc<Self>, mut draft: Draft) -> Result<Job> {
        let url = validate(&draft.url)?;
        let paired = !draft.audio_url.is_empty();
        if let Some(h) = draft.stream_height
            && (h > 8640
                || paired
                || !draft.youtube_id.is_empty()
                || !draft.audio_only && !draft.name.to_ascii_lowercase().ends_with(".mp4"))
        {
            return Err("Use an MP4 file for this video stream.".into());
        }
        if draft.audio_only
            && (paired
                || !draft.expected.trim().is_empty()
                || !draft.name.to_lowercase().ends_with(".mp3"))
        {
            return Err("Choose a single media source and an MP3 file name.".into());
        }
        if !draft.youtube_id.is_empty()
            && (!rangedesk_protocol::youtube_id(&draft.youtube_id)
                || !rangedesk_protocol::youtube_media(url.as_str()))
        {
            return Err("Invalid YouTube source.".into());
        }
        if paired {
            let audio = validate(&draft.audio_url)?;
            draft.audio_url = audio.to_string();
            if !rangedesk_protocol::youtube_media(url.as_str())
                || !rangedesk_protocol::youtube_media(audio.as_str())
                || ![".mp4", ".webm"]
                    .iter()
                    .any(|s| draft.name.to_lowercase().ends_with(s))
            {
                return Err("Choose a YouTube video and keep its MP4 or WebM extension.".into());
            }
        }
        let protected = storage::protect_source(url.as_str(), &draft.audio_url, &draft.youtube_id);
        let expected = draft.expected.trim().to_lowercase();
        if !expected.is_empty()
            && (expected.len() != 64 || !expected.bytes().all(|b| b.is_ascii_hexdigit()))
        {
            return Err("SHA-256 must contain 64 hex digits.".into());
        }
        if !draft.folder.is_absolute() || !draft.folder.is_dir() {
            return Err("Choose an existing destination folder.".into());
        }
        let folder = fs::canonicalize(&draft.folder).map_err(disk)?;
        let custom = !draft.name.trim().is_empty();
        let name = if custom {
            names::safe(&draft.name)
        } else {
            names::safe(&names::decode(url.path().rsplit('/').next().unwrap_or("")))
        };
        let source_webm = paired && name.to_lowercase().ends_with(".webm");
        let name = if source_webm && expected.is_empty() {
            format!("{}.mp4", &name[..name.len() - 5])
        } else {
            name
        };
        if draft.audio_only && !name.to_ascii_lowercase().ends_with(".mp3") {
            return Err("Choose a shorter MP3 file name.".into());
        }
        let name = names::unique(&folder, &name)?
            .file_name()
            .unwrap()
            .to_string_lossy()
            .into_owned();
        let queue = if draft.queue.is_empty() {
            "Default".into()
        } else {
            draft.queue
        };
        if !self.preferences().queues.iter().any(|q| q.name == queue) {
            return Err("Unknown queue.".into());
        }
        let j = Job {
            request_id: draft.request_id,
            queue,
            priority: draft.priority,
            position: now(),
            held: draft.later,
            category: draft.category,
            id: Uuid::new_v4().to_string(),
            name,
            folder,
            host: url.host_str().unwrap().to_string(),
            protected,
            stream_height: draft.stream_height,
            youtube_id: draft.youtube_id,
            audio_url: draft.audio_url,
            paired,
            source_webm,
            audio_only: draft.audio_only,
            url: url.to_string(),
            state: "queued".into(),
            attempt: 0,
            seq: 1,
            created: now(),
            bytes: "0".into(),
            kib: draft.kib,
            custom,
            expected,
            ..Default::default()
        };
        let mut d = self.data.lock().unwrap();
        if !j.request_id.is_empty() && d.jobs.iter().any(|r| r.request_id == j.request_id) {
            return Err("This proposal was already added.".into());
        }
        d.store.save(&j)?;
        d.jobs.insert(0, j.clone());
        drop(d);
        (self.notify)(&j);
        self.tick();
        self.get(&j.id)
    }
    fn launch(self: &Arc<Self>, j: Job) {
        let e = self.clone();
        thread::spawn(move || {
            let _guard = e.rt.enter();
            let outcome =
                std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| e.run_attempts(&j)))
                    .unwrap_or_else(|_| Err("Worker stopped. Retry the download.".into()));
            let terminal = e.edit(&j.id, |row| {
                row.speed = 0;
                row.retry_at = 0;
                if outcome.is_err() && row.stream_height.is_some() {
                    row.bytes = row.track_sizes.iter().sum::<u64>().to_string();
                }
                if outcome.is_err() && (!row.etag.is_empty() || row.paired) {
                    // In-flight bytes are not reusable until a validated range is synced.
                    row.bytes = row.saved_bytes().to_string();
                }
                if row.state == "canceling" {
                    row.state = "canceled".into()
                } else if row.state == "pausing" {
                    row.state = if row.scheduled { "queued" } else { "paused" }.into()
                } else if let Err(error) = outcome {
                    row.stale = error.starts_with("Resource changed");
                    if row.stale {
                        row.refresh_pending = false;
                    }
                    row.state = if row.stale
                        || error.starts_with("File operation")
                        || error.starts_with("HTTP 40")
                        || error.starts_with("HTTP 410")
                    {
                        "needs_action"
                    } else {
                        "failed"
                    }
                    .into();
                    row.error = error
                } else {
                    row.state = "completed".into()
                }
                Ok(())
            });
            if let Ok(job) = &terminal
                && job.state == "completed"
            {
                job.clean_tracks();
            }
            if let Err(error) = terminal {
                // Keep the app responsive when a full or disconnected disk also prevents history writes.
                let mut d = e.data.lock().unwrap();
                if let Some(row) = d.jobs.iter_mut().find(|r| r.id == j.id) {
                    row.state = "needs_action".into();
                    row.seq += 1;
                    row.error = error;
                    row.speed = 0;
                    let event = row.clone();
                    drop(d);
                    (e.notify)(&event)
                }
            }
            if !e.closing.load(std::sync::atomic::Ordering::Acquire) {
                e.tick()
            }
        });
    }
    pub fn pause(&self, id: &str) -> Result<Job> {
        self.suspend(id, false)
    }
    fn suspend(&self, id: &str, scheduled: bool) -> Result<Job> {
        self.edit(id, |j| {
            if j.state == "queued" && !scheduled {
                j.state = "paused".into();
                return Ok(());
            }
            j.scheduled = scheduled;
            if !matches!(
                j.state.as_str(),
                "probing" | "downloading" | "retry_wait" | "verifying"
            ) {
                return Err("Cannot pause now.".into());
            }
            j.state = "pausing".into();
            Ok(())
        })
    }
    pub fn cancel(&self, id: &str) -> Result<Job> {
        self.edit(id, |j| {
            j.state = match j.state.as_str() {
                "probing" | "downloading" | "verifying" | "retry_wait" => "canceling",
                "paused" | "queued" | "failed" | "needs_action" => "canceled",
                _ => return Err("This transfer cannot be canceled now.".into()),
            }
            .into();
            Ok(())
        })
    }
    pub fn resume(self: &Arc<Self>, id: &str, url: Option<String>, restart: bool) -> Result<Job> {
        let j = self.edit(id, |j| {
            if !matches!(
                j.state.as_str(),
                "queued" | "paused" | "failed" | "needs_action"
            ) {
                return Err("This job cannot resume.".into());
            }
            if let Some(link) = url {
                if j.paired {
                    return Err(
                        "This download needs two fresh tracks. Choose the video again in Chrome."
                            .into(),
                    );
                }
                let u = validate(&link)?;
                j.host = u.host_str().unwrap().into();
                j.refresh_pending = !restart && !j.ranges.is_empty();
                j.youtube_id.clear();
                j.youtube_status = 0;
                j.youtube_refreshes = 0;
                j.resumed_bytes.clear();
                j.protected = platform::protect(u.as_str());
                j.url = u.to_string()
            }
            if j.url.is_empty() {
                return Err("Refresh URL to restore this private link.".into());
            }
            if j.stale && !restart && !j.refresh_pending {
                return Err("The file changed. Choose Restart to start cleanly.".into());
            }
            if restart {
                if j.paired || j.stream_height.is_some() {
                    j.stream_done = 0;
                    j.stream_total = 0;
                    for i in 0..2 {
                        let p = j.track_path(i);
                        if p.try_exists().map_err(disk)? {
                            fs::rename(p, j.folder.join(format!(".{}.stale.part", Uuid::new_v4())))
                                .map_err(disk)?;
                        }
                    }
                    j.track_sizes = [0, 0];
                    j.track_hashes.clear();
                }
                if j.partial().exists() {
                    fs::rename(
                        j.partial(),
                        j.folder.join(format!(".{}.stale.part", Uuid::new_v4())),
                    )
                    .map_err(disk)?
                }
                j.generation += 1;
                j.youtube_status = 0;
                j.youtube_refreshes = 0;
                j.resumed_bytes.clear();
                j.refresh_pending = false;
                j.ranges.clear();
                j.resource.clear();
                j.etag.clear();
                j.bytes = "0".into();
            }
            j.stale = false;
            j.held = false;
            j.scheduled = false;
            j.error.clear();
            j.retries = 0;
            j.state = "queued".into();
            Ok(())
        })?;
        self.tick();
        self.get(&j.id)
    }
    pub fn shutdown(&self) {
        {
            let _guard = self.dispatch.lock().unwrap();
            self.closing
                .store(true, std::sync::atomic::Ordering::Release);
        }
        for j in self.list() {
            if j.active() {
                let _ = self.suspend(&j.id, true);
            }
        }
        while self.list().iter().any(Job::active) {
            thread::sleep(Duration::from_millis(20))
        }
    }
}
