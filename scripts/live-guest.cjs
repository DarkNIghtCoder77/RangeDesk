const fs = require("node:fs"),
  path = require("node:path"),
  crypto = require("node:crypto");
const { spawnSync, execFileSync } = require("node:child_process");
const { setTimeout: wait } = require("node:timers/promises");
module.exports = async function ({
  ctx,
  launch,
  rd,
  input,
  out,
  log,
  player,
  targets,
  web,
}) {
  if (process.env.USERNAME?.toLowerCase() !== "wdagutilityaccount")
    throw Error("Guest only");
  const folder = rd + "profile/",
    ff = input + "ffmpeg.exe",
    stage = folder + "stage.txt";
  const shot = (name) =>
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
        out + name + ".png",
      ],
      { windowsHide: true, timeout: 8000 },
    );
  const app = launch(),
    events = [];
  let last = "",
    tag = "start";
  const watch = setInterval(() => {
    if (!fs.existsSync(stage)) return;
    const s = fs.readFileSync(stage, "utf8");
    if (!s || s === last) return;
    last = s;
    const event = s.slice(5);
    events.push(event);
    log(event.slice(0, 155));
    if (event.startsWith("review-")) shot(tag + "-review");
    if (event.startsWith("done-"))
      setTimeout(() => shot(tag + "-complete"), 250);
  }, 90);
  const begin = (label) => {
    tag = label;
    events.length = 0;
  };
  async function check(key, seconds = 25) {
    for (let i = 0; i < seconds * 10; i++) {
      const failed = events.find((e) => e.startsWith("error-"));
      if (failed) throw Error(failed);
      const item = events.find((e) => e.startsWith(key));
      if (item) return item.slice(key.length);
      if (app.exitCode !== null) throw Error("Desktop stopped");
      await wait(100);
    }
    throw Error("Timed out waiting for " + key);
  }
  try {
    await check("ready");
    await wait(1400);
    if (fs.existsSync(input + "stream-guest.cjs"))
      return await require("./stream-guest.cjs")({
        ctx,
        folder,
        ff,
        out,
        begin,
        check,
        log,
      });
    if (web)
      return await require("./web-guest.cjs")({
        ctx,
        folder,
        rd,
        out,
        log,
        shot,
        begin,
        check,
      });
    const checks = [];
    for (const site of ["YouTube", "Facebook", "Instagram"]) {
      try {
        begin(site);
        if (!(await player(site))) continue;
        const review = JSON.parse(await check("review-"));
        if (!review.audio || !review.name.startsWith(site + " - "))
          throw Error("Unexpected audio source");
        const job = JSON.parse(await check("done-", 100));
        if (!job.name.endsWith(".mp3") || path.basename(job.name) !== job.name)
          throw Error("Unexpected audio file");
        const src = folder + job.name;
        const data = fs.readFileSync(src);
        const hash = crypto.createHash("sha256").update(data).digest("hex");
        if (hash !== job.hash || data.length !== Number(job.bytes))
          throw Error("MP3 hash or byte count mismatch");
        const d = spawnSync(
          ff,
          [
            "-nostdin",
            "-nostats",
            "-hide_banner",
            "-xerror",
            "-protocol_whitelist",
            "file",
            "-i",
            src,
            "-af",
            "volumedetect",
            "-f",
            "null",
            "-",
          ],
          { windowsHide: true, timeout: 90000, encoding: "utf8" },
        );
        const peak = d.stderr.match(/max_volume: ([-.\d]+) dB/),
          mean = d.stderr.match(/mean_volume: ([-.\d]+) dB/),
          duration = d.stderr.match(/Duration: ([0-9:.]+)/);
        if (
          d.status !== 0 ||
          !d.stderr.includes("Audio: mp3") ||
          d.stderr.includes("Video:") ||
          !peak ||
          !mean ||
          !duration ||
          +peak[1] < -80
        )
          throw Error("Bad stream or silent file");
        const entry = {
          site,
          post: targets[site],
          name: job.name,
          bytes: data.length,
          hash,
          peakDb: +peak[1],
          meanDb: +mean[1],
          duration: duration[1],
          codec: "MP3",
          video: false,
        };
        log(
          site +
            " " +
            entry.duration +
            " peak " +
            entry.peakDb +
            " dB, mean " +
            entry.meanDb +
            " dB",
        );
        checks.push(entry);
        fs.writeFileSync(out + site + ".mp3", data);
        fs.unlinkSync(src);
      } catch (e) {
        log(site + " " + String(e.message).slice(0, 160));
        shot(site + "-problem");
      }
    }
    fs.writeFileSync(out + "checks.json", JSON.stringify(checks, null, 2));
    if (checks.length !== 3)
      throw Error("Verified " + checks.length + " of 3 MP3s");
    log("PASS live audio");
  } finally {
    clearInterval(watch);
  }
};
