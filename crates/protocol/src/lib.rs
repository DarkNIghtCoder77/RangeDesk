pub mod helper;
use serde::{Deserialize, Serialize};
use std::io::{self, Read, Write};
use uuid::Uuid;
pub const MAX: usize = 65536;
pub fn youtube_id(s: &str) -> bool {
    s.len() == 11
        && s.bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'_' | b'-'))
}
pub fn youtube_media(raw: &str) -> bool {
    raw.len() <= 8192
        && url::Url::parse(raw).is_ok_and(|u| {
            u.scheme() == "https"
                && u.username().is_empty()
                && u.password().is_none()
                && u.port().is_none()
                && u.path() == "/videoplayback"
                && u.host_str()
                    .is_some_and(|h| h.ends_with(".googlevideo.com"))
        })
}
#[derive(Clone, Deserialize, Serialize, Debug)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Proposal {
    pub version: u8,
    #[serde(rename = "type")]
    pub kind: String,
    pub request_id: String,
    pub url: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub suggested_name: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub audio_url: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub youtube_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub stream_height: Option<u32>,
    #[serde(default)]
    pub audio_only: bool,
    #[serde(default)]
    pub video: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub source_bytes: Option<u64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub browser_name: Option<String>,
    #[serde(default)]
    pub browser_managed: bool,
}
impl Proposal {
    pub fn valid(&self) -> bool {
        self.valid_envelope()
            && self.kind == "propose_download"
            && self.stream_height.is_none_or(|h| {
                h <= 8640
                    && self.video
                    && self.audio_url.is_none()
                    && self.youtube_id.is_none()
                    && self.suggested_name.is_none()
                    && self.browser_name.is_none()
            })
            && self.youtube_id.as_deref().is_none_or(|id| {
                youtube_id(id)
                    && youtube_media(&self.url)
                    && self
                        .suggested_name
                        .as_deref()
                        .is_some_and(|s| s.starts_with("YouTube - "))
            })
            && (!self.browser_managed || self.browser_name.is_some())
            && self.browser_name.as_deref().is_none_or(|s| {
                self.suggested_name.is_none()
                    && self.audio_url.is_none()
                    && !self.audio_only
                    && !s.trim_matches([' ', '.']).is_empty()
                    && s.chars().count() <= 255
                    && !s.chars().any(|c| {
                        c.is_control()
                            || r#"<>:"/\|?*"#.contains(c)
                            || matches!(c,'\u{202a}'..='\u{202e}'|'\u{2066}'..='\u{2069}')
                    })
            })
            && self.audio_url.as_deref().is_none_or(|audio| {
                self.suggested_name
                    .as_deref()
                    .is_some_and(|n| n.starts_with("YouTube - "))
                    && youtube_media(audio)
                    && youtube_media(&self.url)
            })
            && self.suggested_name.as_deref().is_none_or(|s| {
                let Some(stem) = s.strip_suffix(".mp4").or_else(|| {
                    self.audio_url
                        .as_ref()
                        .and_then(|_| s.strip_suffix(".webm"))
                }) else {
                    return false;
                };
                s.len() <= 240
                    && ["YouTube - ", "Facebook - ", "Instagram - "]
                        .iter()
                        .any(|prefix| stem.starts_with(prefix))
                    && stem
                        .chars()
                        .all(|c| c.is_alphanumeric() || " _()-".contains(c))
            })
    }
    pub fn public_lookup(&self) -> bool {
        self.browser_name.is_none()
            && !self.browser_managed
            && self.source_bytes.is_none()
            && !self.audio_only
            && !self.video
            && self.kind == "resolve_public"
            && self.youtube_id.is_none()
            && self.suggested_name.is_none()
            && self.audio_url.is_none()
            && self.url.len() <= 160
            && self.url.is_ascii()
            && [
                "https://www.youtube.com/watch?v=",
                "https://www.instagram.com/reel/",
                "https://www.instagram.com/p/",
                "https://www.facebook.com/watch/?v=",
                "https://www.facebook.com/reel/",
            ]
            .iter()
            .any(|prefix| self.url.starts_with(prefix))
            && self.valid_envelope()
    }
    pub fn stream_lookup(&self) -> bool {
        self.kind == "resolve_stream" && self.valid_envelope()
    }
    fn valid_envelope(&self) -> bool {
        self.version == 1
            && self.url.len() <= 8192
            && Uuid::parse_str(&self.request_id).is_ok_and(|v| v.to_string() == self.request_id)
            && url::Url::parse(&self.url).is_ok_and(|v| {
                matches!(v.scheme(), "http" | "https")
                    && v.has_host()
                    && v.username().is_empty()
                    && v.password().is_none()
            })
    }
}
pub fn pipe_name(id: &str) -> io::Result<String> {
    let id = Uuid::parse_str(id).map_err(|_| io::ErrorKind::InvalidData)?;
    Ok(format!(r"\\.\pipe\RangeDesk-{id}"))
}
pub fn ticket() -> String {
    Uuid::new_v4().to_string()
}
pub fn read(mut input: impl Read) -> io::Result<Vec<u8>> {
    let mut size = [0; 4];
    input.read_exact(&mut size)?;
    let n = u32::from_le_bytes(size) as usize;
    if n == 0 || n > MAX {
        return Err(io::ErrorKind::InvalidData.into());
    }
    let mut data = vec![0; n];
    input.read_exact(&mut data)?;
    Ok(data)
}
pub fn write(mut out: impl Write, data: &[u8]) -> io::Result<()> {
    if data.len() > MAX {
        return Err(io::ErrorKind::InvalidData.into());
    }
    out.write_all(&(data.len() as u32).to_le_bytes())?;
    out.write_all(data)?;
    out.flush()
}
#[test]
fn malformed() {
    assert!(read(&[255u8; 4][..]).is_err());
    assert!(read(&[1, 0, 0, 0][..]).is_err());
    let mut p = Proposal {
        version: 1,
        kind: "propose_download".into(),
        request_id: ticket(),
        url: "file:///test".into(),
        suggested_name: None,
        audio_url: None,
        youtube_id: None,
        stream_height: None,
        video: false,
        source_bytes: None,
        browser_name: None,
        browser_managed: false,
        audio_only: false,
    };
    assert!(!p.valid());
    p.url = "https://example.org".into();
    assert!(p.valid());
    p.browser_managed = true;
    assert!(!p.valid());
    p.browser_name = Some("example.zip".into());
    assert!(p.valid());
    for bad in [
        "..",
        "../test",
        "C:\\temp\\test",
        "a.exe:bad",
        "a\u{202e}exe.txt",
    ] {
        p.browser_name = Some(bad.into());
        assert!(!p.valid());
    }
    p.browser_managed = false;
    p.browser_name = None;
    p.suggested_name = Some("YouTube - ../bad.mp4".into());
    assert!(!p.valid());
    p.suggested_name = Some("YouTube - Geyser - 1080p.mp4".into());
    p.url = "https://cdn.googlevideo.com/videoplayback?id=v".into();
    p.audio_url = Some("https://cdn.googlevideo.com/videoplayback?id=a".into());
    p.youtube_id = Some("tLzsNOh6w3Q&x=1".into());
    assert!(!p.valid());
    p.youtube_id = Some("tLzsNOh6w3Q".into());
    assert!(p.valid());
    p.audio_url = Some("https://cdn.googlevideo.com.evil.org/videoplayback".into());
    assert!(!p.valid());
    p.suggested_name = None;
    p.audio_url = None;
    p.youtube_id = None;
    p.kind = "resolve_public".into();
    p.url = "https://www.youtube.com/watch?v=tLzsNOh6w3Q".into();
    assert!(p.public_lookup() && !p.valid());
    p.audio_only = true;
    assert!(!p.public_lookup());
    p.kind = "propose_download".into();
    p.version = 2;
    assert!(!p.valid());
}
