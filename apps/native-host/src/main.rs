//! One native-messaging request per browser invocation. No queue or logging.
use rangedesk_protocol::{Proposal, read, write};
use std::io;
fn resolve(page: &str) -> io::Result<serde_json::Value> {
    use rangedesk_protocol::helper::{Lookup, lookup};
    let data = lookup(page, Lookup::PublicVideo)?;
    serde_json::from_slice(&data).map_err(|_| io::ErrorKind::InvalidData.into())
}
#[cfg(windows)]
fn forward(data: &[u8]) -> io::Result<String> {
    use std::{fs, os::windows::fs::OpenOptionsExt, path::PathBuf, thread, time::Duration};
    let root = PathBuf::from(std::env::var_os("LOCALAPPDATA").ok_or(io::ErrorKind::NotFound)?)
        .join("org.rangedesk.desktop");
    #[cfg(debug_assertions)]
    let root = std::env::var_os("RANGEDESK_SMOKE")
        .map(PathBuf::from)
        .unwrap_or(root);
    let open = || {
        let name = rangedesk_protocol::pipe_name(&fs::read_to_string(root.join("pipe.id"))?)?;
        fs::OpenOptions::new()
            .read(true)
            .write(true)
            .security_qos_flags(0x10000)
            .open(name)
    };
    for i in 0..50 {
        if let Ok(mut pipe) = open() {
            write(&mut pipe, data)?;
            return String::from_utf8(read(&mut pipe)?)
                .map_err(|_| io::ErrorKind::InvalidData.into());
        }
        if i == 2 {
            let exe = std::env::current_exe()?.with_file_name("rangedesk.exe");
            #[cfg(debug_assertions)]
            if std::env::var_os("RANGEDESK_SMOKE").is_some() {
                return Err(io::ErrorKind::NotConnected.into());
            }
            std::process::Command::new(exe)
                .stdin(std::process::Stdio::null())
                .stdout(std::process::Stdio::null())
                .stderr(std::process::Stdio::null())
                .spawn()?;
        }
        thread::sleep(Duration::from_millis(100))
    }
    Err(io::ErrorKind::NotConnected.into())
}
#[cfg(not(windows))]
fn forward(_: &[u8]) -> io::Result<String> {
    Err(io::ErrorKind::Unsupported.into())
}
fn main() {
    let Ok(data) = read(io::stdin().lock()) else {
        return;
    };
    let request = serde_json::from_slice::<Proposal>(&data);
    let id = serde_json::from_slice::<serde_json::Value>(&data)
        .ok()
        .and_then(|v| {
            v.get("requestId")?
                .as_str()
                .filter(|s| s.len() < 80)
                .map(String::from)
        })
        .unwrap_or_default();
    if let Ok(r) = &request
        && r.stream_lookup()
    {
        use rangedesk_protocol::helper::{Lookup, lookup};
        let query = serde_json::json!({"url":r.url}).to_string();
        let mut result = lookup(&query, Lookup::Stream)
            .ok()
            .and_then(|bytes| serde_json::from_slice::<serde_json::Value>(&bytes).ok())
            .filter(|v| v.is_object() && v.to_string().len() < rangedesk_protocol::MAX - 128)
            .unwrap_or_else(|| serde_json::json!({"error":"Unable to check this playlist."}));
        result["requestId"] = id.into();
        let _ = write(io::stdout().lock(), result.to_string().as_bytes());
        return;
    }
    if let Ok(r) = &request
        && r.public_lookup()
    {
        let mut result =
            resolve(&r.url).unwrap_or_else(|_| serde_json::json!({"status":"helper_error"}));
        if result.is_object() && result.to_string().len() < rangedesk_protocol::MAX - 128 {
            result["requestId"] = id.into();
            let _ = write(io::stdout().lock(), result.to_string().as_bytes());
        }
        return;
    }
    let status = if request.is_ok_and(|r| r.valid()) {
        forward(&data).unwrap_or_default()
    } else {
        String::new()
    };
    let status = match status.as_str() {
        "presented" | "accepted" | "declined" | "browser" => status.as_str(),
        _ => "error",
    };
    let response = serde_json::json!({"requestId":id,"status":status});
    let _ = write(io::stdout().lock(), response.to_string().as_bytes());
}
