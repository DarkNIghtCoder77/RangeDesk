#[cfg(windows)]
use base64::{Engine as _, engine::general_purpose::STANDARD};
use std::{io, path::Path};
#[cfg(windows)]
fn dpapi(data: &[u8], encrypt: bool) -> Option<Vec<u8>> {
    use std::ptr::{null, null_mut};
    use windows_sys::Win32::{
        Foundation::LocalFree,
        Security::Cryptography::{
            CRYPT_INTEGER_BLOB, CRYPTPROTECT_UI_FORBIDDEN, CryptProtectData, CryptUnprotectData,
        },
    };
    let input = CRYPT_INTEGER_BLOB {
        cbData: data.len().try_into().ok()?,
        pbData: data.as_ptr().cast_mut(),
    };
    let mut out = CRYPT_INTEGER_BLOB::default();
    // DPAPI reads the input for this call only. Copy and free its allocated result.
    unsafe {
        let ok = if encrypt {
            CryptProtectData(
                &input,
                null(),
                null(),
                null(),
                null(),
                CRYPTPROTECT_UI_FORBIDDEN,
                &mut out,
            )
        } else {
            CryptUnprotectData(
                &input,
                null_mut(),
                null(),
                null(),
                null(),
                CRYPTPROTECT_UI_FORBIDDEN,
                &mut out,
            )
        };
        if ok == 0 || out.pbData.is_null() {
            return None;
        }
        let bytes = std::slice::from_raw_parts(out.pbData, out.cbData as usize).to_vec();
        LocalFree(out.pbData.cast());
        Some(bytes)
    }
}
#[cfg(windows)]
pub fn protect(url: &str) -> Option<String> {
    dpapi(url.as_bytes(), true).map(|v| format!("dpapi:{}", STANDARD.encode(v)))
}
#[cfg(not(windows))]
pub fn protect(url: &str) -> Option<String> {
    (!url.contains(['?', '\n'])).then(|| url.to_string())
}
pub fn unprotect(value: &str) -> Option<String> {
    #[cfg(windows)]
    if let Some(encoded) = value.strip_prefix("dpapi:") {
        return String::from_utf8(dpapi(&STANDARD.decode(encoded).ok()?, false)?).ok();
    }
    super::validate(value).ok().map(|u| u.to_string())
}
#[cfg(windows)]
pub fn publish(part: &Path, dest: &Path) -> io::Result<()> {
    use std::os::windows::ffi::OsStrExt;
    use windows_sys::Win32::Storage::FileSystem::{MOVEFILE_WRITE_THROUGH, MoveFileExW};
    let wide = |p: &Path| p.as_os_str().encode_wide().chain([0]).collect::<Vec<_>>();
    let (from, to) = (wide(part), wide(dest));
    // Both buffers are NUL-terminated and live through the call. No REPLACE_EXISTING.
    if unsafe { MoveFileExW(from.as_ptr(), to.as_ptr(), MOVEFILE_WRITE_THROUGH) } == 0 {
        return Err(io::Error::last_os_error());
    }
    Ok(())
}
#[cfg(not(windows))]
pub fn publish(part: &Path, dest: &Path) -> io::Result<()> {
    std::fs::hard_link(part, dest)?;
    let _ = std::fs::remove_file(part);
    Ok(())
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn signed_source() {
        let url = "https://example.org/file?token=private";
        if let Some(protected) = protect(url) {
            assert!(!protected.contains("private"));
            assert_eq!(unprotect(&protected).as_deref(), Some(url))
        }
    }
    #[test]
    fn no_overwrite() {
        let root = tempfile::tempdir().unwrap();
        let a = root.path().join("part");
        let b = root.path().join("out");
        std::fs::write(&a, "new").unwrap();
        std::fs::write(&b, "keep").unwrap();
        assert!(publish(&a, &b).is_err());
        assert_eq!(std::fs::read(&b).unwrap(), b"keep");
    }
}
