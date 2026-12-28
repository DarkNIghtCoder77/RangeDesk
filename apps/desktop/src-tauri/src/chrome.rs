use super::*;

#[cfg(windows)]
const ORIGIN: &str = "chrome-extension://hjjlgjlmalcindkplmhknmeoidfpjfem/";
#[cfg(windows)]
fn folder() -> Result<PathBuf> {
    let root = std::env::current_exe()
        .map_err(|_| "Cannot locate RangeDesk.")?
        .with_file_name("chrome-extension");
    #[cfg(debug_assertions)]
    let root = if root.is_dir() {
        root
    } else {
        PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("../../extension/dist/chrome")
            .canonicalize()
            .map_err(|_| "Run pnpm build first.")?
    };
    if !root.join("manifest.json").is_file() || !root.join("overlay.js").is_file() {
        return Err("Reinstall RangeDesk or extract the entire portable ZIP.".into());
    }
    Ok(root)
}

#[cfg(windows)]
pub fn register(enabled: bool) -> Result<String> {
    use std::{env, fs, io::ErrorKind};
    use winreg::{RegKey, enums::HKEY_CURRENT_USER};
    let key = r"Software\Google\Chrome\NativeMessagingHosts\org.rangedesk.desktop";
    let hkcu = RegKey::predef(HKEY_CURRENT_USER);
    let path = PathBuf::from(env::var_os("LOCALAPPDATA").ok_or("Local app data unavailable.")?)
        .join(r"RangeDesk\NativeHost\chrome\host.json");
    let fail = |_: std::io::Error| {
        "Cannot update the Chrome native host for this Windows account.".to_string()
    };
    let existing = match hkcu.open_subkey(key) {
        Ok(k) => {
            let current: String = k.get_value("").map_err(fail)?;
            if std::path::Path::new(&current) != path {
                return Err(
                    "Another registration is already in use. Remove it with its installer first."
                        .into(),
                );
            }
            true
        }
        Err(e) if e.kind() == ErrorKind::NotFound => false,
        Err(e) => return Err(fail(e)),
    };
    if !enabled {
        if existing {
            hkcu.delete_subkey(key).map_err(fail)?;
            if path.is_file() {
                fs::remove_file(path).map_err(fail)?;
            }
        }
        return Ok(String::new());
    }
    let dir = folder()?;
    let host = env::current_exe()
        .map_err(fail)?
        .with_file_name("rangedesk-host.exe");
    if !host.is_file() {
        return Err("Install the bundled host or extract the full portable ZIP.".into());
    }
    let config = serde_json::json!({"name":"org.rangedesk.desktop","description":"RangeDesk link proposals","type":"stdio","path":host,"allowed_origins":[ORIGIN]});
    fs::create_dir_all(path.parent().unwrap()).map_err(fail)?;
    fs::write(&path, config.to_string()).map_err(fail)?;
    hkcu.create_subkey(key)
        .map_err(fail)?
        .0
        .set_value("", &path.to_string_lossy().to_string())
        .map_err(fail)?;
    Ok(dir.to_string_lossy().trim_start_matches(r"\\?\").into())
}

#[tauri::command]
pub async fn chrome_setup(
    window: tauri::WebviewWindow,
    engine: Shared<'_>,
    enabled: bool,
) -> Result<String> {
    if window.label() != "main" {
        return Err("Open Settings from the main window.".into());
    }
    #[cfg(windows)]
    {
        let e = engine.inner().clone();
        blocking(move || {
            let dir = register(enabled)?;
            if enabled {
                let mut p = e.preferences();
                p.browser = true;
                e.configure(p)?;
            }
            Ok(dir)
        })
        .await
    }
    #[cfg(not(windows))]
    {
        let _ = (engine, enabled);
        Err("Chrome integration needs Windows.".into())
    }
}
#[tauri::command]
pub fn copy_chrome_folder(window: tauri::WebviewWindow) -> Result<()> {
    if window.label() != "main" {
        return Err("Open Settings from the main window.".into());
    }
    #[cfg(windows)]
    {
        use windows_sys::Win32::{
            Foundation::GlobalFree,
            System::{
                DataExchange::{CloseClipboard, EmptyClipboard, OpenClipboard, SetClipboardData},
                Memory::{GMEM_MOVEABLE, GlobalAlloc, GlobalLock, GlobalUnlock},
            },
        };
        const UNICODE_TEXT: u32 = 13;
        const FAIL: &str = "Select the folder path and press Ctrl+C.";
        let owner = window.hwnd().map_err(|_| FAIL)?.0;
        let path: Vec<u16> = folder()?
            .to_string_lossy()
            .trim_start_matches(r"\\?\")
            .encode_utf16()
            .chain([0])
            .collect();
        // Only write our own fixed folder path. Windows takes ownership of
        // the movable allocation on success. Never read clipboard contents.
        unsafe {
            let mem = GlobalAlloc(GMEM_MOVEABLE, path.len() * 2);
            if mem.is_null() {
                return Err(FAIL.into());
            }
            let buf = GlobalLock(mem).cast::<u16>();
            if buf.is_null() {
                GlobalFree(mem);
                return Err(FAIL.into());
            }
            std::ptr::copy_nonoverlapping(path.as_ptr(), buf, path.len());
            GlobalUnlock(mem);
            if OpenClipboard(owner) == 0 {
                GlobalFree(mem);
                return Err(FAIL.into());
            }
            let ok = EmptyClipboard() != 0 && !SetClipboardData(UNICODE_TEXT, mem).is_null();
            CloseClipboard();
            if !ok {
                GlobalFree(mem);
                return Err(FAIL.into());
            }
        }
        Ok(())
    }
    #[cfg(not(windows))]
    Err("Chrome integration needs Windows.".into())
}

#[tauri::command]
pub async fn open_chrome_extensions(window: tauri::WebviewWindow) -> Result<()> {
    if window.label() != "main" {
        return Err("Open Settings from the main window.".into());
    }
    // Chrome ignores internal chrome:// URLs from other applications.
    // Open the bundled offline guide in a regular tab instead.
    #[cfg(windows)]
    {
        let guide = std::env::current_exe()
            .map_err(|_| "Cannot locate RangeDesk.")?
            .with_file_name("Chrome-setup.html");
        #[cfg(debug_assertions)]
        let guide = if guide.is_file() {
            guide
        } else {
            PathBuf::from(env!("CARGO_MANIFEST_DIR"))
                .join("../../../.tools/package-host/Chrome-setup.html")
        };
        if !guide.is_file() {
            return Err(
                "Use the guide in RangeDesk and open chrome://extensions in Chrome.".into(),
            );
        }
        let target =
            tauri::Url::from_file_path(&guide).map_err(|_| "Cannot open the Chrome guide.")?;
        for root in [
            "LOCALAPPDATA",
            "ProgramW6432",
            "ProgramFiles",
            "ProgramFiles(x86)",
        ] {
            if let Some(base) = std::env::var_os(root) {
                let exe = PathBuf::from(base).join(r"Google\Chrome\Application\chrome.exe");
                if exe.is_absolute()
                    && exe.is_file()
                    && std::process::Command::new(exe)
                        .arg(target.as_str())
                        .spawn()
                        .is_ok()
                {
                    return Ok(());
                }
            }
        }
    }
    Err("Open Chrome and enter chrome://extensions in the address bar.".into())
}

#[tauri::command]
pub async fn chrome_folder(window: tauri::WebviewWindow) -> Result<()> {
    if window.label() != "main" {
        return Err("Open Settings from the main window.".into());
    }
    #[cfg(windows)]
    {
        tauri_plugin_opener::open_path(folder()?, None::<String>)
            .map_err(|_| "Cannot open the extension folder.".into())
    }
    #[cfg(not(windows))]
    {
        Err("Chrome integration needs Windows.".into())
    }
}
