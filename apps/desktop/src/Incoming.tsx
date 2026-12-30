import { useEffect, useRef, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { Download, Gauge } from "lucide-react";
import { api, category, type Prefs } from "./api";
import { Destination } from "./Dialog";
import {
  FileSummary,
  OutputChoice,
  fileName,
  mp3Name,
  useFileInfo,
} from "./FileSummary";
type Request = NonNullable<Awaited<ReturnType<typeof api.proposal>>>;
export function Incoming() {
  const [item, show] = useState<{ request: Request; prefs: Prefs }>();
  const [error, report] = useState("");
  const sequence = useRef(0);
  async function refresh() {
    const seq = ++sequence.current;
    try {
      const [request, prefs, folder] = await Promise.all([
        api.proposal(),
        api.prefs(),
        api.folder(),
      ]);
      if (sequence.current !== seq) return;
      report("");
      show(
        request
          ? { request, prefs: { ...prefs, folder: prefs.folder || folder } }
          : undefined,
      );
      document.documentElement.dataset.theme = prefs.theme;
    } catch (e) {
      report(String(e));
    }
  }
  useEffect(() => {
    const listeners = [listen("inbox-ready", refresh)];
    void Promise.all(listeners).then(refresh);
    return () => {
      for (const l of listeners) void l.then((off) => off());
    };
  }, []);
  if (error)
    return (
      <div className="error">
        {error}
        <button onClick={refresh}>Retry</button>
      </div>
    );
  return item ? (
    <Review key={item.request.requestId} {...item} refresh={refresh} />
  ) : null;
}
export function Review({
  request,
  prefs,
  refresh,
}: {
  request: Request;
  prefs: Prefs;
  refresh: () => Promise<void>;
}) {
  const inBrowser = !!request.browserManaged;
  const stream = request.streamHeight !== undefined;
  const original = stream
    ? new URL(request.url).hostname +
      " - " +
      (request.streamHeight ? request.streamHeight + "p" : "Original") +
      ".mp4"
    : request.browserName || request.suggestedName || fileName(request.url);
  const [audio, setAudio] = useState(!!request.audioOnly);
  const [changed, rename] = useState<string | null>(null);
  const [sound, renameAudio] = useState<string | null>(null);
  const info = useFileInfo(
    request.browserName || stream
      ? ""
      : audio && request.audioUrl
        ? request.audioUrl
        : request.url,
    audio && request.audioUrl ? undefined : request.sourceBytes,
  );
  const fallback = !request.suggestedName && info.name ? info.name : original;
  const video = !!(
    audio ||
    request.video ||
    request.audioOnly ||
    request.audioUrl ||
    category(fallback) === "Videos"
  );
  const name = audio
    ? (sound ?? mp3Name(fallback))
    : (changed ??
      (request.audioUrl ? fallback.replace(/\.webm$/i, ".mp4") : fallback));
  const kind = audio ? "Audio" : video ? "Videos" : category(name);
  const [folder, pick] = useState<string | null>(null);
  const destination = folder ?? (prefs.folders[kind] || prefs.folder);
  const [error, warn] = useState("");
  const [busy, lock] = useState(false);
  const errorBox = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (error) errorBox.current?.scrollIntoView({ block: "nearest" });
  }, [error]);
  const working = useRef(false);
  const src = new URL(request.url);
  const host =
    request.suggestedName?.startsWith("YouTube - ") &&
    src.hostname.endsWith(".googlevideo.com")
      ? "www.youtube.com"
      : request.suggestedName?.startsWith("Instagram - ") &&
          /\.(cdninstagram\.com|fbcdn\.net)$/.test(src.hostname)
        ? "www.instagram.com"
        : request.suggestedName?.startsWith("Facebook - ") &&
            src.hostname.endsWith(".fbcdn.net")
          ? "www.facebook.com"
          : src.hostname;
  async function finish(action: "start" | "later" | "cancel") {
    if (working.current) return;
    working.current = true;
    lock(true);
    warn("");
    try {
      if (!inBrowser && action !== "cancel") {
        const suffix = original.endsWith(".webm") ? ".webm" : ".mp4";
        const target = audio
          ? mp3Name(name)
          : request.audioUrl
            ? name.replace(/\.(webm|mp4)$/i, "") + suffix
            : !stream &&
                !changed &&
                !request.browserName &&
                !request.suggestedName &&
                !info.name
              ? ""
              : name;
        await api.add({
          request_id: request.requestId,
          stream_height: request.streamHeight,
          youtube_id: request.youtubeId,
          folder: destination,
          category: kind,
          queue: "Default",
          priority: 1,
          kib: 0,
          expected: "",
          later: action === "later",
          name: target,
          url: audio && request.audioUrl ? request.audioUrl : request.url,
          ...(audio
            ? { audio_only: true }
            : request.audioUrl
              ? { audio_url: request.audioUrl }
              : {}),
        });
      }
      await api.dismiss(request.requestId, inBrowser && action === "start");
      await refresh();
    } catch (e) {
      working.current = false;
      lock(false);
      warn(String(e));
    }
  }
  useEffect(() => {
    const cancel = () => void finish("cancel");
    const stop = listen("cancel-incoming", cancel);
    const keys = (e: KeyboardEvent) => {
      if (e.key === "Escape") cancel();
    };
    window.addEventListener("keydown", keys);
    return () => {
      void stop.then((off) => off());
      window.removeEventListener("keydown", keys);
    };
  }, [request.requestId]);
  return (
    <form
      className="incoming"
      onSubmit={(e) => {
        e.preventDefault();
        void finish("start");
      }}
    >
      <div className="incoming-body">
        <FileSummary
          name={name || original}
          host={host}
          video={video && !audio}
          bytes={info.bytes}
          estimate={stream}
          source={audio || !!request.suggestedName}
        />
        {inBrowser ? (
          <div className="browser-save">
            <strong>Save with your browser</strong>
            <p>
              This file needs the original browser tab. Your browser will handle
              the save location and progress.
            </p>
            <p>
              Choose Start to continue the existing transfer, or Cancel to stop
              it. The confirmation expires after 90 seconds.
            </p>
          </div>
        ) : (
          <>
            {video && <OutputChoice audio={audio} change={setAudio} />}
            <label>
              File name
              <input
                value={name}
                disabled={busy}
                spellCheck={false}
                placeholder="Use the server’s file name"
                onChange={(e) =>
                  audio ? renameAudio(e.target.value) : rename(e.target.value)
                }
              />
            </label>
            <Destination label="Save to" value={destination} change={pick} />
            <div className="incoming-note">
              <Gauge />
              {prefs.limits.maximum_speed
                ? "Maximum speed"
                : "Configured speed limits"}{" "}
              · Default queue
            </div>
          </>
        )}
        {error && (
          <div role="alert" ref={errorBox} className="error">
            {error}
          </div>
        )}
      </div>
      <footer>
        <button type="button" disabled={busy} onClick={() => finish("cancel")}>
          Cancel
        </button>
        <span className="spacer" />
        {!inBrowser && (
          <button
            type="button"
            className="outline"
            disabled={busy}
            onClick={() => finish("later")}
          >
            Download later
          </button>
        )}
        <button className="primary" autoFocus disabled={busy}>
          <Download />
          Start
        </button>
      </footer>
    </form>
  );
}
