use super::*;
use rusqlite::{Connection, params};
// Keep the public video ID alongside its signed tracks inside the protected
// source column. Old one- and two-line sources remain readable.
pub(super) fn protect_source(url: &str, audio: &str, id: &str) -> Option<String> {
    if !id.is_empty() {
        platform::protect(&format!("{url}\n{audio}\n{id}"))
    } else if !audio.is_empty() {
        platform::protect(&format!("{url}\n{audio}"))
    } else {
        platform::protect(url)
    }
}
pub struct Store(pub Connection);
impl Store {
    pub fn open(path: &Path) -> Result<Self> {
        let db = Connection::open(path).map_err(db_error)?;
        db.execute_batch(
            "PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL;",
        )
        .map_err(db_error)?;
        let version: u32 = db
            .query_row("PRAGMA user_version", [], |r| r.get(0))
            .map_err(db_error)?;
        if version > 4 {
            return Err("This history requires a newer version.".into());
        }
        if version < 1 {
            db.execute_batch(include_str!("../migrations/001.sql"))
                .map_err(db_error)?;
        }
        if version < 2 {
            db.execute_batch(include_str!("../migrations/002.sql"))
                .map_err(db_error)?;
        }
        if version < 3 {
            db.execute_batch(include_str!("../migrations/003.sql"))
                .map_err(db_error)?;
        }
        if version < 4 {
            db.execute_batch(include_str!("../migrations/004.sql"))
                .map_err(db_error)?;
        }
        Ok(Self(db))
    }
    pub fn load(&self) -> Result<Vec<Job>> {
        let mut stmt = self
            .0
            .prepare("SELECT snapshot,source FROM downloads ORDER BY created DESC")
            .map_err(db_error)?;
        let rows = stmt
            .query_map([], |r| {
                Ok((r.get::<_, String>(0)?, r.get::<_, Option<String>>(1)?))
            })
            .map_err(db_error)?;
        rows.map(|r| {
            let (json, url) = r.map_err(db_error)?;
            let mut job: Job =
                serde_json::from_str(&json).map_err(|_| "Unreadable download record")?;
            job.url = url
                .as_deref()
                .and_then(platform::unprotect)
                .unwrap_or_default();
            job.protected = url;
            if job.paired || job.url.contains('\n') {
                let source = std::mem::take(&mut job.url);
                let mut lines = source.split('\n');
                let url = lines.next().unwrap_or_default();
                let audio = lines.next().unwrap_or_default();
                let id = lines.next().unwrap_or_default();
                if job.paired != audio.is_empty()
                    && lines.next().is_none()
                    && (id.is_empty() || rangedesk_protocol::youtube_id(id))
                {
                    job.url = url.into();
                    job.audio_url = audio.into();
                    job.youtube_id = id.into();
                }
            }
            Ok(job)
        })
        .collect()
    }
    pub fn save(&self, j: &Job) -> Result<()> {
        let tx = self.0.unchecked_transaction().map_err(db_error)?;
        let url = &j.protected;
        let json = serde_json::to_string(j).map_err(|_| "Cannot save this path")?;
        tx.execute("INSERT INTO downloads VALUES(?1,?2,?3,?4,?5) ON CONFLICT(id) DO UPDATE SET state=excluded.state,snapshot=excluded.snapshot,source=excluded.source",params![j.id,j.state,j.created,json,url]).map_err(db_error)?;
        tx.execute(
            "DELETE FROM ranges WHERE download_id=? AND generation<>?",
            params![j.id, j.generation],
        )
        .map_err(db_error)?;
        if let Some((a, b)) = j.ranges.last() {
            tx.execute(
                "INSERT OR IGNORE INTO ranges VALUES(?,?,?,?)",
                params![j.id, j.generation, a, b],
            )
            .map_err(db_error)?;
        }
        tx.commit().map_err(db_error)?;
        Ok(())
    }
}
fn db_error(_: rusqlite::Error) -> String {
    "Could not save download history. Check permissions and disk space.".into()
}
