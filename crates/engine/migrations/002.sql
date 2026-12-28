BEGIN;
CREATE TABLE IF NOT EXISTS ranges(
 download_id TEXT NOT NULL REFERENCES downloads(id) ON DELETE CASCADE,
 generation INTEGER NOT NULL, start INTEGER NOT NULL, end INTEGER NOT NULL CHECK(end>start),
 PRIMARY KEY(download_id,generation,start)
);
PRAGMA user_version=2;
COMMIT;
