// This function is also injected by value with activeTab. Keep helpers inside it.
function scanPage(
  only?: HTMLMediaElement,
  history: { url: string; type: string }[] = [],
  since = 0,
) {
  type Choice = { url: string; label: string; height: number };
  type Player = {
    title: string;
    kind: string;
    choices: Choice[];
    unavailable: string;
    post?: string;
    streams?: { url: string; kind: string }[];
  };
  // Only send the canonical ID of the current public post. Discard extra
  // query parameters, page redirects, fragments and account names.
  function currentPost(el: HTMLMediaElement) {
    if (
      el.localName !== "video" ||
      el.mediaKeys ||
      location.protocol !== "https:" ||
      location.port
    )
      return;
    const host = location.hostname.replace(/^(www|m|mobile)\./, "");
    const path = location.pathname;
    const params = new URLSearchParams(location.search);
    if (host === "youtube.com") {
      if (el.closest(".ad-showing")) return;
      const id =
        path === "/watch"
          ? params.get("v")
          : path.match(/^\/(?:shorts|embed)\/([\w-]+)\/?$/)?.[1];
      if (id && /^[\w-]{11}$/.test(id))
        return "https://www.youtube.com/watch?v=" + id;
    }
    if (host === "facebook.com") {
      const id = /^\/watch\/?$/.test(path)
        ? params.get("v")
        : path.match(/^\/(?:[^/]+\/)?videos\/(?:[^/]+\/)?(\d+)\/?$/)?.[1];
      if (id && /^\d{5,25}$/.test(id))
        return "https://www.facebook.com/watch/?v=" + id;
      const reel = path.match(/^\/reel\/(\d{5,25})\/?$/);
      if (reel) return "https://www.facebook.com/reel/" + reel[1];
    }
    if (host === "instagram.com") {
      const post = path.match(/^\/(?:[\w.]+\/)?(p|reel)\/([\w-]{5,32})\/?$/);
      if (post)
        return "https://www.instagram.com/" + post[1] + "/" + post[2] + "/";
    }
  }
  function direct(raw: string, type = "") {
    if (!raw || raw.length > 8192 || /mpegurl|dash\+xml/i.test(type)) return;
    try {
      const u = new URL(raw, document.baseURI);
      if (
        !/^https?:$/.test(u.protocol) ||
        u.username ||
        u.password ||
        u.href.length > 8192 ||
        /\.(mpd|m3u8|m4s|ism|isml)(\/manifest)?$/i.test(u.pathname)
      )
        return;
      u.hash = "";
      return u;
    } catch {
      return;
    }
  }
  const links: string[] = [];
  const seen = new Set<string>();
  const audio = /\.(mp3|m4a|wav|ogg|oga|flac|opus|aac)$/i;
  function choice(u: URL, video: boolean, tag?: Element, actual = 0): Choice {
    const declared = [
      "data-quality",
      "data-height",
      "data-res",
      "res",
      "label",
    ].map((k) => tag?.getAttribute(k) || "");
    const vals = [
      ...declared,
      tag?.localName === "source" ? tag.getAttribute("height") || "" : "",
      u.searchParams.get("quality") || "",
      u.searchParams.get("height") || "",
      u.pathname,
    ];
    const fmt = (
      u.pathname.match(
        /\.(webm|mp4|m4v|mov|mkv|ogv|mp3|m4a|wav|ogg|oga|flac|opus|aac)$/i,
      )?.[1] ||
      tag
        ?.getAttribute("type")
        ?.match(/^(?:video|audio)\/([a-z0-9-]+)/i)?.[1] ||
      ""
    ).toUpperCase();
    let height = 0;
    if (video) {
      for (const val of vals) {
        const n = Number(
          val.match(/(?:^|\D)(\d{3,4})p(?:\D|$)/i)?.[1] ||
            val.match(/\d{3,5}x(\d{3,4})(?:\D|$)/i)?.[1] ||
            val.match(/^\s*(\d{3,4})\s*$/)?.[1],
        );
        if (n >= 100 && n <= 8640) {
          height = n;
          break;
        }
      }
      height ||= actual;
    }
    const quality = height
      ? (height >= 2160 ? "4K · " : "") + height + "p"
      : video
        ? "Source"
        : "Audio";
    return { url: u.href, height, label: quality + (fmt ? " · " + fmt : "") };
  }
  const elements = only
    ? [only]
    : Array.from(
        document.querySelectorAll<HTMLMediaElement>("video,audio"),
      ).slice(0, 40);
  const players: Player[] = elements.map((el, i) => {
    const video = el.localName === "video";
    const kind = video ? "Video" : "Audio";
    const title = (
      el.getAttribute("aria-label") ||
      el.title ||
      document.title ||
      kind + " " + (i + 1)
    ).slice(0, 120);
    const disabled = !!(
      el.mediaKeys ||
      el.srcObject ||
      el
        .getAttribute("controlslist")
        ?.toLowerCase()
        .split(/\s+/)
        .includes("nodownload")
    );
    const options = new Map<string, Choice>();
    const streams = new Map<string, string>();
    function playlist(raw: string, type = "") {
      if (disabled || !video || !raw || raw.length > 8192) return false;
      try {
        const u = new URL(raw, document.baseURI);
        if (
          !/^https?:$/.test(u.protocol) ||
          u.username ||
          u.password ||
          u.href.length > 8192
        )
          return false;
        const kind =
          /\.m3u8$/i.test(u.pathname) || /mpegurl/i.test(type)
            ? "HLS"
            : /\.mpd$/i.test(u.pathname) || /dash\+xml/i.test(type)
              ? "DASH"
              : "";
        if (!kind) return false;
        u.hash = "";
        if (streams.size < 24) streams.set(u.href, kind);
        return true;
      } catch {
        return false;
      }
    }
    function add(raw: string, tag: Element) {
      if (playlist(raw, tag.getAttribute("type") || "")) return;
      const u = direct(raw, tag.getAttribute("type") || "");
      if (!u || disabled) return;
      const current = raw === el.currentSrc;
      const c = choice(
        u,
        video,
        tag,
        video && current ? (el as HTMLVideoElement).videoHeight : 0,
      );
      if (!options.has(c.url) || c.height) options.set(c.url, c);
      seen.add(c.url);
    }
    add(el.currentSrc, el);
    if (el.getAttribute("src")?.trim()) add(el.src, el);
    for (const source of el.querySelectorAll<HTMLSourceElement>(
      ":scope > source[src]",
    )) {
      if (source.getAttribute("src")?.trim()) add(source.src, source);
    }
    // Only explicit download links in the visible player container. Never inspect private page state.
    if (video && !disabled) {
      const scope = el.closest("figure,article") || el.parentElement;
      if (scope && scope.querySelectorAll("video").length === 1) {
        for (const link of scope.querySelectorAll<HTMLAnchorElement>(
          "a[download][href]",
        )) {
          if (
            !link.getClientRects().length ||
            !link.href ||
            !(
              /\.(mp4|webm|m4v|mov)([?#]|$)/i.test(link.href) ||
              link.type.startsWith("video/")
            )
          )
            continue;
          add(link.href, link);
        }
      }
    }
    const post = currentPost(el);
    if (
      !disabled &&
      video &&
      !post &&
      !streams.size &&
      (!options.size || el.currentSrc?.startsWith("blob:"))
    ) {
      // Blob players fetch a real playlist or file through XHR/fetch. Never
      // hand the blob, media fragments, session headers or keys to the host.
      const recent = (performance.getEntriesByType?.("resource") || []).slice(
        -350,
      ) as (PerformanceResourceTiming & { contentType?: string })[];
      const resources = [
        ...history,
        ...recent
          .filter((e) => !since || e.startTime >= since)
          .map((e) => ({ url: e.name, type: e.contentType || "" })),
      ];
      for (const r of resources) playlist(r.url, r.type);
      if (!streams.size && !options.size) {
        for (const r of resources) {
          const u = direct(r.url, r.type);
          if (
            !u ||
            (!/\.(mp4|webm|m4v|mov|ogv)$/i.test(u.pathname) &&
              !/^video\/(?:mp4|webm)(?:;|$)/i.test(r.type)) ||
            /(?:^|[\/_.-])(?:init|segment|chunk|frag|part|seg)(?:[._-]?\d+)?[._-]/i.test(
              u.pathname,
            ) ||
            /(?:^|\/)\d+\.(?:mp4|webm)$/i.test(u.pathname)
          )
            continue;
          if (options.size < 12) options.set(u.href, choice(u, true));
        }
      }
    }
    let manifests = Array.from(streams, ([url, kind]) => ({ url, kind }));
    const roots = manifests.filter(
      (s) =>
        s.kind === "DASH" ||
        /\/(?:master[^/]*|manifest)\.m3u8$/i.test(new URL(s.url).pathname),
    );
    if (roots.length) manifests = roots;
    const choices = [...options.values()].sort((a, b) => b.height - a.height);
    const unavailable = disabled
      ? "No direct download from this player. Use a file the publisher offers."
      : "No direct file exposed by this player. Check the site’s download options.";
    return {
      kind,
      post,
      streams: manifests,
      title,
      choices,
      unavailable: choices.length ? "" : unavailable,
    };
  });
  if (!only) {
    const unique = new Set<string>();
    for (const a of document.querySelectorAll<HTMLAnchorElement>("a[href]")) {
      if (links.length >= 250) break;
      if (
        !a.getAttribute("href")?.trim() ||
        a.getAttribute("href")?.trim().startsWith("#")
      )
        continue;
      const u = direct(a.href, a.type);
      if (!u || unique.has(u.href)) continue;
      unique.add(u.href);
      links.push(u.href);
      if (seen.has(u.href) || players.length >= 80) continue;
      const music = audio.test(u.pathname) || a.type.startsWith("audio/");
      if (
        !music &&
        !/\.(mp4|webm|m4v|mov|mkv|ogv)$/i.test(u.pathname) &&
        !a.type.startsWith("video/")
      )
        continue;
      players.push({
        title: (
          a.textContent?.trim() ||
          u.pathname.split("/").pop() ||
          u.hostname
        ).slice(0, 120),
        kind: music ? "Audio" : "Video",
        choices: [choice(u, !music, a)],
        unavailable: "",
      });
    }
  }
  const hostname = location.hostname;
  const site = /(^|\.)youtube\.com$/.test(hostname)
    ? "YouTube"
    : /(^|\.)facebook\.com$/.test(hostname)
      ? "Facebook"
      : /(^|\.)instagram\.com$/.test(hostname)
        ? "Instagram"
        : "";
  const nasa =
    /(^|\.)nasa\.gov$/.test(hostname) ||
    (!!site &&
      (/\bnasa\b/i.test(document.title) ||
        /^\/nasa(?:\w*)\//i.test(location.pathname) ||
        !!document.querySelector(
          'a[href="/nasa/"],a[href="/nasajohnson/"],a[href="/@NASA"]',
        )));
  const words = nasa
    ? document.title
        .split(/[!|:(–—]/)[0]
        .replace(/[’']s\b/g, "")
        .split(/[^\p{L}\d]+/u)
        .filter(
          (s) =>
            s.length > 2 &&
            !/^(and|the|from|this|for|happy|with|official|facebook|instagram|youtube|nasa)$/i.test(
              s,
            ),
        )
        .slice(0, 6)
        .join(" ")
        .slice(0, 108)
    : "";
  return { players, links, site, nasa, words };
}

async function streamPicker(
  streams: { url: string; kind: string }[],
  box: HTMLElement,
  current: (url: string) => boolean,
  layout: () => void,
) {
  const source = document.createElement("select"),
    choices = document.createElement("div"),
    note = document.createElement("p");
  source.setAttribute("aria-label", "Stream source");
  streams.forEach((s, i) =>
    source.add(
      new Option(
        s.kind +
          " · " +
          new URL(s.url).hostname +
          (streams.length > 1 ? " · " + (i + 1) : ""),
        String(i),
      ),
    ),
  );
  box.replaceChildren(source, choices, note);
  let revision = 0;
  async function read() {
    const n = ++revision;
    const { url } = streams[source.selectedIndex];
    note.textContent = "Checking public video qualities…";
    choices.replaceChildren();
    layout();
    const result = await chrome.runtime
      .sendMessage({ action: "streamFiles", url })
      .catch(() => null);
    if (n !== revision || !box.isConnected) return;
    if (!Array.isArray(result?.choices) || !result.choices.length) {
      note.textContent =
        result?.error || "No compatible public stream was found.";
      layout();
      return;
    }
    const row = document.createElement("div"),
      send = document.createElement("button");
    row.className = "qualities";
    send.className = "primary";
    send.textContent = "Send to RangeDesk";
    let height = 0,
      bytes = 0,
      audioOnly = false;
    function option(item: { height: number; bytes: number }, sound = false) {
      const button = document.createElement("button");
      button.textContent = sound
        ? "Audio only · MP3"
        : item.height
          ? (item.height === 2160 ? "4K · " : "") + item.height + "p"
          : "Original";
      button.onclick = () => {
        height = item.height;
        bytes = item.bytes;
        audioOnly = sound;
        for (const b of row.children)
          b.setAttribute("aria-pressed", String(b === button));
        note.textContent = sound
          ? "Extract audio as MP3"
          : item.bytes
            ? "MP4 · ≈ " + (item.bytes / 1048576).toFixed(1) + " MiB"
            : "MP4 · Size unknown";
      };
      row.append(button);
      return button;
    }
    const first = option(result.choices[0]);
    for (const item of result.choices.slice(1)) option(item);
    option(result.choices[result.choices.length - 1], true);
    first.click();
    send.onclick = async (event) => {
      if (!event.isTrusted || send.disabled) return;
      if (!current(url)) {
        note.textContent = "Player changed. Reopen this menu.";
        return;
      }
      send.disabled = true;
      const result = await chrome.runtime
        .sendMessage({ action: "streamSend", url, height, audioOnly, bytes })
        .catch(() => null);
      if (n !== revision) return;
      if (result?.ok) send.textContent = "Sent to RangeDesk ✓";
      note.textContent = result?.ok
        ? "Review in RangeDesk."
        : "Check the desktop app and Chrome setup.";
      send.disabled = !!result?.ok;
    };
    choices.append(row, send);
    layout();
  }
  source.onchange = (event) => {
    if (event.isTrusted) void read();
  };
  await read();
}

type PublicFile = {
  url: string;
  audioUrl?: string;
  name: string;
  width: number;
  height: number;
  bytes: number;
};
// This shared control runs only after a player button or explicit popup action.
async function publicPicker(
  post: string,
  box: HTMLElement,
  current: () => boolean,
  resize: () => void,
) {
  const status = document.createElement("p");
  status.setAttribute("role", "status");
  status.textContent = "Checking public video files…";
  box.replaceChildren(status);
  const result = await chrome.runtime
    .sendMessage({ action: "publicFiles", post })
    .catch(() => null);
  if (!box.isConnected || !status.isConnected) return;
  const files: PublicFile[] = Array.isArray(result?.files) ? result.files : [];
  if (!current() || !files.length) {
    const messages: Record<string, string> = {
      certificate: "The site certificate could not be verified.",
      timeout: "The check timed out. Try again.",
      denied: "The server declined the file request.",
      signin: "The site requires sign-in.",
      connection: "Could not reach the video server.",
      busy: "The site is busy. Try again later.",
      no_files: "The site did not offer downloadable tracks.",
      unsupported: "The tracks could not be combined.",
    };
    status.textContent = !current()
      ? "Video changed. Reopen the menu."
      : result?.status === "unavailable"
        ? "No public video available. " +
          (messages[result.reason] ||
            "The site may require sign-in or use an unsupported format.")
        : "Check the RangeDesk desktop installation and Chrome connection.";
    resize();
    return;
  }
  const label = document.createElement("small");
  const options = document.createElement("div");
  options.className = "qualities";
  const submit = document.createElement("button");
  submit.className = "primary";
  submit.textContent = "Send to RangeDesk";
  let chosen = files[0];
  let audioOnly = false;
  function select(file: PublicFile, sound = false) {
    audioOnly = sound;
    chosen = file;
    label.textContent = "Choose video quality or audio";
    Array.from(options.children).forEach((e, i) =>
      e.setAttribute(
        "aria-pressed",
        String(sound ? i === files.length : files[i] === file),
      ),
    );
    const size = file.bytes / 1048576;
    status.textContent = sound
      ? file.audioUrl
        ? "Audio track only · MP3"
        : "Extract audio as MP3 · " + size.toFixed(2) + " MiB source"
      : file.width +
        " × " +
        file.height +
        " · " +
        (file.audioUrl ? "≈ " : "") +
        size.toFixed(2) +
        " MiB";
    submit.disabled = false;
  }
  for (const f of files) {
    const button = document.createElement("button");
    const lines = Math.min(f.width, f.height);
    button.textContent = (lines === 2160 ? "4K · " : "") + lines + "p";
    button.title = f.width + " × " + f.height;
    button.onclick = () => {
      if (!submit.disabled) select(f);
    };
    options.append(button);
  }
  const audio = document.createElement("button");
  audio.textContent = "Audio only · MP3";
  audio.onclick = () => {
    if (!submit.disabled) select(files.find((f) => f.audioUrl) || chosen, true);
  };
  options.append(audio);
  submit.onclick = async (event) => {
    if (!event.isTrusted || submit.disabled) return;
    if (!current()) {
      status.textContent = "Video changed. Reopen the menu.";
      return;
    }
    submit.disabled = true;
    const sent = await chrome.runtime
      .sendMessage({ action: "publicSend", post, file: chosen, audioOnly })
      .catch(() => null);
    if (sent?.ok) {
      submit.textContent = "Sent to RangeDesk ✓";
      status.textContent = "Review the file in RangeDesk.";
    } else {
      submit.disabled = false;
      status.textContent = "Check your desktop connection and try again.";
    }
    resize();
  };
  box.replaceChildren(label, options, status, submit);
  select(chosen);
  resize();
}
