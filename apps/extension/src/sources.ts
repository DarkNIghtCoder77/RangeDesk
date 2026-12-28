// Runs only in the extension's own tab. No page or extension content script can
// request an arbitrary credentialed fetch or see a pasted owner link.
type VideoFile = {
  url: string;
  width: number;
  height: number;
  bytes: number;
  duration: number;
  label: string;
};
function qualityName(width: number, height: number) {
  const lines = Math.min(width, height);
  return lines >= 2160 ? "4K · " + lines + "p" : lines ? lines + "p" : "Source";
}
function videoHeader(bytes: Uint8Array) {
  const d = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let duration = 0,
    width = 0,
    height = 0;
  for (let i = 0; i + 12 <= bytes.length; i++) {
    if (bytes[i + 4] !== 109 && bytes[i + 4] !== 116) continue;
    const type = d.getUint32(i + 4),
      len = d.getUint32(i);
    if (len < 12 || len > bytes.length - i) continue;
    if (type === 0x6d766864 && len >= 108) {
      const long = bytes[i + 8] === 1;
      const offset = i + (long ? 28 : 20);
      const scale = d.getUint32(offset);
      if (scale)
        duration =
          (long
            ? Number(d.getBigUint64(offset + 4))
            : d.getUint32(offset + 4)) / scale;
    }
    if (type !== 0x746b6864 || ![92, 104].includes(len)) continue;
    const w = d.getUint32(i + len - 8) >>> 16,
      h = d.getUint32(i + len - 4) >>> 16;
    if (
      w >= 32 &&
      h >= 32 &&
      w <= 16384 &&
      h <= 16384 &&
      w * h > width * height
    ) {
      width = w;
      height = h;
    }
  }
  return {
    width,
    height,
    duration: duration > 0 && duration < 86400 ? duration : 0,
  };
}
function ownerUrl(text: string) {
  try {
    const u = new URL(text);
    if (
      (u.protocol !== "https:" &&
        !(
          u.protocol === "http:" &&
          ["127.0.0.1", "localhost", "[::1]"].includes(u.hostname)
        )) ||
      u.username ||
      u.password ||
      u.href.length > 8192 ||
      /(^|\.)(youtube\.com|youtu\.be|instagram\.com|facebook\.com|fb\.watch)$/i.test(
        u.hostname,
      ) ||
      /\.(m3u8|mpd|m4s|ism|html?)(\/manifest)?$/i.test(u.pathname)
    )
      return;
    u.hash = "";
    return u.href;
  } catch {
    return;
  }
}
async function fileInfo(url: string, signal: AbortSignal): Promise<VideoFile> {
  let size = 0;
  for (const range of ["0-262143", "-1048576"]) {
    const res = await fetch(url, {
      credentials: "omit",
      referrerPolicy: "no-referrer",
      cache: "no-store",
      signal: AbortSignal.any([signal, AbortSignal.timeout(14000)]),
      headers: { Range: "bytes=" + range },
      redirect: "error",
    });
    const type = res.headers.get("Content-Type") || "";
    if (
      !res.ok ||
      !res.body ||
      !/^(video\/(mp4|webm|quicktime|x-m4v)|application\/octet-stream)/i.test(
        type,
      )
    )
      throw Error("No direct video");
    const r = res.body.getReader();
    size =
      Number(
        res.headers.get("Content-Range")?.split("/")[1] ||
          (res.status === 200 ? res.headers.get("Content-Length") : 0),
      ) || size;
    const limit = range.startsWith("-") ? 1048576 : 262144;
    const b = new Uint8Array(limit);
    let pos = 0;
    try {
      while (pos < limit) {
        const { value, done } = await r.read();
        if (done) break;
        const n = Math.min(value.length, limit - pos);
        b.set(value.subarray(0, n), pos);
        pos += n;
      }
    } finally {
      await r.cancel().catch(() => {});
    }
    if (!pos) throw Error("Empty response");
    const meta = videoHeader(b.subarray(0, pos));
    if (meta.height)
      return {
        url,
        ...meta,
        bytes: size,
        label: qualityName(meta.width, meta.height),
      };
    if (
      res.status === 200 ||
      !type.toLowerCase().includes("mp4") ||
      pos < limit
    )
      break;
  }
  return {
    url,
    width: 0,
    height: 0,
    bytes: size,
    duration: 0,
    label: "Source",
  };
}
function publicFiles(id: string, items: { href?: string }[]) {
  const urls = new Set<string>();
  for (const item of items.slice(0, 60)) {
    if (!item.href) continue;
    try {
      const u = new URL(item.href);
      if (
        u.hostname !== "images-assets.nasa.gov" ||
        u.port ||
        u.username ||
        u.password ||
        !/^https?:$/.test(u.protocol) ||
        u.search ||
        u.hash
      )
        continue;
      const path = decodeURIComponent(u.pathname);
      if (
        !path.startsWith("/video/" + id + "/") ||
        !path.toLowerCase().endsWith(".mp4") ||
        path.includes("..")
      )
        continue;
      u.protocol = "https:";
      urls.add(u.href);
    } catch {
      continue;
    }
  }
  return [...urls].slice(0, 10);
}
function timeLabel(d: number) {
  const seconds = Math.round(d);
  return (
    Math.floor(seconds / 60) +
    " min " +
    String(seconds % 60).padStart(2, "0") +
    " s"
  );
}
function bindSources() {
  const get = <T extends HTMLElement = HTMLElement>(id: string) =>
    document.getElementById(id) as T;
  const text = (id: string, s: string) => {
    get(id).textContent = s;
  };
  const urlBox = get<HTMLTextAreaElement>("urls"),
    keywords = get<HTMLInputElement>("keywords");
  const send = get<HTMLButtonElement>("submit"),
    quality = get("quality"),
    results = get("results");
  const params = new URLSearchParams(location.hash.slice(1));
  history.replaceState(null, "", location.pathname);
  const site = params.get("site");
  if (site && ["YouTube", "Facebook", "Instagram"].includes(site))
    text("origin", "OPENED FROM " + site.toUpperCase());
  keywords.value = (params.get("query") || "").slice(0, 110);
  let active = new AbortController(),
    selected: VideoFile | undefined;
  function reset() {
    active.abort();
    active = new AbortController();
    selected = undefined;
    get("selectFile").hidden = true;
    quality.replaceChildren();
    text("notice", "");
    text("receipt", "");
    send.disabled = false;
    return active.signal;
  }
  function switchView(lib: boolean) {
    reset();
    urlBox.value = "";
    get("manual").hidden = lib;
    get("library").hidden = !lib;
    get("public").setAttribute("aria-pressed", String(lib));
    get("direct").setAttribute("aria-pressed", String(!lib));
  }
  get("direct").onclick = () => switchView(false);
  get("public").onclick = () => switchView(true);
  switchView(params.get("library") === "1");
  function display(
    files: VideoFile[],
    title: string,
    source: string,
    library: boolean,
  ) {
    if (!files.length) {
      text(
        "notice",
        "No accessible video files found. Check the link or request a fresh download from the owner.",
      );
      return;
    }
    get("selectFile").hidden = false;
    text("provider", source);
    text("name", title);
    text("notice", "");
    quality.replaceChildren();
    const ordered = files.sort(
      (a, b) =>
        Math.min(b.width, b.height) - Math.min(a.width, a.height) ||
        a.bytes - b.bytes,
    );
    const entries = library
      ? ordered.filter(
          (f, i) =>
            f.height &&
            ordered.findIndex(
              (x) => x.width === f.width && x.height === f.height,
            ) === i,
        )
      : ordered;
    if (!entries.length) {
      get("selectFile").hidden = true;
      text("notice", "No verifiable video quality found for this title.");
      return;
    }
    entries.forEach((file, i) => {
      const button = document.createElement("button");
      button.textContent = file.label + (file.height ? "" : " " + (i + 1));
      button.onclick = () => {
        selected = file;
        for (const b of quality.children)
          b.setAttribute("aria-pressed", String(b === button));
        const u = new URL(file.url);
        text(
          "details",
          [
            u.hostname,
            file.width
              ? file.width + " × " + file.height
              : "Resolution unknown",
            file.duration ? timeLabel(file.duration) : "",
          ]
            .filter(Boolean)
            .join(" · "),
        );
        text(
          "size",
          file.bytes
            ? (file.bytes / 1048576).toFixed(2) + " MiB"
            : "Size checked by RangeDesk",
        );
        text("receipt", "");
      };
      quality.append(button);
      button.setAttribute("aria-pressed", "false");
    });
    const preferred = entries.findIndex(
      (f) => Math.min(f.width, f.height) === 1080,
    );
    (quality.children[Math.max(preferred, 0)] as HTMLButtonElement).click();
    get("selectFile").scrollIntoView({ block: "nearest" });
  }
  async function inspect(urls: string[], signal: AbortSignal) {
    const files: VideoFile[] = [];
    let cursor = 0;
    const worker = async () => {
      while (cursor < urls.length && !signal.aborted) {
        const url = urls[cursor++];
        try {
          files.push(await fileInfo(url, signal));
        } catch {
          /* Other sizes can still be used. */
        }
      }
    };
    await Promise.all([worker(), worker(), worker()]);
    return files;
  }
  get("byUrl").onsubmit = async (e) => {
    e.preventDefault();
    const signal = reset();
    const links = [
      ...new Set(
        urlBox.value
          .split(/\r?\n/)
          .map((t) => t.trim())
          .filter(Boolean),
      ),
    ];
    const urls = links.map(ownerUrl).filter((x): x is string => !!x);
    if (!urls.length || urls.length !== links.length || urls.length > 8) {
      text(
        "notice",
        "Use up to eight direct HTTPS file links. Watch pages, playlists and embedded passwords are unsupported.",
      );
      return;
    }
    text("notice", "Checking the video files without cookies…");
    const files = await inspect(urls, signal);
    if (signal.aborted) return;
    if (files.length) {
      display(files, "Authorized video", "OWNER LINKS", false);
      if (files.length < urls.length)
        text(
          "notice",
          "Some sources were unavailable or could not be checked.",
        );
    } else {
      text(
        "notice",
        "The browser could not verify these links. For a direct file without browser access, paste the owner’s link into Add URL in RangeDesk.",
      );
    }
  };
  async function catalog(path: string, signal: AbortSignal) {
    const response = await fetch("https://images-api.nasa.gov/" + path, {
      signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]),
      credentials: "omit",
      referrerPolicy: "no-referrer",
      redirect: "error",
    });
    if (!response.ok) throw Error("Catalog unavailable");
    return (await response.json()).collection.items;
  }
  get("byTitle").onsubmit = async (e) => {
    e.preventDefault();
    const signal = reset();
    results.replaceChildren();
    const terms = keywords.value.trim();
    if (!terms || /https?:\/\/|[?=&@]/i.test(terms)) {
      text("notice", "Search with title words only.");
      return;
    }
    text("notice", "Searching NASA’s catalog…");
    try {
      const items = await catalog(
        "search?media_type=video&q=" + encodeURIComponent(terms),
        signal,
      );
      if (signal.aborted) return;
      text("notice", "Choose the matching publication to check its files.");
      for (const entry of items.slice(0, 12)) {
        const meta = entry.data?.[0];
        if (
          !meta ||
          typeof meta.nasa_id !== "string" ||
          /[\/\\]/.test(meta.nasa_id) ||
          meta.media_type !== "video"
        )
          continue;
        const b = document.createElement("button"),
          date = document.createElement("span");
        b.textContent = String(meta.title).slice(0, 170);
        date.textContent = [
          String(meta.date_created || "").slice(0, 10),
          meta.center,
        ]
          .filter(Boolean)
          .join(" · ");
        b.append(date);
        b.setAttribute("aria-pressed", "false");
        results.append(b);
        b.onclick = async () => {
          const check = reset();
          for (const btn of results.children)
            btn.setAttribute("aria-pressed", String(btn === b));
          text("notice", "Reading resolutions from NASA’s video files…");
          try {
            const assets = await catalog(
              "asset/" + encodeURIComponent(meta.nasa_id),
              check,
            );
            const files = await inspect(
              publicFiles(meta.nasa_id, assets),
              check,
            );
            if (!check.aborted)
              display(
                files,
                String(meta.title),
                "NASA IMAGE AND VIDEO LIBRARY",
                true,
              );
          } catch {
            if (!check.aborted)
              text(
                "notice",
                "Unable to check the NASA video files. Please retry.",
              );
          }
        };
      }
      if (!results.childElementCount)
        text(
          "notice",
          "No matching public video. Try fewer keywords or use an owner link.",
        );
    } catch {
      if (!signal.aborted)
        text(
          "notice",
          "NASA did not respond. Check the connection and try again.",
        );
    }
  };
  urlBox.oninput = () => {
    reset();
  };
  keywords.oninput = () => {
    reset();
    results.replaceChildren();
  };
  send.onclick = async () => {
    const target = selected;
    if (!target) return;
    send.disabled = true;
    try {
      const result = await chrome.runtime.sendMessage({ links: [target.url] });
      if (selected !== target) return;
      if (result?.count !== 1) throw Error();
      text("receipt", "Sent to RangeDesk. Review the file in the desktop app.");
      if (!get("manual").hidden) {
        urlBox.value = "";
        selected = undefined;
        quality.replaceChildren();
        get("selectFile").hidden = true;
      }
    } catch {
      if (selected === target)
        text(
          "notice",
          "Unable to send. Open RangeDesk and check the Chrome connection.",
        );
    } finally {
      send.disabled = false;
    }
  };
}
if (typeof document !== "undefined") bindSources();
