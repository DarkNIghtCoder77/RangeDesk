use super::*;
mod paired;
mod stream;
mod youtube;
use ranges::Span;
use reqwest::Response;
use sha2::{Digest, Sha256};
use std::{
    collections::VecDeque,
    sync::atomic::{AtomicBool, Ordering::SeqCst},
};
use std::{
    fs::{File, OpenOptions},
    io::{BufWriter, Read, Seek, SeekFrom, Write},
    time::Instant,
};
const CHUNK: u64 = 4 * 1024 * 1024;
const WRITE_BUFFER: usize = 256 * 1024;
// Start at 4 MiB. After measuring a worker, group neighboring unclaimed
// spans up to two seconds of work, leaving other slots a share of the tail.
fn claim(chunks: &mut VecDeque<Span>, workers: usize, budget: u64) -> Option<Span> {
    let count = (chunks.len() / workers).clamp(1, 4);
    let (a, mut b) = chunks.pop_front()?;
    for _ in 1..count {
        let Some(&(start, end)) = chunks.front() else {
            break;
        };
        if start != b || end - a > budget {
            break;
        }
        b = end;
        chunks.pop_front();
    }
    Some((a, b))
}

const CHANGED: &str = "Resource changed or range was rejected. Restart with a fresh file.";
pub fn hash(path: &Path) -> Result<String> {
    let mut h = Sha256::new();
    let mut f = File::open(path).map_err(disk)?;
    let mut buf = [0; 65536];
    loop {
        let n = f.read(&mut buf).map_err(disk)?;
        if n == 0 {
            break;
        }
        h.update(&buf[..n])
    }
    Ok(format!("{:x}", h.finalize()))
}
fn write_chunk(writer: &mut impl Write, bytes: &[u8]) -> Result<()> {
    writer.write_all(bytes).map_err(disk)
}
fn running(j: &Job) -> Result<()> {
    if matches!(j.state.as_str(), "canceling" | "pausing") {
        Err("Stopped".into())
    } else {
        Ok(())
    }
}
fn header<'a>(res: &'a Response, k: &str) -> &'a str {
    res.headers()
        .get(k)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("")
}
fn plain_bytes(encoding: &str, mime: &str) -> bool {
    // Some public registries repeat the charset as Content-Encoding. UTF-8
    // is already the wire representation. Never treat compression this way.
    let encoding = encoding.trim();
    if encoding.is_empty() || encoding.eq_ignore_ascii_case("identity") {
        return true;
    }
    let mut parts = mime.split(';');
    encoding.eq_ignore_ascii_case("UTF-8")
        && parts
            .next()
            .is_some_and(|t| t.trim().eq_ignore_ascii_case("text/plain"))
        && parts.any(|p| {
            p.split_once('=').is_some_and(|(k, v)| {
                k.trim().eq_ignore_ascii_case("charset")
                    && v.trim().trim_matches('"').eq_ignore_ascii_case("utf-8")
            })
        })
}
#[test]
fn allow_redundant_plain_text_charset_only() {
    assert!(plain_bytes("UTF-8", "text/plain;charset=UTF-8;"));
    assert!(plain_bytes("identity", "video/webm"));
    assert!(!plain_bytes("gzip", "text/plain;charset=UTF-8;"));
    assert!(!plain_bytes("utf-8", "text/plain; charset=us-ascii"));
    assert!(!plain_bytes("UTF-8", "application/octet-stream"));
}
fn identity(res: &Response) -> String {
    format!("{:x}", Sha256::digest(res.url().as_str().as_bytes()))
}
fn strong(s: &str) -> bool {
    s.len() >= 2
        && s.starts_with('"')
        && s.ends_with('"')
        && s[1..s.len() - 1]
            .bytes()
            .all(|b| b > 32 && b != 34 && b < 127)
}
fn span_total(res: &Response, (a, b): Span) -> Result<u64> {
    let prefix = format!("bytes {a}-{}/", b - 1);
    header(res, "content-range")
        .strip_prefix(&prefix)
        .and_then(|v| v.parse().ok())
        .filter(|&n| n >= b)
        .ok_or(CHANGED.into())
}
fn open_partial(j: &Job, reuse: bool) -> Result<File> {
    open_output(j, j.partial(), reuse)
}
fn open_output(j: &Job, p: PathBuf, reuse: bool) -> Result<File> {
    let mut options = OpenOptions::new();
    options.write(true).read(true);
    #[cfg(windows)]
    {
        use std::os::windows::fs::OpenOptionsExt;
        options.custom_flags(0x00200000);
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.mode(0o600);
    }
    match p.symlink_metadata() {
        Ok(m) if m.file_type().is_file() && j.generation > 0 => {
            let mut f = options.open(p).map_err(disk)?;
            if !reuse {
                f.set_len(0).map_err(disk)?;
            }
            f.rewind().map_err(disk)?;
            Ok(f)
        }
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
            options.create_new(true).open(p).map_err(disk)
        }
        _ => Err("File operation blocked. Unsafe partial file.".into()),
    }
}
use crate::meter::Meter;
impl Engine {
    fn network<T>(&self, j: &Job, f: impl Future<Output = reqwest::Result<T>>) -> Result<T> {
        self.rt.block_on(async {
            tokio::pin!(f);
            loop {
                tokio::select! {
                    result = &mut f => return result.map_err(|_| "Network error. Check the connection and try again.".into()),
                    _ = tokio::time::sleep(Duration::from_millis(100)) => self.running(j)?,
                }
            }
        })
    }
    fn request(&self, j: &Job, span: Option<Span>) -> Result<Response> {
        running(&self.get(&j.id)?)?;
        let mut request = self
            .client
            .get(&j.url)
            .header("Accept-Encoding", "identity");
        if let Some((a, b)) = span {
            request = request.header("Range", format!("bytes={a}-{}", b - 1));
            if j.paired && !strong(&j.etag) && j.state == "downloading" && !j.etag.is_empty() {
                request = request.header("If-Unmodified-Since", &j.etag);
            }
            if j.state == "downloading" && strong(&j.etag) {
                request = request.header("If-Range", &j.etag)
            }
        }
        let res = self.network(j, request.send())?;
        let status = res.status().as_u16();
        if status == 412 && j.paired {
            return Err(CHANGED.into());
        }
        if matches!(status, 408 | 429 | 500 | 502 | 503 | 504) {
            let value = header(&res, "retry-after");
            let delay = value
                .parse::<u64>()
                .ok()
                .or_else(|| {
                    httpdate::parse_http_date(value)
                        .ok()?
                        .duration_since(SystemTime::now())
                        .ok()
                        .map(|v| v.as_secs() + 1)
                })
                .unwrap_or(0);
            return Err(format!("Temporary HTTP {status} {delay}"));
        }
        if matches!(status, 401 | 403 | 410) {
            if !j.youtube_id.is_empty() {
                return Err(format!(
                    "HTTP {status}. YouTube rejected the media link. Saved data retained. Try Resume later."
                ));
            }
            if j.paired {
                return Err(format!(
                    "HTTP {status}. Video link expired. Reopen this video in the browser."
                ));
            }
            return Err(format!(
                "HTTP {status}. The link may have expired. Paste a fresh link for the same file below."
            ));
        }
        if !matches!(status, 200 | 206 | 416) {
            return Err(format!(
                "HTTP {status}. Check permissions or refresh the URL."
            ));
        }
        if !plain_bytes(
            header(&res, "content-encoding"),
            header(&res, "content-type"),
        ) {
            return Err("Unsupported encoding. Try a direct link.".into());
        }
        Ok(res)
    }
    pub(super) fn run_attempts(&self, original: &Job) -> Result<()> {
        let mut renewals = 0;
        let mut retry = 0;
        let mut candidate = None;
        loop {
            let j = candidate.take().unwrap_or(self.get(&original.id)?);
            running(&j)?;
            let error = match self.transfer(&j) {
                Ok(()) => return Ok(()),
                Err(e) => e,
            };
            if let Some(status) = youtube::refresh_status(&j, &error, renewals) {
                // transfer() has joined every worker, including short final
                // writes. Always use the latest durable checkpoints.
                candidate = Some(self.refresh_youtube(&j.id, &mut renewals, status)?);
                continue;
            }
            if error == CHANGED && j.generation > 0 {
                // Recheck once, without ever accepting a new representation over old bytes.
                let _permit = self.permit(&j)?;
                let _ = self.request(&j, Some((0, 1)));
            }
            if retry == 5 || !(error.starts_with("Temporary") || error.starts_with("Network")) {
                return Err(error);
            }
            let delay = error
                .split_whitespace()
                .last()
                .and_then(|n| n.parse::<u64>().ok())
                .unwrap_or_default();
            let retry_at = now().saturating_add(
                (1000 * (1 << retry) + now() % 389).max(delay.saturating_mul(1000)),
            );
            self.edit(&j.id, |row| {
                running(row)?;
                row.state = "retry_wait".into();
                row.speed = 0;
                row.retries = retry + 1;
                row.retry_at = retry_at;
                Ok(())
            })?;
            retry += 1;
            while now() < retry_at {
                running(&self.get(&j.id)?)?;
                thread::sleep(Duration::from_millis(50))
            }
            self.edit(&j.id, |row| {
                running(row)?;
                row.state = "probing".into();
                row.attempt += 1;
                row.retry_at = 0;
                Ok(())
            })?;
        }
    }
    fn transfer(&self, j: &Job) -> Result<()> {
        if let Some(height) = j.stream_height {
            return self.stream(j, height);
        }
        if j.paired {
            return self.download_pair(j);
        }
        let probe = self.permit(j)?;
        let mut res = self.request(j, Some((0, 1)))?;
        let mut eligible = false;
        let total = match res.status().as_u16() {
            206 => {
                let total = span_total(&res, (0, 1))?;
                let mut n = 0;
                while let Some(chunk) = self.network(j, res.chunk())? {
                    n += chunk.len();
                    if n > 1 {
                        return Err(CHANGED.into());
                    }
                }
                if n != 1 {
                    return Err(CHANGED.into());
                }
                eligible = strong(header(&res, "etag"));
                if !eligible {
                    res = self.request(j, None)?;
                    if res.status() != 200 {
                        return Err(CHANGED.into());
                    }
                    res.content_length()
                } else {
                    Some(total)
                }
            }
            416 if header(&res, "content-range") == "bytes */0" => Some(0),
            200 => res.content_length(),
            _ => return Err(CHANGED.into()),
        };
        let resource = identity(&res);
        let etag = header(&res, "etag").to_owned();
        let reuse = !j.ranges.is_empty();
        if reuse
            && (!eligible
                || j.etag != etag
                || (j.resource != resource && !j.refresh_pending)
                || j.size != total.map(|n| n.to_string()))
        {
            return Err(CHANGED.into());
        }
        if reuse
            && (!j.partial().is_file()
                || j.ranges
                    .iter()
                    .any(|&(_, b)| j.partial().metadata().map_or(true, |m| m.len() < b)))
        {
            return Err(CHANGED.into());
        }
        if reuse && j.resource != resource && j.expected.is_empty() {
            // ETags are scoped to a resource. Without an independent expected
            // digest, verify the existing bytes against the replacement target.
            self.verify_saved(j, &resource, total.ok_or(CHANGED)?)?;
        }
        let suggested = res
            .headers()
            .get("content-disposition")
            .and_then(|v| v.to_str().ok())
            .and_then(names::disposition);
        let mut file = open_partial(j, reuse)?;
        let base: u64 = j.ranges.iter().map(|(a, b)| b - a).sum();
        let j = self.edit(&j.id, |row| {
            running(row)?;
            youtube::commit_source(row, j);
            row.state = "downloading".into();
            row.size = total.map(|v| v.to_string());
            if !row.custom
                && let Some(s) = suggested
            {
                row.name = s
            }
            if !reuse {
                row.generation += 1
            }
            row.refresh_pending = false;
            row.resource = resource;
            row.etag = if eligible { etag } else { String::new() };
            row.bytes = base.to_string();
            Ok(())
        })?;
        let meter = Mutex::new(Meter::new(base));
        if eligible {
            drop(res);
            drop(probe);
            let total = total.unwrap();
            self.parallel(&j, &meter, total)?;
            if !ranges::gaps(&self.get(&j.id)?.ranges, total).is_empty() {
                return Err(CHANGED.into());
            }
        } else if res.status() == 200 {
            meter.lock().unwrap().begin(0, 0, total);
            let mut output = BufWriter::with_capacity(WRITE_BUFFER, &mut file);
            while let Some(data) = self.network(&j, res.chunk())? {
                self.running(&j)?;
                self.pace(&j, data.len())?;
                write_chunk(&mut output, &data)?;
                meter.lock().unwrap().add(self, &j, 0, data.len() as u64)?;
            }
            output.flush().map_err(disk)?;
        }
        let count = meter.into_inner().unwrap().base;
        if total.is_some_and(|t| count != t) || file.metadata().map_err(disk)?.len() != count {
            return Err("Incomplete response. Try again.".into());
        }
        file.sync_all().map_err(disk)?;
        drop(file);
        self.finish(&j, count)
    }
    // Paired media uses a separate range map for its input tracks.
    fn parallel(&self, j: &Job, meter: &Mutex<Meter>, total: u64) -> Result<()> {
        let mut step = CHUNK;
        while total / step > 16384 {
            step *= 2
        }
        let chunks = Mutex::new(VecDeque::from(ranges::split(
            ranges::gaps(&j.ranges, total),
            step,
        )));
        let config = self.limits();
        let workers = if total < 16 * 1024 * 1024 {
            1
        } else {
            (limits::MAX_WORKERS >> j.retries).max(1)
        }
        .min(config.requests)
        .min(config.per_host)
        .min(chunks.lock().unwrap().len());
        let stop = AtomicBool::new(false);
        let first = Mutex::new(None);
        thread::scope(|scope| {
            for slot in 0..workers {
                let (chunks, stop, first) = (&chunks, &stop, &first);
                scope.spawn(move || {
                    let _guard = self.rt.enter();
                    let work = || -> Result<()> {
                        let mut file = open_partial(j, true)?;
                        let mut budget = step;
                        while !stop.load(SeqCst) {
                            if chunks.lock().unwrap().is_empty() {
                                break;
                            }
                            let limits = self.limits();
                            if !limits.maximum_speed && slot >= (limits.workers >> j.retries).max(1)
                            {
                                self.running(j)?;
                                thread::sleep(Duration::from_millis(25));
                                continue;
                            }
                            // Wait for the request permit before reserving work.
                            let _permit = self.permit(j)?;
                            if stop.load(SeqCst) {
                                break;
                            }
                            let target = if limits.maximum_speed
                                && j.retries == 0
                                && total >= 64 * 1024 * 1024
                            {
                                budget
                            } else {
                                step
                            };
                            let Some(span) = claim(&mut chunks.lock().unwrap(), workers, target)
                            else {
                                break;
                            };
                            let start = Instant::now();
                            self.segment(j, &mut file, meter, (slot, span), total, stop)?;
                            let seconds = start.elapsed().as_secs_f64().max(0.001);
                            budget = (2.0 * (span.1 - span.0) as f64 / seconds) as u64;
                        }
                        Ok(())
                    };
                    if let Err(err) = work()
                        && !stop.swap(true, SeqCst)
                    {
                        *first.lock().unwrap() = Some(err);
                    }
                });
            }
        });
        match first.into_inner().unwrap() {
            Some(err) => Err(err),
            None => Ok(()),
        }
    }
    fn range_response(&self, j: &Job, span: Span, total: u64) -> Result<Response> {
        let res = self.request(j, Some(span))?;
        if res.status() != 206
            || span_total(&res, span)? != total
            || identity(&res) != j.resource
            || (res.headers().contains_key("etag") && header(&res, "etag") != j.etag)
            || res.content_length().is_some_and(|n| n != span.1 - span.0)
        {
            return Err(CHANGED.into());
        }
        Ok(res)
    }
    fn verify_saved(&self, j: &Job, resource: &str, total: u64) -> Result<()> {
        let path = j.partial();
        if !path.symlink_metadata().map_err(disk)?.file_type().is_file() {
            return Err(CHANGED.into());
        }
        let mut saved = File::open(path).map_err(disk)?;
        let mut candidate = j.clone();
        candidate.resource = resource.to_owned();
        candidate.state = "downloading".into();
        let mut buffer = [0u8; 65536];
        // The caller holds the probe permit. Recheck serially so even a
        // one-request host budget works. Never write comparison bytes.
        for &(a, b) in &j.ranges {
            let mut res = self.range_response(&candidate, (a, b), total)?;
            saved.seek(SeekFrom::Start(a)).map_err(disk)?;
            let mut offset = a;
            while let Some(data) = self.network(j, res.chunk())? {
                self.running(j)?;
                if data.len() as u64 > b - offset {
                    return Err(CHANGED.into());
                }
                self.pace(j, data.len())?;
                for part in data.chunks(buffer.len()) {
                    saved.read_exact(&mut buffer[..part.len()]).map_err(disk)?;
                    if &buffer[..part.len()] != part {
                        return Err(CHANGED.into());
                    }
                }
                offset += data.len() as u64;
            }
            if offset != b {
                return Err(CHANGED.into());
            }
        }
        Ok(())
    }
    fn segment(
        &self,
        j: &Job,
        file: &mut File,
        meter: &Mutex<Meter>,
        (slot, span): (usize, Span),
        total: u64,
        stop: &AtomicBool,
    ) -> Result<()> {
        let mut res = self.range_response(j, span, total)?;
        let (a, b) = span;
        file.seek(SeekFrom::Start(a)).map_err(disk)?;
        meter.lock().unwrap().begin(slot, a, Some(b));
        let mut pos = a;
        let mut output = BufWriter::with_capacity(WRITE_BUFFER, &mut *file);
        while let Some(data) = self.network(j, res.chunk())? {
            self.running(j)?;
            if stop.load(SeqCst) {
                return Ok(());
            }
            self.pace(j, data.len())?;
            pos += data.len() as u64;
            if pos > b {
                return Err(CHANGED.into());
            }
            write_chunk(&mut output, &data)?;
            meter
                .lock()
                .unwrap()
                .add(self, j, slot, data.len() as u64)?;
        }
        if stop.load(SeqCst) {
            return Ok(());
        }
        if pos != b {
            return Err(CHANGED.into());
        }
        output.flush().map_err(disk)?;
        drop(output);
        file.sync_data().map_err(disk)?;
        meter.lock().unwrap().end(slot);
        self.edit(&j.id, |row| {
            if row.attempt != j.attempt {
                return Err("Obsolete attempt".into());
            }
            row.connections.retain(|w| w.slot != slot + 1);
            row.ranges.push(span);
            Ok(())
        })?;
        Ok(())
    }
    fn finish(&self, j: &Job, count: u64) -> Result<()> {
        self.edit(&j.id, |row| {
            running(row)?;
            row.state = "verifying".into();
            row.bytes = count.to_string();
            row.size = Some(row.bytes.clone());
            row.speed = 0;
            Ok(())
        })?;
        let path = j.partial();
        let social = [".fbcdn.net", ".cdninstagram.com", ".googlevideo.com"]
            .iter()
            .any(|host| j.host.ends_with(host));
        let video = (j.paired || social || j.stream_height.is_some())
            && j.name.to_ascii_lowercase().ends_with(".mp4")
            && j.expected.is_empty();
        let converted = if j.audio_only {
            Some(compatibility::audio(&path, || self.running(j))?)
        } else if video {
            compatibility::convert(&path, j.paired, false, || self.running(j))?
        } else {
            None
        };
        let prepared = converted.as_ref().map(|c| &c.path).unwrap_or(&path);
        let count = prepared.metadata().map_err(disk)?.len();
        let hash = hash(prepared)?;
        if !j.expected.is_empty() && j.expected != hash {
            return Err("Resource changed or SHA-256 mismatch. Check the file source before restarting. Partial kept.".into());
        }
        let row = self.edit(&j.id, |row| {
            running(row)?;
            row.state = "finalizing".into();
            row.hash = hash;
            row.bytes = count.to_string();
            row.size = Some(row.bytes.clone());
            row.name = names::unique(&row.folder, &row.name)?
                .file_name()
                .unwrap()
                .to_string_lossy()
                .into_owned();
            Ok(())
        })?;
        compatibility::zone(prepared)?;
        platform::publish(prepared, &row.target()).map_err(disk)?;
        if converted.is_some() {
            let _ = fs::remove_file(path);
        }
        Ok(())
    }
}
#[cfg(test)]
mod faults {
    use super::*;
    use std::io::{self, ErrorKind};
    #[test]
    fn grouping_honors_gaps_and_tail_capacity() {
        let mut todo = VecDeque::from([
            (0, 4),
            (4, 8),
            (12, 16),
            (16, 20),
            (20, 24),
            (24, 28),
            (28, 32),
            (32, 36),
        ]);
        assert_eq!(claim(&mut todo, 2, 16), Some((0, 8)));
        assert_eq!(claim(&mut todo, 2, 8), Some((12, 20)));
        assert_eq!(claim(&mut todo, 4, 16), Some((20, 24)));
        assert_eq!(claim(&mut todo, 1, 4), Some((24, 28)));
        assert_eq!(claim(&mut todo, 1, 16), Some((28, 36)));
        assert_eq!(claim(&mut todo, 1, 16), None);
    }
    struct FailAfterPrefix(ErrorKind, bool);
    impl Write for FailAfterPrefix {
        fn write(&mut self, _: &[u8]) -> io::Result<usize> {
            if self.1 {
                return Err(io::Error::from(self.0));
            }
            self.1 = true;
            Ok(1)
        }
        fn flush(&mut self) -> io::Result<()> {
            Ok(())
        }
    }
    #[test]
    fn disk_full_and_permission_denied() {
        for kind in [ErrorKind::StorageFull, ErrorKind::PermissionDenied] {
            let error = write_chunk(&mut FailAfterPrefix(kind, false), b"fixture").unwrap_err();
            assert!(error.starts_with("File operation failed"));
        }
    }
}
