import { invoke } from "@tauri-apps/api/core";
export interface Job {
  stream_done: number;
  stream_total: number;
  paired: boolean;
  track_sizes: [number, number];
  id: string;
  name: string;
  folder: string;
  state: string;
  host: string;
  error: string;
  hash: string;
  size: string | null;
  bytes: string;
  speed: number;
  kib: number;
  seq: number;
  attempt: number;
  created: number;
  stale: boolean;
  etag: string;
  retry_at: number;
  youtube_refreshes: number;
  youtube_status: number;
  resumed_bytes: string;
  ranges: [string, string][];
  queue: string;
  category: string;
  position: number;
  priority: number;
  held: boolean;
}
export interface Draft {
  stream_height?: number;
  youtube_id?: string;
  audio_only?: boolean;
  audio_url?: string;
  url: string;
  name: string;
  folder: string;
  request_id: string;
  expected: string;
  category: string;
  queue: string;
  priority: number;
  kib: number;
  later: boolean;
}
export interface Connection {
  slot: number;
  start: string;
  cursor: string;
  end: string | null;
  speed: number;
}
export interface TransferSnapshot {
  job: Job;
  connections: Connection[];
}
export interface DownloadChoice {
  url: string;
  name?: string;
  label?: string;
  audioUrl?: string;
  bytes?: number;
  post?: string;
}
export interface FileScan {
  files: DownloadChoice[];
  limited?: boolean;
  error?: string;
}
export const api = {
  discover: (url: string) => invoke<FileScan>("discover_downloads", { url }),
  chromeSetup: (enabled: boolean) =>
    invoke<string>("chrome_setup", { enabled }),
  chromeFolder: () => invoke<void>("chrome_folder"),
  copyChromeFolder: () => invoke<void>("copy_chrome_folder"),
  chromeExtensions: () => invoke<void>("open_chrome_extensions"),
  progress: (id: string) => invoke<void>("open_progress", { id }),
  snapshot: () => invoke<TransferSnapshot>("progress_snapshot"),
  fileLimit: (kib: number) => invoke<void>("set_file_limit", { kib }),
  inspect: (url: string) =>
    invoke<[string | null, string | null] | null>("inspect_link", { url }),
  copiedLinks: () => invoke<string[]>("copied_links"),
  proposal: () =>
    invoke<{
      requestId: string;
      url: string;
      suggestedName?: string;
      youtubeId?: string;
      sourceBytes?: number;
      streamHeight?: number;
      browserName?: string;
      browserManaged?: boolean;
      audioOnly?: boolean;
      video?: boolean;
      audioUrl?: string;
    } | null>("next_proposal"),
  dismiss: (id: string, keepInBrowser = false) =>
    invoke<void>("dismiss_proposal", { id, keepInBrowser }),
  prefs: () => invoke<Prefs>("preferences"),
  configure: (prefs: Prefs) => invoke<void>("configure", { prefs }),
  remove: (id: string, del: boolean) =>
    invoke<void>("remove_history", { id, delete: del }),
  reorder: (ids: string[]) => invoke<void>("reorder", { ids }),
  list: () => invoke<Job[]>("list_downloads"),
  folder: () => invoke<string>("default_folder"),
  pick: () => invoke<string | null>("pick_folder"),
  add: (draft: Draft) => invoke<Job>("add_download", { draft }),
  pause: (id: string) => invoke<Job>("pause_download", { id }),
  resume: (id: string, url: string | null = null, restart = false) =>
    invoke<Job>("resume_download", { id, url, restart }),
  cancel: (id: string) => invoke<Job>("cancel_download", { id }),
  repairVideo: () => invoke<string | null>("repair_video"),
  reveal: (id: string) => invoke<void>("reveal_file", { id }),
};
export function merge(rows: Job[], j: Job) {
  const prev = rows.find((r) => r.id === j.id);
  if (!prev) return [j, ...rows];
  if (j.attempt < prev.attempt || j.seq <= prev.seq) return rows;
  return rows.map((r) => (r.id === j.id ? j : r));
}
export function size(bytes: string | null) {
  if (bytes === null) return "—";
  const n = BigInt(bytes);
  for (const [power, unit] of [
    [40n, "TiB"],
    [30n, "GiB"],
    [20n, "MiB"],
    [10n, "KiB"],
  ] as const) {
    if (n >= 1n << power)
      return (Number((n * 100n) >> power) / 100).toFixed(2) + " " + unit;
  }
  return bytes + " B";
}
export interface Queue {
  name: string;
  enabled: boolean;
  days: number;
  start: number;
  stop: number;
  capacity: number;
  kib: number;
}
export interface Prefs {
  queues: Queue[];
  folder: string;
  folders: Record<string, string>;
  limits: {
    maximum_speed: boolean;
    workers: number;
    active: number;
    requests: number;
    per_host: number;
    kib: number;
  };
  theme: string;
  notify: boolean;
  tray: boolean;
  background: boolean;
  browser: boolean;
}
export const types: Record<string, string[]> = {
  Videos: [
    "mp4",
    "webm",
    "mov",
    "mkv",
    "avi",
    "m4v",
    "ogv",
    "wmv",
    "flv",
    "mpg",
    "mpeg",
  ],
  Images: ["bmp", "gif", "jpg", "jpeg", "png", "svg", "webp"],
  Audio: ["wav", "mp3", "flac", "ogg", "m4a", "opus", "aac"],
  Documents: [
    "pdf",
    "xls",
    "xlsx",
    "csv",
    "md",
    "doc",
    "docx",
    "txt",
    "ppt",
    "pptx",
    "epub",
  ],
  Archives: ["zip", "gz", "rar", "7z", "tar", "bz2", "xz", "tgz", "zst"],
  Applications: [
    "exe",
    "msi",
    "dmg",
    "apk",
    "deb",
    "appimage",
    "msix",
    "appx",
    "msixbundle",
    "rpm",
  ],
  Other: [],
};
export function category(name: string) {
  const ext = name.split(/[?#]/)[0].split(".").pop()?.toLowerCase() || "";
  return Object.keys(types).find((k) => types[k].includes(ext)) || "Other";
}
export function linkLines(text: string) {
  return text
    .split(/\r?\n/)
    .flatMap((line) => {
      const words = line.trim().split(/\s+|[,;](?=https?:\/\/)/i);
      const links = words.filter((s) => /^https?:\/\//i.test(s));
      return links.length > 1 || (links.length === 1 && words.length > 1)
        ? links.map((s) => s.replace(/[,;]$/, ""))
        : [line.trim()];
    })
    .filter(Boolean);
}
export function preview(text: string) {
  const seen = new Set<string>();
  return linkLines(text).map((line) => {
    try {
      const u = new URL(line);
      if (
        !/^https?:$/.test(u.protocol) ||
        u.password ||
        u.username ||
        u.href.length > 8192
      )
        throw Error();
      u.hash = "";
      const duplicate = seen.has(u.href);
      seen.add(u.href);
      return {
        url: u.href,
        status: duplicate ? "Duplicate" : "Ready",
        host: u.hostname,
      };
    } catch {
      return { url: line, status: "Rejected", host: "Invalid link" };
    }
  });
}
