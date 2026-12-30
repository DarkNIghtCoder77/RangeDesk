#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
mod chrome;
mod clipboard;
mod ipc;
mod progress;
mod tray;
use rangedesk_engine::{Draft, Engine, Job, Preferences, Result};
use std::{path::PathBuf, sync::Arc};
use tauri::{AppHandle, Emitter, Manager, State};
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_notification::NotificationExt;
type Shared<'a> = State<'a, Arc<Engine>>;
#[tauri::command]
fn preferences(engine: Shared) -> Preferences {
    engine.preferences()
}
#[tauri::command]
async fn configure(app: AppHandle, engine: Shared<'_>, prefs: Preferences) -> Result<()> {
    let e = engine.inner().clone();
    let display = (prefs.theme.clone(), prefs.limits.maximum_speed);
    blocking(move || e.configure(prefs)).await?;
    let _ = app.emit("transfer-settings", display);
    Ok(())
}
#[tauri::command]
async fn remove_history(
    app: AppHandle,
    engine: Shared<'_>,
    id: String,
    delete: bool,
) -> Result<()> {
    let e = engine.inner().clone();
    let key = id.clone();
    blocking(move || e.remove(&id, delete)).await?;
    progress::removed(&app, &key);
    Ok(())
}
#[tauri::command]
async fn reorder(engine: Shared<'_>, ids: Vec<String>) -> Result<()> {
    let e = engine.inner().clone();
    blocking(move || e.reorder(ids)).await
}
#[tauri::command]
fn list_downloads(engine: Shared) -> Vec<Job> {
    engine.list()
}
#[tauri::command]
async fn discover_downloads(
    window: tauri::WebviewWindow,
    url: String,
) -> Result<serde_json::Value> {
    use rangedesk_protocol::helper::{Lookup, lookup};
    static SCANS: tokio::sync::Semaphore = tokio::sync::Semaphore::const_new(3);
    if window.label() != "main" {
        return Err("Use Batch Add in the main window.".into());
    }
    let url = rangedesk_engine::validate(&url)?;
    let _permit = SCANS.acquire().await.map_err(|_| "Scan canceled.")?;
    blocking(move || {
        let data = lookup(url.as_str(), Lookup::BatchFile).map_err(|e| {
            if e.kind() == std::io::ErrorKind::TimedOut {
                "Page timed out."
            } else {
                "Cannot start the bundled file scanner. Reinstall the complete package."
            }
        })?;
        serde_json::from_slice(&data)
            .map_err(|_| "The file scanner could not read this page.".into())
    })
    .await
}
#[tauri::command]
async fn inspect_link(
    window: tauri::WebviewWindow,
    engine: Shared<'_>,
    url: String,
) -> Result<Option<(Option<String>, Option<String>)>> {
    if !matches!(window.label(), "main" | "incoming") || url.len() > 8192 {
        return Ok(None);
    }
    Ok(engine.inspect_link(&url).await)
}
#[tauri::command]
async fn add_download(engine: Shared<'_>, draft: Draft) -> Result<Job> {
    let e = engine.inner().clone();
    blocking(move || e.add(draft)).await
}
#[tauri::command]
async fn cancel_download(engine: Shared<'_>, id: String) -> Result<Job> {
    let e = engine.inner().clone();
    blocking(move || e.cancel(&id)).await
}
async fn blocking<T: Send + 'static>(f: impl FnOnce() -> Result<T> + Send + 'static) -> Result<T> {
    tauri::async_runtime::spawn_blocking(f)
        .await
        .map_err(|_| "Worker stopped.".to_string())?
}
#[tauri::command]
async fn pause_download(engine: Shared<'_>, id: String) -> Result<Job> {
    let e = engine.inner().clone();
    blocking(move || e.pause(&id)).await
}
#[tauri::command]
async fn resume_download(
    engine: Shared<'_>,
    id: String,
    url: Option<String>,
    restart: bool,
) -> Result<Job> {
    let e = engine.inner().clone();
    blocking(move || e.resume(&id, url, restart)).await
}
#[tauri::command]
fn default_folder(app: AppHandle) -> Result<PathBuf> {
    app.path()
        .download_dir()
        .map_err(|_| "Choose a folder.".into())
}
#[tauri::command]
async fn pick_folder(app: AppHandle) -> Result<Option<PathBuf>> {
    blocking(move || {
        Ok(app
            .dialog()
            .file()
            .blocking_pick_folder()
            .and_then(|f| f.into_path().ok()))
    })
    .await
}
#[tauri::command]
async fn repair_video(window: tauri::WebviewWindow, app: AppHandle) -> Result<Option<String>> {
    if window.label() != "main" {
        return Err("Open from the main window.".into());
    }
    blocking(move || {
        let Some(file) = app
            .dialog()
            .file()
            .add_filter("Video", &["mp4", "webm", "m4v", "mov", "mkv"])
            .blocking_pick_file()
        else {
            return Ok(None);
        };
        let selected = file.into_path().map_err(|_| "Pick a local video.")?;
        let path = rangedesk_engine::repair_video(&selected)?;
        let _ = tauri_plugin_opener::reveal_item_in_dir(&path);
        Ok(Some(
            path.file_name()
                .unwrap_or_default()
                .to_string_lossy()
                .into_owned(),
        ))
    })
    .await
}
#[tauri::command]
fn reveal_file(engine: Shared, id: String) -> Result<()> {
    let j = engine.get(&id)?;
    if j.state != "completed" || !j.target().is_file() {
        return Err("File unavailable.".into());
    }
    tauri_plugin_opener::reveal_item_in_dir(j.target()).map_err(|_| "Cannot reveal file.".into())
}
#[cfg(debug_assertions)]
fn smoke_dir() -> Option<PathBuf> {
    std::env::var_os("RANGEDESK_SMOKE").map(PathBuf::from)
}
#[tauri::command]
fn smoke_result(app: AppHandle, report: String) {
    #[cfg(debug_assertions)]
    if let Some(root) = smoke_dir() {
        if std::env::var("RANGEDESK_SOURCE").as_deref() == Ok("stream-background")
            && report == "close-main"
        {
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.close();
            }
            return;
        }
        if std::env::var("RANGEDESK_SOURCE").as_deref() == Ok("live-guest")
            && report.starts_with("live-")
        {
            if std::env::var_os("RANGEDESK_LIVE_WEB").is_some()
                && let Some(main) = app.get_webview_window("main")
            {
                if report == "live-ready" {
                    let _ = main.hide();
                }
                if report.starts_with("live-done-") && report.contains(".zip") {
                    let _ = main.show();
                    let _ = main.set_focus();
                }
            }
            std::fs::write(root.join("stage.txt"), report).unwrap();
            return;
        }
        if matches!(
            std::env::var("RANGEDESK_SOURCE").as_deref(),
            Ok("batch-guest" | "mixed-guest" | "quick-guest")
        ) && matches!(
            report.as_str(),
            "paste"
                | "review"
                | "complete"
                | "guide"
                | "chrome"
                | "checking"
                | "active"
                | "clipboard"
                | "quick-ready"
                | "installer"
                | "audio-ready"
                | "audio"
                | "movie"
        ) {
            std::fs::write(root.join("stage.txt"), report).unwrap();
            return;
        }
        std::fs::write(root.join("result.json"), report).unwrap();
        app.exit(0)
    }
    #[cfg(not(debug_assertions))]
    let _ = (app, report);
}
#[cfg(windows)]
fn locate_webview() {
    // Windows Sandbox can inherit a stale runtime registration from the host.
    // Prefer normal Evergreen discovery and respect explicit runtime overrides.
    use std::env;
    if env::var_os("WEBVIEW2_BROWSER_EXECUTABLE_FOLDER").is_some() {
        return;
    }
    let Some(base) = env::var_os("ProgramFiles(x86)") else {
        return;
    };
    let root = PathBuf::from(base).join(r"Microsoft\EdgeWebView\Application");
    if let Ok(version) = tauri::webview_version()
        && root.join(version).join("msedgewebview2.exe").is_file()
    {
        return;
    }
    let Ok(entries) = root.read_dir() else { return };
    let candidate = entries
        .flatten()
        .filter_map(|entry| {
            let path = entry.path();
            let version = entry
                .file_name()
                .to_str()?
                .split('.')
                .map(str::parse::<u32>)
                .collect::<std::result::Result<Vec<_>, _>>()
                .ok()?;
            (version.len() == 4 && path.join("msedgewebview2.exe").is_file())
                .then_some((version, path))
        })
        .max();
    if let Some((_, folder)) = candidate {
        // Windows only, before starting Tauri or spawning application threads.
        unsafe { env::set_var("WEBVIEW2_BROWSER_EXECUTABLE_FOLDER", folder) }
    }
}
fn main() {
    #[cfg(windows)]
    locate_webview();
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _, _| {
            if let Some(w) = app.get_webview_window("main") {
                let _ = w.show();
                let _ = w.set_focus();
            }
        }))
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_notification::init())
        .on_window_event(|w, event| {
            if w.label() == "incoming"
                && let tauri::WindowEvent::CloseRequested { api, .. } = event
            {
                api.prevent_close();
                let _ = w.emit_to("incoming", "cancel-incoming", ());
            }
            if w.label() == "main"
                && let tauri::WindowEvent::CloseRequested { api, .. } = event
            {
                let engine = w.state::<Arc<Engine>>();
                let prefs = engine.preferences();
                let keep_running = if engine.has_background_work() {
                    prefs.background
                } else {
                    prefs.tray
                };
                if keep_running {
                    api.prevent_close();
                    let _ = w.hide();
                } else if w
                    .webview_windows()
                    .keys()
                    .any(|key| key.starts_with(progress::PREFIX) || key == "incoming")
                {
                    w.app_handle().exit(0);
                }
            }
        })
        .setup(|app| {
            let root = app.path().app_local_data_dir()?;
            #[cfg(debug_assertions)]
            let root = smoke_dir().unwrap_or(root);
            let handle = app.handle().clone();
            let engine = Engine::open(&root, move |job| {
                let _ = handle.emit_to("main", "job", job);
                progress::update(&handle, job);
                if job.state == "completed"
                    && handle
                        .try_state::<Arc<Engine>>()
                        .is_some_and(|e| e.preferences().notify)
                {
                    let _ = handle
                        .notification()
                        .builder()
                        .title("Download complete")
                        .body(&job.name)
                        .show();
                }
            })?;
            let weak = Arc::downgrade(&engine);
            let handle_for_tray = app.handle().clone();
            std::thread::spawn(move || {
                while let Some(e) = weak.upgrade() {
                    e.tick();
                    tray::status(&handle_for_tray, &e);
                    drop(e);
                    std::thread::sleep(std::time::Duration::from_secs(1))
                }
            });
            app.manage(engine);
            app.manage(ipc::Inbox::default());
            #[cfg(windows)]
            ipc::serve(app.handle().clone(), root);
            tray::install(app.handle())?;
            Ok(())
        })
        .on_page_load(|webview, payload| {
            #[cfg(debug_assertions)]
            if webview.label() == "incoming"
                && matches!(
                    std::env::var("RANGEDESK_SOURCE").as_deref(),
                    Ok("quick-guest" | "live-guest")
                )
                && smoke_dir().as_deref() == Some(std::path::Path::new(r"C:\rd\profile"))
                && matches!(payload.event(), tauri::webview::PageLoadEvent::Finished)
            {
                let _ = webview.eval(
                    if std::env::var("RANGEDESK_SOURCE").as_deref() == Ok("live-guest") {
                        include_str!("live-test.js")
                    } else {
                        include_str!("quick-test.js")
                    },
                );
            }
            #[cfg(debug_assertions)]
            if webview.label() == "main"
                && let Some(root) = smoke_dir()
                && matches!(payload.event(), tauri::webview::PageLoadEvent::Finished)
            {
                let input = serde_json::json!([
                    root,
                    std::env::var("RANGEDESK_SOURCE").unwrap_or_default()
                ]);
                let _ = webview.eval(format!("({})({input})", include_str!("smoke.js")));
            }
            #[cfg(not(debug_assertions))]
            let _ = (webview, payload);
        })
        .invoke_handler(tauri::generate_handler![
            clipboard::copied_links,
            chrome::chrome_setup,
            chrome::chrome_folder,
            chrome::copy_chrome_folder,
            chrome::open_chrome_extensions,
            discover_downloads,
            progress::open_progress,
            progress::progress_snapshot,
            progress::set_file_limit,
            ipc::next_proposal,
            ipc::dismiss_proposal,
            preferences,
            configure,
            remove_history,
            reorder,
            list_downloads,
            inspect_link,
            add_download,
            cancel_download,
            pause_download,
            resume_download,
            default_folder,
            pick_folder,
            repair_video,
            reveal_file,
            smoke_result
        ])
        .build(tauri::generate_context!())
        .expect("desktop startup failed")
        .run(|app, event| {
            if let tauri::RunEvent::Exit = event {
                app.state::<Arc<Engine>>().shutdown()
            }
        });
}
