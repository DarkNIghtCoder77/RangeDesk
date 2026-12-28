// Development fixture. Only run on the disposable VM against public download
// pages. Never launch the software being offered. Cancel real installers.
const fs = require("node:fs"),
  http = require("node:http"),
  crypto = require("node:crypto");
const { setTimeout: wait } = require("node:timers/promises");
module.exports = async function ({
  ctx,
  folder,
  rd,
  out,
  log,
  shot,
  begin,
  check,
}) {
  if (process.env.USERNAME?.toLowerCase() !== "wdagutilityaccount")
    throw Error("Guest only");
  const local = "http://127.0.0.1:35769/";
  const data = Buffer.alloc(8192, 76);
  const server = http.createServer((req, res) => {
    if (req.url === "/") {
      res.writeHead(200, { "Content-Type": "text/html" });
      return res.end(
        "<!doctype html><title>RangeDesk tests</title><style>body{padding:60px;font:16px system-ui}button{padding:12px 18px}</style><h1>RangeDesk download checks</h1><button onclick=\"setTimeout(()=>location.assign('/request'),200)\">Run export</button> <button onclick=\"const a=document.createElement('a');a.href=window.URL.createObjectURL(new Blob(['Test export'],{type:'text/plain'}));a.download=location.hash==='#cancel'?'Cancel.txt':'Export.txt';document.body.append(a);a.click();a.remove()\">Make file</button>",
      );
    }
    if (req.url === "/request") {
      res.writeHead(302, { Location: "/final.bin" });
      return res.end();
    }
    if (req.url !== "/final.bin") {
      res.writeHead(404);
      return res.end();
    }
    const range = /bytes=(\d+)-(\d*)/.exec(req.headers.range || "");
    const start = range ? Number(range[1]) : 0,
      end = range?.[2] ? Number(range[2]) : data.length - 1;
    const chunk = data.subarray(start, end + 1);
    res.writeHead(range ? 206 : 200, {
      "Content-Type": "application/octet-stream",
      "Content-Disposition": 'attachment; filename="team-data.bin"',
      "Content-Length": chunk.length,
      "Accept-Ranges": "bytes",
      ETag: '"file"',
      ...(range
        ? { "Content-Range": "bytes " + start + "-" + end + "/" + data.length }
        : {}),
    });
    res.end(req.method === "HEAD" ? undefined : chunk);
  });
  await new Promise((r) => server.listen(35769, "127.0.0.1", r));
  const cases = [
    ["Export", local, 'button:has-text("Run export")'],
    ["BlobCancel", local + "#cancel", 'button:has-text("Make file")'],
    ["Blob", local, 'button:has-text("Make file")'],
    [
      "Firefox",
      "https://www.firefox.com/en-US/",
      'a.download-link[data-direct-link*="firefox-stub"]:visible',
    ],
    [
      "Sublime",
      "https://www.sublimetext.com/download",
      'a[href*="download_thanks?target=win-x64-portable"]:visible',
    ],
  ];
  const results = [];
  // Diagnostics limited to the clean test profile, without full URLs or paths.
  async function diagnostic() {
    const sw = ctx
      .serviceWorkers()
      .find((s) => s.url().startsWith("chrome-extension://"));
    if (!sw) return log("No test extension worker");

    const rows = await sw.evaluate(async () =>
      (
        await chrome.downloads.search({ limit: 1, orderBy: ["-startTime"] })
      ).map((r) => ({
        state: r.state,
        reason: r.error,
        paused: r.paused,
        danger: r.danger,
        from: new URL(r.url).hostname,
        to: new URL(r.finalUrl).hostname,
        referrer: r.referrer && new URL(r.referrer).hostname,
      })),
    );
    log("Chrome " + JSON.stringify(rows));
    return rows[0];
  }
  try {
    for (const [site, url, selector] of cases) {
      begin(site);
      const page = await ctx.newPage();
      const chain = [];
      try {
        log("Check " + site);
        const cdp = await ctx.newCDPSession(page);

        await cdp.send("Network.enable");
        cdp.on("Network.requestWillBeSent", (r) => {
          if (!["Document", "Other"].includes(r.type)) return;
          const u = new URL(r.request.url);
          if (!["http:", "https:"].includes(u.protocol)) return;
          chain.push({
            host: u.hostname,
            initiator: r.initiator.type,
            redirect: r.redirectResponse?.status,
          });
        });
        await page.bringToFront();
        await page.goto(url, { waitUntil: "domcontentloaded", timeout: 30000 });
        await wait(1700);
        const button = page.locator(selector).first();
        if (site === "Firefox")
          log(
            "Firefox download buttons " +
              (await page.locator("a.download-link:visible").count()),
          );
        await button.scrollIntoViewIfNeeded({ timeout: 4800 });
        await button.hover({ timeout: 5000 });
        await page.screenshot({ path: out + site + "-page.png" });
        chain.length = 0;
        await button.click({ timeout: 9000, noWaitAfter: true });
        await wait(1100);
        await page
          .screenshot({ path: out + site + "-clicked.png", timeout: 5000 })
          .catch(() => {});
        const review = JSON.parse(await check("review-", 12));
        if (!review.detected) throw Error("Expected a browser download");
        let saved;
        if (site === "Sublime") {
          const job = JSON.parse(await check("done-", 95));
          if (
            !/^sublime_text_build_\d+_x64\.zip$/.test(job.name) ||
            review.managed
          )
            throw Error("Expected desktop archive");
          const buf = fs.readFileSync(folder + job.name);
          if (
            buf.length !== Number(job.bytes) ||
            buf.readUInt32LE() !== 0x04034b50 ||
            !buf.subarray(-65557).includes(Buffer.from([80, 75, 5, 6])) ||
            job.hash !== crypto.createHash("sha256").update(buf).digest("hex")
          )
            throw Error("ZIP check failed");
          fs.unlinkSync(folder + job.name);
          saved = { bytes: buf.length, sha256: job.hash, deleted: true };
        } else if (site === "Blob") {
          await check("browser", 15);
        } else if (site === "Export") {
          const job = JSON.parse(await check("done-", 25));
          if (
            job.name !== "team-data.bin" ||
            !fs.readFileSync(folder + job.name).equals(data) ||
            job.hash !== crypto.createHash("sha256").update(data).digest("hex")
          )
            throw Error("Export file mismatch");
          fs.unlinkSync(folder + job.name);
        } else await check("canceled", 13);
        await wait(450);
        const row = await diagnostic();
        if (site === "Blob") {
          const dest = require("node:path").join(
            process.env.USERPROFILE,
            "Downloads",
            "Export.txt",
          );
          if (
            !review.managed ||
            row?.state !== "complete" ||
            fs.readFileSync(dest, "utf8") !== "Test export"
          )
            throw Error("Browser file mismatch");
          fs.unlinkSync(dest);
          saved = { bytes: 11, deleted: true };
        } else if (
          row?.state !== "interrupted" ||
          row.reason !== "USER_CANCELED"
        )
          throw Error("Browser transfer was not canceled");
        results.push({
          site,
          review,
          url,
          saved,
          chain: chain.slice(-12),
          browser: row,
        });
        log("PASS " + site + " " + JSON.stringify(chain.slice(-5)));
      } catch (e) {
        log(
          "Failed " +
            site +
            " " +
            String(e.message).split("\n")[0].slice(0, 160) +
            " " +
            JSON.stringify(chain.slice(-5)),
        );
        await diagnostic().catch((e) =>
          log("Diagnostic " + e.message.slice(0, 80)),
        );
        await page
          .screenshot({ path: out + site + "-diagnostic.png", timeout: 4000 })
          .catch(() => {});
        shot(site + "-desktop");
      } finally {
        await page.close();
      }
    }
    fs.writeFileSync(out + "web.json", JSON.stringify(results, null, 2));
    const live = results.filter((r) => r.url.startsWith("https:"));
    if (
      !results.find((r) => r.site === "BlobCancel") ||
      !results.find((r) => r.site === "Export") ||
      !results.find((r) => r.site === "Blob") ||
      live.length < 2 ||
      !live.some((r) => r.chain.some((c) => c.redirect)) ||
      !live.some((r) => r.chain.some((c) => c.initiator === "script"))
    )
      throw Error("Missing web checks");
    log("PASS live web");
  } finally {
    server.close();
    server.closeAllConnections();
  }
};
