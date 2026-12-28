// Signed-out public video test. Click the visible player controls in an isolated Chrome.
// Do not log source URLs, credentials.
const { spawn, execFileSync } = require("node:child_process");
const fs = require("node:fs"),
  crypto = require("node:crypto");
const { setTimeout: wait } = require("node:timers/promises");
if (process.env.USERNAME?.toLowerCase() !== "wdagutilityaccount")
  throw Error("Sandbox only");
const input = "C:/TestInput/",
  out = "C:/TestOutput/",
  rd = "C:/rd/",
  ext = rd + "chrome-extension",
  profile = "C:\\rd\\profile";
const log = (s) => fs.appendFileSync(out + "result.log", String(s) + "\n");
const live = fs.existsSync(input + "live-guest.cjs");
const web = fs.existsSync(input + "web-guest.cjs");
const quick = fs.existsSync(input + "quick-add-guest.cjs");
const uhd = fs.existsSync(input + "uhd-record.cjs")
  ? require("./uhd-record.cjs")
  : null;
const targets = uhd
  ? { YouTube: "https://www.youtube.com/watch?v=cnc0Wi1uHw0" }
  : {
      YouTube: "https://www.youtube.com/watch?v=tLzsNOh6w3Q",
      Facebook:
        "https://www.facebook.com/YellowstoneNPS/videos/1513394395342576/",
      Instagram: "https://www.instagram.com/yellowstonenps/reel/DXh9gcRkyNV/",
    };
let desktop, ctx;
const sha = (buf) => crypto.createHash("sha256").update(buf).digest("hex");
const base = "chrome-extension://hjjlgjlmalcindkplmhknmeoidfpjfem/";
async function player(kind) {
  const page = await ctx.newPage();
  if (uhd) uhd.video = page.video();
  try {
    await page.goto(targets[kind], {
      waitUntil: "domcontentloaded",
      timeout: 32000,
    });
    await wait(4700);
    if (kind === "Facebook") {
      const close = page
        .getByRole("button", { name: "Close", exact: true })
        .first();
      if (await close.isVisible()) await close.click({ timeout: 2500 });
    }
    if (kind === "Instagram") await page.keyboard.press("Escape");
    if (kind === "YouTube") {
      const play = page.locator("button.ytp-large-play-button").first();
      if (await play.isVisible()) await play.click({ timeout: 2500 });
    }
    await wait(1800);
    const v = page.locator("video").first();
    const r = await v.boundingBox({ timeout: 6000 });
    let top = r.y;
    if (top < 0 && kind === "YouTube")
      top = (await page.locator("#movie_player").first().boundingBox()).y;
    const x = Math.min(1280, r.x + r.width) - 56,
      y = Math.max(4, top + 8) + 17;
    if (
      !(await page.evaluate(
        ([x, y]) =>
          document.elementFromPoint(x, y)?.localName === "rangedesk-download",
        [x, y],
      ))
    )
      throw Error(kind + " button not visible");
    await page.mouse.click(x, y);
    await page.mouse.move(10, 740);
    const client = await ctx.newCDPSession(page);
    const tree = async () =>
      (await client.send("Accessibility.getFullAXTree")).nodes.filter(
        (n) => !n.ignored && n.name?.value,
      );
    let button;
    for (let n = 0; n < 95; n++) {
      await wait(500);
      const nodes = await tree();
      button = nodes.find(
        (n) =>
          n.role.value === "button" && n.name.value === "Send to RangeDesk",
      );
      if (
        button ||
        nodes.some((n) =>
          /No public video|Check the RangeDesk|Video changed/.test(
            n.name.value,
          ),
        )
      )
        break;
    }
    const labels = (await tree())
      .filter(
        (n) =>
          n.role.value === "button" &&
          /^([0-9]+p|4K · [0-9]+p)$/.test(n.name.value),
      )
      .map((n) => n.name.value);
    log(kind + " choices " + labels.join(", "));
    if (!button)
      log(
        (await tree()).find((n) => n.name.value.startsWith("No public video"))
          ?.name.value || "No quality panel",
      );
    if (live && button) {
      const audio = (await tree()).find(
        (n) => n.role.value === "button" && n.name.value === "Audio only · MP3",
      );
      if (!audio) throw Error("Missing audio option");
      const box = (
        await client.send("DOM.getBoxModel", {
          backendNodeId: audio.backendDOMNodeId,
        })
      ).model.content;
      await page.mouse.click((box[0] + box[4]) / 2, (box[1] + box[5]) / 2);
      await page.mouse.move(10, 740);
      await wait(550);
      if (
        !(await tree()).some((n) =>
          /Extract audio as MP3|Audio track only/.test(n.name.value),
        )
      )
        throw Error("MP3 selection not applied");
    }
    await page.screenshot({ path: out + kind + "-qualities.png" });
    if (!button || !labels.length) throw Error(kind + " no file offered");
    if (uhd) {
      if (labels[0] !== "4K · 2160p") throw Error("2160p not available");
      await wait(2600);
      uhd.start();
    }
    const model = (
      await client.send("DOM.getBoxModel", {
        backendNodeId: button.backendDOMNodeId,
      })
    ).model;
    const c = model.content;
    await page.mouse.click((c[0] + c[4]) / 2, (c[1] + c[5]) / 2);
    await page.mouse.move(10, 740);
    let ok = false;
    for (let n = 0; n < 35; n++) {
      await wait(300);
      if ((await tree()).some((n) => n.name.value === "Sent to RangeDesk ✓")) {
        ok = true;
        break;
      }
    }
    await page.screenshot({ path: out + kind + "-sent.png" });
    if (!ok) throw Error(kind + " native proposal not accepted");
    log(kind + " proposal sent");
    if (uhd) await wait(650);
    return true;
  } catch (e) {
    log(
      kind +
        " " +
        String(e.message)
          .split("\n")[0]
          .replace(/https?:\S+/g, "[link]")
          .slice(0, 155),
    );
    await page
      .screenshot({ path: out + kind + "-diagnostic.png" })
      .catch(() => {});
    return false;
  } finally {
    await page.close();
  }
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
  if (!m.content_scripts.some((c) => c.js.includes("overlay.js")))
    throw Error("Missing automatic buttons");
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
  if (uhd) process.env.PLAYWRIGHT_BROWSERS_PATH = input;
  const { chromium } = require(rd + "package");
  const env = {
    ...process.env,
    RANGEDESK_SMOKE: profile,
    ...(web ? { RANGEDESK_LIVE_WEB: "1" } : {}),
    RANGEDESK_SOURCE: live
      ? "live-guest"
      : quick
        ? "quick-guest"
        : uhd
          ? "uhd-guest"
          : "social-guest",
    // The guest driver approves proposals from a background WebView.
    WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS:
      "--disable-background-timer-throttling --disable-renderer-backgrounding --disable-backgrounding-occluded-windows",
  };
  fs.cpSync(input + "video-helper", rd + "video-helper", { recursive: true });
  ctx = await chromium.launchPersistentContext(rd + "chrome-user", {
    headless: !web,
    executablePath: rd + "browser/chrome.exe",
    args: [
      ...(web ? [] : ["--headless=new"]),
      "--disable-extensions-except=" + ext,
      "--load-extension=" + ext,
      "--mute-audio",
      "--disable-background-networking",
      "--autoplay-policy=user-gesture-required",
    ],
    env,
    viewport: { width: 1280, height: 800 },
    ...(uhd
      ? {
          recordVideo: {
            dir: rd + "movies",
            size: { width: 1280, height: 800 },
          },
        }
      : {}),
    acceptDownloads: !web ? false : true,
  });
  if (web) {
    // Keep Chrome's normal download target determination, including extension
    // events. Playwright's usual download interception skips this stage.
    const control = await ctx.newCDPSession(ctx.pages()[0]);
    await control.send("Browser.setDownloadBehavior", { behavior: "default" });
  }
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
  const launch = () =>
    (desktop = spawn(rd + "rangedesk.exe", [], {
      env,
      windowsHide: true,
      stdio: "ignore",
      cwd: rd,
    }));
  if (live)
    return require("./live-guest.cjs")({
      ctx,
      launch,
      rd,
      input,
      out,
      log,
      player,
      targets,
      web,
    });
  if (quick)
    return require("./quick-add-guest.cjs")({
      ctx,
      launch,
      rd,
      input,
      out,
      log,
    });
  launch();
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
  if (uhd) {
    if (!(await player("YouTube"))) throw Error("YouTube 4K menu failed");
    await uhd.video.saveAs(out + "menu.webm");
    await ctx.close();
    ctx = null;
    await uhd.check(desktop, launch);
    return;
  }
  let passed = 0;
  for (const kind of ["YouTube", "Facebook", "Instagram"])
    if (await player(kind)) passed++;
  if (passed !== 3) {
    log("Only " + passed + " live proposals");
    await wait(9000);
    for (const name of fs.readdirSync(rd + "profile"))
      if (/^(history\.sqlite(-wal|-shm)?|.+\.mp4)$/.test(name))
        fs.copyFileSync(rd + "profile/" + name, out + name);
    throw Error("Not all platforms returned files");
  }
  for (let i = 0; i < 1450 && !fs.existsSync(rd + "profile/result.json"); i++)
    await wait(100);
  if (!fs.existsSync(rd + "profile/result.json")) {
    for (const name of fs.readdirSync(rd + "profile"))
      if (/^(history\.sqlite(-wal|-shm)?|.+\.mp4)$/.test(name))
        fs.copyFileSync(rd + "profile/" + name, out + name);
    throw Error("The test desktop did not complete in time");
  }
  const report = JSON.parse(
    fs.readFileSync(rd + "profile/result.json", "utf8"),
  );
  if (report.error) throw Error(report.error);
  const checks = [];
  for (const j of report.jobs) {
    log([j.name, j.host, j.state, j.bytes, j.error].join(" "));
    if (j.state !== "completed") continue;
    const file = rd + "profile/" + j.name;
    if (
      !j.request_id ||
      !j.name.endsWith(".mp4") ||
      j.name.includes("/") ||
      j.name.includes("\\") ||
      sha(fs.readFileSync(file)) !== j.hash
    )
      throw Error("File integrity failure");
    checks.push({
      file: j.name,
      host: j.host,
      sha256: j.hash,
      bytes: j.bytes,
      paired: j.paired,
    });
    fs.copyFileSync(file, out + j.name);
  }
  fs.writeFileSync(
    out + "checks.json",
    JSON.stringify({ checks, targets }, null, 2),
  );
  await wait(1100);
  for (const name of fs.readdirSync(rd + "profile"))
    if (/^history\.sqlite(-wal|-shm)?$/.test(name))
      fs.copyFileSync(rd + "profile/" + name, out + name);
  if (checks.length !== 3) throw Error("Not all downloads completed");
  log("PASS three direct downloads");
})()
  .catch((e) => {
    log(
      String(e.message)
        .replace(/https?:\S+/g, "[link]")
        .slice(0, 240),
    );
    process.exitCode = 1;
  })
  .finally(async () => {
    if (uhd) await uhd.end();
    if (ctx) await ctx.close();
    if (desktop?.exitCode === null) desktop.kill();
  });
