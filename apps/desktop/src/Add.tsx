import { useState, useRef, useEffect } from "react";
import {
  FileSummary,
  OutputChoice,
  fileName as fromUrl,
  mp3Name,
  useFileInfo,
} from "./FileSummary";
import { discoverAll, fileLabel } from "./batch";
import {
  api,
  linkLines,
  size,
  type DownloadChoice,
  category,
  types,
  preview,
  type Prefs,
  type Job,
} from "./api";
import { Destination, Dialog } from "./Dialog";
function publicVideo(raw: string) {
  try {
    const u = new URL(raw);
    const host = u.hostname.replace(/^(www|m|mobile)\./, "");
    if (host === "youtu.be") return true;
    if (host === "youtube.com")
      return /^\/(watch|shorts|embed)(\/|$)/.test(u.pathname);
    if (host === "facebook.com")
      return /\/(watch|reel|videos)(\/|$)/.test(u.pathname);
    return host === "instagram.com" && /\/(reel|p)\//.test(u.pathname);
  } catch {
    return false;
  }
}
export function Add({
  requestId,
  suggestedName,
  audioUrl,
  batch: initialBatch,
  initial,
  prefs,
  rows,
  close,
  added,
}: {
  requestId?: string;
  suggestedName?: string;
  audioUrl?: string;
  batch: boolean;
  initial: string;
  prefs: Prefs;
  rows: Job[];
  close: () => void;
  added: (j: Job) => void;
}) {
  const [batch, asBatch] = useState(initialBatch),
    [text, change] = useState(initial),
    [confirmed, confirmUrl] = useState(initial),
    [scan, setScan] = useState(true),
    [choices, showFiles] = useState<DownloadChoice[] | null>(null),
    [omitted, omit] = useState<Set<string>>(new Set()),
    [notes, notify] = useState<string[]>([]),
    [progress, status] = useState(""),
    [name, rename] = useState(
      audioUrl
        ? suggestedName?.replace(/\.webm$/i, ".mp4") || ""
        : suggestedName || "",
    ),
    [folder, pick] = useState<string | null>(null),
    [type, choose] = useState(""),
    [revealUrl, reveal] = useState(false),
    [busy, set] = useState(false),
    [error, warn] = useState("");
  const stopped = useRef(false);
  function edit(next: string) {
    change(next);
    showFiles(null);
    omit(new Set());
    warn("");
    notify([]);
    status("");
  }
  const [sound, selectAudio] = useState(false);
  const [details, showDetails] = useState<{
    url: string;
    file?: DownloadChoice;
  }>();
  const postLookup = useRef<
    | { url: string; request: ReturnType<typeof api.discover>; time: number }
    | undefined
  >(undefined);
  const lookup = (url: string) => {
    const saved = postLookup.current;
    if (saved?.url === url && Date.now() - saved.time < 60000)
      return saved.request;
    const request = api.discover(url);
    const item = { url, request, time: Date.now() };
    postLookup.current = item;
    void request.then(
      (r) => {
        if (!r.files.length && postLookup.current === item)
          postLookup.current = undefined;
      },
      () => {
        if (postLookup.current === item) postLookup.current = undefined;
      },
    );
    return request;
  };
  const links = preview(text),
    valid = links.filter((v) => v.status === "Ready"),
    post =
      !batch && !audioUrl && valid.length === 1 && publicVideo(valid[0].url),
    url = !batch && valid.length === 1 ? valid[0].url : "",
    inspectable = text === confirmed && !!url;
  const info = useFileInfo(inspectable && !post ? url : "");
  const media = !!(post || audioUrl || category(info.name || url) === "Videos"),
    audioOnly = media && sound,
    cat = audioOnly
      ? "Audio"
      : type || (post ? "Videos" : category(name || info.name || text));
  useEffect(() => {
    if (!inspectable || !post) return;
    let alive = true;
    const timer = setTimeout(
      () =>
        void lookup(url).then(
          (r) => {
            if (alive)
              showDetails({ url, file: r.files.find((f) => f.post && f.name) });
          },
          () => {
            if (alive) showDetails({ url });
          },
        ),
      480,
    );
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [post, url, inspectable]);
  const found = details?.url === url ? details.file : undefined;
  const proposed = post
    ? found?.name?.replace(/\.webm$/i, ".mp4") || "Public video.mp4"
    : info.name || fromUrl(url);
  const displayName = audioOnly ? mp3Name(name || proposed) : name || proposed;
  const audioInfo = useFileInfo((audioOnly && found?.audioUrl) || "");
  const bytes = !inspectable
    ? null
    : post
      ? audioOnly && found?.audioUrl
        ? audioInfo.bytes
        : found?.bytes
          ? String(found.bytes)
          : details?.url === url
            ? null
            : undefined
      : info.bytes;
  const destination =
    folder ?? ((!batch && prefs.folders[cat]) || prefs.folder);
  const duplicate = rows.some(
    (j) =>
      j.name === (name || text.split("?")[0].split("/").pop()) &&
      j.host === links[0]?.host,
  );
  const selected = choices?.filter((f) => !omitted.has(f.url));
  const ready = selected?.length ?? valid.length;
  const scanning = batch && scan && !choices;
  return (
    <Dialog
      title={batch ? "Batch add" : "Add download"}
      close={() => {
        if (!busy) close();
      }}
    >
      <form
        onKeyDown={(e) => {
          if (
            !batch &&
            e.key === "Enter" &&
            !e.nativeEvent.isComposing &&
            e.target instanceof HTMLInputElement
          ) {
            e.preventDefault();
            if (!busy && ready)
              e.currentTarget
                .querySelector<HTMLButtonElement>('button[value="start"]')
                ?.click();
          }
        }}
        onSubmit={async (e) => {
          e.preventDefault();
          const form = new FormData(e.currentTarget);
          if (busy || !ready) return;
          const action = (e.nativeEvent as SubmitEvent).submitter?.getAttribute(
            "value",
          );
          const later = action === "later";
          stopped.current = false;
          warn("");
          set(true);
          try {
            let pending: DownloadChoice[] = selected ?? valid;
            let issues = notes;
            if (post) {
              status("Finding the highest available video quality…");
              const result = await lookup(valid[0].url);
              const match = result.files.find((f) => f.post && f.name);
              if (!match)
                throw Error(
                  result.error ||
                    "No playable public video found. Open the individual video in Chrome.",
                );
              pending = [match];
            }
            if (scanning) {
              status("Checking 0 of " + valid.length + " links…");
              const result = await discoverAll(
                valid,
                (n) =>
                  status("Checked " + n + " of " + valid.length + " links"),
                () => stopped.current,
              );
              if (stopped.current) return;
              pending = result.files;
              issues = result.messages;
              notify(issues);
              if (!pending.length) {
                warn(
                  "No files found. Check the links or use direct links only.",
                );
                return;
              }
              showFiles(pending);
              if (action === "review") return;
            }
            let n = 0;
            const retry: DownloadChoice[] = [];
            for (const entry of pending) {
              if (stopped.current) {
                retry.push(entry);
                continue;
              }
              const audio = batch || post ? entry.audioUrl : audioUrl;
              const sourceName = batch || post ? entry.name : suggestedName;
              let fileName = batch
                ? entry.name || ""
                : name || (post ? entry.name || "" : info.name || "");
              if (!audioOnly && (audio || post)) {
                const ext =
                  audio && sourceName?.endsWith(".webm") ? ".webm" : ".mp4";
                fileName = fileName.replace(/\.(webm|mp4)$/i, "") + ext;
              }
              if (audioOnly) fileName = mp3Name(fileName || proposed);
              const categoryName = audioOnly
                ? "Audio"
                : type ||
                  category(
                    fileName ||
                      entry.label ||
                      (!batch && info.name) ||
                      entry.url,
                  );
              try {
                const j = await api.add({
                  request_id: requestId || "",
                  youtube_id: entry.post?.match(
                    /^https:\/\/www\.youtube\.com\/watch\?v=([\w-]{11})$/,
                  )?.[1],
                  ...(audioOnly
                    ? { audio_only: true }
                    : audio
                      ? { audio_url: audio }
                      : {}),
                  name: fileName,
                  url: audioOnly && audio ? audio : entry.url,
                  folder:
                    folder ?? (prefs.folders[categoryName] || prefs.folder),
                  category: categoryName,
                  queue: String(form.get("queue")),
                  expected:
                    batch || post || audio || audioOnly
                      ? ""
                      : String(form.get("expected") || ""),
                  priority: Number(form.get("priority")),
                  kib: prefs.limits.maximum_speed ? 0 : Number(form.get("kib")),
                  later,
                });
                added(j);
                n++;
                if (batch) status("Added " + n + " of " + pending.length);
              } catch (err) {
                if (!batch) throw err;
                retry.push(entry);
                issues = [...issues, fileLabel(entry) + " — " + String(err)];
              }
            }
            if (batch && (retry.length || issues.length)) {
              showFiles(retry);
              omit(new Set());
              notify(issues);
              warn(n + " added. " + retry.length + " remaining.");
            } else close();
          } catch (err) {
            warn(String(err));
          } finally {
            set(false);
            status("");
          }
        }}
      >
        {batch ? (
          <section className="batch-input">
            {!choices ? (
              <>
                <label>
                  Paste file links or web pages
                  <textarea
                    required
                    autoFocus
                    rows={4}
                    spellCheck={false}
                    value={text}
                    disabled={busy}
                    placeholder="One or more links, separated by spaces or new lines"
                    onChange={(e) => edit(e.target.value)}
                  />
                </label>
                <div className="line batch-options">
                  <label className="check">
                    <input
                      type="checkbox"
                      checked={scan}
                      disabled={busy}
                      onChange={(e) => {
                        setScan(e.target.checked);
                        edit(text);
                      }}
                    />{" "}
                    Find files on pages
                  </label>
                  <span className="spacer" />
                  <label className="import-text">
                    Import .txt
                    <input
                      aria-label="Import UTF-8 text file"
                      type="file"
                      disabled={busy}
                      accept=".txt,text/plain"
                      onChange={async (e) => {
                        const file = e.target.files?.[0];
                        if (file) edit(await file.text());
                      }}
                    />
                  </label>
                </div>
                <p className="speed-hint">
                  {scan
                    ? "Checks public pages for file links. Supported video posts use the highest available quality. Review files first if you’re unsure what a page offers."
                    : "Direct links only. Each URL goes straight to the download queue."}
                </p>
                <div className="preview">
                  {links.map((v, i) => (
                    <div className="line" key={i}>
                      {i + 1}. {v.host}
                      <span className="spacer" />
                      {v.status}
                    </div>
                  ))}
                </div>
                <p className="batch-count">
                  {valid.length} ready · {links.length - valid.length} skipped
                </p>
              </>
            ) : (
              <>
                <div className="line batch-options">
                  <strong>
                    {ready} of {choices.length} files selected
                  </strong>
                  <span className="spacer" />
                  {!!choices.length && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        omit(
                          ready
                            ? new Set(choices.map((f) => f.url))
                            : new Set(),
                        )
                      }
                    >
                      {ready ? "Clear all" : "Select all"}
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => edit(text)}
                  >
                    Edit links
                  </button>
                </div>
                {choices.length > 0 && (
                  <div className="choice-list">
                    {choices.map((f) => (
                      <label key={f.url} className="choice">
                        <input
                          type="checkbox"
                          checked={!omitted.has(f.url)}
                          disabled={busy}
                          onChange={(e) => {
                            const next = new Set(omitted);
                            if (e.target.checked) next.delete(f.url);
                            else next.add(f.url);
                            omit(next);
                          }}
                        />
                        <span>
                          {f.audioUrl
                            ? fileLabel(f).replace(/\.webm$/i, ".mp4")
                            : fileLabel(f)}
                          <small>{new URL(f.url).hostname}</small>
                        </span>
                        <small>{f.bytes ? size(String(f.bytes)) : ""}</small>
                      </label>
                    ))}
                  </div>
                )}
              </>
            )}
            {notes.length > 0 && (
              <div className="preview batch-notes">
                {notes.map((line, i) => (
                  <div key={i}>{line}</div>
                ))}
              </div>
            )}
          </section>
        ) : (
          <>
            <label>
              URL
              <input
                type={text.includes("?") && !revealUrl ? "password" : "url"}
                autoComplete="off"
                spellCheck={false}
                required
                autoFocus
                data-initial-focus={!initial || !ready ? true : undefined}
                placeholder="https://"
                readOnly={!!audioUrl}
                onPaste={(e) => {
                  if (requestId || busy) return;
                  const words = linkLines(
                    e.clipboardData.getData("text/plain"),
                  );
                  if (words.length > 1) {
                    e.preventDefault();
                    rename("");
                    asBatch(true);
                    edit(words.join("\n"));
                  }
                }}
                value={text}
                onBlur={(e) => confirmUrl(e.currentTarget.value)}
                onChange={(e) => {
                  if (
                    (e.nativeEvent as InputEvent).inputType ===
                    "insertFromPaste"
                  )
                    confirmUrl(e.target.value);
                  change(e.target.value);
                  selectAudio(false);
                }}
              />
            </label>
            {url && (
              <FileSummary
                name={displayName}
                host={valid[0].host}
                bytes={bytes}
                source={post || audioOnly}
                video={media && !audioOnly}
              />
            )}
            {media && <OutputChoice audio={audioOnly} change={selectAudio} />}
            {post && !audioOnly && (
              <p>Highest available resolution · MP4 with audio</p>
            )}
            {audioUrl && (
              <p>
                Video and audio will be saved as a compatible MP4. Pause keeps
                the saved parts of both tracks.
              </p>
            )}
            {text.includes("?") && (
              <div className="line">
                <span>{links[0]?.host} · URL contains private parameters</span>
                <button type="button" onClick={() => reveal(!revealUrl)}>
                  {revealUrl ? "Hide URL" : "Show URL"}
                </button>
              </div>
            )}
            <label>
              File name
              <input
                placeholder={
                  (audioOnly
                    ? mp3Name(proposed)
                    : post && !found
                      ? "Use the video title"
                      : proposed) || "Use the suggested file name"
                }
                value={name}
                onChange={(e) => rename(e.target.value)}
              />
            </label>
            {duplicate && (
              <p role="alert">
                A similar download exists. A unique file name will be used.
              </p>
            )}
            {text && !valid.length && (
              <p className="bad">Use HTTP or HTTPS without credentials.</p>
            )}
          </>
        )}
        <Destination
          label={
            batch ? "Save to · category folders apply by default" : "Save to"
          }
          value={destination}
          change={pick}
        />
        <div className="grid">
          <label>
            Category
            <select
              value={audioOnly ? "Audio" : type}
              disabled={audioOnly}
              onChange={(e) => choose(e.target.value)}
            >
              <option value="">Auto{batch ? "" : " · " + cat}</option>
              {Object.keys(types).map((k) => (
                <option key={k}>{k}</option>
              ))}
            </select>
          </label>
          <label>
            Queue
            <select name="queue">
              {prefs.queues.map((q) => (
                <option key={q.name}>{q.name}</option>
              ))}
            </select>
          </label>
        </div>
        <details>
          <summary>
            {batch || post || audioUrl || audioOnly
              ? "Priority and speed"
              : "Verify SHA-256, priority and speed"}
          </summary>
          {!batch && !post && !audioUrl && !audioOnly && (
            <input
              name="expected"
              aria-label="Expected SHA-256"
              placeholder="Expected SHA-256 (optional)"
              pattern="[a-fA-F0-9]{64}"
            />
          )}
          <div className="grid">
            <label>
              Priority
              <select name="priority" defaultValue={1}>
                <option value={0}>Low</option>
                <option value={1}>Normal</option>
                <option value={2}>High</option>
              </select>
            </label>
            {prefs.limits.maximum_speed ? (
              <p className="speed-hint">
                Maximum speed is on. Change it in Settings → Limits.
              </p>
            ) : (
              <label>
                KiB/s (0 for unlimited)
                <input
                  type="number"
                  name="kib"
                  defaultValue={0}
                  min={0}
                  max={4294967295}
                />
              </label>
            )}
          </div>
        </details>
        {busy && post && <p role="status">{progress}</p>}
        {error && (
          <div className="error" role="alert">
            {error}
          </div>
        )}
        <div className="actions">
          {busy && batch ? (
            <>
              <span role="status">{progress}</span>
              <span className="spacer" />
              <button
                type="button"
                className="outline"
                onClick={() => {
                  stopped.current = true;
                  status("Finishing active checks…");
                }}
              >
                Stop
              </button>
            </>
          ) : (
            <>
              {scanning && (
                <button disabled={busy || !ready} value="review">
                  Review files
                </button>
              )}
              <button
                className="outline"
                disabled={busy || !ready}
                value="later"
              >
                Download later
              </button>
              <button
                className="primary"
                disabled={busy || !ready}
                data-initial-focus={
                  !batch && initial && ready ? true : undefined
                }
                value="start"
              >
                {scanning
                  ? "Find & download"
                  : batch
                    ? "Start " + ready
                    : "Start now"}
              </button>
            </>
          )}
        </div>
      </form>
    </Dialog>
  );
}
