const hostName = "org.rangedesk.desktop";
const fallback =
  "Open RangeDesk and check browser integration. You can still download in your browser.";
function reportProblem() {
  chrome.notifications.create({
    type: "basic",
    title: "RangeDesk unavailable",
    iconUrl: "icon.png",
    message: fallback,
  });
}
function sendLink(
  url: string,
  file?: PublicFile,
  audioOnly = false,
  video = false,
  youtubeId?: string,
  streamHeight?: number,
  estimate?: number,
): Promise<boolean> {
  try {
    const u = new URL(url);
    if (
      !/^https?:$/.test(u.protocol) ||
      u.username ||
      u.password ||
      (streamHeight === undefined && /\.(m3u8|mpd)$/i.test(u.pathname)) ||
      /\.(m4s|ts|cmfv|cmfa)$/i.test(u.pathname) ||
      url.length > 8192
    )
      return Promise.resolve(false);
  } catch {
    return Promise.resolve(false);
  }
  const requestId = crypto.randomUUID();
  return new Promise((resolve) => {
    chrome.runtime.sendNativeMessage(
      hostName,
      {
        version: 1,
        type: "propose_download",
        requestId,
        url,
        ...(streamHeight !== undefined ? { streamHeight } : {}),
        ...(estimate && estimate > 0 && Number.isSafeInteger(estimate)
          ? { sourceBytes: estimate }
          : {}),
        ...(file
          ? {
              suggestedName: file.name,
              audioUrl: file.audioUrl,
              ...(youtubeId ? { youtubeId } : {}),
              sourceBytes: file.bytes,
            }
          : {}),
        ...(audioOnly ? { audioOnly: true } : {}),
        ...(video || file ? { video: true } : {}),
      },
      (result) => {
        if (chrome.runtime.lastError)
          console.warn(
            "RangeDesk native messaging",
            chrome.runtime.lastError.message,
          );
        else if (result?.status === "error")
          console.warn("RangeDesk desktop rejected the request.");
        resolve(
          !chrome.runtime.lastError &&
            result?.requestId === requestId &&
            ["presented", "accepted"].includes(result.status),
        );
      },
    );
  });
}
chrome.runtime.onInstalled.addListener(() => {
  // Retire the optional dynamic registration used before 0.1.9.
  void chrome.scripting
    .getRegisteredContentScripts({ ids: ["rd-players"] })
    .then((scripts) =>
      scripts.length
        ? chrome.scripting.unregisterContentScripts({ ids: ["rd-players"] })
        : undefined,
    )
    .catch(() => {});
  chrome.contextMenus.create({
    id: "send",
    title: "Download with RangeDesk",
    contexts: ["link", "video", "audio"],
    targetUrlPatterns: ["https://*/*", "http://*/*"],
  });
});
chrome.contextMenus.onClicked.addListener(async (info) => {
  if (
    info.menuItemId === "send" &&
    !(await sendLink(info.linkUrl || info.srcUrl || ""))
  )
    reportProblem();
});
function validPublicFile(site: string, file: PublicFile) {
  try {
    const cdn = (raw: string) => {
      const u = new URL(raw);
      if (
        raw.length > 8192 ||
        u.username ||
        u.password ||
        u.port ||
        u.protocol !== "https:"
      )
        return false;
      if (site === "youtube")
        return (
          u.hostname.endsWith(".googlevideo.com") &&
          u.pathname === "/videoplayback"
        );
      return (
        u.pathname.toLowerCase().endsWith(".mp4") &&
        (u.hostname.endsWith(".fbcdn.net") ||
          (site === "instagram" && u.hostname.endsWith(".cdninstagram.com")))
      );
    };
    return (
      typeof file.name === "string" &&
      (file.name.endsWith(".mp4") ||
        (site === "youtube" && file.audioUrl && file.name.endsWith(".webm"))) &&
      [file.width, file.height, file.bytes].every(
        (n) => Number.isSafeInteger(n) && n > 0,
      ) &&
      cdn(file.url) &&
      (!file.audioUrl || (site === "youtube" && cdn(file.audioUrl)))
    );
  } catch {
    return false;
  }
}
chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (sender.id !== chrome.runtime.id) return false;
  const popup = sender.url === chrome.runtime.getURL("popup.html");
  if (
    message?.action === "downloadGesture" &&
    sender.tab?.id !== undefined &&
    !sender.tab.incognito &&
    /^https?:\/\//.test(sender.url || "")
  ) {
    noteGesture(
      sender.tab.id,
      sender.url!,
      message.target,
      message.ignore === true,
    );
    return false;
  }
  if (message?.action === "streamFiles" || message?.action === "streamSend") {
    if (
      !(popup || (sender.tab && /^https?:\/\//i.test(sender.url || ""))) ||
      typeof message.url !== "string" ||
      message.url.length > 8192
    )
      return false;
    try {
      const u = new URL(message.url);
      if (!/^https?:$/.test(u.protocol) || u.username || u.password)
        return false;
    } catch {
      return false;
    }
    if (message.action === "streamSend") {
      if (
        !Number.isInteger(message.height) ||
        message.height < 0 ||
        message.height > 8640
      )
        return false;
      void sendLink(
        message.url,
        undefined,
        message.audioOnly === true,
        true,
        undefined,
        message.height,
        message.bytes,
      ).then((ok) => reply({ ok }));
      return true;
    }
    const requestId = crypto.randomUUID();
    chrome.runtime.sendNativeMessage(
      hostName,
      { version: 1, type: "resolve_stream", requestId, url: message.url },
      (result) => {
        if (chrome.runtime.lastError || result?.requestId !== requestId) {
          reply({
            error:
              "Install the latest RangeDesk desktop and check Chrome setup.",
          });
          return;
        }
        reply({ choices: result.choices, error: result.error });
      },
    );
    return true;
  }
  if (message?.action === "publicFiles" || message?.action === "publicSend") {
    const post = message.post;
    if (
      typeof post !== "string" ||
      !/^https:\/\/www\.(youtube\.com\/watch\?v=[\w-]{11}|facebook\.com\/(watch\/\?v=|reel\/)\d{5,25}|instagram\.com\/(reel|p)\/[\w-]{5,32}\/)$/.test(
        post,
      )
    )
      return false;
    const site = new URL(post).hostname.split(".")[1];
    if (
      !popup &&
      (!sender.tab ||
        !new RegExp(
          "^https://(?:(?:www|m|mobile)\\.)?" + site + "\\.com/",
        ).test(sender.url || ""))
    )
      return false;
    if (message.action === "publicSend") {
      if (!validPublicFile(site, message.file)) return false;
      void sendLink(
        message.file.url,
        message.file,
        message.audioOnly === true,
        true,
        site === "youtube" ? post.slice(-11) : undefined,
      ).then((ok) => reply({ ok }));
      return true;
    }
    const requestId = crypto.randomUUID();
    chrome.runtime.sendNativeMessage(
      hostName,
      { version: 1, type: "resolve_public", requestId, url: post },
      (result) => {
        if (
          chrome.runtime.lastError ||
          result?.requestId !== requestId ||
          result?.status === "helper_error"
        ) {
          reply({ status: "error" });
          return;
        }
        const files: PublicFile[] =
          result.status === "ok" && Array.isArray(result.files)
            ? result.files
                .filter((f: PublicFile) => validPublicFile(site, f))
                .slice(0, 10)
            : [];
        reply({
          status: files.length ? "ok" : "unavailable",
          reason: result.reason,
          files,
        });
      },
    );
    return true;
  }
  if (
    message?.action === "sources" &&
    (popup || (sender.tab && /^https?:\/\//i.test(sender.url || "")))
  ) {
    const params = new URLSearchParams();
    if (["YouTube", "Facebook", "Instagram"].includes(message.site))
      params.set("site", message.site);
    if (message.library === true) {
      params.set("library", "1");
      if (
        typeof message.query === "string" &&
        /^[\p{L}\d ]{1,110}$/u.test(message.query)
      )
        params.set("query", message.query);
    }
    void chrome.tabs
      .create({ url: chrome.runtime.getURL("sources.html") + "#" + params })
      .then(
        () => reply({ ok: true }),
        () => reply({ ok: false }),
      );
    return true;
  }
  if (
    message?.action === "player" &&
    (popup || (sender.tab && /^https?:\/\//i.test(sender.url || ""))) &&
    typeof message.url === "string"
  ) {
    if (message.direct === true && sender.tab?.id !== undefined)
      gestures.delete(sender.tab.id);
    void sendLink(
      message.url,
      undefined,
      message.audioOnly === true,
      message.video === true,
    ).then((ok) => reply({ ok }));
    return true;
  }
  if (
    (!popup &&
      sender.url?.split("#", 1)[0] !== chrome.runtime.getURL("sources.html")) ||
    !Array.isArray(message?.links) ||
    message.links.length > 64
  )
    return false;
  void (async () => {
    let count = 0;
    for (const link of message.links)
      if (typeof link === "string" && (await sendLink(link))) count++;
    reply({ count });
  })();
  return true;
});

// Chrome's filename event runs after JavaScript and the network redirect chain.
// It also runs for unrelated downloads. Require a recent plain page click, and
// consume it once. No download history or URLs are stored in extension storage.
type Gesture = { from: string; target?: string; at: number };
const gestures = new Map<number, Gesture>();
function httpOrigin(raw: unknown) {
  if (typeof raw !== "string") return;
  try {
    const u = new URL(raw);
    if (/^https?:$/.test(u.protocol) && !u.username && !u.password)
      return u.origin;
  } catch {
    return;
  }
}
function noteGesture(
  tab: number,
  raw: string,
  target: unknown,
  ignore: boolean,
) {
  const from = httpOrigin(raw);
  const now = Date.now();
  for (const [id, g] of gestures)
    if (now - g.at > 20000 || id === tab) gestures.delete(id);
  if (!from || ignore) return;
  gestures.set(tab, { from, target: httpOrigin(target), at: now });
  setTimeout(() => {
    if (gestures.get(tab)?.at === now) gestures.delete(tab);
  }, 20000);
}
function takeGesture(item: chrome.downloads.DownloadItem) {
  const ref = httpOrigin(item.referrer);
  const first = httpOrigin(item.url);
  const blob = item.url?.startsWith("blob:")
    ? httpOrigin(item.url.slice(5))
    : undefined;
  for (const [tab, g] of Array.from(gestures).reverse()) {
    const age = Date.now() - g.at;
    if (age < 0 || age > 20000 || Date.parse(item.startTime) + 500 < g.at)
      continue;
    if (blob && blob !== g.from) continue;
    // Without a referrer, require a known origin match. Never claim an
    // unrelated browser download merely because it followed a recent click.
    const inline = item.url.startsWith("data:") && age <= 2000;
    if (
      ref
        ? ref !== g.from && ref !== g.target
        : first !== g.from && first !== g.target && !blob && !inline
    )
      continue;
    gestures.delete(tab);
    return g;
  }
}
function browserProposal(item: chrome.downloads.DownloadItem, g: Gesture) {
  const raw = item.finalUrl || item.url;
  const local = /^(?:data|blob):/i.test(raw);
  if (
    !local &&
    (!httpOrigin(raw) || !httpOrigin(item.url) || raw.length > 8192)
  )
    return;
  const u = new URL(local ? g.from : raw);
  if (item.url.startsWith("https:") && u.protocol === "http:") return;
  if (/\.(m3u8|mpd|m4s)$/i.test(u.pathname)) return;
  const name = (item.filename || "").split(/[\\/]/).pop()?.trim();
  if (
    !name ||
    name === "." ||
    name === ".." ||
    /[<>:"|?*\x00-\x1f\u202a-\u202e\u2066-\u2069]/.test(name)
  )
    return;
  u.hash = "";
  return {
    version: 1,
    type: "propose_download",
    requestId: crypto.randomUUID(),
    url: u.href,
    browserName: name,
    browserManaged: local,
    ...(Number.isSafeInteger(item.totalBytes) && item.totalBytes > 0
      ? { sourceBytes: item.totalBytes }
      : {}),
  };
}
async function reviewDownload(item: chrome.downloads.DownloadItem) {
  const g = takeGesture(item);
  if (!g) return;
  const p = browserProposal(item, g);
  if (
    !p ||
    (await chrome.storage.local.get("captureDownloads")).captureDownloads ===
      false
  )
    return;
  let paused = false;
  try {
    // Chrome holds the filename callback until suggest() runs. Also pause the
    // network transfer, so the browser won't fetch a second copy during review.
    await chrome.downloads.pause(item.id);
    paused = true;
    const result = await new Promise<
      { status: string; requestId: string } | undefined
    >((resolve) => {
      chrome.runtime.sendNativeMessage(hostName, p, (reply) => {
        resolve(chrome.runtime.lastError ? undefined : reply);
      });
    });
    if (
      result?.requestId === p.requestId &&
      ["presented", "accepted", "declined"].includes(result.status)
    ) {
      // A user cancellation also discards Chrome's original request.
      await chrome.downloads.cancel(item.id);
      paused = false;
    }
  } finally {
    if (paused) await chrome.downloads.resume(item.id).catch(() => {});
  }
}
chrome.downloads?.onDeterminingFilename?.addListener((item, suggest) => {
  if (
    item.state !== "in_progress" ||
    item.paused ||
    item.incognito ||
    item.byExtensionId ||
    (item.danger && item.danger !== "safe") ||
    !gestures.size
  ) {
    suggest();
    return;
  }
  void reviewDownload(item)
    .catch(() => {})
    .finally(() => suggest());
  return true;
});
