import {
  AudioLines,
  File,
  FileArchive,
  FileImage,
  FileText,
  FileSpreadsheet,
  MonitorCog,
  Video,
  Disc3,
} from "lucide-react";
import { category, size, api } from "./api";
import { useState, useEffect } from "react";
export function useFileInfo(url: string, known?: number) {
  const [result, save] = useState<{
    url: string;
    bytes: string | null;
    name: string | null;
  }>();
  useEffect(() => {
    if (!url || known) return;
    let alive = true;
    const timer = setTimeout(() => {
      void api
        .inspect(url)
        .then((data) => {
          if (alive)
            save({ url, bytes: data?.[0] ?? null, name: data?.[1] ?? null });
        })
        .catch(() => {
          if (alive) save({ url, bytes: null, name: null });
        });
    }, 240);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [url, known]);
  if (known) return { bytes: String(known), name: null };
  return result?.url === url
    ? result
    : { bytes: url ? undefined : null, name: null };
}

export function fileName(url: string) {
  try {
    const last = new URL(url).pathname.split("/").pop() || "";
    return (
      decodeURIComponent(last)
        .split(/[\\/]/)
        .pop()
        ?.replace(/[\x00-\x1f\u202a-\u202e\u2066-\u2069]/g, "") || ""
    );
  } catch {
    return "";
  }
}
export function mp3Name(name: string) {
  const stem = name
    .replace(/\.(mp4|webm|mkv|m4v|ogv|mov|avi|mp3|m4a|aac|mpg|wmv|flv)$/i, "")
    .replace(/ - \d{3,4}p$/i, "");
  return (
    Array.from(stem || "Audio")
      .slice(0, 87)
      .join("") + ".mp3"
  );
}
const specs: Record<string, [typeof File, string, string]> = {
  Applications: [MonitorCog, "Windows application", "#164ce6"],
  Videos: [Video, "Video", "#1d54da"],
  Images: [FileImage, "Image", "#068367"],
  Audio: [AudioLines, "Audio", "#8341cc"],
  Archives: [FileArchive, "Compressed archive", "#a35700"],
  Documents: [FileText, "Document", "#2358bf"],
  Other: [File, "File", "#536683"],
};
export function FileSummary({
  name,
  host,
  video = false,
  bytes,
  source = false,
  estimate = false,
}: {
  name: string;
  host: string;
  video?: boolean;
  bytes?: string | null;
  source?: boolean;
  estimate?: boolean;
}) {
  const ext = name.match(/\.([a-zA-Z0-9]{1,10})$/)?.[1]?.toUpperCase() || "";
  const kind = category(name);
  let [Icon, desc, color] =
    specs[video && kind === "Other" ? "Videos" : kind] || specs.Other;
  if (ext === "PDF") {
    Icon = FileText;
    desc = "PDF document";
    color = "#cf2536";
  }
  if (ext === "ISO") {
    Icon = Disc3;
    desc = "Disc image";
    color = "#495bbe";
  }
  if (["XLS", "XLSX", "CSV"].includes(ext)) {
    Icon = FileSpreadsheet;
    desc = "Spreadsheet";
    color = "#14835b";
  }
  if (["MSI", "MSIX", "APPX", "MSIXBUNDLE"].includes(ext)) {
    Icon = MonitorCog;
    desc = "Windows installer";
    color = "#164ce6";
  }
  if (["APK", "DMG", "DEB", "RPM", "APPIMAGE"].includes(ext)) {
    Icon = MonitorCog;
    desc = "Software package";
    color = "#164ce6";
  }
  if (["TAR", "BZ2", "XZ", "ZST", "TGZ"].includes(ext)) {
    Icon = FileArchive;
    desc = "Compressed archive";
    color = "#a35700";
  }
  const quality = name.match(/ - (\d{3,4}p)\./i)?.[1];
  const title = name
    .replace(/^(YouTube|Facebook|Instagram) - /, "")
    .replace(/ - \d{3,4}p\.(mp4|webm)$/i, "");
  return (
    <div className="file-summary">
      <div
        className="kind-icon"
        style={{ color, backgroundColor: color + "10" }}
      >
        <Icon aria-hidden="true" />
      </div>
      <div>
        <strong title={name}>{title || "Download"}</strong>
        <span>
          {desc}
          {quality ? " · " + (quality === "2160p" ? "4K " : "") + quality : ""}
          {ext ? " · " + ext : ""}
        </span>
        <small title={host}>{host}</small>
      </div>
      <b className="file-bytes" role="status">
        {bytes === undefined
          ? "Checking size…"
          : bytes === null
            ? "Size unknown"
            : (source ? "Source · " : "") +
              (estimate ? "≈ " : "") +
              size(bytes)}
      </b>
    </div>
  );
}
export function OutputChoice({
  audio,
  change,
}: {
  audio: boolean;
  change: (audio: boolean) => void;
}) {
  return (
    <div className="output-choice" role="group" aria-label="Download format">
      <button type="button" aria-pressed={!audio} onClick={() => change(false)}>
        <Video />
        Video with audio
      </button>
      <button type="button" aria-pressed={audio} onClick={() => change(true)}>
        <AudioLines />
        Audio only · MP3
      </button>
    </div>
  );
}
