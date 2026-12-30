import { useEffect, useRef, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import {
  FileArchive,
  FileVideo,
  FileText,
  FileImage,
  File,
  FileAudio,
  Disc3,
  Check,
  Pause,
  Play,
  FolderOpen,
  Gauge,
  CheckCircle2,
  ChevronDown,
} from "lucide-react";
import {
  api,
  size,
  type Job,
  type TransferSnapshot,
  type Connection,
} from "./api";
import "./progress.css";

const tabs = ["Download status", "Speed limiter", "On completion"];
const stateNames: Record<string, string> = {
  retry_wait: "Waiting to retry",
  needs_action: "Needs attention",
  probing: "Connecting",
};
const label = (job: Job) =>
  job.state === "retry_wait" && !job.retry_at
    ? "Refreshing YouTube link"
    : job.held && job.state === "queued"
      ? "Download later"
      : job.state === "verifying" && job.paired
        ? "Preparing MP4 with audio"
        : stateNames[job.state] ||
          job.state.replace(/^./, (s) => s.toUpperCase());

function secondsLeft(job: Job) {
  if (!job.speed || !job.size) return "—";
  const bytes = BigInt(job.size) - BigInt(job.bytes);
  const seconds = Math.max(
    0,
    Number((bytes + BigInt(job.speed) - 1n) / BigInt(job.speed)),
  );
  if (seconds >= 3600)
    return (
      Math.floor(seconds / 3600) +
      " hr " +
      (Math.floor(seconds / 60) % 60) +
      " min"
    );
  return (
    (seconds >= 60 ? Math.floor(seconds / 60) + " min " : "") +
    (seconds % 60) +
    " sec"
  );
}
const speed = (n: number) => (n ? size(String(n)) + "/s" : "—");
function percentage(start: string, cursor: string, end: string | null) {
  if (end === null || BigInt(end) <= BigInt(start)) return null;
  const pct =
    Number(
      ((BigInt(cursor) - BigInt(start)) * 10000n) /
        (BigInt(end) - BigInt(start)),
    ) / 100;
  return Math.min(100, Math.max(0, pct));
}

function RangeMap({ job, connections }: TransferSnapshot) {
  if (!job.size || job.size === "0") return null;
  const total = BigInt(job.size);
  const part = (start: string, end: string, kind: string) => {
    const left = Number((BigInt(start) * 100000n) / total) / 1000;
    const width =
      Number(((BigInt(end) - BigInt(start)) * 100000n) / total) / 1000;
    return (
      <span
        className={kind}
        key={kind + start}
        title={start + " – " + (BigInt(end) - 1n)}
        style={{ left: left + "%", width: width + "%" }}
      />
    );
  };
  return (
    <div
      className="range-map"
      role="img"
      aria-label="Saved ranges in dark blue and incoming bytes in light blue"
    >
      {job.state === "completed"
        ? part("0", job.size, "saved")
        : job.ranges.map(([a, b]) => part(a, b, "saved"))}
      {connections
        .filter((w) => w.cursor !== w.start)
        .map((w) => part(w.start, w.cursor, "incoming"))}
    </div>
  );
}
function Connections({ snapshot }: { snapshot: TransferSnapshot }) {
  const { connections, job } = snapshot;
  return (
    <details className="connections" open>
      <summary>
        <ChevronDown />
        Connections
        <span className="spacer" />
        <span>
          {connections.length} active
          {job.ranges.length > 0 &&
            " · " +
              job.ranges.length +
              " saved " +
              (job.ranges.length === 1 ? "range" : "ranges")}
        </span>
      </summary>
      <RangeMap {...snapshot} />
      {connections.length > 4 ? (
        <div className="channel-grid" aria-label="Connection rates">
          {connections.map((w) => {
            const p = percentage(w.start, w.cursor, w.end);
            return (
              <div key={w.slot} title={w.start + " – " + (w.end ?? "unknown")}>
                <span>{String(w.slot).padStart(2, "0")}</span>
                <progress
                  aria-label={"Connection " + w.slot + " current range"}
                  max={100}
                  value={p ?? undefined}
                />
                <span>{speed(w.speed)}</span>
              </div>
            );
          })}
        </div>
      ) : connections.length ? (
        <table>
          <thead>
            <tr>
              <th>Connection</th>
              <th>Progress</th>
              <th>Speed</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {connections.map((w: Connection) => {
              const p = percentage(w.start, w.cursor, w.end);
              return (
                <tr key={w.slot}>
                  <td>{String(w.slot).padStart(2, "0")}</td>
                  <td
                    title={
                      size(String(BigInt(w.cursor) - BigInt(w.start))) +
                      " in this range"
                    }
                  >
                    <progress
                      aria-label={"Connection " + w.slot + " current range"}
                      max={100}
                      value={p ?? undefined}
                    />
                  </td>
                  <td>{speed(w.speed)}</td>
                  <td>
                    {w.cursor === w.end
                      ? "Saving"
                      : w.cursor === w.start
                        ? "Connecting"
                        : "Receiving"}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      ) : (
        <div className="transfer-note">
          {job.state === "completed"
            ? "File saved and verified."
            : job.state === "probing" && job.ranges.length
              ? "Checking the source and saved ranges…"
              : job.state === "downloading"
                ? "Waiting for the first progress sample…"
                : job.state === "paused"
                  ? "Paused. Resume to continue downloading."
                  : job.state === "queued"
                    ? job.held
                      ? "Choose Resume to start this download."
                      : "Waiting for the queue to start."
                    : "No active connections."}
        </div>
      )}
    </details>
  );
}

function SpeedLimit({ job }: { job: Job }) {
  const [value, set] = useState(String(job.kib)),
    [saving, busy] = useState(false),
    [msg, report] = useState("");
  const editable = ![
    "completed",
    "canceled",
    "verifying",
    "finalizing",
  ].includes(job.state);
  async function save(n: number) {
    busy(true);
    try {
      await api.fileLimit(n);
      set(String(n));
      report(n ? "File limit applied." : "File limit removed.");
    } catch (e) {
      report(String(e));
    } finally {
      busy(false);
    }
  }
  return (
    <form
      className="limit-form"
      onSubmit={(e) => {
        e.preventDefault();
        void save(Number(value));
      }}
    >
      <h3>
        <Gauge />
        Transfer speed
      </h3>
      <p>Current rate · {speed(job.speed)}</p>
      <label>
        Maximum speed for this download (KiB/s)
        <input
          type="number"
          min={0}
          max={4294967295}
          step={1}
          required
          disabled={!editable || saving}
          value={value}
          onChange={(e) => {
            set(e.target.value);
            report("");
          }}
        />
      </label>
      <p>Use 0 for unlimited. Queue and global limits still apply.</p>
      <div className="line">
        <button className="primary" disabled={!editable || saving}>
          Apply
        </button>
        <button
          type="button"
          className="outline"
          disabled={!editable || saving}
          onClick={() => save(0)}
        >
          Remove limit
        </button>
        <span role="status">{msg}</span>
      </div>
    </form>
  );
}

function iconFor(name: string) {
  const ext = name.split(".").pop()?.toLowerCase() ?? "";
  if (["iso", "img", "dmg"].includes(ext)) return Disc3;
  if (["zip", "rar", "gz", "7z"].includes(ext)) return FileArchive;
  if (["mp4", "mkv", "webm"].includes(ext)) return FileVideo;
  if (["wav", "mp3", "flac"].includes(ext)) return FileAudio;
  if (["png", "jpg", "webp"].includes(ext)) return FileImage;
  if (["txt", "pdf", "docx"].includes(ext)) return FileText;
  return File;
}
export function ProgressWindow({ id }: { id: string }) {
  const [snapshot, update] = useState<TransferSnapshot>(),
    [error, warn] = useState(""),
    [busy, setBusy] = useState(false);
  const [tab, show] = useState(0),
    [close, autoClose] = useState(true),
    [reveal, autoReveal] = useState(false);
  const [maximum, setMaximum] = useState<boolean>();
  const previous = useRef<string | undefined>(undefined);
  const [link, refresh] = useState("");
  const [seconds, tick] = useState(Date.now());
  const job = snapshot?.job;
  const hide = () =>
    getCurrentWindow()
      .close()
      .catch((e) => warn(String(e)));
  useEffect(() => {
    let disposed = false;
    const latest = (next: TransferSnapshot) => {
      if (!disposed && next.job.id === id)
        update((old) =>
          old &&
          (old.job.attempt > next.job.attempt || old.job.seq >= next.job.seq)
            ? old
            : next,
        );
    };
    const events = listen<TransferSnapshot>("transfer-progress", (e) =>
      latest(e.payload),
    );
    let received = false;
    const settings = listen<[string, boolean]>(
      "transfer-settings",
      ({ payload: [theme, enabled] }) => {
        if (disposed) return;
        received = true;
        document.documentElement.dataset.theme = theme;
        setMaximum(enabled);
      },
    );
    events
      .then(() => api.snapshot())
      .then(latest)
      .catch((e) => warn(String(e)));
    settings
      .then(() => api.prefs())
      .then((p) => {
        if (disposed || received) return;
        document.documentElement.dataset.theme = p.theme;
        setMaximum(p.limits.maximum_speed);
      })
      .catch((e) => warn(String(e)));
    return () => {
      disposed = true;
      void events.then((f) => f());
      void settings.then((f) => f());
    };
  }, [id]);
  useEffect(() => {
    if (!job?.retry_at) return;
    const timer = setInterval(() => tick(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [job?.retry_at]);
  const percent =
    job?.state === "completed"
      ? 100
      : job
        ? job.stream_total
          ? (100 * (job.stream_done || 0)) / job.stream_total
          : percentage("0", job.bytes, job.size)
        : null;
  const pct = percent === null ? "—" : Math.floor(percent) + "%";
  useEffect(() => {
    if (job)
      void getCurrentWindow()
        .setTitle((percent === null ? label(job) : pct) + " — " + job.name)
        .catch((e) => warn(String(e)));
  }, [pct, job?.name, job?.state]);
  useEffect(() => {
    if (!job) return;
    const finished =
      job.state === "completed" &&
      previous.current !== undefined &&
      previous.current !== "completed";
    previous.current = job.state;
    if (finished) {
      const done = reveal ? api.reveal(id) : Promise.resolve();
      void done
        .then(() => {
          if (close) void hide();
        })
        .catch((e) => warn(String(e)));
    }
  }, [job?.state, close, reveal, id]);
  async function perform(action: () => Promise<unknown>) {
    setBusy(true);
    warn("");
    try {
      await action();
    } catch (e) {
      warn(String(e));
    } finally {
      setBusy(false);
    }
  }
  if (!job || !snapshot)
    return (
      <div className="loading-transfer">{error || "Loading download…"}</div>
    );
  const Icon = iconFor(job.name);
  const paused =
    ["paused", "failed", "needs_action"].includes(job.state) ||
    (job.held && job.state === "queued");
  const canPause =
    !paused &&
    ["downloading", "queued", "probing", "retry_wait", "verifying"].includes(
      job.state,
    );
  const finished = job.state === "completed";
  const ended = finished || job.state === "canceled";
  const closeChoice = (
    <label className="choice">
      <input
        type="checkbox"
        checked={close}
        onChange={(e) => autoClose(e.target.checked)}
      />
      Close when complete
    </label>
  );
  return (
    <div className="transfer-window">
      <div
        className="transfer-tabs"
        role="tablist"
        aria-label="Download options"
      >
        {tabs.map((t, i) => (
          <button
            role="tab"
            key={t}
            id={"tab" + i}
            aria-controls="transfer-panel"
            aria-selected={tab === i}
            tabIndex={tab === i ? 0 : -1}
            onClick={() => show(i)}
            onKeyDown={(e) => {
              if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
                const index = (i + (e.key === "ArrowRight" ? 1 : 2)) % 3;
                show(index);
                document.getElementById("tab" + index)?.focus();
              }
            }}
          >
            {t}
          </button>
        ))}
      </div>
      <div id="transfer-panel" role="tabpanel" aria-labelledby={"tab" + tab}>
        <div className="transfer-name">
          <Icon />
          <div>
            <h1 title={job.name}>{job.name}</h1>
            <span title={job.host}>{job.host}</span>
          </div>
          <strong className={"transfer-state " + job.state} role="status">
            {job.retry_at
              ? "Retry in " +
                Math.max(0, Math.ceil((job.retry_at - seconds) / 1000)) +
                "s"
              : label(job)}
          </strong>
        </div>
        <div className="transfer-bar">
          <progress
            max={100}
            value={percent ?? (ended || paused ? 0 : undefined)}
            aria-label="File progress"
          />
          <b>{pct}</b>
        </div>
        {tab === 0 && (
          <>
            <dl className="transfer-stats">
              <dt>Downloaded</dt>
              <dd>
                {size(job.bytes)}
                {!!job.stream_total &&
                  !finished &&
                  " · " +
                    (job.stream_done || 0) +
                    " / " +
                    job.stream_total +
                    " segments"}
                {job.size !== null ? " of " + size(job.size) : ""}
              </dd>
              <dt>Time left</dt>
              <dd>{secondsLeft(job)}</dd>
              <dt>Transfer rate</dt>
              <dd>{speed(job.speed)}</dd>
              <dt>Resume support</dt>
              <dd>
                {job.etag || (job.paired && !!job.track_sizes?.[0]) ? (
                  <>
                    <Check />
                    Yes
                  </>
                ) : ["queued", "probing"].includes(job.state) ? (
                  "—"
                ) : (
                  "No"
                )}
              </dd>
            </dl>
            {job.state === "retry_wait" && !job.retry_at ? (
              <p className="link-recovery" role="note">
                YouTube returned HTTP {job.youtube_status}. Checking for the
                same quality
                {job.bytes !== "0" ? " to resume from " + size(job.bytes) : ""}…
              </p>
            ) : job.youtube_refreshes && !job.error ? (
              <p className="link-recovery" role="note">
                YouTube link refreshed automatically after HTTP{" "}
                {job.youtube_status}.
                {job.resumed_bytes && job.resumed_bytes !== "0"
                  ? BigInt(job.bytes) > BigInt(job.resumed_bytes) || finished
                    ? " Resumed from " + size(job.resumed_bytes) + "."
                    : " Kept " + size(job.resumed_bytes) + "."
                  : ""}
              </p>
            ) : null}
            {job.error && <div className="error">{job.error}</div>}
            {!job.paired &&
              ["failed", "needs_action", "paused"].includes(job.state) && (
                <label>
                  Refresh URL
                  <input
                    type="url"
                    autoComplete="off"
                    spellCheck={false}
                    placeholder="Paste a new link for the same file"
                    value={link}
                    onChange={(e) => refresh(e.target.value)}
                  />
                </label>
              )}
            <Connections snapshot={snapshot} />
          </>
        )}
        {tab === 1 && maximum === false && <SpeedLimit job={job} />}
        {tab === 1 && maximum && (
          <div className="limit-form">
            <h3>
              <Gauge />
              Maximum speed
            </h3>
            <p>Current rate · {speed(job.speed)}</p>
            <p>
              RangeDesk is using the available bandwidth without a speed cap.
            </p>
            <p className="speed-hint">
              To set a limit, turn off Maximum speed in Settings → Limits.
            </p>
          </div>
        )}
        {tab === 2 && (
          <div className="completion">
            <h3>
              <CheckCircle2 />
              On completion
            </h3>
            {!ended && (
              <>
                <label className="choice">
                  <input
                    type="checkbox"
                    checked={reveal}
                    onChange={(e) => autoReveal(e.target.checked)}
                  />
                  Show the file in its folder
                </label>
                <p>
                  These choices apply while this window is open. RangeDesk never
                  runs downloaded files.
                </p>
              </>
            )}
            <h4>Destination</h4>
            <p className="path">
              {job.folder.replace(/^\\\\\?\\/, "")}
              {job.folder.includes("\\") ? "\\" : "/"}
              {job.name}
            </p>
            {job.hash && (
              <>
                <h4>SHA-256</h4>
                <p className="hash">{job.hash}</p>
              </>
            )}
          </div>
        )}
        {error && (
          <div role="alert" className="error">
            {error}
          </div>
        )}
      </div>
      <div className="transfer-actions">
        {!ended && closeChoice}
        <span className="spacer" />
        {paused && (
          <button
            className="primary"
            disabled={busy}
            onClick={() =>
              perform(async () => {
                const replacement = link.trim();
                await api.resume(
                  id,
                  replacement || null,
                  job.stale && !replacement,
                );
                refresh("");
              })
            }
          >
            <Play />
            {link.trim()
              ? "Resume"
              : job.stale
                ? "Restart"
                : job.state === "failed"
                  ? "Retry"
                  : "Resume"}
          </button>
        )}
        {canPause && (
          <button
            className="primary"
            disabled={busy}
            onClick={() => perform(() => api.pause(id))}
          >
            <Pause />
            Pause
          </button>
        )}
        {(canPause || paused) && (
          <button
            className="outline"
            disabled={busy}
            onClick={() => perform(() => api.cancel(id))}
          >
            Cancel
          </button>
        )}
        {finished && (
          <button
            className="primary"
            disabled={busy}
            onClick={() => perform(() => api.reveal(id))}
          >
            <FolderOpen />
            Reveal
          </button>
        )}
        <button className="outline" onClick={() => void hide()}>
          {ended ? "Close" : "Hide"}
        </button>
      </div>
    </div>
  );
}
