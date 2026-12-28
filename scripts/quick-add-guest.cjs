// Chrome for Testing and a real debug WebView2 in a disposable guest.
const fs = require("node:fs");
const { execFileSync, spawnSync } = require("node:child_process");
const { setTimeout: wait } = require("node:timers/promises");
const http = require("node:http");
module.exports = async function ({ ctx, launch, rd, input, out, log }) {
  if (process.env.USERNAME?.toLowerCase() !== "wdagutilityaccount")
    throw Error("Sandbox only");
  const ff = input + "ffmpeg.exe",
    profile = rd + "profile/",
    marker = profile + "stage.txt",
    result = profile + "result.json";
  const run = (name, args, extra = {}) =>
    execFileSync(name, args, { windowsHide: true, timeout: 20000, ...extra });
  const shot = (stage) =>
    run(ff, [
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
    ]);
  run(ff, [
    "-loglevel",
    "error",
    "-f",
    "lavfi",
    "-i",
    "testsrc2=size=640x360:rate=24",
    "-f",
    "lavfi",
    "-i",
    "sine=frequency=440:sample_rate=44100",
    "-t",
    "5",
    "-c:v",
    "libx264",
    "-preset",
    "veryfast",
    "-c:a",
    "aac",
    rd + "demo-360p.mp4",
  ]);
  const demo = fs.readFileSync(rd + "demo-360p.mp4"),
    doc = Buffer.alloc(192 * 1024, 32);
  doc.write("%PDF-1.4\n% fixture\n");
  let installerGets = 0,
    peak,
    head = 0;
  const server = http.createServer((req, res) => {
    if (req.url === "/") {
      res.setHeader("Content-Type", "text/html");
      return res.end(
        '<!doctype html><title>RangeDesk test</title><style>body{font:18px system-ui;padding:56px;max-width:720px;margin:auto}video{display:block;border-radius:10px;margin:30px 0}a{color:#1554c9}</style><h2>RangeDesk test files</h2><a href="/StudioSetup.exe"><span>Download installer</span></a><video width="640" height="360" controls muted loop autoplay src="/demo-360p.mp4"></video>',
      );
    }
    if (req.url === "/StudioSetup.exe") {
      if (req.method !== "HEAD") {
        installerGets++;
        res.writeHead(403);
        return res.end();
      }
      head++;
      res.writeHead(200, {
        "Content-Length": 44564480,
        "Content-Type": "application/octet-stream",
      });
      return res.end();
    }
    const body =
      req.url === "/demo-360p.mp4"
        ? demo
        : req.url === "/UserGuide.pdf"
          ? doc
          : null;
    if (!body) {
      res.writeHead(404);
      return res.end();
    }
    const range = /bytes=(\d+)-(\d*)/.exec(req.headers.range || "");
    const start = range ? Number(range[1]) : 0,
      end = range?.[2]
        ? Math.min(body.length - 1, Number(range[2]))
        : body.length - 1;
    const chunk = body.subarray(start, end + 1);
    res.writeHead(range ? 206 : 200, {
      "Content-Type": body === demo ? "video/mp4" : "application/pdf",
      "Content-Length": chunk.length,
      "Accept-Ranges": "bytes",
      ETag: '"file1"',
      ...(range
        ? { "Content-Range": "bytes " + start + "-" + end + "/" + body.length }
        : {}),
    });
    res.end(req.method === "HEAD" ? undefined : chunk);
  });
  await new Promise((r) => server.listen(32179, "127.0.0.1", r));
  try {
    const page = await ctx.newPage();
    const local = "http://127.0.0.1:32179/";
    await page.goto(local);
    run("clip.exe", [], { input: local + "UserGuide.pdf" });
    const app = launch(),
      seen = new Set();
    for (let n = 0; n < 1100 && !fs.existsSync(result); n++) {
      await wait(100);
      if (app.exitCode !== null) break;
      if (!fs.existsSync(marker)) continue;
      const stage = fs.readFileSync(marker, "utf8");
      if (!stage || seen.has(stage)) continue;
      seen.add(stage);
      log(stage);
      if (stage === "quick-ready") {
        await page.locator("a span").click();
      } else if (stage === "audio-ready") {
        const rect = await page.locator("video").boundingBox();
        await page.mouse.click(rect.x + rect.width - 56, rect.y + 25);
        await wait(400);
        await page.keyboard.press("Tab");
        await page.keyboard.press("End");
        await page.mouse.move(24, 32);
        await wait(250);
        await page.screenshot({ path: out + "chrome.png" });
        await page.keyboard.press("Tab");
        await page.keyboard.press("Enter");
      } else if (
        ["clipboard", "installer", "audio", "movie", "complete"].includes(stage)
      )
        shot(stage);
    }
    if (!fs.existsSync(result)) throw Error("Test timed out");
    const report = JSON.parse(fs.readFileSync(result, "utf8"));
    if (report.error) throw Error(report.error);
    const { jobs } = report;
    for (const j of jobs) log([j.name, j.state, j.error].join(" "));
    if (
      jobs.length !== 2 ||
      jobs.some((j) => j.state !== "completed") ||
      !fs.readFileSync(profile + "UserGuide.pdf").equals(doc) ||
      installerGets ||
      head !== 1 ||
      seen.size !== 7
    )
      throw Error("Unexpected download or test stage");
    const mp3 = profile + "demo-360p.mp3";
    const decode = spawnSync(
      ff,
      [
        "-hide_banner",
        "-xerror",
        "-i",
        mp3,
        "-af",
        "volumedetect",
        "-f",
        "null",
        "-",
      ],
      { windowsHide: true, encoding: "utf8" },
    );
    peak = decode.stderr.match(/max_volume: ([-.\d]+) dB/);
    if (
      decode.status ||
      !decode.stderr.includes("Audio: mp3") ||
      decode.stderr.includes("Video:") ||
      !peak ||
      +peak[1] < -75 ||
      !decode.stderr.includes("00:00:05")
    )
      throw Error("MP3 decode failed");
    const checks = {
      installerGets,
      installerHeads: head,
      confirmedPdfBytes: doc.length,
      sourceBytes: demo.length,
      mp3Bytes: fs.statSync(mp3).size,
      audioPeakDb: +peak[1],
      seconds: 5,
      videoStream: false,
    };
    for (const name of [mp3, profile + "UserGuide.pdf", rd + "demo-360p.mp4"])
      fs.unlinkSync(name);
    fs.writeFileSync(out + "checks.json", JSON.stringify(checks, null, 2));
    log("PASS quick " + JSON.stringify(checks));
  } catch (e) {
    shot("failed");
    throw e;
  } finally {
    server.close();
    server.closeAllConnections();
  }
};
