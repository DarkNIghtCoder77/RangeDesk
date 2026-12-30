//! Public VOD only. Keep signed URLs out of job snapshots and FFmpeg.
use super::*;
use rangedesk_protocol::helper::{Lookup, lookup_while};
use std::{collections::HashMap, net::IpAddr};

#[derive(Deserialize, Default)]
#[serde(default)]
struct Plan {
    video: Vec<(String, u64, u64)>,
    audio: Vec<(String, u64, u64)>,
    hosts: HashMap<String, IpAddr>,
    error: String,
}

impl Engine {
    fn piece(
        &self,
        j: &Job,
        client: &Client,
        part: &(String, u64, u64),
        meter: &Mutex<Meter>,
        slot: usize,
    ) -> Result<File> {
        let (link, start, len) = part;
        let url = validate(link)?;
        let mut request = client.get(url).header("Accept-Encoding", "identity");
        let mut range = None;
        if *len > 0 {
            let end = start.checked_add(len - 1).ok_or("Invalid range")?;
            request = request.header("Range", format!("bytes={start}-{end}"));
            range = Some(format!("bytes {start}-{end}/"));
        }
        let _permit = self.permit(j)?;
        // RequestBuilder constructs its timeout when send() is called.
        let mut res = self.network(j, async { request.send().await })?;
        let code = res.status().as_u16();
        if code >= 500 || code == 429 {
            return Err("Temporary media server error".into());
        }
        if let Some(prefix) = range {
            if code != 206 || !header(&res, "content-range").starts_with(&prefix) {
                return Err("Unexpected segment byte range.".into());
            }
        } else if code != 200 {
            return Err(format!("HTTP {code} on a media segment."));
        }
        let mime = header(&res, "content-type").to_ascii_lowercase();
        if ["html", "mpegurl", "json", "xml"]
            .iter()
            .any(|k| mime.contains(k))
        {
            return Err("The segment returned a page instead of media.".into());
        }
        let expected = if *len > 0 {
            Some(*len)
        } else {
            res.content_length()
        };
        let mut file = tempfile::tempfile_in(&j.folder).map_err(disk)?;
        meter.lock().unwrap().begin(slot, 0, expected);
        let mut count = 0_u64;
        while let Some(chunk) = self.network(j, res.chunk())? {
            self.running(j)?;
            self.pace(j, chunk.len())?;
            write_chunk(&mut file, &chunk)?;
            count += chunk.len() as u64;
            meter
                .lock()
                .unwrap()
                .add(self, j, slot, chunk.len() as u64)?;
        }
        meter.lock().unwrap().end(slot);
        if count == 0 || expected.is_some_and(|size| size != count) {
            return Err("Network error reading media segment.".into());
        }
        file.rewind().map_err(disk)?;
        Ok(file)
    }

    pub(super) fn stream(&self, j: &Job, height: u32) -> Result<()> {
        let query = serde_json::json!({"url":j.url,"height":height});
        let bytes = lookup_while(&query.to_string(), Lookup::Stream, || {
            self.running(j).is_ok()
        })
        .map_err(|_| "Cannot open the stream helper. Install the full RangeDesk package.")?;
        let plan: Plan =
            serde_json::from_slice(&bytes).map_err(|_| "Invalid playlist response.")?;
        if !plan.error.is_empty() {
            return Err(plan.error);
        }
        let total = plan.video.len() + plan.audio.len();
        let separate = !plan.audio.is_empty();
        if plan.video.is_empty() || total > 50000 || j.stream_done > total {
            return Err("Invalid playlist size.".into());
        }
        // The helper checks every public address. Pin the same IP for the transfer.
        let mut builder = Client::builder()
            .no_proxy()
            .redirect(reqwest::redirect::Policy::none())
            .connect_timeout(Duration::from_secs(10))
            .read_timeout(Duration::from_secs(20));
        for (host, ip) in &plan.hosts {
            builder = builder.resolve(host, (*ip, 0).into());
        }
        let client = builder
            .build()
            .map_err(|_| "Cannot prepare stream client.")?;
        let mut digest = Sha256::new();
        digest.update((plan.video.len() as u64).to_le_bytes());
        for piece in plan.video.iter().chain(&plan.audio) {
            let parsed = validate(&piece.0)?;
            let host = parsed.host_str().ok_or("No media host.")?;
            if !plan.hosts.contains_key(host) || parsed.port().is_some_and(|p| p != 80 && p != 443)
            {
                return Err("Unverified media host.".into());
            }
            digest.update(serde_json::to_vec(piece).unwrap());
        }
        let identity = format!("{:x}", digest.finalize());
        if j.stream_done > 0 && identity != j.resource {
            return Err("Resource changed. Restart to use the new playlist.".into());
        }
        let mut saved = j.track_sizes;
        let row = self.edit(&j.id, |row| {
            running(row)?;
            row.stream_total = total;
            row.resource = identity;
            row.state = "downloading".into();
            row.size = None;
            row.bytes = saved.iter().sum::<u64>().to_string();
            row.resumed_bytes = row.bytes.clone();
            row.generation += 1;
            Ok(())
        })?;
        let meter = Mutex::new(Meter::new(saved.iter().sum()));
        let batch = self.limits().workers.clamp(1, 8);
        let mut index = 0;
        for (track, pieces) in [&plan.video, &plan.audio].into_iter().enumerate() {
            if pieces.is_empty() {
                continue;
            }
            let path = j.track_path(track);
            if saved[track] != 0 && !path.is_file() {
                return Err("Resource changed. Missing partial track.".into());
            }
            let mut out = open_output(j, path, true)?;
            if out.metadata().map_err(disk)?.len() < saved[track] {
                return Err("Resource changed. Truncated partial track.".into());
            }
            out.set_len(saved[track]).map_err(disk)?;
            out.seek(SeekFrom::End(0)).map_err(disk)?;
            let skip = j.stream_done.saturating_sub(index).min(pieces.len());
            index += skip;
            for group in pieces[skip..].chunks(batch) {
                self.running(j)?;
                // Anonymous scratch files disappear on pause, exit, or a failed batch.
                let finished = thread::scope(|scope| {
                    let workers: Vec<_> = group
                        .iter()
                        .enumerate()
                        .map(|(slot, part)| {
                            let client = &client;
                            let meter = &meter;
                            scope.spawn(move || self.piece(j, client, part, meter, slot))
                        })
                        .collect();
                    workers
                        .into_iter()
                        .map(|w| w.join().map_err(|_| "Media worker stopped")?)
                        .collect::<Result<Vec<_>>>()
                })?;
                for mut piece in finished {
                    self.running(j)?;
                    saved[track] += std::io::copy(&mut piece, &mut out).map_err(disk)?;
                    index += 1;
                }
                out.sync_data().map_err(disk)?;
                self.edit(&j.id, |job| {
                    running(job)?;
                    job.track_sizes = saved;
                    job.stream_done = index;
                    job.bytes = saved.iter().sum::<u64>().to_string();
                    job.connections.clear();
                    Ok(())
                })?;
            }
        }
        self.edit(&j.id, |job| {
            running(job)?;
            job.state = "verifying".into();
            job.speed = 0;
            Ok(())
        })?;
        let output = compatibility::join_stream(j, separate, || self.running(j))?;
        let mut input = File::open(&output.path).map_err(disk)?;
        let mut partial = open_partial(&row, false)?;
        let count = std::io::copy(&mut input, &mut partial).map_err(disk)?;
        partial.sync_all().map_err(disk)?;
        drop(partial);
        self.finish(j, count)
    }
}
