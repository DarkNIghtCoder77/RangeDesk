// Compiled only into the debug binary for disposable Windows Sandbox checks.
(async () => {
  const call = window.__TAURI_INTERNALS__.invoke,
    delay = (ms) => new Promise((r) => setTimeout(r, ms));
  const stage = (report) => call("smoke_result", { report: "live-" + report });
  const q = (s) => document.querySelector(s);
  const seen = new Set();
  try {
    for (let i = 0; i < 4000; i++) {
      await delay(140);
      if (!q(".incoming")) continue;
      const p = await call("next_proposal");
      if (!p || seen.has(p.requestId)) continue;
      seen.add(p.requestId);
      const url = new URL(p.url);
      const audio =
        p.audioOnly &&
        url.protocol === "https:" &&
        /^(YouTube|Facebook|Instagram) - /.test(p.suggestedName) &&
        /\.(googlevideo\.com|fbcdn\.net|cdninstagram\.com)$/.test(url.hostname);
      const archive =
        url.origin === "https://download.sublimetext.com" &&
        /^sublime_text_build_\d+_x64\.zip$/.test(p.browserName || "") &&
        !p.browserManaged;
      const saveBlob =
        url.origin === "http://127.0.0.1:35769" &&
        p.browserManaged &&
        p.browserName === "Export.txt";
      const testFile =
        (p.streamHeight === 270 &&
          p.url ===
            "https://devstreaming-cdn.apple.com/videos/streaming/examples/img_bipbop_adv_example_ts/master.m3u8") ||
        (p.streamHeight === 360 &&
          p.url ===
            "https://download.tsi.telecom-paristech.fr/gpac/DASH_CONFORMANCE/TelecomParisTech/mp4-live/mp4-live-mpd-AV-NBS.mpd") ||
        archive ||
        (url.hostname === "127.0.0.1" &&
          url.port === "35769" &&
          url.pathname === "/final.bin");
      for (
        let i = 0;
        i < 55 && q(".file-bytes")?.textContent.includes("Checking");
        i++
      )
        await delay(120);
      if (
        audio &&
        (!q(".file-summary strong")?.title.endsWith(".mp3") ||
          q(".output-choice button:last-child")?.getAttribute(
            "aria-pressed",
          ) !== "true")
      )
        throw Error("Incorrect audio preselection");
      await delay(500);
      if (
        p.streamHeight !== undefined &&
        !q(".file-bytes")?.textContent.includes("≈")
      )
        throw Error("Stream size estimate is missing");
      const reportedName = q(".file-summary strong")?.title;
      await stage(
        "review-" +
          JSON.stringify({
            host: url.hostname,
            name: reportedName,
            detected: !!p.browserName,
            managed: !!p.browserManaged,
            audio: !!audio,
          }),
      );
      await delay(2200);
      q(
        audio || testFile || saveBlob
          ? "footer button.primary"
          : "footer button",
      ).click();
      for (let i = 0; i < 160; i++) {
        if (q(".error")) throw Error(q(".error").innerText);
        if (!q(".incoming")) break;
        await delay(120);
      }
      if (audio || testFile) {
        let j;
        for (let i = 0; i < 700; i++) {
          j = (await call("list_downloads")).find(
            (job) => job.request_id === p.requestId,
          );
          if (j && ["completed", "failed", "needs_action"].includes(j.state))
            break;
          await delay(130);
        }
        if (j?.state !== "completed")
          throw Error("Download failed " + j?.error);
        await delay(500);
        await stage(
          "done-" +
            JSON.stringify({
              name: j.name,
              hash: j.hash,
              bytes: j.bytes,
              host: j.host,
            }),
        );
      } else await stage(saveBlob ? "browser" : "canceled");
    }
  } catch (e) {
    await stage("error-" + String(e).slice(0, 180));
  }
})();
