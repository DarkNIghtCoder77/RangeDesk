// Record only the disposable Windows Sandbox and compare the actual jobs across an app restart.
const { spawn } = require("node:child_process"),
  fs = require("node:fs"),
  crypto = require("node:crypto");
const { setTimeout: wait } = require("node:timers/promises");
const assert = require("node:assert/strict");
const input = "C:/TestInput/",
  out = "C:/TestOutput/",
  root = "C:/rd/profile/";
const log = (s) => fs.appendFileSync(out + "result.log", String(s) + "\n");
let capture, started, finished;
exports.start = () => {
  assert.equal(process.env.USERNAME?.toLowerCase(), "wdagutilityaccount");
  started = Date.now();
  capture = spawn(
    input + "ffmpeg.exe",
    [
      "-hide_banner",
      "-loglevel",
      "error",
      "-f",
      "gdigrab",
      "-framerate",
      "10",
      "-draw_mouse",
      "0",
      "-i",
      "desktop",
      "-vf",
      "scale=trunc(iw/2)*2:trunc(ih/2)*2",
      "-an",
      "-c:v",
      "libx264",
      "-threads",
      "2",
      "-preset",
      "ultrafast",
      "-crf",
      "17",
      "-pix_fmt",
      "yuv420p",
      "-y",
      "C:/rd/speed.mkv",
    ],
    { windowsHide: true, stdio: ["pipe", "ignore", "pipe"] },
  );
  capture.stderr.on("data", (b) => log(b.toString().slice(0, 128)));
  finished = new Promise((resolve) => capture.once("close", resolve));
  log("Capture started");
};
exports.end = async () => {
  if (!capture) return;
  if (capture.exitCode === null) capture.stdin.end("q\n");
  const code = await finished;
  log("Recorder exit " + code);
  if (fs.existsSync("C:/rd/speed.mkv"))
    fs.copyFileSync("C:/rd/speed.mkv", out + "speed.mkv");
};
async function result(app) {
  const path = root + "result.json";
  for (let i = 0; i < 9000 && app.exitCode === null; i++) await wait(100);
  if (!fs.existsSync(path)) throw Error("Missing result, exit " + app.exitCode);
  const report = JSON.parse(fs.readFileSync(path, "utf8"));
  if (report.error) throw Error(report.error);
  const j = report.job;
  log([j.name, j.state, j.bytes, j.error].join(" "));
  if (j.state === "failed" || j.state === "needs_action") {
    for (const name of fs.readdirSync(root))
      if (/^\.rangedesk-[\da-f-]+\.(video|audio)\.part$/.test(name))
        fs.copyFileSync(root + name, out + name);
  }
  return report;
}
exports.check = async (app, launch) => {
  const first = await result(app),
    paused = first.job;
  assert.equal(paused.state, "paused");
  assert(
    Number(paused.bytes) > 0 && Number(paused.bytes) < Number(paused.size),
  );
  assert.equal(
    paused.ranges.reduce((s, [a, b]) => s + Number(b) - Number(a), 0),
    Number(paused.bytes),
  );
  fs.renameSync(root + "result.json", root + "pause.json");
  const second = await result(launch()),
    done = second.job;
  assert.equal(done.state, "completed");
  assert.equal(paused.id, done.id);
  assert.equal(paused.generation, done.generation);
  assert.equal(second.samples[0].bytes, Number(paused.bytes));
  assert.deepEqual(done.ranges.slice(0, paused.ranges.length), paused.ranges);
  assert.deepEqual(
    done.track_hashes.slice(0, paused.ranges.length),
    paused.track_hashes,
  );
  const all = done.ranges.map((r) => r.map(Number)).sort((a, b) => a[0] - b[0]);
  let pos = 0;
  for (const [a, b] of all) {
    assert(a === pos && b > a);
    pos = b;
  }
  assert.equal(pos, Number(paused.size));
  assert(second.samples.every((s) => s.bytes >= Number(paused.bytes)));
  assert(
    done.request_id && done.paired && /^[^/\\]+2160p\.mp4$/.test(done.name),
  );
  assert.equal(
    crypto
      .createHash("sha256")
      .update(fs.readFileSync(root + done.name))
      .digest("hex"),
    done.hash,
  );
  const samples = first.samples
    .concat(second.samples)
    .map((s) => ({ ...s, time: (s.time - started) / 1000 }));
  const peak = Math.max(...samples.map((s) => s.speed));
  const evidence = {
    file: done.name,
    sha256: done.hash,
    bytes: Number(done.bytes),
    trackSizes: done.track_sizes,
    resumedAt: Number(paused.bytes),
    peak,
    retainedRanges: paused.ranges.length,
    totalRanges: all.length,
    samples,
    ranges: done.ranges,
  };
  fs.writeFileSync(out + "resume.json", JSON.stringify(evidence, null, 2));
  fs.copyFileSync(root + done.name, out + done.name);
  log(
    "PASS resumed 4K. Kept " +
      paused.bytes +
      " bytes over " +
      paused.ranges.length +
      " intervals, peak " +
      peak +
      " B/s",
  );
};
