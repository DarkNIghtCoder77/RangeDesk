PRAGMA foreign_keys=ON;
PRAGMA journal_mode=WAL;
PRAGMA synchronous=FULL;
BEGIN;
CREATE TABLE IF NOT EXISTS downloads(
 id TEXT PRIMARY KEY,
 state TEXT NOT NULL,
 created INTEGER NOT NULL,
 snapshot TEXT NOT NULL CHECK(json_valid(snapshot)),
 source TEXT
);
CREATE INDEX IF NOT EXISTS status_idx ON downloads(state,created);
PRAGMA user_version=1;
COMMIT;
