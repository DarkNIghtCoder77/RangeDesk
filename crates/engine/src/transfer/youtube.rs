//! Re-resolve the same public post after a rejected media URL. A replacement
//! is provisional until the HTTP probes and saved range checks succeed.
use super::*;
use rangedesk_protocol::{
    helper::{Lookup, lookup_while},
    youtube_id, youtube_media,
};

const UNAVAILABLE: &str =
    "Could not refresh this public YouTube format. Saved data retained. Try Resume later.";
const REFRESH_DELAYS: [u64; 3] = [0, 3, 10];

pub(super) fn refresh_status(job: &Job, error: &str, renewals: u32) -> Option<u16> {
    if renewals as usize >= REFRESH_DELAYS.len()
        || !youtube_id(&job.youtube_id)
        || !youtube_media(&job.url)
    {
        return None;
    }
    match error.split_once('.')?.0 {
        "HTTP 403" => Some(403),
        "HTTP 410" => Some(410),
        _ => None,
    }
}

fn number(url: &Url, key: &str) -> Option<u64> {
    let mut values = url.query_pairs().filter(|(k, _)| k == key);
    let n = values.next()?.1.parse().ok()?;
    (values.next().is_none() && n != 0).then_some(n)
}

fn format(raw: &str) -> Option<u64> {
    if !youtube_media(raw) {
        return None;
    }
    number(&Url::parse(raw).ok()?, "itag")
}

// Bind the saved bytes to the approved post, exact format, container and
// revision. Routing, temporary signatures and expiry are not track versions.
// The pair digest separately includes each length and HTTP validator.
pub(super) fn track_identity(id: &str, raw: &str, len: u64, mime: &str) -> [u8; 32] {
    if youtube_id(id)
        && youtube_media(raw)
        && let Ok(u) = Url::parse(raw)
        && let (Some(itag), Some(lmt)) = (number(&u, "itag"), number(&u, "lmt"))
        && number(&u, "clen") == Some(len)
    {
        return Sha256::digest(format!("youtube:{id}:{mime}:{itag}:{lmt}:{len}")).into();
    }
    // Legacy jobs or ambiguous metadata remain pinned to the original URL.
    Sha256::digest(raw.as_bytes()).into()
}

#[derive(Deserialize)]
struct LookupResult {
    status: String,
    files: Vec<Choice>,
}
#[derive(Deserialize)]
struct Choice {
    url: String,
    #[serde(rename = "audioUrl", default)]
    audio: String,
}

fn choose(j: &Job, data: &[u8]) -> Result<(String, String)> {
    let result: LookupResult = serde_json::from_slice(data).map_err(|_| UNAVAILABLE)?;
    if result.status != "ok" {
        return Err(UNAVAILABLE.into());
    }
    let wanted = format(&j.url).ok_or(UNAVAILABLE)?;
    let sound = if j.paired {
        Some(format(&j.audio_url).ok_or(UNAVAILABLE)?)
    } else {
        None
    };
    for entry in result.files {
        if j.audio_only && format(&entry.audio) == Some(wanted) {
            return Ok((entry.audio, String::new()));
        }
        if format(&entry.url) == Some(wanted)
            && (entry.audio.is_empty() == sound.is_none())
            && format(&entry.audio) == sound
        {
            return Ok((entry.url, entry.audio));
        }
    }
    Err(UNAVAILABLE.into())
}

impl Engine {
    pub(super) fn refresh_youtube(&self, id: &str, renewals: &mut u32, status: u16) -> Result<Job> {
        let job = self.edit(id, |row| {
            running(row)?;
            row.state = "retry_wait".into();
            row.youtube_status = status;
            row.retry_at = 0;
            row.speed = 0;
            row.bytes = row.saved_bytes().to_string();
            Ok(())
        })?;
        let page = format!("https://www.youtube.com/watch?v={}", job.youtube_id);
        let (url, audio) = loop {
            let Some(delay) = REFRESH_DELAYS.get(*renewals as usize) else {
                return Err(format!("HTTP {status}. {UNAVAILABLE}"));
            };
            *renewals += 1;
            for _ in 0..delay * 10 {
                self.running(&job)?;
                thread::sleep(Duration::from_millis(100));
            }
            self.running(&job)?;
            let result = lookup_while(&page, Lookup::PublicVideo, || self.running(&job).is_ok());
            self.running(&job)?;
            if let Some(pair) = result.ok().and_then(|bytes| choose(&job, &bytes).ok()) {
                break pair;
            }
        };
        let mut next = self.edit(id, |row| {
            running(row)?;
            row.state = "probing".into();
            row.attempt += 1;
            Ok(())
        })?;
        next.host = validate(&url)?.host_str().ok_or(UNAVAILABLE)?.to_owned();
        next.url = url;
        next.audio_url = audio;
        next.youtube_refreshes = next.youtube_refreshes.saturating_add(1);
        next.resumed_bytes = next.saved_bytes().to_string();
        next.refresh_pending = !next.paired && !next.ranges.is_empty();
        next.protected = storage::protect_source(&next.url, &next.audio_url, &next.youtube_id);
        Ok(next)
    }
}

pub(super) fn commit_source(row: &mut Job, candidate: &Job) {
    if row.youtube_refreshes < candidate.youtube_refreshes {
        row.url.clone_from(&candidate.url);
        row.host.clone_from(&candidate.host);
        row.audio_url.clone_from(&candidate.audio_url);
        row.protected.clone_from(&candidate.protected);
        row.youtube_refreshes = candidate.youtube_refreshes;
        row.resumed_bytes.clone_from(&candidate.resumed_bytes);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    const ID: &str = "tLzsNOh6w3Q";
    fn url(itag: u64) -> String {
        format!("https://r1.googlevideo.com/videoplayback?expire=1&itag={itag}&clen=512&lmt=12345")
    }
    fn job() -> Job {
        Job {
            url: url(137),
            audio_url: url(140),
            youtube_id: ID.into(),
            paired: true,
            ..Job::default()
        }
    }
    #[test]
    fn only_refresh_public_formats_with_bounded_retries() {
        let mut j = job();
        assert_eq!(refresh_status(&j, "HTTP 403. Rejected", 0), Some(403));
        assert_eq!(refresh_status(&j, "HTTP 410. Gone", 1), Some(410));
        assert_eq!(refresh_status(&j, "HTTP 403. Rejected", 2), Some(403));
        assert_eq!(refresh_status(&j, "HTTP 403. Rejected", 3), None);
        assert_eq!(refresh_status(&j, "HTTP 401. Sign in", 0), None);
        j.youtube_id.clear();
        assert_eq!(refresh_status(&j, "HTTP 403. Rejected", 0), None);
    }
    #[test]
    fn match_both_formats_even_if_resolution_order_changes() {
        let mut j = job();
        let lookup = |video: String, audio: String| {
            serde_json::to_vec(&serde_json::json!({
            "status":"ok","files":[{"url":url(313),"audioUrl":url(251)},{"url":video,"audioUrl":audio}]
        })).unwrap()
        };
        assert!(choose(&j, &lookup(url(137), url(251))).is_err());
        assert!(choose(&j, &lookup(url(137) + "&itag=137", url(140))).is_err());
        assert!(
            choose(
                &j,
                &lookup(
                    url(137),
                    url(140).replace("googlevideo.com", "googlevideo.com.example.org")
                )
            )
            .is_err()
        );
        let video = url(137).replace("expire=1", "expire=2");
        assert_eq!(
            choose(&j, &lookup(video.clone(), url(140))).unwrap(),
            (video, url(140))
        );
        j.paired = false;
        j.audio_only = true;
        j.url = url(140);
        assert_eq!(
            choose(&j, &lookup(url(137), url(140))).unwrap(),
            (url(140), String::new())
        );
    }
    #[test]
    fn changing_route_or_expiry_preserves_revision_but_never_mix_edits() {
        let key = |id: &str, s: &str| track_identity(id, s, 512, "video/mp4");
        let old = url(137);
        let new = old.replace("expire=1", "expire=2").replace("r1.", "r2.");
        assert_eq!(key(ID, &new), key(ID, &old));
        for changed in [
            url(136),
            new.replace("12345", "12346"),
            new.replace("512", "513"),
            new.clone() + "&lmt=12345",
        ] {
            assert_ne!(key(ID, &old), key(ID, &changed));
        }
        assert_ne!(key("otherID1234", &old), key(ID, &old));
        assert_ne!(key("", &old), key("", &new));
        assert_ne!(key(ID, &old), track_identity(ID, &old, 512, "audio/mp4"));
    }
    #[cfg(windows)]
    #[test]
    fn protected_source_survives_relaunch_and_never_leaks_to_snapshot() {
        let root = tempfile::tempdir().unwrap();
        let db = Store::open(&root.path().join("db")).unwrap();
        for paired in [true, false] {
            let mut j = job();
            j.id = Uuid::new_v4().to_string();
            j.paired = paired;
            if !paired {
                j.audio_url.clear();
            }
            j.protected = storage::protect_source(&j.url, &j.audio_url, ID);
            let snapshot = serde_json::to_string(&j).unwrap();
            assert!(!snapshot.contains(ID) && !snapshot.contains("expire="));
            db.save(&j).unwrap();
            let restored = db
                .load()
                .unwrap()
                .into_iter()
                .find(|v| v.id == j.id)
                .unwrap();
            assert_eq!(restored.youtube_id, ID);
            assert_eq!(restored.url, j.url);
            assert_eq!(restored.audio_url, j.audio_url);
        }
    }
}
