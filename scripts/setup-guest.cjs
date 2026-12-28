// In mixed mode the host checks playback, then deletes the copied videos in finally.
const { spawn, execFileSync } = require("node:child_process");
const fs = require("node:fs"),
  crypto = require("node:crypto"),
  path = require("node:path");
const { setTimeout: wait } = require("node:timers/promises");
if (process.env.USERNAME?.toLowerCase() !== "wdagutilityaccount")
  throw Error("Sandbox only");
const out = "C:/TestOutput/",
  input = "C:/TestInput/",
  rd = "C:/rd/",
  profile = "C:\\rd\\profile";
const log = (x) => fs.appendFileSync(out + "result.log", String(x) + "\n");
const chrome = path.join(
  process.env.LOCALAPPDATA,
  "Google",
  "Chrome",
  "Application",
);
const ff = input + "ffmpeg.exe";
const mixed = process.argv.includes("--mixed");
async function verifyVideos(report) {
  const checks = [];
  for (const j of report.jobs)
    log([j.name, j.state, j.bytes, j.error].join(" "));
  if (report.issue) log(report.issue.slice(0, 320));
  if (
    report.jobs.length !== 4 ||
    report.jobs.some((j) => j.state !== "completed")
  )
    throw Error("Not all four videos completed");
  for (const link of report.links) {
    // Ask the video helper for the full set, independently of Batch Add.
    const helper = rd + "video-helper/";
    const choices = JSON.parse(
      execFileSync(
        helper + "python.exe",
        [
          "-I",
          "-B",
          "-S",
          "-c",
          "import discover,sys,video,json; print(json.dumps(video.public_files(discover.public_post(sys.stdin.read()))))",
        ],
        {
          cwd: helper,
          input: link,
          encoding: "utf8",
          timeout: 60000,
          windowsHide: true,
        },
      ),
    );
    if (!choices.files?.length)
      throw Error("Quality check unavailable for " + link);
    const ranked = choices.files.sort(
      (a, b) => Math.min(b.width, b.height) - Math.min(a.width, a.height),
    );
    const top = ranked[0];
    const j = report.jobs.find(
      (job) => job.name === top.name.replace(/\.webm$/, ".mp4"),
    );
    if (
      !j ||
      path.basename(j.name) !== j.name ||
      checks.some((c) => c.name === j.name)
    )
      throw Error("Missing or repeated highest resolution for " + link);
    const file = path.join(profile, j.name);
    const digest = crypto.createHash("sha256");
    for await (const chunk of fs.createReadStream(file)) digest.update(chunk);
    const sha256 = digest.digest("hex"),
      bytes = fs.statSync(file).size;
    if (j.hash !== sha256 || bytes !== Number(j.size))
      throw Error("Size/hash mismatch");
    const decode = require("node:child_process").spawnSync(
      ff,
      [
        "-nostdin",
        "-nostats",
        "-v",
        "info",
        "-xerror",
        "-protocol_whitelist",
        "file",
        "-i",
        file,
        "-map",
        "0:v:0",
        "-map",
        "0:a:0",
        "-af", "volumedetect",
        "-vf", "blackdetect=d=1",
        "-f",
        "null",
        "-",
      ],
      { encoding: "utf8", windowsHide: true, timeout: 160000 },
    );
    const dims = decode.stderr?.match(/Video: [^\n]*?\b(\d{3,5})x(\d{3,5})\b/);
    if (
      !decode.stderr.includes("Video: h264") ||
      !decode.stderr.includes("Audio: aac") ||
      decode.status !== 0 ||
      !dims ||
      +dims[1] !== top.width ||
      +dims[2] !== top.height
    )
      throw Error(
        "AV check failed " + j.name + " " + decode.stderr?.slice(-480),
      );
    const peak=decode.stderr.match(/max_volume: ([-.\d]+) dB/);
    if(!peak || Number(peak[1]) < -85) throw Error("Audio silent " + j.name);
    fs.copyFileSync(file, out + j.name);
    fs.unlinkSync(file);
    if (fs.existsSync(file)) throw Error("Video cleanup failed");
    const qualities = ranked.map((f) => Math.min(f.width, f.height));
    checks.push({
      link,
      name: j.name,
      verifiedQualities: qualities,
      width: top.width,
      height: top.height,
      bytes,
      sha256,
      peakBytesPerSecond: report.peak[j.name],
      codecs: "H.264 / AAC",
      peakDb:Number(peak[1]),
      videoAndAudioDecoded: true,
      deleted: true,
    });
    log(
      j.name +
        " offered " +
        qualities.join(", ") +
        " decoded, verified and removed",
    );
  }
  fs.writeFileSync(out + "verification.json", JSON.stringify(checks, null, 2));
  log("PASS mixed");
}
async function test() {
  fs.mkdirSync(profile, { recursive: true });
  for (const name of [
    "rangedesk.exe",
    "rangedesk-host.exe",
    "WebView2Loader.dll",
    "chrome-extension",
    "Chrome-setup.html",
    "video-helper",
  ]) {
    fs.cpSync(input + name, rd + name, { recursive: true });
  }
  if (!mixed) {
    fs.mkdirSync(chrome, { recursive: true });
    execFileSync("tar.exe", ["-xf", input + "chrome-test.tar", "-C", chrome]);
  }
  const env = {
    ...process.env,
    RANGEDESK_SMOKE: profile,
    RANGEDESK_SOURCE: mixed ? "mixed-guest" : "batch-guest",
    WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS:
      "--disable-background-timer-throttling --disable-renderer-backgrounding --disable-backgrounding-occluded-windows",
  };
  const app = spawn(rd + "rangedesk.exe", [], {
    cwd: rd,
    windowsHide: true,
    stdio: "ignore",
    env,
  });
  const shots = new Set(),
    marker = rd + "profile/stage.txt";
  for (let n = 0; n < (mixed ? 9000 : 1500) && app.exitCode === null; n++) {
    await wait(100);
    if (!fs.existsSync(marker)) continue;
    const stage = fs.readFileSync(marker, "utf8");
    if (
      ![
        "paste",
        "review",
        "complete",
        "guide",
        "chrome",
        "active",
        "checking",
      ].includes(stage) ||
      shots.has(stage)
    )
      continue;
    execFileSync(
      ff,
      [
        "-loglevel",
        "error",
        "-f",
        "gdigrab",
        "-draw_mouse",
        "0",
        "-i",
        "desktop",
        "-frames:v",
        "1",
        "-y",
        out + stage + ".png",
      ],
      { windowsHide: true },
    );
    shots.add(stage);
    // Only pre-launch the disposable test browser after capturing the desktop.
    if (stage === "guide") {
      spawn(
        path.join(chrome, "chrome.exe"),
        [
          "--no-first-run",
          "--no-default-browser-check",
          "--disable-background-networking",
          "about:blank",
        ],
        { stdio: "ignore", windowsHide: true },
      ).unref();
    }
  }
  if (app.exitCode === null) app.kill();
  const report = JSON.parse(
    fs.readFileSync(rd + "profile/result.json", "utf8"),
  );
  if (report.error) throw Error(report.error);
  if (mixed) {
    if (!shots.has("paste") || !shots.has("complete"))
      throw Error("Missing screenshots");
    return verifyVideos(report);
  }
  log(report.connection);
  const hashes = [];
  for (const j of report.jobs) {
    if (!/^[\w-]+\.(txt|csv)$/.test(j.name)) throw Error("Unexpected file");
    const f = rd + "profile/" + j.name;
    const hash = crypto
      .createHash("sha256")
      .update(fs.readFileSync(f))
      .digest("hex");
    if (hash !== j.hash) throw Error("Hash mismatch");
    hashes.push({ name: j.name, bytes: Number(j.bytes), sha256: hash });
    fs.unlinkSync(f);
    log(j.name + " " + j.bytes + " bytes, hash matched, removed");
  }
  if (shots.size !== 5) throw Error("Incomplete screenshots");
  fs.writeFileSync(out + "hashes.json", JSON.stringify(hashes, null, 2));
  if (
    hashes.length === 4 &&
    report.connection?.startsWith("Helper connected. Folder path copied.")
  )
    log("PASS batch");
}
test().catch((e) => {
  log(e.message);
  process.exitCode = 1;
});
