// Run only inside the disposable guest. Load public test patterns on real player sites.
const fs = require("node:fs");
const { spawnSync } = require("node:child_process");
const { setTimeout: wait } = require("node:timers/promises");
module.exports = async function ({ ctx, folder, ff, out, begin, check, log }) {
  if (process.env.USERNAME?.toLowerCase() !== "wdagutilityaccount")
    throw Error("Guest only");
  const hls =
    "https://devstreaming-cdn.apple.com/videos/streaming/examples/img_bipbop_adv_example_ts/master.m3u8";
  const dash =
    "https://download.tsi.telecom-paristech.fr/gpac/DASH_CONFORMANCE/TelecomParisTech/mp4-live/mp4-live-mpd-AV-NBS.mpd";
  for (const [kind, url, res] of [
    [
      "HLS",
      "https://hlsjs.video-dev.org/demo/?src=" + encodeURIComponent(hls),
      "270p",
    ],
    [
      "DASH",
      "https://reference.dashif.org/dash.js/latest/samples/dash-if-reference-player/index.html?mpd=" +
        encodeURIComponent(dash) +
        "&autoLoad=true",
      "360p",
    ],
  ]) {
    begin(kind);
    const page = await ctx.newPage();
    try {
      await page.goto(url, { waitUntil: "domcontentloaded", timeout: 46000 });
      const video = page.locator("video").first();
      await video.waitFor({ state: "visible", timeout: 25000 });
      await video.evaluate((el) => el.scrollIntoView({ block: "center" }));
      await wait(4000);
      await video.evaluate(async (el) => {
        el.muted = true;
        await el.play().catch(() => {});
      });
      await wait(1700);
      const client = await ctx.newCDPSession(page);
      const buttons = async () =>
        (await client.send("Accessibility.getFullAXTree")).nodes.filter(
          (n) => !n.ignored && n.role?.value === "button" && n.name?.value,
        );
      async function press(name) {
        for (let i = 0; i < 60; i++) {
          const row = (await buttons()).find((n) => n.name.value === name);
          if (row) {
            const rect = (
              await client.send("DOM.getBoxModel", {
                backendNodeId: row.backendDOMNodeId,
              })
            ).model.content;
            await page.mouse.click(
              (rect[0] + rect[4]) / 2,
              (rect[1] + rect[5]) / 2,
            );
            await page.mouse.move(12, 765);
            return;
          }
          await wait(450);
        }
        throw Error("No " + name + " on " + kind);
      }
      await press("↓ Download");
      await press(res);
      await wait(550);
      const labels = (await buttons())
        .filter((n) => /^\d+p$/.test(n.name.value))
        .map((n) => n.name.value);
      log(kind + " player choices " + labels.join(", "));
      if (!labels.includes("1080p")) throw Error("Expected HD option");
      await page.screenshot({ path: out + kind + "-qualities.png" });
      await press("Send to RangeDesk");
      await check("review-", 25);
      await page.close();
      const report = JSON.parse(await check("done-", 155));
      const path = folder + report.name;
      const result = spawnSync(
        ff,
        [
          "-hide_banner",
          "-xerror",
          "-nostats",
          "-i",
          path,
          "-af",
          "volumedetect",
          "-f",
          "null",
          "-",
        ],
        { encoding: "utf8", windowsHide: true, timeout: 45000 },
      );
      if (
        result.status !== 0 ||
        !result.stderr.includes("Video: h264") ||
        !/max_volume: -?[\d.]+ dB/.test(result.stderr)
      )
        throw Error("Decode failed");
      log(
        kind +
          " saved " +
          report.bytes +
          " bytes " +
          result.stderr.match(/max_volume: -?[\d.]+ dB/)[0],
      );
      fs.unlinkSync(path);
    } catch (err) {
      if (!page.isClosed())
        await page
          .screenshot({ path: out + kind + "-error.png" })
          .catch(() => {});
      throw err;
    } finally {
      await page.close();
    }
  }
  log("PASS stream player");
};
