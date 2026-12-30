// Isolated-world player controls. Never send a URL without a trusted user action.
(() => {
  const world = globalThis as typeof globalThis & { rdStop?: () => void };
  const scope = world as typeof world & { rdWatching?: boolean };
  if (scope.rdWatching) return;
  scope.rdWatching = true;
  let changed = false;
  const apply = (on: boolean) => {
    if (!on) world.rdStop?.();
    else if (!world.rdStop && chrome.runtime?.id) start();
  };
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "local" || !changes.playerButtons) return;
    changed = true;
    apply(changes.playerButtons.newValue !== false);
  });
  void chrome.storage.local
    .get("playerButtons")
    .then(({ playerButtons }) => {
      if (!changed) apply(playerButtons !== false);
    })
    .catch(() => {});
  function start() {
    let page = location.href,
      since = 0;
    const resources: { url: string; type: string }[] = [];
    function resetPage() {
      if (page !== location.href) {
        resources.length = 0;
        page = location.href;
        since = performance.now();
      }
    }
    const requests =
      typeof PerformanceObserver === "undefined"
        ? null
        : new PerformanceObserver((batch) => {
            resetPage();
            for (const entry of batch.getEntries()) {
              const type =
                (entry as PerformanceResourceTiming & { contentType?: string })
                  .contentType || "";
              if (
                entry.name.length > 8192 ||
                !(
                  /mpegurl|dash\+xml|video\/(?:mp4|webm)/i.test(type) ||
                  /\.(mpd|m3u8|mp4|webm|mov|m4v)(?:[?#]|$)/i.test(entry.name)
                )
              )
                continue;
              if (
                resources.length < 80 &&
                !resources.some((r) => r.url === entry.name)
              )
                resources.push({ url: entry.name, type });
            }
          });
    requests?.observe({ type: "resource", buffered: true });
    const root = document.createElement("rangedesk-download");
    root.style.cssText =
      "all:initial!important;position:fixed!important;inset:0!important;z-index:2147483646!important;pointer-events:none!important;display:block!important";
    const shadow = root.attachShadow({ mode: "closed" });
    const styles = document.createElement("style");
    styles.textContent =
      ".rd{position:absolute;text-align:right;font:13px/1.45 system-ui;color:#192642;pointer-events:none;color-scheme:light}" +
      "button,select{cursor:pointer;border:0;font:600 13px system-ui;border-radius:7px;padding:8px 12px;background:#1558d6;color:white;pointer-events:auto}" +
      "button:hover{background:#1044ab}button:disabled{opacity:.6}button:first-child{box-shadow:0 1px 5px #00123044;border:1px solid #ffffff55}" +
      "section{margin-top:6px;box-sizing:border-box;width:min(244px,92vw);text-align:left;background:white;border:1px solid #cbd5e1;border-radius:12px;padding:14px;box-shadow:0 6px 26px #12274444;pointer-events:auto}" +
      "section .alt{margin-top:9px;background:#ecf2ff;color:#15499f}section .alt:hover{background:#dbe7ff}" +
      "section strong{display:block;font-size:14px;margin-bottom:8px}section small{font:12px system-ui;color:#566984}.qualities{display:flex;flex-wrap:wrap;gap:5px;margin-top:7px}.qualities button{width:auto;padding:5px 9px;background:#eef4ff;color:#234574;border:1px solid #e2ebfa;box-shadow:none}.qualities button[aria-pressed=true]{color:#144fd0;background:#edf3ff;border-color:#1558d6}.primary{margin-top:10px}.primary:disabled{background:#087559;opacity:1}" +
      "select{display:block;width:100%;color:#182744;border:1px solid #c6d6ef;background:#f3f7fe;margin:10px 0}section button{width:100%}p{margin:8px 0 0;color:#4a5b74}";
    shadow.append(styles);
    document.documentElement.append(root);
    const slots = new Map<HTMLMediaElement, HTMLDivElement>();
    function add(el: HTMLMediaElement) {
      const wrap = document.createElement("div"),
        button = document.createElement("button"),
        panel = document.createElement("section");
      wrap.className = "rd";
      button.textContent = "↓ Download";
      button.title = "Download with RangeDesk";
      panel.hidden = true;
      button.setAttribute("aria-expanded", "false");
      function close() {
        panel.hidden = true;
        button.setAttribute("aria-expanded", "false");
      }
      wrap.onkeydown = (e) => {
        if (e.key === "Escape") {
          close();
          button.focus();
        }
      };
      button.onclick = (e) => {
        if (!e.isTrusted) return;
        if (!panel.hidden) {
          close();
          return;
        }
        resetPage();
        const scan = scanPage(el, resources, since);
        const player = scan.players[0];
        panel.hidden = false;
        button.setAttribute("aria-expanded", "true");
        const heading = document.createElement("strong"),
          note = document.createElement("p");
        heading.textContent = "RangeDesk · " + player.kind;
        panel.replaceChildren(heading);
        const post = player.post;
        if (post) {
          heading.textContent = "RangeDesk · " + scan.site;
          const content = document.createElement("div");
          panel.append(content);
          const current = () =>
            el.isConnected && scanPage(el).players[0]?.post === post;
          void publicPicker(post, content, current, layout);
          layout();
          return;
        }
        if (player.streams?.length) {
          const content = document.createElement("div");
          panel.append(content);
          heading.textContent = "RangeDesk · " + player.streams[0].kind;
          const source = el.currentSrc;
          const opened = location.href;
          void streamPicker(
            player.streams,
            content,
            (url) =>
              el.isConnected &&
              opened === location.href &&
              el.currentSrc === source &&
              !!scanPage(el, resources, since).players[0].streams?.some(
                (s) => s.url === url,
              ),
            layout,
          );
          layout();
          return;
        }
        if (player.choices.length) {
          const pick = document.createElement("select"),
            send = document.createElement("button");
          pick.setAttribute("aria-label", "Choose quality");
          player.choices.forEach((c, i) =>
            pick.add(new Option(c.label, String(i))),
          );
          if (player.kind === "Video")
            pick.add(new Option("Audio only · MP3", "audio"));
          send.textContent = "Send to RangeDesk";
          send.onclick = async (event) => {
            if (!event.isTrusted) return;
            const audioOnly = pick.value === "audio";
            const url = player.choices[audioOnly ? 0 : pick.selectedIndex]?.url;
            if (
              !url ||
              !scanPage(el, resources, since).players[0].choices.some(
                (c) => c.url === url,
              )
            ) {
              note.textContent = "Source changed. Reopen this menu.";
              return;
            }
            send.disabled = true;
            try {
              const result = await chrome.runtime.sendMessage({
                action: "player",
                audioOnly,
                video: player.kind === "Video",
                url,
              });
              note.textContent = result?.ok
                ? "Review in RangeDesk."
                : "Check Chrome setup in RangeDesk.";
            } catch {
              note.textContent = "Reopen the page and check Chrome setup.";
            } finally {
              send.disabled = false;
            }
          };
          panel.append(pick, send);
        } else note.textContent = player.unavailable;
        panel.append(note);
        if (
          player.kind === "Video" &&
          (!player.choices.length || scan.nasa || scan.site)
        ) {
          function open(label: string, library: boolean) {
            const b = document.createElement("button");
            b.textContent = label;
            b.className = "alt";
            b.onclick = async (event) => {
              if (!event.isTrusted) return;
              const res = await chrome.runtime
                .sendMessage({
                  action: "sources",
                  site: scan.site,
                  library,
                  query: library ? scan.words : "",
                })
                .catch(() => null);
              if (!res?.ok)
                note.textContent =
                  "Reopen the extension to check a direct link.";
            };
            panel.append(b);
          }
          if (scan.nasa) open("Find copy in NASA library", true);
          open("Use owner download link", false);
        }
        layout();
      };
      wrap.append(button, panel);
      shadow.append(wrap);
      slots.set(el, wrap);
      observer.observe(el);
    }
    function layout() {
      for (const [el, wrap] of slots) {
        const r = el.getBoundingClientRect();
        const clip = Math.min(innerWidth, r.right) - Math.max(0, r.left);
        const v = Math.min(innerHeight, r.bottom) - Math.max(0, r.top);
        const style = getComputedStyle(el);
        wrap.hidden =
          clip < 125 ||
          v < (el.localName === "audio" ? 26 : 60) ||
          style.visibility !== "visible" ||
          style.opacity === "0";
        if (wrap.hidden) continue;
        wrap.style.right = Math.max(6, innerWidth - r.right + 8) + "px";
        let top =
          el.localName === "audio" && r.top >= 44 ? r.top - 40 : r.top + 8;
        // YouTube moves a paused <video> offscreen while its poster is visible.
        if (r.top < 0) {
          const poster = el.closest("#movie_player")?.getBoundingClientRect();
          if (poster && poster.top >= 0 && poster.height >= 100)
            top = poster.top + 8;
        }
        wrap.style.top =
          Math.max(4, Math.min(top, innerHeight - wrap.offsetHeight - 6)) +
          "px";
      }
    }
    let frame = 0,
      dirty = true;
    function refresh() {
      frame = 0;
      if (!chrome.runtime?.id) {
        stop();
        return;
      }
      if (dirty) {
        dirty = false;
        const nodes = new Set(
          Array.from(
            document.querySelectorAll<HTMLMediaElement>("video,audio"),
          ).slice(0, 40),
        );
        function shadows(root: Document | ShadowRoot, depth: number) {
          if (depth > 3 || nodes.size >= 40) return;
          let visited = 0;
          for (const el of root.querySelectorAll("*")) {
            if (++visited > 1800) break;
            if (!el.shadowRoot) continue;
            changes.observe(el.shadowRoot, { childList: true, subtree: true });
            for (const player of el.shadowRoot.querySelectorAll<HTMLMediaElement>(
              "video,audio",
            ))
              if (nodes.size < 40) nodes.add(player);
            shadows(el.shadowRoot, depth + 1);
          }
        }
        shadows(document, 0);
        for (const [el, wrap] of slots)
          if (!nodes.has(el)) {
            observer.unobserve(el);
            wrap.remove();
            slots.delete(el);
          }
        for (const el of nodes) if (!slots.has(el)) add(el);
      }
      layout();
    }
    function schedule() {
      if (!frame) frame = requestAnimationFrame(refresh);
    }
    const observer = new ResizeObserver(schedule);
    const changes = new MutationObserver(() => {
      dirty = true;
      schedule();
    });
    changes.observe(document.documentElement, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["src", "hidden", "class"],
    });
    function onMessage(msg: { action?: string }) {
      if (msg?.action === "stop-overlay") stop();
    }
    function stop() {
      requests?.disconnect();
      resources.length = 0;
      changes.disconnect();
      observer.disconnect();
      cancelAnimationFrame(frame);
      removeEventListener("scroll", schedule, true);
      removeEventListener("resize", schedule);
      root.remove();
      slots.clear();
      delete world.rdStop;
      if (chrome.runtime?.id)
        chrome.runtime.onMessage.removeListener(onMessage);
    }
    chrome.runtime.onMessage.addListener(onMessage);
    addEventListener("scroll", schedule, true);
    addEventListener("resize", schedule);
    world.rdStop = stop;
    refresh();
  }
})();
