// Debug-only guest UI driver. Runs against the loopback fixture in quick-add-guest.cjs.
(async () => {
  const call = window.__TAURI_INTERNALS__.invoke;
  const delay = (ms) => new Promise((r) => setTimeout(r, ms));
  const q = (s) => document.querySelector(s);
  async function waitFor(check) {
    for (let i = 0; i < 300; i++) {
      if (check()) return;
      await delay(100);
    }
    throw Error(
      "Confirmation timed out " + document.body.innerText.slice(0, 160),
    );
  }
  async function stage(report) {
    await delay(650);
    await call("smoke_result", { report });
    await delay(1750);
  }
  try {
    await waitFor(
      () =>
        q(".file-summary")?.textContent.includes("StudioSetup.exe") &&
        q(".file-bytes")?.textContent.includes("MiB"),
    );
    if (
      !q(".file-summary").textContent.includes("Windows application") ||
      q(".file-bytes").textContent !== "42.50 MiB"
    )
      throw Error("Incorrect file metadata");
    await stage("installer");
    q("footer button").click();
    await waitFor(() => !q(".incoming"));
    await call("smoke_result", { report: "audio-ready" });
    await waitFor(
      () =>
        q(".file-summary")?.textContent.includes("demo-360p.mp3") &&
        q(".file-bytes")?.textContent.includes("iB"),
    );
    if (
      q(".output-choice button:last-child").getAttribute("aria-pressed") !==
      "true"
    )
      throw Error("MP3 not preselected");
    if (q(".incoming-body").scrollHeight > q(".incoming-body").clientHeight)
      throw Error("Unexpected dialog overflow");
    await stage("audio");
    q(".output-choice button").click();
    await waitFor(() =>
      q(".file-summary")?.textContent.includes("demo-360p.mp4"),
    );
    await stage("movie");
    q(".output-choice button:last-child").click();
    await delay(180);
    q("button.primary").click();
    await waitFor(() => !q(".incoming"));
  } catch (error) {
    await call("smoke_result", {
      report: JSON.stringify({ error: String(error) }),
    });
  }
})();
