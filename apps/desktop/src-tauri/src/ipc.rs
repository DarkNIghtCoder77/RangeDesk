use super::*;
use rangedesk_protocol::Proposal;
use std::{collections::VecDeque, sync::Mutex};
#[derive(Default)]
pub struct Inbox {
    pending: Mutex<VecDeque<Proposal>>,
    seen: Mutex<VecDeque<String>>,
    presenting: tokio::sync::Mutex<()>,
    browser: Mutex<std::collections::HashMap<String, tokio::sync::oneshot::Sender<bool>>>,
}
#[tauri::command]
pub fn next_proposal(inbox: State<Inbox>) -> Option<Proposal> {
    inbox.pending.lock().unwrap().front().cloned()
}
#[tauri::command]
pub fn dismiss_proposal(
    app: AppHandle,
    inbox: State<Inbox>,
    id: String,
    keep_in_browser: Option<bool>,
) {
    if let Some(reply) = inbox.browser.lock().unwrap().remove(&id) {
        let _ = reply.send(keep_in_browser.unwrap_or(false));
    }
    let mut pending = inbox.pending.lock().unwrap();
    pending.retain(|v| v.request_id != id);
    let empty = pending.is_empty();
    drop(pending);
    if empty && let Some(window) = app.get_webview_window("incoming") {
        let _ = window.hide();
        if !inbox.pending.lock().unwrap().is_empty() {
            let _ = window.show();
        }
    }
    let mut seen = inbox.seen.lock().unwrap();
    seen.push_back(id);
    if seen.len() > 1024 {
        seen.pop_front();
    }
}
#[cfg(windows)]
async fn present(app: &AppHandle, p: Proposal) -> &'static str {
    let state = app.state::<Inbox>();
    let _guard = state.presenting.lock().await;
    let engine = app.state::<Arc<Engine>>();
    if !p.valid() || !engine.preferences().browser {
        return "error";
    }
    if engine.list().iter().any(|j| j.request_id == p.request_id) {
        return "accepted";
    }
    let inbox = app.state::<Inbox>();
    let mut pending = inbox.pending.lock().unwrap();
    if inbox.seen.lock().unwrap().contains(&p.request_id) {
        return "declined";
    }
    if pending.iter().any(|v| v.request_id == p.request_id) {
        return "presented";
    }
    if pending.len() >= 64 {
        return "error";
    }
    let id = p.request_id.clone();
    pending.push_back(p);
    drop(pending);
    // One native confirmation window per app. Queue further clicks behind this one.
    let result = if let Some(w) = app.get_webview_window("incoming") {
        let _ = w.unminimize();
        let _ = app.emit_to("incoming", "inbox-ready", ());
        w.show().and_then(|_| w.set_focus())
    } else {
        tauri::WebviewWindowBuilder::new(
            app,
            "incoming",
            tauri::WebviewUrl::App("index.html".into()),
        )
        .title("RangeDesk · Add download")
        .inner_size(566., 416.)
        .min_inner_size(445., 365.)
        .center()
        .disable_drag_drop_handler()
        .build()
        .map(|w| {
            let _ = w.set_focus();
        })
    };
    if result.is_err() {
        inbox.pending.lock().unwrap().retain(|q| q.request_id != id);
        return "error";
    }
    "presented"
}
#[cfg(windows)]
async fn review(app: &AppHandle, mut p: Proposal) -> &'static str {
    if !p.valid() || !app.state::<Arc<Engine>>().preferences().browser {
        return "error";
    }
    if p.browser_name.is_none() {
        return present(app, p).await;
    }
    // Only take a transfer away from Chrome when the desktop can independently
    // reach the file without a session. Keep browser-only data in Chrome.
    if !p.browser_managed {
        let engine = app.state::<Arc<Engine>>().inner().clone();
        if let Some((length, name)) = engine.inspect_link(&p.url).await {
            let length = length.and_then(|v| v.parse::<u64>().ok());
            if length.is_some() && p.source_bytes.is_none_or(|size| Some(size) == length) {
                p.source_bytes = length;
                if let Some(name) = name {
                    p.browser_name = Some(name)
                }
                return present(app, p).await;
            }
        }
        p.browser_managed = true;
    }
    let Ok(url) = url_origin(&p.url) else {
        return "error";
    };
    p.url = url;
    let id = p.request_id.clone();
    let inbox = app.state::<Inbox>();
    let (tx, rx) = tokio::sync::oneshot::channel();
    {
        let mut waiting = inbox.browser.lock().unwrap();
        if waiting.contains_key(&id) || waiting.len() >= 32 {
            return "error";
        }
        waiting.insert(id.clone(), tx);
    }
    let status = present(app, p).await;
    if status != "presented" {
        inbox.browser.lock().unwrap().remove(&id);
        return status;
    }
    match tokio::time::timeout(std::time::Duration::from_secs(90), rx).await {
        Ok(Ok(true)) => "browser",
        Ok(Ok(false)) => "declined",
        _ => {
            dismiss_proposal(app.clone(), inbox, id, None);
            let _ = app.emit_to("incoming", "inbox-ready", ());
            "declined"
        }
    }
}
#[cfg(windows)]
fn url_origin(raw: &str) -> Result<String> {
    Ok(format!(
        "{}/",
        rangedesk_engine::validate(raw)?
            .origin()
            .ascii_serialization()
    ))
}
#[cfg(windows)]
pub fn serve(app: AppHandle, root: PathBuf) {
    use rangedesk_protocol::{MAX, pipe_name, ticket};
    use tokio::{
        io::{AsyncReadExt, AsyncWriteExt},
        net::windows::named_pipe::ServerOptions,
    };
    use windows_sys::Win32::{
        Foundation::LocalFree,
        Security::{
            Authorization::ConvertStringSecurityDescriptorToSecurityDescriptorW,
            SECURITY_ATTRIBUTES,
        },
    };
    tauri::async_runtime::spawn(async move {
        let id = ticket();
        let name = pipe_name(&id).unwrap();
        let descriptor = "D:P(A;;GA;;;OW)\0".encode_utf16().collect::<Vec<_>>();
        // Only the owner can connect. The kernel copies this descriptor during creation.
        let make_pipe = |first: bool| unsafe {
            let mut ptr = std::ptr::null_mut();
            if ConvertStringSecurityDescriptorToSecurityDescriptorW(
                descriptor.as_ptr(),
                1,
                &mut ptr,
                std::ptr::null_mut(),
            ) == 0
            {
                return Err(std::io::Error::last_os_error());
            }
            let mut sa = SECURITY_ATTRIBUTES {
                nLength: std::mem::size_of::<SECURITY_ATTRIBUTES>() as u32,
                lpSecurityDescriptor: ptr,
                bInheritHandle: 0,
            };
            let pipe = ServerOptions::new()
                .first_pipe_instance(first)
                .reject_remote_clients(true)
                .create_with_security_attributes_raw(&name, std::ptr::addr_of_mut!(sa).cast());
            LocalFree(ptr);
            pipe
        };
        let Ok(mut pipe) = make_pipe(true) else {
            return;
        };
        if std::fs::write(root.join("pipe.id"), id).is_err() {
            return;
        }
        let slots = Arc::new(tokio::sync::Semaphore::new(64));
        while pipe.connect().await.is_ok() {
            // A pending browser confirmation must not stall other native messages.
            let Ok(next) = make_pipe(false) else { break };
            let mut pipe = std::mem::replace(&mut pipe, next);
            let Ok(permit) = slots.clone().try_acquire_owned() else {
                continue;
            };
            let app = app.clone();
            tauri::async_runtime::spawn(async move {
                let _permit = permit;
                let _ = tokio::time::timeout(std::time::Duration::from_secs(105), async {
                    let n = pipe.read_u32_le().await? as usize;
                    if n > MAX {
                        return Ok::<(), std::io::Error>(());
                    }
                    let mut bytes = vec![0; n];
                    pipe.read_exact(&mut bytes).await?;
                    let status = match serde_json::from_slice(&bytes) {
                        Ok(p) => review(&app, p).await,
                        Err(_) => "error",
                    };
                    pipe.write_u32_le(status.len() as u32).await?;
                    pipe.write_all(status.as_bytes()).await?;
                    // Client closes its handle after consuming the response.
                    let _ = pipe.read_u8().await;
                    Ok(())
                })
                .await;
                let _ = pipe.disconnect();
            });
        }
    });
}
