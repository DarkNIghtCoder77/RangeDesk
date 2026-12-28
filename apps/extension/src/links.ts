// Only intercept ordinary clicks on links with an explicit download signal.
// Leave application navigation, modified clicks and browser-only URLs alone.
function downloadLink(raw: string, explicit: boolean) {
  try {
    const url = new URL(raw);
    if (
      !/^https?:$/.test(url.protocol) ||
      url.username ||
      url.password ||
      url.href.length > 8192 ||
      /\.(?:m3u8|mpd|m4s)$/i.test(url.pathname)
    )
      return;
    const video = /\.(?:mp4|mkv|mov|webm|avi|ogv|m4v|wmv|flv|mpg|mpeg)$/i.test(
      url.pathname,
    );
    if (
      !explicit &&
      !video &&
      !/\.(?:exe|msi|msix|msixbundle|appx|apk|deb|rpm|dmg|appimage|iso|bin|zip|rar|tar|gz|tgz|bz2|xz|7z|zst|mp3|flac|ogg|m4a|aac|wav|opus|pdf|xlsx?|csv|docx?|pptx?|epub|png|jpe?g|gif|webp|bmp)$/i.test(
        url.pathname,
      )
    )
      return;
    url.hash = "";
    return { url: url.href, video };
  } catch {
    return;
  }
}
(() => {
  const scope = globalThis as typeof globalThis & { rdLinks?: boolean };
  if (scope.rdLinks) return;
  scope.rdLinks = true;
  let changed = false;
  let enabled = false;
  void chrome.storage.local
    .get("captureDownloads")
    .then((s) => {
      if (!changed) enabled = s.captureDownloads !== false;
    })
    .catch(() => {});
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && changes.captureDownloads) {
      changed = true;
      enabled = changes.captureDownloads.newValue !== false;
    }
  });
  // A button may run JavaScript, navigate through a redirect or create a
  // temporary file. Remember one trusted gesture without reading the page body.
  if (chrome.runtime.getManifest?.().permissions?.includes("downloads")) {
    window.addEventListener(
      "click",
      (event) => {
        if (
          !enabled ||
          !event.isTrusted ||
          event.button !== 0 ||
          !chrome.runtime?.id
        )
          return;
        const ignore =
          event.ctrlKey || event.shiftKey || event.altKey || event.metaKey;
        const target = event
          .composedPath()
          .find(
            (el): el is HTMLAnchorElement => el instanceof HTMLAnchorElement,
          );
        void chrome.runtime
          .sendMessage({
            action: "downloadGesture",
            ignore,
            target: target?.origin,
          })
          .catch(() => {});
      },
      true,
    );
  }
  window.addEventListener("click", (event) => {
    if (
      !enabled ||
      !event.isTrusted ||
      event.defaultPrevented ||
      event.button !== 0 ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey ||
      event.metaKey ||
      !chrome.runtime?.id
    )
      return;
    const link = event
      .composedPath()
      .find((el): el is HTMLAnchorElement => el instanceof HTMLAnchorElement);
    if (
      !link ||
      !link.hasAttribute("href") ||
      link.isContentEditable ||
      link.getAttribute("href")?.trim().startsWith("#")
    )
      return;
    const explicit = link.hasAttribute("download");
    const file = downloadLink(link.href, explicit);
    if (!file) return;
    event.preventDefault();
    // Preserve browser behavior if the desktop app cannot accept the request.
    const fallback = document.createElement("a");
    fallback.href = link.href;
    fallback.target = link.target;
    fallback.referrerPolicy = link.referrerPolicy;
    fallback.rel = link.rel + " noopener";
    if (explicit) fallback.download = link.download;
    void chrome.runtime
      .sendMessage({ action: "player", direct: true, ...file })
      .then(
        (result) => {
          if (!result?.ok) fallback.click();
        },
        () => fallback.click(),
      );
  });
})();
