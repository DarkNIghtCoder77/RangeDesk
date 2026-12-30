(() => {
  const status = document.querySelector("#status")!;
  const box = document.querySelector("main")!;
  const batch = document.querySelector<HTMLButtonElement>("#send")!;
  const media = document.querySelector<HTMLButtonElement>("#media")!;
  const links = document.querySelector<HTMLButtonElement>("#links")!;
  const toggle = document.querySelector<HTMLInputElement>("#buttons")!;
  const hint = document.querySelector("#hint")!;
  let context = { site: "", words: "", nasa: false };
  const sources = document.querySelector<HTMLButtonElement>("#sources")!;
  sources.onclick = () => {
    void chrome.runtime.sendMessage({
      action: "sources",
      site: context.site,
      library: context.nasa,
      query: context.words,
    });
  };
  let mode = true,
    revision = 0;
  async function active() {
    const [tab] = await chrome.tabs.query({
      active: true,
      currentWindow: true,
    });
    if (tab?.id === undefined) throw Error();
    return tab.id;
  }
  async function send(urls: string[], btn: HTMLButtonElement) {
    if (!urls.length || urls.length > 64) {
      status.textContent = "Select between 1 and 64 links.";
      return;
    }
    btn.disabled = true;
    const result = await chrome.runtime
      .sendMessage({ links: urls })
      .catch(() => null);
    status.textContent =
      result?.count === urls.length
        ? "Review in RangeDesk before downloading."
        : (result?.count || 0) +
          " of " +
          urls.length +
          " sent. Check Chrome setup in RangeDesk or download in your browser.";
    btn.disabled = false;
  }
  function showPlayer(player: ReturnType<typeof scanPage>["players"][number]) {
    const item = document.createElement("article"),
      meta = document.createElement("small"),
      name = document.createElement("b");
    const first = player.choices[0];
    meta.textContent =
      player.kind + (first ? " · " + new URL(first.url).host : "");
    name.textContent = player.title;
    item.append(meta, name);
    if (player.post) {
      const post = player.post;
      const check = document.createElement("button"),
        content = document.createElement("section");
      check.textContent = "Show video qualities";
      check.className = "primary";
      check.onclick = () =>
        void publicPicker(
          post,
          content,
          () => item.isConnected,
          () => {},
        );
      content.append(check);
      item.append(content);
      box.append(item);
      return;
    }
    if (player.streams?.length) {
      const streams = player.streams;
      const show = document.createElement("button"),
        content = document.createElement("section");
      show.textContent = "Show " + streams[0].kind + " qualities";
      show.onclick = () =>
        void streamPicker(
          streams,
          content,
          () => item.isConnected,
          () => {},
        );
      content.append(show);
      item.append(content);
      box.append(item);
      return;
    }
    if (!first) {
      const p = document.createElement("p");
      p.textContent = player.unavailable;
      item.append(p);
    } else {
      const row = document.createElement("div"),
        pick = document.createElement("select"),
        btn = document.createElement("button");
      pick.setAttribute("aria-label", "Quality for " + player.title);
      player.choices.forEach((c, i) =>
        pick.add(new Option(c.label, String(i))),
      );
      if (player.kind === "Video")
        pick.add(new Option("Audio only · MP3", "audio"));
      btn.className = "primary";
      btn.textContent = "Download";
      btn.onclick = async () => {
        if (pick.value !== "audio")
          return send([player.choices[pick.selectedIndex].url], btn);
        btn.disabled = true;
        const sent = await chrome.runtime
          .sendMessage({
            action: "player",
            video: true,
            audioOnly: true,
            url: first.url,
          })
          .catch(() => null);
        status.textContent = sent?.ok
          ? "Review audio in RangeDesk."
          : "Check Chrome setup in RangeDesk.";
        btn.disabled = false;
      };
      row.append(pick, btn);
      item.append(row);
    }
    box.append(item);
  }
  async function load(video: boolean) {
    mode = video;
    const step = ++revision;
    media.setAttribute("aria-pressed", String(video));
    links.setAttribute("aria-pressed", String(!video));
    box.replaceChildren();
    batch.hidden = true;
    status.textContent = "Reading this tab…";
    try {
      const tabId = await active();
      const results = await chrome.scripting.executeScript({
        target: { tabId, allFrames: toggle.checked },
        func: scanPage,
      });
      if (step !== revision) return;
      const first =
        results.find((r) => r.frameId === 0)?.result || results[0]?.result;
      context = {
        site: first?.site || "",
        words: first?.words || "",
        nasa: !!first?.nasa,
      };
      sources.textContent = context.nasa
        ? "NASA library or owner links"
        : "Use owner download links";
      const players = results
        .flatMap((r) => r.result?.players || [])
        .filter(
          (p, i, items) =>
            !p.post || items.findIndex((other) => other.post === p.post) === i,
        )
        .slice(0, 80);
      const urls = [
        ...new Set(results.flatMap((r) => r.result?.links || [])),
      ].slice(0, 250);
      if (video) {
        players.forEach(showPlayer);
        status.textContent = players.length
          ? players.some((p) => p.choices.length || p.post || p.streams?.length)
            ? "Choose an available file to review in RangeDesk."
            : "No direct video file. Check other sources below."
          : "No media found. Start the player, then rescan.";
      } else {
        for (const raw of urls) {
          const u = new URL(raw),
            label = document.createElement("label"),
            input = document.createElement("input");
          input.type = "checkbox";
          input.value = raw;
          label.append(input, u.host + u.pathname);
          box.append(label);
        }
        batch.hidden = !urls.length;
        status.textContent = urls.length
          ? "Choose up to 64 links for review."
          : "No direct links found.";
      }
    } catch {
      if (step === revision)
        status.textContent = "Open a regular web page to find media and links.";
    }
  }
  batch.onclick = () =>
    send(
      [...box.querySelectorAll<HTMLInputElement>("input:checked")].map(
        (i) => i.value,
      ),
      batch,
    );
  media.onclick = () => load(true);
  links.onclick = () => load(false);
  document.querySelector<HTMLButtonElement>("#refresh")!.onclick = () =>
    load(mode);
  const capture = document.querySelector<HTMLInputElement>("#capture");
  const captureHint = document.querySelector<HTMLElement>("#capture-hint");
  if (
    captureHint &&
    chrome.runtime.getManifest?.().permissions?.includes("downloads")
  )
    captureHint.hidden = false;
  if (capture) {
    capture.onchange = async () => {
      capture.disabled = true;
      try {
        await chrome.storage.local.set({ captureDownloads: capture.checked });
      } catch {
        capture.checked = !capture.checked;
        hint.textContent = "Could not save your preference.";
      } finally {
        capture.disabled = false;
      }
    };
    void chrome.storage.local
      .get("captureDownloads")
      .then((p) => {
        capture.checked = p.captureDownloads !== false;
        capture.disabled = false;
      })
      .catch(() => {
        hint.textContent = "Could not read your preference.";
      });
  }
  const display = (on: boolean) => {
    toggle.checked = on;
    hint.textContent = on
      ? "Automatic on allowed sites. Reload tabs opened before installation."
      : "Off. You can still scan the current tab manually.";
  };
  toggle.onchange = async () => {
    toggle.disabled = true;
    const on = toggle.checked;
    try {
      await chrome.storage.local.set({ playerButtons: on });
      display(on);
    } catch {
      toggle.checked = !on;
      hint.textContent = "Could not save your preference.";
    } finally {
      toggle.disabled = false;
    }
  };
  void chrome.storage.local
    .get("playerButtons")
    .then(({ playerButtons }) => {
      display(playerButtons !== false);
      toggle.disabled = false;
    })
    .catch(() => {
      hint.textContent = "Could not read your preference.";
    })
    .finally(() => load(true));
})();
