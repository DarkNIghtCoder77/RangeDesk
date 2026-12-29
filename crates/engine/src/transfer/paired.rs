//! Durable coordinates are video bytes followed by audio bytes. Each file
//! starts at offset zero on disk. No signed addresses go into the snapshot.
use super::*;
const DAMAGED: &str =
    "Resource changed or saved track is damaged. Restart to download a clean copy.";
struct Track {
    request: Job,
    offset: u64,
    len: u64,
    mime: String,
    version: String,
}
fn version(url: &Url, len: u64, tag: &str, modified: &str) -> Result<String> {
    if strong(tag) {
        return Ok(tag.into());
    }
    // A track without an ETag must supply a matching microsecond version,
    // declared length and HTTP date. Each piece still pins the exact URL.
    let params = url
        .query_pairs()
        .collect::<std::collections::HashMap<_, _>>();
    let get = |k: &str| params.get(k).and_then(|v| v.parse::<u64>().ok());
    let time = httpdate::parse_http_date(modified)
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_secs());
    if !url
        .host_str()
        .is_some_and(|s| s.ends_with(".googlevideo.com"))
        || get("clen") != Some(len)
        || get("itag").is_none()
        || get("lmt").is_none()
        || get("lmt").map(|n| n / 1_000_000) != time
    {
        return Err("Cannot verify this track version. Choose another quality.".into());
    }
    Ok(modified.into())
}
fn checked(track: &Track, r: &Response, span: Span) -> Result<()> {
    if r.status() != 206
        || span_total(r, span)? != track.len
        || r.content_length() != Some(span.1 - span.0)
        || header(r, "content-type").split(';').next() != Some(&track.mime)
        || version(
            r.url(),
            track.len,
            header(r, "etag"),
            header(r, "last-modified"),
        )? != track.version
        || identity(r) != track.request.resource
    {
        return Err(CHANGED.into());
    }
    Ok(())
}
fn verify_file(f: &mut File, j: &Job, t: &Track) -> Result<()> {
    let mut buf = [0u8; 65536];
    for (&(a, b), expected) in j.ranges.iter().zip(&j.track_hashes) {
        if a < t.offset || a >= t.offset + t.len {
            continue;
        }
        if b <= a || b > t.offset + t.len {
            return Err(DAMAGED.into());
        }
        f.seek(SeekFrom::Start(a - t.offset)).map_err(disk)?;
        let mut h = Sha256::new();
        let mut left = b - a;
        while left > 0 {
            let count = left.min(buf.len() as u64) as usize;
            f.read_exact(&mut buf[..count]).map_err(|_| DAMAGED)?;
            h.update(&buf[..count]);
            left -= count as u64;
        }
        if &format!("{:x}", h.finalize()) != expected {
            return Err(DAMAGED.into());
        }
    }
    Ok(())
}
fn missing(j: &Job, sizes: [u64; 2]) -> Result<VecDeque<(usize, Span)>> {
    let total = sizes[0].checked_add(sizes[1]).ok_or(CHANGED)?;
    if sizes.contains(&0) || total > CHUNK * 65536 || j.track_hashes.len() != j.ranges.len() {
        return Err(DAMAGED.into());
    }
    let mut saved = [vec![], vec![]];
    for &(a, b) in &j.ranges {
        if b <= a || b > total || (a < sizes[0] && b > sizes[0]) {
            return Err(DAMAGED.into());
        }
        if a < sizes[0] {
            saved[0].push((a, b))
        } else {
            saved[1].push((a - sizes[0], b - sizes[0]))
        }
    }
    let mut todo = VecDeque::new();
    for i in [1, 0] {
        saved[i].sort_unstable();
        if saved[i].windows(2).any(|w| w[0].1 > w[1].0) {
            return Err(DAMAGED.into());
        }
        todo.extend(
            ranges::split(ranges::gaps(&saved[i], sizes[i]), CHUNK)
                .into_iter()
                .map(|s| (i, s)),
        );
    }
    Ok(todo)
}
impl Engine {
    fn probe_track(&self, j: &Job, i: usize, offset: u64) -> Result<Track> {
        let mut request = j.clone();
        if i == 1 {
            request.url = j.audio_url.clone()
        }
        request.host = validate(&request.url)?
            .host_str()
            .ok_or(CHANGED)?
            .to_string();
        let _permit = self.permit(&request)?;
        let r = self.request(&request, Some((0, 1)))?;
        let len = span_total(&r, (0, 1))?;
        let mime = header(&r, "content-type")
            .split(';')
            .next()
            .unwrap_or_default()
            .to_string();
        let ext = if j.source_webm || j.name.to_ascii_lowercase().ends_with(".webm") {
            "webm"
        } else {
            "mp4"
        };
        if mime != format!("{}/{ext}", ["video", "audio"][i])
            || !r
                .url()
                .host_str()
                .is_some_and(|s| s.ends_with(".googlevideo.com"))
        {
            return Err(CHANGED.into());
        }
        let version = version(
            r.url(),
            len,
            header(&r, "etag"),
            header(&r, "last-modified"),
        )?;
        request.url = r.url().to_string();
        request.resource = identity(&r);
        request.etag = version.clone();
        request.state = "downloading".into();
        let track = Track {
            request,
            offset,
            len,
            mime,
            version,
        };
        checked(&track, &r, (0, 1))?;
        Ok(track)
    }
    fn fetch_piece(
        &self,
        t: &Track,
        span: Span,
        file: &mut File,
        slot: usize,
        meter: &Mutex<Meter>,
        stop: &AtomicBool,
    ) -> Result<()> {
        let j = &t.request;
        let mut r = self.request(j, Some(span))?;
        checked(t, &r, span)?;
        let (a, b) = span;
        file.seek(SeekFrom::Start(a)).map_err(disk)?;
        let mut writer = BufWriter::with_capacity(WRITE_BUFFER, &mut *file);
        let mut h = Sha256::new();
        let mut pos = a;
        meter
            .lock()
            .unwrap()
            .begin(slot, t.offset + a, Some(t.offset + b));
        let outcome = (|| -> Result<()> {
            while let Some(data) = self.network(j, r.chunk())? {
                self.running(j)?;
                if stop.load(SeqCst) {
                    return Err("Stopped".into());
                }
                if data.len() as u64 > b - pos {
                    return Err(CHANGED.into());
                }
                self.pace(j, data.len())?;
                write_chunk(&mut writer, &data)?;
                h.update(&data);
                pos += data.len() as u64;
                meter
                    .lock()
                    .unwrap()
                    .add(self, j, slot, data.len() as u64)?;
            }
            if pos != b {
                return Err(CHANGED.into());
            }
            Ok(())
        })();
        meter.lock().unwrap().end(slot);
        // A pause may arrive in the middle of a request. Commit only the
        // verified response prefix actually written, including the last chunk.
        if pos > a
            && (outcome.is_ok()
                || outcome
                    .as_ref()
                    .is_err_and(|e| e == "Stopped" || e.starts_with("Network error.")))
        {
            writer.flush().map_err(disk)?;
            drop(writer);
            file.sync_data().map_err(disk)?;
            self.edit(&j.id, |row| {
                if row.attempt != j.attempt {
                    return Err("Obsolete attempt".into());
                }
                row.ranges.push((t.offset + a, t.offset + pos));
                row.track_hashes.push(format!("{:x}", h.finalize()));
                row.connections.retain(|c| c.slot != slot + 1);
                row.bytes = row
                    .saved_bytes()
                    .max(row.bytes.parse().unwrap_or(0))
                    .to_string();
                Ok(())
            })?;
        }
        outcome
    }
    pub(super) fn download_pair(&self, j: &Job) -> Result<()> {
        let v = self.probe_track(j, 0, 0)?;
        let a = self.probe_track(j, 1, v.len)?;
        let sizes = [v.len, a.len];
        let tracks = [v, a];
        let mut digest = Sha256::new();
        for t in &tracks {
            digest.update(youtube::track_identity(
                &j.youtube_id,
                &t.request.url,
                t.len,
                &t.mime,
            ));
            digest.update(Sha256::digest(t.version.as_bytes()));
            digest.update(t.len.to_be_bytes());
        }
        let identity = format!("{:x}", digest.finalize());
        let reuse = !j.ranges.is_empty();
        if reuse && (j.resource != identity || j.track_sizes != sizes) {
            return Err(CHANGED.into());
        }
        let mut pending = missing(j, sizes)?;
        let workers = self.limits().workers.min(pending.len()).max(1);
        // Reserve the generation before creating either file. If the process
        // exits after creating just one, the next attempt can safely reopen it.
        if j.generation == 0 {
            for i in 0..2 {
                if !j
                    .track_path(i)
                    .symlink_metadata()
                    .is_err_and(|e| e.kind() == std::io::ErrorKind::NotFound)
                {
                    return Err("File operation blocked. Unsafe partial file.".into());
                }
            }
            self.edit(&j.id, |row| {
                running(row)?;
                row.generation = 1;
                Ok(())
            })?;
        }
        let mut files = Vec::new();
        for (i, t) in tracks.iter().enumerate() {
            let path = j.track_path(i);
            if reuse
                && !path
                    .symlink_metadata()
                    .is_ok_and(|m| m.file_type().is_file())
            {
                return Err(DAMAGED.into());
            }
            let mut f = open_output(j, path, reuse)?;
            if reuse {
                verify_file(&mut f, j, t)?
            }
            files.push(f);
        }
        let base = j.saved_bytes();
        let mut refreshed = false;
        let j = self.edit(&j.id, |row| {
            running(row)?;
            refreshed = row.youtube_refreshes < j.youtube_refreshes;
            youtube::commit_source(row, j);
            row.resource = identity;
            row.track_sizes = sizes;
            row.state = "downloading".into();
            row.size = Some((sizes[0] + sizes[1]).to_string());
            row.bytes = base.to_string();
            Ok(())
        })?;
        let stop = AtomicBool::new(false);
        let first = Mutex::new(None);
        let meter = Mutex::new(Meter::new(base));
        // Some CDN links pass a one-byte probe but reject real ranges. Save
        // one missing piece first, without issuing a burst of failing requests.
        if refreshed && let Some((i, span)) = pending.pop_front() {
            let track = &tracks[i];
            let _permit = self.permit(&track.request)?;
            self.fetch_piece(track, span, &mut files[i], 0, &meter, &stop)?;
        }
        let pending = Mutex::new(pending);
        thread::scope(|scope| {
            for slot in 0..workers {
                let (stop, pending, tracks, first, meter, j) =
                    (&stop, &pending, &tracks, &first, &meter, &j);
                scope.spawn(move || {
                    let _rt = self.rt.enter();
                    let work = || -> Result<()> {
                        while !stop.load(SeqCst) {
                            let Some((i, span)) = pending.lock().unwrap().pop_front() else {
                                break;
                            };
                            let t = &tracks[i];
                            let _permit = self.permit(&t.request)?;
                            if stop.load(SeqCst) {
                                break;
                            }
                            let mut file = open_output(j, j.track_path(i), true)?;
                            self.fetch_piece(t, span, &mut file, slot, meter, stop)?;
                        }
                        Ok(())
                    };
                    if let Err(e) = work()
                        && !stop.swap(true, SeqCst)
                    {
                        *first.lock().unwrap() = Some(e)
                    }
                });
            }
        });
        if let Some(err) = first.into_inner().unwrap() {
            return Err(err);
        }
        let current = self.get(&j.id)?;
        if !missing(&current, sizes)?.is_empty() {
            return Err(DAMAGED.into());
        }
        self.edit(&j.id, |row| {
            running(row)?;
            row.state = "verifying".into();
            row.speed = 0;
            row.bytes = (sizes[0] + sizes[1]).to_string();
            Ok(())
        })?;
        let mut out = open_partial(&j, false)?;
        let (video, audio) = files.split_at_mut(1);
        let (video, audio) = (&mut video[0], &mut audio[0]);
        let check = || self.running(&j);
        if j.source_webm || j.name.to_lowercase().ends_with(".webm") {
            webm::join(video, audio, &mut out, check)?
        } else {
            mp4::join(video, audio, &mut out, check)?
        }
        out.sync_all().map_err(disk)?;
        let count = out.metadata().map_err(disk)?.len();
        drop(out);
        self.finish(&j, count)
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn pause_mid_range_keeps_both_tracks() {
        let mut j = Job {
            ranges: vec![(80, 100), (0, 25), (37, 51)],
            track_hashes: vec![String::new(); 3],
            ..Default::default()
        };
        assert_eq!(
            missing(&j, [80, 20]).unwrap(),
            [(0, (25, 37)), (0, (51, 80))]
        );
        j.ranges[0] = (80, 93);
        assert_eq!(
            missing(&j, [80, 20]).unwrap(),
            [(1, (13, 20)), (0, (25, 37)), (0, (51, 80))]
        );
        j.ranges[0] = (1, 23);
        assert!(missing(&j, [80, 20]).is_err());
    }
    #[test]
    fn restored_hashes_reject_damaged_or_short_files() {
        let mut f = tempfile::tempfile().unwrap();
        f.write_all(b"sound").unwrap();
        let j = Job {
            ranges: vec![(10, 15)],
            track_sizes: [10, 5],
            track_hashes: vec![format!("{:x}", Sha256::digest(b"sound"))],
            ..Default::default()
        };
        let snapshot = serde_json::to_string(&j).unwrap();
        let restored: Job = serde_json::from_str(&snapshot).unwrap();
        let t = Track {
            request: Job::default(),
            offset: 10,
            len: 5,
            mime: "audio/webm".into(),
            version: "test".into(),
        };
        verify_file(&mut f, &restored, &t).unwrap();
        f.rewind().unwrap();
        f.write_all(b"b").unwrap();
        assert!(verify_file(&mut f, &restored, &t).is_err());
        f.set_len(2).unwrap();
        assert!(verify_file(&mut f, &restored, &t).is_err());
    }
    #[test]
    fn check_track_identity_before_reuse() {
        let url = validate(
            "https://cdn.googlevideo.com/videoplayback?clen=100&lmt=1775132508607470&itag=313",
        )
        .unwrap();
        let dt = "Thu, 02 Apr 2026 12:21:48 GMT";
        assert!(version(&url, 100, "", dt).is_ok());
        assert!(version(&url, 99, "", dt).is_err());
        assert!(version(&url, 100, "W/\"test\"", "").is_err());
        assert!(version(&url, 100, "", "Thu, 02 Apr 2026 12:21:49 GMT").is_err());
    }
}
