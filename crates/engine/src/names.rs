use percent_encoding::percent_decode_str;
use std::path::{Path, PathBuf};
pub fn decode(s: &str) -> String {
    percent_decode_str(s).decode_utf8_lossy().into_owned()
}
pub fn safe(s: &str) -> String {
    let s = s.rsplit(['/', '\\']).next().unwrap_or("");
    let cleaned: String = s
        .chars()
        .filter(|c| {
            !c.is_control()
                && !r#"<>:"|?*"#.contains(*c)
                && !matches!(*c,'\u{202a}'..='\u{202e}'|'\u{2066}'..='\u{2069}')
        })
        .take(95)
        .collect();
    let cleaned = cleaned.trim_matches([' ', '.']);
    let stem = cleaned
        .split('.')
        .next()
        .unwrap_or("")
        .trim_end()
        .to_uppercase();
    if cleaned.is_empty() {
        return "download.bin".into();
    }
    if matches!(
        stem.as_str(),
        "CON" | "PRN" | "AUX" | "NUL" | "CONIN$" | "CONOUT$"
    ) || ["COM", "LPT"].iter().any(|p| {
        stem.strip_prefix(p)
            .is_some_and(|s| s.chars().count() == 1 && "0123456789¹²³".contains(s))
    }) {
        return format!("_{cleaned}");
    }
    cleaned.to_owned()
}
pub fn disposition(header: &str) -> Option<String> {
    let mut fallback = None;
    for part in header.split(';').skip(1) {
        if let Some((k, v)) = part.trim().split_once('=') {
            let v = v.trim().trim_matches('"');
            if k.eq_ignore_ascii_case("filename*")
                && let Some((_, utf)) = v.split_once("''")
            {
                return Some(safe(&decode(utf)));
            }
            if k.eq_ignore_ascii_case("filename") {
                fallback = Some(safe(v))
            }
        }
    }
    fallback
}
pub fn unique(dir: &Path, name: &str) -> Result<PathBuf, String> {
    let p = Path::new(name);
    let stem = p.file_stem().unwrap_or_default().to_string_lossy();
    let ext = p
        .extension()
        .map(|e| format!(".{}", e.to_string_lossy()))
        .unwrap_or_default();
    for n in 0..10000 {
        let path = dir.join(if n == 0 {
            name.to_owned()
        } else {
            format!("{stem} ({n}){ext}")
        });
        if path.as_os_str().len() > 240 && cfg!(windows) {
            return Err("Choose a shorter name or folder.".into());
        }
        if path
            .symlink_metadata()
            .is_err_and(|e| e.kind() == std::io::ErrorKind::NotFound)
        {
            return Ok(path);
        }
    }
    Err("Choose another name or folder.".into())
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn filenames() {
        assert_eq!(safe("../AUX.txt. "), "_AUX.txt");
        assert_eq!(safe("a\\b:e?"), "be");
        assert_eq!(
            disposition("attachment; filename*=UTF-8''..%2Ftest%20file.bin").unwrap(),
            "test file.bin"
        );
    }
}
