# Architecture

The single-instance Tauri process owns an Engine. React submits drafts and job IDs, listens to sequenced job snapshots and reconciles a full snapshot at startup. Byte counts and half-open range boundaries cross the webview boundary as decimal strings. The engine is independent of the desktop and can run under Cargo tests without a webview. The SQLite store lives inside the engine crate. Versioned migrations, a snapshot and durable interval records are written transactionally.

A blocking coordinator thread owns each active job. Tokio drives HTTP I/O. Disk operations, hashing and SQLite writes run outside the network runtime's worker threads. The defaults are three active jobs, 32 outstanding requests, 16 per source host and up to 16 workers on a file at least 16 MiB long. In custom mode a shared clock paces accepted body bytes across workers. Search, sorting and rendering stay in the UI.

## Maximum speed

The persisted limits default to maximum speed when the flag is missing. The engine bypasses the pacing clock for every transfer in this mode. It keeps active-job, global request and per-host budgets, schedule checks and retry backoff. Switching modes clears old pacing reservations. Dormant worker slots can rejoin a large transfer after the mode changes. Enabling custom limits restores the saved bandwidth and worker settings. Queue caps come from dispatch time.

A worker starts with one interval. For files of at least 64 MiB, the first attempt in maximum speed mode can combine up to four adjacent unclaimed intervals per request. The last successful interval's measured throughput sets a target of about two seconds of work, subject to a one-interval minimum and a fair share of the remaining work. Claims stay within a single uncovered gap. Larger requests reduce round trips and sync operations, with the tradeoff that an interrupted request can leave more bytes to fetch again. A retry goes back to single intervals with fewer workers.

Each worker buffers up to 256 KiB of writes. The writer flushes and syncs before committing a completed interval. Meter samples update the in-memory snapshot and UI without forcing additional SQLite transactions.

## Per-download windows

A double-click in the main table requests an independent Tauri window keyed by the job UUID. The native command serializes creation and focuses an existing window if present. The child subscribes to its own updates before requesting its initial snapshot. The snapshot and file-limit commands identify the download from the calling window. Job ID, attempt and sequence checks prevent cross-job and late updates. Removing a history entry also closes its progress view.

The transfer meter tracks the start, exclusive end, write cursor and recent byte count of each active request. It samples on accepted writes at intervals of at least 250 ms and uses a rolling window of approximately two seconds to reduce fluctuations between worker slots. Live worker positions are excluded from the SQLite snapshot. Only durable intervals are used for recovery. Changing a per-file cap clears that file's pacing deadline while retaining global and queue deadlines.

## Transfer rules

A GET probes bytes 0–0 with identity encoding. A 200 body is consumed directly. A valid 206 requires a known total. Combining bodies requires a strong ETag. Normally the final effective URL fingerprint, validator and length must match for reuse. A replacement submitted through Refresh URL sets a pending check. Only that explicit action permits a changed effective URL, and the total length and strong ETag must still match. A supplied SHA-256 binds the final file to the original expectation. Without it, a changed URL requires comparing each saved interval with a validated conditional range response before adopting the new source. The comparison uses the existing probe permit, including for hosts limited to a single request. It never overwrites saved data. A conflicting link keeps the partial intact for another attempt. Each worker takes an unclaimed interval and writes through an independent file handle. Only complete intervals with matching response headers, body length and validator are synced and committed. Initial intervals are 4 MiB and grow for very large objects. A failed attempt joins its workers before retrying. Retry delays use bounded exponential backoff, jitter and Retry-After.

Startup reconciles interrupted jobs from committed snapshots. The full apparent length of a partial file never proves completeness. A changed representation moves to Needs action. A clean restart isolates the prior partial with a .stale.part suffix. A full SHA-256 pass runs before publication. On Windows, publication uses a same-directory MoveFileExW without a replacement flag and records the Internet zone on filesystems that support it. The experimental non-Windows path uses a non-overwriting hard link and removes the partial. A crash after publication can be reconciled using the final hash.

## Scheduling

Local wall-clock time is sampled once per second. Selected weekdays are start days. A window with stop earlier than start spans midnight. Matching times cover a full day from that start time. No weekdays selected means no time restriction. The scheduler applies current eligibility after wake or a clock change. Missed windows are skipped. Repeated clock times are evaluated as they occur. There is no replay of previous windows. A schedule stop requeues interrupted work. A manually paused job stays paused. Priority precedes user order and creation time.

## Browser confirmation

A content script handles direct links and records the origin of a trusted click briefly in the Chrome or Edge worker. When a script or redirect starts a download, the worker checks the browser filename event against that gesture, pauses the original request and sends the final URL through the native host. The desktop checks the source independently before taking over. A successful handoff cancels the original browser request. A missing desktop connection lets the browser continue.

For browser-only data, the worker sends a site origin and proposed name. The bridge waits for a decision from the confirmation window while other pipe clients continue independently. Starting resumes the browser request. Canceling or waiting past the confirmation deadline discards it. No browser session is exported.

## Design references

- [HTTP semantics and conditional requests](https://www.rfc-editor.org/rfc/rfc9110.html#section-13.1.5)
- [Combining partial content](https://www.rfc-editor.org/rfc/rfc9110.html#section-15.3.7.3)
- [Content-Disposition filenames](https://www.rfc-editor.org/rfc/rfc6266.html#section-4.3)
- [Tauri capabilities](https://v2.tauri.app/security/capabilities/)
