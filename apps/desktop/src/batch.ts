import { api, preview, type DownloadChoice, type FileScan } from "./api";
type Input = ReturnType<typeof preview>[number];
export function fileLabel(f: DownloadChoice) {
  const u = new URL(f.url);
  const piece = u.pathname.split("/").pop() || u.host;
  try {
    return f.name || f.label || decodeURIComponent(piece);
  } catch {
    return f.name || f.label || piece;
  }
}
export async function discoverAll(
  inputs: Input[],
  progress: (n: number) => void,
  stop: () => boolean,
) {
  let cursor = 0,
    done = 0;
  const results: FileScan[] = [];
  async function worker() {
    while (!stop() && cursor < inputs.length) {
      const i = cursor++;
      try {
        results[i] = await api.discover(inputs[i].url);
      } catch (e) {
        results[i] = { files: [], error: String(e) };
      }
      progress(++done);
    }
  }
  await Promise.all(Array.from({ length: Math.min(inputs.length, 3) }, worker));
  const files: DownloadChoice[] = [],
    messages: string[] = [],
    seen = new Set<string>();
  for (const [i, scan] of results.entries()) {
    const source = i + 1 + ". " + inputs[i].host;
    if (!scan.files.length)
      messages.push(
        source + " — " + (scan.error || "No downloadable files found"),
      );
    if (scan.limited)
      messages.push(
        source + " — checked up to 64 links in the first MiB of the page.",
      );
    for (const f of scan.files) {
      const link = preview(f.url)[0];
      if (link?.status !== "Ready") continue;
      const key = f.post || link.url;
      if (seen.has(key)) continue;
      seen.add(key);
      files.push({ ...f, url: link.url });
    }
  }
  return { files, messages };
}
