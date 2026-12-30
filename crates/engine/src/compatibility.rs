//! Produce standalone, seekable H.264/AAC files for Windows players.
//! The converter only reads a local file, never a page or a playlist.
use super::*;
use std::fs::File;
use std::io::Write;
use std::process::{Command, Stdio};

const FAILED: &str = "Could not make a playable MP4. Check free space and the source video.";
const MISSING: &str = "Video converter unavailable. Reinstall the complete RangeDesk package.";
fn tool() -> Result<Command> {
    let root = std::env::current_exe()
        .map_err(disk)?
        .with_file_name("video-helper");
    #[cfg(debug_assertions)]
    let root = if root.is_dir() {
        root
    } else {
        PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../.tools/video-helper")
    };
    let mut cmd = Command::new(root.join("ffmpeg.exe"));
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x08000000);
    }
    cmd.stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .args(["-hide_banner", "-nostdin", "-nostats", "-xerror", "-n"]);
    Ok(cmd)
}
fn input(cmd: &mut Command, path: &Path) {
    cmd.args([
        "-protocol_whitelist",
        "file",
        "-format_whitelist",
        "mov,matroska,webm",
        "-i",
    ])
    .arg(path);
}
struct Streams {
    copy_video: bool,
    copy_audio: bool,
}
fn streams(text: &str) -> Result<Streams> {
    let track = |kind: &str| {
        text.lines()
            .map(str::trim)
            .filter(|s| s.starts_with("Stream #0:"))
            .find_map(|s| s.split_once(kind).map(|p| p.1))
    };
    let video = track("Video: ")
        .ok_or("No video track found. Choose the video again from its original page.")?;
    let audio=track("Audio: ").ok_or("This file contains no audio track. Download it again from the original page to include sound.")?;
    Ok(Streams {
        copy_video: video.starts_with("h264 ")
            && (video.contains("yuv420p,") || video.contains("yuv420p(")),
        copy_audio: audio.starts_with("aac (LC)")
            && (audio.contains("stereo") || audio.contains("mono")),
    })
}
fn probe(path: &Path) -> Result<Streams> {
    let mut cmd = tool()?;
    input(&mut cmd, path);
    // No output file: FFmpeg reports the input stream descriptions then exits.
    let info = cmd.stderr(Stdio::piped()).output().map_err(|_| MISSING)?;
    streams(&String::from_utf8_lossy(&info.stderr))
}
pub(crate) struct Converted {
    _dir: tempfile::TempDir,
    pub path: PathBuf,
}
pub(crate) fn convert(
    path: &Path,
    remux: bool,
    force: bool,
    check: impl Fn() -> Result<()>,
) -> Result<Option<Converted>> {
    check()?;
    let tracks = probe(path)?;
    if !remux && !force && tracks.copy_video && tracks.copy_audio {
        return Ok(None);
    }
    let dir = tempfile::Builder::new()
        .prefix(".rangedesk-video-")
        .tempdir_in(path.parent().ok_or(FAILED)?)
        .map_err(disk)?;
    let output = dir.path().join("video.mp4");
    let mut cmd = tool()?;
    input(&mut cmd, path);
    cmd.args([
        "-map",
        "0:v:0",
        "-map",
        "0:a:0",
        "-map_metadata",
        "-1",
        "-map_chapters",
        "-1",
    ]);
    if tracks.copy_video && !force {
        cmd.args(["-c:v", "copy"]);
    } else {
        cmd.args([
            "-c:v",
            "libx264",
            "-crf",
            "19",
            "-preset",
            "veryfast",
            // Frequent random access points keep seeking responsive on Windows.
            "-g",
            "48",
            "-maxrate",
            "32M",
            "-bufsize",
            "48M",
            "-pix_fmt",
            "yuv420p",
            "-vf",
            "pad=ceil(iw/2)*2:ceil(ih/2)*2",
            "-threads:v",
            "6",
        ]);
    }
    if tracks.copy_audio && !force {
        cmd.args(["-c:a", "copy"]);
    } else {
        cmd.args(["-c:a", "aac", "-b:a", "192k", "-ar", "48000", "-ac", "2"]);
    }
    cmd.args(["-movflags", "+faststart", "-f", "mp4"])
        .arg(&output);
    run(cmd, check)?;
    let verified = probe(&output)?;
    if !(verified.copy_video && verified.copy_audio) {
        return Err(FAILED.into());
    }
    File::options()
        .write(true)
        .open(&output)
        .and_then(|f| f.sync_all())
        .map_err(disk)?;
    Ok(Some(Converted {
        _dir: dir,
        path: output,
    }))
}
pub(crate) fn zone(path: &Path) -> Result<()> {
    #[cfg(windows)]
    match File::create(format!("{}:Zone.Identifier", path.display())) {
        Ok(mut mark) => {
            mark.write_all(b"[ZoneTransfer]\r\nZoneId=3\r\n")
                .map_err(disk)?;
            mark.sync_all().map_err(disk)?;
        }
        Err(e) if matches!(e.raw_os_error(), Some(1 | 50 | 123)) => (),
        Err(e) => return Err(disk(e)),
    }
    Ok(())
}
pub fn repair_video(path: &Path) -> Result<PathBuf> {
    let source = fs::canonicalize(path).map_err(disk)?;
    if !source.is_file()
        || !matches!(
            source
                .extension()
                .and_then(|s| s.to_str())
                .unwrap_or("")
                .to_ascii_lowercase()
                .as_str(),
            "mp4" | "m4v" | "mov" | "webm" | "mkv"
        )
    {
        return Err("Choose an MP4, MOV, MKV or WebM video.".into());
    }
    let output = convert(&source, true, true, || Ok(()))?.ok_or(FAILED)?;
    let name = names::safe(&format!(
        "{} - Compatible.mp4",
        source.file_stem().unwrap_or_default().to_string_lossy()
    ));
    let dest = names::unique(source.parent().ok_or(FAILED)?, &name)?;
    zone(&output.path)?;
    platform::publish(&output.path, &dest).map_err(disk)?;
    Ok(dest)
}
fn run(mut cmd: Command, check: impl Fn() -> Result<()>) -> Result<()> {
    let mut child = cmd.spawn().map_err(|_| MISSING)?;
    loop {
        if let Err(e) = check() {
            let _ = child.kill();
            let _ = child.wait();
            return Err(e);
        }
        if let Some(exit) = child.try_wait().map_err(disk)? {
            if !exit.success() {
                return Err(FAILED.into());
            }
            break;
        }
        thread::sleep(Duration::from_millis(160));
    }
    Ok(())
}
pub(crate) fn join_stream(
    j: &Job,
    separate: bool,
    check: impl Fn() -> Result<()>,
) -> Result<Converted> {
    let dir = tempfile::Builder::new()
        .prefix(".rangedesk-stream-")
        .tempdir_in(&j.folder)
        .map_err(disk)?;
    let path = dir.path().join("output.mp4");
    let mut cmd = tool()?;
    for i in 0..=usize::from(separate) {
        cmd.args([
            "-protocol_whitelist",
            "file",
            "-format_whitelist",
            "mov,mpegts,aac",
            "-i",
        ])
        .arg(j.track_path(i));
    }
    cmd.args([
        "-map",
        "0:v:0",
        "-map",
        if separate { "1:a:0" } else { "0:a:0" },
        "-c",
        "copy",
        "-bsf:a",
        "aac_adtstoasc",
        "-movflags",
        "+faststart",
    ])
    .arg(&path);
    run(cmd, check)?;
    probe(&path)?;
    Ok(Converted { _dir: dir, path })
}
pub(crate) fn audio(path: &Path, check: impl Fn() -> Result<()>) -> Result<Converted> {
    check()?;
    let dir = tempfile::Builder::new()
        .prefix(".rangedesk-audio-")
        .tempdir_in(path.parent().ok_or(FAILED)?)
        .map_err(disk)?;
    let output = dir.path().join("audio.mp3");
    let mut cmd = tool()?;
    cmd.args([
        "-protocol_whitelist",
        "file",
        "-format_whitelist",
        "mov,matroska,webm,ogg,avi,flv,mpeg,mpegts,asf,mp3,aac,wav,flac",
        "-i",
    ])
    .arg(path)
    .args([
        "-map",
        "0:a:0",
        "-vn",
        "-sn",
        "-dn",
        "-map_metadata",
        "-1",
        "-map_chapters",
        "-1",
        "-c:a",
        "libmp3lame",
        "-q:a",
        "2",
        "-ac",
        "2",
        "-f",
        "mp3",
    ])
    .arg(&output);
    run(cmd,check).map_err(|e| if e==FAILED{"No playable audio was found or the MP3 could not be saved. Check the source and free space.".to_string()}else{e})?;
    let out = File::options().write(true).open(&output).map_err(disk)?;
    if out.metadata().map_err(disk)?.len() < 128 {
        return Err("Empty audio track.".into());
    }
    out.sync_all().map_err(disk)?;
    Ok(Converted {
        _dir: dir,
        path: output,
    })
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn stream_decisions() {
        let h = "Stream #0:0: Video: h264 (High), yuv420p(tv), 1920x1080\nStream #0:1: Audio: aac (LC), 48000 Hz, stereo";
        let pass = streams(h).unwrap();
        assert!(pass.copy_audio && pass.copy_video);
        let transcode=streams("Stream #0:0: Video: vp9 (Profile 0), yuv420p, 3840x2160\n Stream #0:1: Audio: opus, 48000 Hz, stereo").unwrap();
        assert!(!transcode.copy_video && !transcode.copy_audio);
        assert!(streams("Stream #0:0: Video: h264 (High), yuv420p, 1920x1080").is_err());
        assert!(streams("Stream #0:0: Audio: aac (LC)").is_err());
    }
}
