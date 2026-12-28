// Disposable guest only. Test publisher copies and a separate locally generated file.
// Do not log source URLs, credentials or the temporary private ticket.
const { spawn, execFileSync } = require("node:child_process");
const fs = require("node:fs"),
  crypto = require("node:crypto"),
  http = require("node:http");
const { setTimeout: wait } = require("node:timers/promises");
if (process.env.USERNAME?.toLowerCase() !== "wdagutilityaccount")
  throw Error("Sandbox only");
const input = "C:/TestInput/",
  out = "C:/TestOutput/",
  rd = "C:/rd/",
  ext = rd + "chrome-extension",
  profile = "C:\\rd\\profile";
const log = (s) => fs.appendFileSync(out + "result.log", String(s) + "\n");
const targets = {
  YouTube: "https://www.youtube.com/watch?v=4czjS9h4Fpg",
  Facebook:
    "https://www.facebook.com/NASA/videos/happy-thanksgiving-from-the-international-space-station-nasa-astronauts-anil-men/2688015701636592/",
  Instagram: "https://www.instagram.com/nasa/reel/DhV5dIqT0eC/",
};
let desktop, ctx, server;
const sha = (b) => crypto.createHash("sha256").update(b).digest("hex");
const base = "chrome-extension://hjjlgjlmalcindkplmhknmeoidfpjfem/";
const token = crypto.randomUUID();
async function openPicker(kind) {
  const page = await ctx.newPage();
  const owner = kind === "Instagram";
  try {
    await page.goto(targets[kind], {
      waitUntil: "domcontentloaded",
      timeout: 20000,
    });
    await page.waitForTimeout(4300);
    if (kind === "YouTube") {
      const play = page.locator("button.ytp-large-play-button").first();
      if (await play.isVisible()) await play.click({ timeout: 2500 });
    }
    if (kind === "Facebook") {
      const close = page
        .getByRole("button", { name: "Close", exact: true })
        .first();
      if (await close.isVisible()) await close.click({ timeout: 2500 });
    }
    if (owner) await page.keyboard.press("Escape");
    await page.waitForTimeout(2100);
    const v = page.locator("video").first();
    const r = await v.boundingBox({ timeout: 4500 });
    let top = r.y;
    if (top < 0 && kind === "YouTube")
      top = (await page.locator("#movie_player").first().boundingBox()).y;
    const right = Math.min(1280, r.x + r.width);
    const click = async (x, y) => {
      if (
        !(await page.evaluate(
          ([a, b]) =>
            document.elementFromPoint(a, b)?.localName === "rangedesk-download",
          [x, y],
        ))
      )
        throw Error("Button unavailable");
      await page.mouse.click(x, y);
      await page.mouse.move(10, 740);
      await wait(300);
    };
    await click(right - 56, top + 25);
    await page.screenshot({ path: out + kind + "-source.png" });
    const next = ctx.waitForEvent("page", { timeout: 6500 }).catch(() => null);
    await click(right - 125, top + (owner ? 196 : 154));
    const pick = await next;
    if (!pick) throw Error("Picker not opened");
    await pick.waitForURL(base + "sources.html**", { timeout: 6000 });
    await pick.waitForSelector("h1");
    if (!pick.url().startsWith(base)) throw Error("Wrong tab");
    log("Opened sources from " + kind + " player");
    return pick;
  } catch (e) {
    throw Error(
      kind + " player unavailable in guest. " + e.message.slice(0, 130),
    );
  } finally {
    await page.close();
  }
}
async function find(kind, query, match) {
  const tab = await openPicker(kind);
  await tab.locator("#public").click();
  const q = tab.locator("#keywords");
  if (query || !(await q.inputValue()))
    await q.fill(query || "Perseverance Rover Descent Touchdown Mars");
  log("Public title search " + (await q.inputValue()));
  await tab.locator("#byTitle button").click();
  const hit = tab.locator("#results button").filter({ hasText: match }).first();
  await hit.waitFor({ timeout: 19000 });
  await hit.click();
  await tab.locator("#quality button").first().waitFor({ timeout: 43000 });
  log(
    kind +
      " resolutions: " +
      (await tab.locator("#quality button").allTextContents()).join(", "),
  );
  return tab;
}
async function submit(tab, quality, slug) {
  await tab
    .locator("#quality button")
    .filter({ hasText: quality })
    .first()
    .click();
  log(
    slug +
      " " +
      (await tab.locator("#details").textContent()) +
      " " +
      (await tab.locator("#size").textContent()),
  );
  await tab.locator("#submit").click();
  await tab
    .getByText("Sent to RangeDesk.", { exact: false })
    .waitFor({ timeout: 9000 })
    .catch(async (error) => {
      log("Status " + (await tab.locator("#notice").textContent()));
      throw error;
    });
  await tab.screenshot({ path: out + slug + ".png", fullPage: true });
  log("Accepted by desktop: " + slug);
}
(async () => {
  fs.mkdirSync(rd);
  fs.mkdirSync(rd + "browser");
  fs.mkdirSync(profile);
  for (const name of [
    "rangedesk.exe",
    "rangedesk-host.exe",
    "WebView2Loader.dll",
  ])
    fs.copyFileSync(input + name, rd + name);
  fs.cpSync(input + "chrome-extension", ext, { recursive: true });
  const m = JSON.parse(fs.readFileSync(ext + "/manifest.json", "utf8"));
  m.content_scripts = [
    {
      matches: Object.values(targets).map((u) => new URL(u).origin + "/*"),
      js: ["media.js", "overlay.js"],
      run_at: "document_idle",
      all_frames: true,
    },
  ];
  fs.writeFileSync(ext + "/manifest.json", JSON.stringify(m));
  const host = "org.rangedesk.desktop";
  fs.writeFileSync(
    rd + "host.json",
    JSON.stringify({
      name: host,
      description: "RangeDesk guest",
      path: "C:\\rd\\rangedesk-host.exe",
      type: "stdio",
      allowed_origins: [base],
    }),
  );
  execFileSync("reg.exe", [
    "add",
    "HKCU\\Software\\Google\\Chrome\\NativeMessagingHosts\\" + host,
    "/ve",
    "/t",
    "REG_SZ",
    "/d",
    "C:\\rd\\host.json",
    "/f",
  ]);
  execFileSync("tar.exe", [
    "-xf",
    input + "chrome-test.tar",
    "-C",
    rd + "browser",
  ]);
  execFileSync("tar.exe", ["-xf", input + "playwright.tar", "-C", rd]);
  const { chromium } = require(rd + "package");
  const env = {
    ...process.env,
    RANGEDESK_SMOKE: profile,
    RANGEDESK_SOURCE: "video-guest",
  };
  const privateClip = fs.readFileSync(input + "private.mp4");
  let good = 0;
  const expiry = Date.now() + 270000;
  server = http.createServer((req, res) => {
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Expose-Headers", "Content-Range");
    res.setHeader("Access-Control-Allow-Headers", "Range");
    res.setHeader("Cache-Control", "no-store");
    if (req.method === "OPTIONS") {
      res.writeHead(204);
      res.end();
      return;
    }
    if (
      req.url !== "/private.mp4?ticket=" + token ||
      Date.now() > expiry ||
      req.headers.cookie ||
      req.headers.authorization
    ) {
      res.writeHead(403);
      res.end();
      return;
    }
    good++;
    const range = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range || "");
    const a = range ? Number(range[1]) : 0,
      b =
        range && range[2]
          ? Math.min(privateClip.length - 1, Number(range[2]))
          : privateClip.length - 1;
    if (range)
      res.setHeader(
        "Content-Range",
        "bytes " + a + "-" + b + "/" + privateClip.length,
      );
    res.writeHead(range ? 206 : 200, {
      "Content-Type": "video/mp4",
      ETag: '"private-v1"',
      "Accept-Ranges": "bytes",
      "Content-Length": b - a + 1,
    });
    res.end(privateClip.subarray(a, b + 1));
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const privateUrl =
    "http://127.0.0.1:" + server.address().port + "/private.mp4";
  if ((await fetch(privateUrl)).status !== 403)
    throw Error("Unguarded private video");
  log("Private request without owner ticket rejected with 403.");
  ctx = await chromium.launchPersistentContext(rd + "chrome-user", {
    headless: true,
    executablePath: rd + "browser/chrome.exe",
    args: [
      "--headless=new",
      "--disable-extensions-except=" + ext,
      "--load-extension=" + ext,
      "--mute-audio",
      "--disable-background-networking",
      "--autoplay-policy=user-gesture-required",
    ],
    env,
    viewport: { width: 1280, height: 800 },
    acceptDownloads: false,
  });
  ctx.setDefaultTimeout(12000);
  ctx.on("console", (msg) => {
    if (msg.text().startsWith("RangeDesk ")) log(msg.text().slice(0, 145));
  });
  ctx.on("page", (tab) =>
    tab.on("pageerror", (error) => {
      if (tab.url().startsWith(base))
        log("Extension error: " + error.message.slice(0, 90));
    }),
  );
  const youtube = await find(
    "YouTube",
    "",
    "Perseverance Rover’s Descent and Touchdown",
  );
  const fb = await find(
    "Facebook",
    "Thanksgiving International Space Station 2026",
    "2026 Thanksgiving Message",
  );
  desktop = spawn(rd + "rangedesk.exe", [], {
    env,
    windowsHide: true,
    stdio: "ignore",
    cwd: rd,
  });
  for (let i = 0; i < 150 && !fs.existsSync(rd + "profile/pipe.id"); i++)
    await wait(100);
  await wait(3400);
  log(
    "pipe " +
      fs.existsSync(rd + "profile/pipe.id") +
      " desktop " +
      desktop.exitCode,
  );
  if (fs.existsSync(rd + "profile/result.json"))
    throw Error(JSON.parse(fs.readFileSync(rd + "profile/result.json")).error);
  await submit(youtube, "720p", "Mars-720p");
  await submit(fb, "1080p", "Thanksgiving-1080p");
  await submit(youtube, "4K", "Mars-4K");
  const owner = await openPicker("Instagram");
  await owner.locator("#direct").click();
  await owner.locator("#urls").fill(privateUrl + "?ticket=" + token);
  await owner.locator("#byUrl button").click();
  await owner.locator("#quality button").first().waitFor();
  await owner.screenshot({
    path: out + "Private-authorized.png",
    fullPage: true,
  });
  await submit(owner, "720p", "Private-receipt");
  for (let i = 0; i < 1600 && !fs.existsSync(rd + "profile/result.json"); i++)
    await wait(100);
  const report = JSON.parse(
    fs.readFileSync(rd + "profile/result.json", "utf8"),
  );
  if (report.jobs?.length !== 4) throw Error(report.error || "Missing jobs");
  if (good < 2) throw Error("Private authorization did not occur twice");
  const expected = {
    "Perseverance - 4K.mp4": 260207405,
    "Perseverance - 720p.mp4": 63189086,
    "ISS Thanksgiving - 1080p.mp4": 107107269,
    "Private test - 720p.mp4": privateClip.length,
  };
  const checks = report.jobs.map((j) => {
    const file = rd + "profile/" + j.name;
    if (
      j.state !== "completed" ||
      !j.request_id ||
      !expected[j.name] ||
      Number(j.bytes) !== expected[j.name] ||
      sha(fs.readFileSync(file)) !== j.hash
    )
      throw Error("Unverified file " + j.name);
    if (j.name.startsWith("Private") && sha(privateClip) !== j.hash)
      throw Error("Private file mismatch");
    fs.copyFileSync(file, out + j.name);
    log("Verified " + j.name + " " + j.bytes + " bytes");
    return {
      file: j.name,
      host: j.host,
      state: j.state,
      sha256: j.hash,
      bytes: j.bytes,
      ranges: j.ranges.length,
    };
  });
  fs.writeFileSync(
    out + "checks.json",
    JSON.stringify(
      { checks, withoutTicket: 403, authorizedRequests: good },
      null,
      2,
    ),
  );
  await wait(1200);
  for (const name of fs.readdirSync(rd + "profile"))
    if (/^history\.sqlite(-wal|-shm)?$/.test(name)) {
      if (fs.readFileSync(rd + "profile/" + name).includes(token))
        throw Error("Private ticket in history");
      fs.copyFileSync(rd + "profile/" + name, out + name);
    }
  log("PASS full desktop transfer");
})()
  .catch(async (e) => {
    log(
      String(e.stack || e)
        .replaceAll(token, "[redacted]")
        .slice(0, 910),
    );
    process.exitCode = 1;
    if (fs.existsSync(rd + "profile/result.json"))
      log(
        "Desktop report " +
          (JSON.parse(fs.readFileSync(rd + "profile/result.json")).error ||
            "jobs"),
      );
    if (ctx)
      for (const [i, p] of ctx.pages().entries())
        if (p.url().startsWith(base))
          await p
            .screenshot({ path: out + "debug" + i + ".png", fullPage: true })
            .catch(() => {});
  })
  .finally(async () => {
    if (ctx) await ctx.close();
    if (server) server.close();
    if (desktop?.exitCode === null) desktop.kill();
  });
