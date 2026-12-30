import { Segments } from "./Segments";
import { Settings } from "./Settings";
import { Add } from "./Add";
import { Dialog } from "./Dialog";
import { type Prefs, types, linkLines } from "./api";
import {
  Settings as Gear,
  Gauge,
  Puzzle,
  Trash2,
  CalendarClock,
  Layers,
  Music,
  Package,
  File,
  Clock,
  Plus as AddIcon,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import {
  Pause,
  Plus,
  ArrowDownToLine,
  Play,
  CircleCheck,
  CircleX,
  X,
  FolderOpen,
  FileText,
  FileArchive,
  FileImage,
  FileVideo,
  MonitorCog,
  Search,
  Download,
  Link2,
  Folder,
  Info,
} from "lucide-react";
import { api, merge, size, type Job } from "./api";
const active = (j: Job) =>
  [
    "downloading",
    "probing",
    "verifying",
    "finalizing",
    "canceling",
    "pausing",
    "retry_wait",
  ].includes(j.state);
const sections = [
  ["All downloads", ArrowDownToLine],
  ["Active", Play],
  ["Queued", Layers],
  ["Paused", Pause],
  ["Completed", CircleCheck],
  ["Canceled", X],
  ["Failed", CircleX],
] as const;
function matches(j: Job, k: string) {
  return (
    (k === "Failed" && j.state === "needs_action") ||
    k === "All downloads" ||
    (k === "Active" ? active(j) : j.state === k.toLowerCase())
  );
}
function FileIcon({ name }: { name: string }) {
  const [Icon, color] = /\.(zip|rar|7z|tar|gz)$/i.test(name)
    ? [FileArchive, "#c38215"]
    : /\.(png|jpg|gif|webp)$/i.test(name)
      ? [FileImage, "#088763"]
      : /\.(mkv|mp4|webm)$/i.test(name)
        ? [FileVideo, "#824fe3"]
        : /\.(exe|apk|msix?|appx|msixbundle|dmg|appimage|deb|rpm)$/i.test(name)
          ? [MonitorCog, "var(--blue)"]
          : /\.(mp3|m4a|wav|ogg|flac|opus|aac)$/i.test(name)
            ? [Music, "#8341cc"]
            : [FileText, /\.pdf$/i.test(name) ? "#cf2536" : "var(--blue)"];
  return <Icon color={color} />;
}
export function Progress({ j }: { j: Job }) {
  const percent =
    j.state === "completed"
      ? 100
      : j.stream_total
        ? Math.floor((100 * (j.stream_done || 0)) / j.stream_total)
        : j.size && j.size !== "0"
          ? Number((BigInt(j.bytes) * 100n) / BigInt(j.size))
          : null;
  return (
    <div className="progress">
      <progress
        max={100}
        value={percent ?? (active(j) ? undefined : 0)}
        aria-label={j.name}
      />
      {percent === null ? "—" : percent + "%"}
    </div>
  );
}
const icons = [
  FileVideo,
  FileImage,
  Music,
  FileText,
  FileArchive,
  Package,
  File,
];
const colors = [
  "#8756e4",
  "#169773",
  "#dc428b",
  "#416bde",
  "#c58512",
  "#248dc3",
  "#718196",
];
const columns = [
  "#",
  "File name",
  "Size",
  "Progress",
  "Status",
  "Speed",
  "ETA",
  "Queue",
  "Date added",
];
const pauseable = (j: Job) =>
  ["queued", "probing", "verifying", "retry_wait", "downloading"].includes(
    j.state,
  );
const resumable = (j: Job) =>
  ["paused", "needs_action", "failed"].includes(j.state) ||
  (j.held && j.state === "queued");
function eta(j: Job) {
  if (!j.speed || !j.size) return "—";
  const t = Number((BigInt(j.size) - BigInt(j.bytes)) / BigInt(j.speed));
  return (t > 60 ? Math.floor(t / 60) + "m " : "") + (t % 60) + "s";
}
function Chart({ j }: { j: Job }) {
  const [samples, set] = useState<number[]>([]);
  useEffect(() => set((s) => [...s.slice(-49), j.speed]), [j.seq]);
  const peak = Math.max(1, ...samples);
  return (
    <svg
      className="chart"
      viewBox="0 0 400 60"
      aria-label="Recent transfer speed"
    >
      <polyline
        points={samples
          .map((n, i) => [i * 8, 56 - (n / peak) * 52].join(","))
          .join(" ")}
        fill="none"
        stroke="currentColor"
      />
    </svg>
  );
}
export default function App() {
  const [rows, setRows] = useState<Job[]>([]),
    [ids, select] = useState<string[]>([]),
    [filter, filterBy] = useState("All downloads");
  const [query, search] = useState(""),
    [error, warn] = useState(""),
    [prefs, save] = useState<Prefs>(),
    [modal, open] = useState("");
  const [replacement, setReplacement] = useState("");
  const [menu, show] = useState<number[]>(),
    [sort, order] = useState(0),
    [initial, seed] = useState(""),
    [clock, tick] = useState(Date.now());
  const find = useRef<HTMLInputElement>(null),
    drag = useRef(""),
    anchor = useRef(""),
    removed = useRef(new Set<string>());
  const selected = rows.filter((j) => ids.includes(j.id)),
    j = selected[0];
  const [repairing, setRepairing] = useState(false);
  const [converted, showCopy] = useState("");
  const report = (e: unknown) => warn(String(e));
  async function repairVideo() {
    setRepairing(true);
    showCopy("");
    warn("");
    try {
      const copy = await api.repairVideo();
      if (copy) showCopy(copy);
    } catch (e) {
      report(e);
    } finally {
      setRepairing(false);
    }
  }
  const pendingAdd = useRef(0);
  async function add(batch = false) {
    const key = ++pendingAdd.current;
    warn("");
    const urls = batch ? [] : await api.copiedLinks().catch(() => []);
    if (key !== pendingAdd.current || document.querySelector("dialog")) return;
    seed(urls.join("\n"));
    open(batch || urls.length > 1 ? "batch" : "add");
  }
  function close() {
    setReplacement("");
    open("");
  }
  function reset() {
    filterBy("All downloads");
    search("");
  }
  const added = (job: Job) => {
    select([job.id]);
    setRows((old) => merge(old, job));
    reset();
  };
  useEffect(() => {
    const stop = listen<Job>("job", ({ payload }) => {
      if (!removed.current.has(payload.id))
        setRows((old) => merge(old, payload));
    });
    stop
      .then(() => api.list())
      .then((initial) => setRows((old) => old.reduce(merge, initial)))
      .catch(report);
    Promise.all([api.prefs(), api.folder()])
      .then(([p, folder]) => save({ ...p, folder: p.folder || folder }))
      .catch(report);
    const keys = (e: KeyboardEvent) => {
      if (document.querySelector("dialog")) return;
      if (e.ctrlKey && e.key === "n") {
        e.preventDefault();
        add();
      }
      if (e.ctrlKey && e.key === "f") {
        e.preventDefault();
        find.current?.focus();
      }
      if (e.key === "Escape") show(undefined);
    };
    window.addEventListener("keydown", keys);
    const paste = (e: ClipboardEvent) => {
      if (
        document.querySelector("dialog") ||
        (e.target instanceof Element &&
          e.target.closest("input,textarea,[contenteditable=true]"))
      )
        return;
      const urls = linkLines(e.clipboardData?.getData("text/plain") || "");
      if (!urls.some((s) => /^https?:\/\//i.test(s))) return;
      e.preventDefault();
      warn("");
      seed(urls.join("\n"));
      open(urls.length > 1 ? "batch" : "add");
    };
    window.addEventListener("paste", paste);
    const timer = setInterval(() => tick(Date.now()), 1000);
    return () => {
      void stop.then((fn) => fn());
      clearInterval(timer);
      window.removeEventListener("keydown", keys);
      window.removeEventListener("paste", paste);
    };
  }, []);
  useEffect(() => {
    document.documentElement.dataset.theme = prefs?.theme;
  }, [prefs]);
  const match = (r: Job, k: string) =>
    k.startsWith("queue:")
      ? r.queue === k.slice(6)
      : k.startsWith("type:")
        ? r.category === k.slice(5)
        : matches(r, k);
  const key = (r: Job) =>
    [
      r.position,
      r.name.toLowerCase(),
      BigInt(r.size || 0),
      r.size && r.size !== "0"
        ? Number((BigInt(r.bytes) * 10000n) / BigInt(r.size || 1))
        : 0,
      r.state,
      r.speed,
      eta(r),
      r.queue,
      r.created,
    ][Math.abs(sort) - 1];
  const visible = rows.filter(
    (r) =>
      match(r, filter) &&
      (r.name + " " + r.host).toLowerCase().includes(query.toLowerCase()),
  );
  if (sort)
    visible.sort(
      (a, b) =>
        Math.sign(sort) * (key(a) > key(b) ? 1 : key(a) < key(b) ? -1 : 0),
    );
  const running = rows.filter(active);
  function sidebar(
    k: string,
    title: string,
    Icon: typeof Play,
    color?: string,
  ) {
    return (
      <button
        key={k}
        className={filter === k ? "chosen" : ""}
        onClick={() => {
          filterBy(k);
          select([]);
        }}
      >
        <Icon color={color} />
        {title}
        <small>{rows.filter((r) => match(r, k)).length}</small>
      </button>
    );
  }
  function action(list: Job[], fn: (id: string) => Promise<unknown>) {
    warn("");
    for (const r of list) void fn(r.id).catch(report);
  }
  const pause = selected.filter(pauseable),
    resume = selected.filter(resumable),
    cancel = selected.filter((r) => pauseable(r) || resumable(r));
  const tools = (
    <>
      <button
        disabled={!resume.length}
        onClick={() =>
          j?.stale ? open("details") : action(resume, (id) => api.resume(id))
        }
      >
        <Play />
        Resume
      </button>
      <button disabled={!pause.length} onClick={() => action(pause, api.pause)}>
        <Pause />
        Pause
      </button>
      <button
        disabled={!cancel.length}
        onClick={() => action(cancel, api.cancel)}
      >
        <X />
        Cancel
      </button>
      <button
        disabled={!j || selected.some(active)}
        onClick={() => open("remove")}
      >
        <Trash2 />
        Remove
      </button>
    </>
  );
  const more = (
    <>
      <button disabled={!j} onClick={() => open("details")}>
        <Info />
        Details
      </button>
      <button
        disabled={j?.state !== "completed"}
        onClick={() => api.reveal(j.id).catch(report)}
      >
        <FolderOpen />
        Reveal
      </button>
    </>
  );
  return (
    <main onClick={() => show(undefined)}>
      <header>
        <button className="primary" onClick={() => add()}>
          <Plus />
          Add URL
        </button>
        <button onClick={() => add(true)}>
          <Layers />
          Batch Add
        </button>
        <i />
        {tools}
        <span className="spacer" />
        <label className="search">
          <Search />
          <input
            ref={find}
            placeholder="Search downloads…"
            aria-label="Search downloads"
            value={query}
            onChange={(e) => {
              search(e.target.value);
              select([]);
            }}
          />
        </label>
        <button
          title="Make an H.264 and AAC MP4 copy of an existing video. Keeps the original."
          aria-label="Repair video"
          className="repair-entry"
          disabled={repairing}
          onClick={repairVideo}
        >
          <FileVideo />
          <span>{repairing ? "Converting…" : "Repair video"}</span>
        </button>
        <button
          title="Scheduler"
          aria-label="Scheduler"
          onClick={() => open("Scheduler")}
        >
          <CalendarClock />
        </button>
        <button
          title="Add to Chrome"
          aria-label="Add to Chrome"
          className="chrome-entry"
          onClick={() => open("Chrome")}
        >
          <Puzzle />
          <span>Add to Chrome</span>
        </button>
        <button
          title="Settings"
          aria-label="Settings"
          onClick={() => open("General")}
        >
          <Gear />
        </button>
      </header>
      <aside>
        {sections.map(([k, Icon]) => sidebar(k, k, Icon))}
        <h3>
          Queues
          <button aria-label="Manage queues" onClick={() => open("Scheduler")}>
            <AddIcon />
          </button>
        </h3>
        {prefs?.queues.map((q) =>
          sidebar(
            "queue:" + q.name,
            q.name,
            q.enabled ? Layers : Clock,
            "var(--blue)",
          ),
        )}
        <h3>
          Categories
          <button
            aria-label="Set category folders"
            onClick={() => open("Folders")}
          >
            <Folder />
          </button>
        </h3>
        {Object.keys(types).map((k, i) =>
          sidebar("type:" + k, k, icons[i], colors[i]),
        )}
      </aside>
      <section>
        {(repairing || converted) && (
          <div className="conversion" role="status">
            {repairing
              ? "Creating a compatible MP4 copy. Keep RangeDesk open."
              : "Saved next to the original · " + converted}
            {converted && (
              <button aria-label="Dismiss" onClick={() => showCopy("")}>
                <X />
              </button>
            )}
          </div>
        )}
        {error && (
          <div className="error" role="alert" onClick={() => warn("")}>
            {error}
          </div>
        )}
        <table>
          <thead>
            <tr>
              {columns.map((k, i) => (
                <th key={k}>
                  <button onClick={() => order(sort === i + 1 ? -sort : i + 1)}>
                    {k}
                    {Math.abs(sort) === i + 1 ? (sort > 0 ? " ↑" : " ↓") : ""}
                  </button>
                  <div
                    className="grip"
                    onPointerDown={(e) => {
                      const h = e.currentTarget.parentElement!,
                        x = e.clientX,
                        w = h.clientWidth;
                      document.onpointermove = (p) => {
                        h.style.minWidth =
                          Math.max(60, w + p.clientX - x) + "px";
                      };
                      document.onpointerup = () => {
                        document.onpointermove = null;
                        document.onpointerup = null;
                      };
                    }}
                  />
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {visible.map((r, i) => (
              <tr
                key={r.id}
                aria-selected={ids.includes(r.id)}
                tabIndex={0}
                draggable
                onDragStart={() => (drag.current = r.id)}
                onDragOver={(e) => e.preventDefault()}
                onDrop={() => {
                  const list = visible
                    .map((r) => r.id)
                    .filter((id) => id !== drag.current);
                  list.splice(i, 0, drag.current);
                  api
                    .reorder([
                      ...list,
                      ...rows
                        .filter((r) => !list.includes(r.id))
                        .map((r) => r.id),
                    ])
                    .then(() => order(1))
                    .catch(report);
                }}
                onContextMenu={(e) => {
                  e.preventDefault();
                  if (!ids.includes(r.id)) select([r.id]);
                  show([
                    Math.min(e.clientX, innerWidth - 200),
                    Math.min(e.clientY, innerHeight - 330),
                  ]);
                }}
                onClick={(e) => {
                  const a = visible.findIndex((v) => v.id === anchor.current);
                  if (e.shiftKey && a >= 0)
                    select(
                      visible
                        .slice(Math.min(a, i), Math.max(a, i) + 1)
                        .map((v) => v.id),
                    );
                  else {
                    anchor.current = r.id;
                    select(
                      e.ctrlKey
                        ? ids.includes(r.id)
                          ? ids.filter((id) => id !== r.id)
                          : [...ids, r.id]
                        : [r.id],
                    );
                  }
                }}
                onDoubleClick={() => api.progress(r.id).catch(report)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    select([r.id]);
                    open("details");
                  }
                  if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                    e.preventDefault();
                    const next =
                      e.key === "ArrowUp"
                        ? e.currentTarget.previousElementSibling
                        : e.currentTarget.nextElementSibling;
                    if (next instanceof HTMLElement) {
                      next.focus();
                      next.click();
                    }
                  }
                  if (e.ctrlKey && e.key === "a") {
                    e.preventDefault();
                    select(visible.map((v) => v.id));
                  }
                }}
              >
                <td>{i + 1}</td>
                <td>
                  <div className="file">
                    <FileIcon name={r.name} />
                    <span title={r.name}>{r.name}</span>
                  </div>
                </td>
                <td>{size(r.size)}</td>
                <td>
                  <Progress j={r} />
                </td>
                <td title={r.error} className={r.error ? "bad" : "status"}>
                  {r.retry_at
                    ? "Retry in " +
                      Math.max(0, Math.ceil((r.retry_at - clock) / 1000)) +
                      "s"
                    : r.state === "retry_wait"
                      ? "Refreshing link"
                      : r.held && r.state === "queued"
                        ? "Queued · Later"
                        : r.state === "verifying" && r.paired
                          ? "Preparing MP4"
                          : r.state.replace("_", " ")}
                </td>
                <td>{r.speed ? size(String(r.speed)) + "/s" : "—"}</td>
                <td>{eta(r)}</td>
                <td>{r.queue}</td>
                <td>{new Date(r.created).toLocaleDateString()}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {!visible.length && (
          <div className="empty">
            <div>
              <ArrowDownToLine />
            </div>
            <h2>
              {rows.length
                ? "No matching downloads"
                : "Your downloads will appear here"}
            </h2>
            {!rows.length && (
              <>
                <p>Paste a link and choose where to save the file.</p>
                <button className="primary" onClick={() => add()}>
                  <Link2 />
                  Add URL<kbd>Ctrl N</kbd>
                </button>
              </>
            )}
          </div>
        )}
      </section>
      <footer>
        {rows.length} downloads · {running.length} active
        <span className="spacer" />
        {j && more}
        <button
          disabled={!rows.some(pauseable)}
          onClick={() => action(rows.filter(pauseable), api.pause)}
        >
          Pause all
        </button>
        <button
          disabled={!rows.some((v) => v.state === "paused")}
          onClick={() =>
            action(
              rows.filter((v) => v.state === "paused"),
              (id) => api.resume(id),
            )
          }
        >
          Resume all
        </button>
        <i />
        {prefs && (
          <button
            className="speed-mode"
            title="Download speed settings"
            aria-label="Download speed settings"
            onClick={() => open("Limits")}
          >
            <Gauge />
            <span>
              {prefs.limits.maximum_speed ? "Maximum speed" : "Custom limits"}
            </span>
          </button>
        )}
        <Download />
        Total {size(String(running.reduce((n, r) => n + r.speed, 0)))}/s
      </footer>
      {menu && (
        <div role="menu" style={{ left: menu[0], top: menu[1] }}>
          {more}
          {tools}
          <button
            disabled={!j || selected.some(active)}
            onClick={() => open("delete")}
          >
            Delete file…
          </button>
        </div>
      )}
      {prefs && ["add", "batch"].includes(modal) && (
        <Add
          batch={modal === "batch"}
          initial={initial}
          rows={rows}
          prefs={prefs}
          added={added}
          close={close}
        />
      )}
      {prefs &&
        ["General", "Limits", "Scheduler", "Folders", "Chrome"].includes(
          modal,
        ) && (
          <Settings initial={modal} prefs={prefs} saved={save} close={close} />
        )}
      {["remove", "delete"].includes(modal) && (
        <Dialog
          title={
            modal === "delete"
              ? "Permanently delete files?"
              : "Remove from history?"
          }
          close={close}
        >
          <p>
            {modal === "delete"
              ? "This deletes the selected local files or partials and removes their history."
              : "All local files and partials will stay on disk."}
          </p>
          <p>{selected.map((j) => j.name).join(", ")}</p>
          <div className="actions">
            <button onClick={close}>Cancel</button>
            <button
              className="outline"
              onClick={async () => {
                try {
                  for (const r of selected) {
                    await api.remove(r.id, modal === "delete");
                    removed.current.add(r.id);
                    setRows((old) => old.filter((v) => v.id !== r.id));
                  }
                  select([]);
                } catch (e) {
                  report(e);
                }
                close();
              }}
            >
              {modal === "delete" ? "Delete permanently" : "Remove history"}
            </button>
          </div>
        </Dialog>
      )}
      {modal === "details" && j && (
        <Dialog title={j.name} close={close}>
          <p>
            {j.host} · {j.queue}
          </p>
          <p>
            {j.folder} / {j.name}
          </p>
          <Progress j={j} />
          <p>
            {size(j.bytes)} · {j.state} ·{" "}
            {j.speed ? size(String(j.speed)) + "/s" : "—"}
          </p>
          {active(j) && <Chart j={j} />}
          <p>{j.hash}</p>
          <Segments job={j} />
          <p>
            {j.paired
              ? "RangeDesk checks both tracks before resuming from saved ranges."
              : j.etag
                ? "Strong validator · resumable"
                : "Resuming requires a fresh stream without a strong validator."}
          </p>
          <p className="bad">{j.error}</p>
          {resumable(j) && (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                try {
                  await api.resume(
                    j.id,
                    replacement.trim() || null,
                    j.stale && !replacement.trim(),
                  );
                  close();
                } catch (e) {
                  report(e);
                  close();
                }
              }}
            >
              {!j.paired && (
                <label>
                  Refresh URL
                  <input
                    type="url"
                    name="link"
                    autoComplete="off"
                    spellCheck={false}
                    value={replacement}
                    onChange={(e) => setReplacement(e.target.value)}
                    placeholder="Optional replacement link"
                  />
                </label>
              )}
              <button className="primary">
                {replacement.trim()
                  ? "Check link and resume"
                  : j.stale
                    ? "Restart with a new partial file"
                    : j.state === "paused"
                      ? "Resume"
                      : "Retry"}
              </button>
            </form>
          )}
          <div className="actions">
            {j.state === "completed" && (
              <button onClick={() => api.reveal(j.id).catch(report)}>
                <FolderOpen />
                Reveal
              </button>
            )}
            {j.state === "canceled" && (
              <button onClick={() => open("delete")}>Discard partial…</button>
            )}
            <button className="outline" onClick={close}>
              Close
            </button>
          </div>
        </Dialog>
      )}
    </main>
  );
}
