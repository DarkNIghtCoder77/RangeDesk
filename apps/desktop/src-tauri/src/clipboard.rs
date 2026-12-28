// Read only on Add URL. Never expose unrelated clipboard data to the webview.
fn links(text: &str) -> Vec<String> {
    let mut urls = Vec::new();
    for line in text.split_whitespace() {
        let raw = line.trim();
        if urls.len() >= 64
            || raw.len() > 8192
            || !raw.split_once("://").is_some_and(|(s, host)| {
                (s.eq_ignore_ascii_case("http") || s.eq_ignore_ascii_case("https"))
                    && !host.starts_with('/')
            })
            || raw.contains('\\')
            || rangedesk_engine::validate(raw).is_err()
        {
            return Vec::new();
        }
        urls.push(raw.to_string());
    }
    urls
}
#[cfg(windows)]
fn read() -> Option<Vec<String>> {
    use windows_sys::Win32::System::{
        DataExchange::{CloseClipboard, GetClipboardData, OpenClipboard},
        Memory::{GlobalLock, GlobalSize, GlobalUnlock},
    };
    // CF_UNICODETEXT is an allocation owned by Windows. Bound the read and
    // keep it locked only long enough to copy the NUL-terminated text.
    unsafe {
        if OpenClipboard(std::ptr::null_mut()) == 0 {
            return None;
        }
        let data = GetClipboardData(13);
        let text = if data.is_null() {
            None
        } else {
            let count = GlobalSize(data) / 2;
            if !(1..=65536).contains(&count) {
                None
            } else {
                let p = GlobalLock(data).cast::<u16>();
                if p.is_null() {
                    None
                } else {
                    let raw = std::slice::from_raw_parts(p, count);
                    let val = raw
                        .iter()
                        .position(|c| *c == 0)
                        .and_then(|end| String::from_utf16(&raw[..end]).ok());
                    GlobalUnlock(data);
                    val
                }
            }
        };
        CloseClipboard();
        text.map(|s| links(&s))
    }
}
#[tauri::command]
pub async fn copied_links(window: tauri::WebviewWindow) -> Vec<String> {
    if window.label() != "main" {
        return vec![];
    }
    #[cfg(windows)]
    return tauri::async_runtime::spawn_blocking(read)
        .await
        .ok()
        .flatten()
        .unwrap_or_default();
    #[cfg(not(windows))]
    vec![]
}
#[test]
fn accepts_only_links() {
    assert_eq!(
        links("  https://example.org/file?x=1 \r\n http://example.org/z ").len(),
        2
    );
    for s in [
        "paste https://example.org/secret",
        "file:///test",
        "https://user:password@example.org",
        "https://foo.test/ abc",
        "https:/bad",
        "javascript:alert(1)",
    ] {
        assert!(links(s).is_empty(), "{s}");
    }
}
