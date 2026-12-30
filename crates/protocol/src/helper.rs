use std::io;
// Only the fixed, bundled interpreter runs, never a program from PATH or a shell.
// Page validation is repeated with full site-specific patterns in the helper.
pub enum Lookup {
    PublicVideo,
    BatchFile,
    Stream,
}
pub fn lookup(page: &str, kind: Lookup) -> io::Result<Vec<u8>> {
    lookup_while(page, kind, || true)
}
pub fn lookup_while(page: &str, kind: Lookup, active: impl Fn() -> bool) -> io::Result<Vec<u8>> {
    let (script, max_len) = match kind {
        Lookup::PublicVideo => ("video.py", super::MAX),
        Lookup::BatchFile => ("discover.py", 1024 * 1024),
        Lookup::Stream => ("streams.py", 16 * 1024 * 1024),
    };
    if page.len() > if script == "streams.py" { 16384 } else { 8192 } {
        return Err(io::ErrorKind::InvalidInput.into());
    }
    use std::{
        io::{Read, Write},
        process::{Command, Stdio},
        thread,
        time::{Duration, Instant},
    };
    let root = std::env::current_exe()?.with_file_name("video-helper");
    #[cfg(debug_assertions)]
    let root = if root.is_dir() {
        root
    } else {
        std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("../../.tools/video-helper")
            .canonicalize()?
    };
    let mut cmd = Command::new(root.join("python.exe"));
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x08000000);
    }
    let mut child = cmd
        .current_dir(&root)
        .args(["-I", "-B", "-S", script])
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()?;
    let start = Instant::now();
    let output = child.stdout.take().unwrap();
    let reader = thread::spawn(move || {
        let mut data = Vec::new();
        output.take(max_len as u64).read_to_end(&mut data)?;
        Ok::<_, io::Error>(data)
    });
    child.stdin.take().unwrap().write_all(page.as_bytes())?;
    while child.try_wait()?.is_none() {
        if !active() || start.elapsed() > Duration::from_secs(38) {
            let _ = child.kill();
            let _ = child.wait();
            return Err(io::ErrorKind::TimedOut.into());
        }
        thread::sleep(Duration::from_millis(50));
    }
    let bytes = reader.join().map_err(|_| io::ErrorKind::InvalidData)??;
    Ok(bytes)
}
