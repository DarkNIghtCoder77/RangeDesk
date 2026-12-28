use super::*;
use rangedesk_engine::Connection;
use serde::Serialize;
use tauri::{WebviewUrl, WebviewWindow, WebviewWindowBuilder};

pub const PREFIX: &str = "progress-";
static OPENING: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());

#[derive(Clone, Serialize)]
pub struct Snapshot {
    job: Job,
    connections: Vec<Connection>,
}
impl Snapshot {
    fn new(mut job: Job) -> Self {
        let connections = std::mem::take(&mut job.connections);
        Self { job, connections }
    }
}
fn label(id: &str) -> String {
    format!("{PREFIX}{id}")
}
fn job_id(window: &WebviewWindow) -> Result<&str> {
    window
        .label()
        .strip_prefix(PREFIX)
        .ok_or_else(|| "A progress window is required.".into())
}

#[tauri::command]
pub async fn open_progress(
    app: AppHandle,
    window: WebviewWindow,
    engine: Shared<'_>,
    id: String,
) -> Result<()> {
    if window.label() != "main" {
        return Err("Open progress from the download list.".into());
    }
    let _guard = OPENING.lock().await;
    let job = engine.get(&id)?;
    let key = label(&job.id);
    if let Some(w) = app.get_webview_window(&key) {
        let _ = w.unminimize();
        w.show()
            .and_then(|_| w.set_focus())
            .map_err(|_| "Cannot focus progress window.")?;
        return Ok(());
    }
    // This is intentionally an independent native window. Closing it never stops a job.
    WebviewWindowBuilder::new(&app, key, WebviewUrl::App("index.html".into()))
        .title(&job.name)
        .inner_size(764., 664.)
        .min_inner_size(530., 390.)
        .center()
        .disable_drag_drop_handler()
        .build()
        .map_err(|_| "Could not open the progress window. Double-click to retry.")?;
    Ok(())
}

#[tauri::command]
pub fn progress_snapshot(window: WebviewWindow, engine: Shared) -> Result<Snapshot> {
    engine.get(job_id(&window)?).map(Snapshot::new)
}

#[tauri::command]
pub async fn set_file_limit(window: WebviewWindow, engine: Shared<'_>, kib: u32) -> Result<()> {
    let id = job_id(&window)?.to_owned();
    let engine = engine.inner().clone();
    blocking(move || engine.set_file_limit(&id, kib).map(|_| ())).await
}

pub fn update(app: &AppHandle, job: &Job) {
    let key = label(&job.id);
    if app.get_webview_window(&key).is_some() {
        let _ = app.emit_to(key, "transfer-progress", Snapshot::new(job.clone()));
    }
}

pub fn removed(app: &AppHandle, id: &str) {
    if let Some(window) = app.get_webview_window(&label(id)) {
        let _ = window.destroy();
    }
}
