// Guest-only extension and native messaging tests. All callbacks are loopback.
import { spawn, execFileSync } from "node:child_process";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import fs from "node:fs";
import { createHash } from "node:crypto";
import { createServer } from "node:http";
if (process.env.USERNAME?.toLowerCase() !== "wdagutilityaccount")
  throw Error("Requires a fresh Windows Sandbox");
const input = "C:/TestInput",
  output = "C:/TestOutput",
  bin = "C:/rd";
const log = (msg) => fs.appendFileSync(output + "/browser.log", msg + "\r\n");
process.on("uncaughtException", (e) => {
  log(e.stack);
  process.exit(1);
});
fs.mkdirSync(bin);
process.chdir(bin);
for (const name of [
  "rangedesk.exe",
  "rangedesk-host.exe",
  "WebView2Loader.dll",
  "fixture.exe",
])
  fs.copyFileSync(join(input, name), join(bin, name));
const child = (exe, args, env = process.env) => {
  const p = spawn(exe, args, { env, windowsHide: true });
  p.stdout.on("data", (b) => log(String(b).slice(0, 500)));
  p.stderr.on("data", (b) => log(String(b).slice(0, 500)));
  p.on("error", (e) => log(e.message));
  return p;
};
log("Starting clean Windows guest");
const callbacks = [];
const callback = createServer((req, res) => {
  if (req.url === "/media-test") {
    res.setHeader("Content-Type", "text/html");
    res.end(
      '<html><body><video preload="none" controls><source src="' +
        source +
        '/tiny.bin" label="720p" type="video/mp4"><source src="/test-1080p.mp4"></video><audio controls preload="none" src="/voice.wav"></audio></body></html>',
    );
    return;
  }
  callbacks.push(req.url);
  log("Extension callback " + req.url);
  res.end("ok");
});
await new Promise((r) => callback.listen(0, "127.0.0.1", r));
const notify = "http://127.0.0.1:" + callback.address().port;
const fixture = spawn(bin + "/fixture.exe", [], { windowsHide: true });
const source = await new Promise((r) =>
  fixture.stdout.once("data", (data) => r(String(data).trim())),
);
for (const b of ["chrome", "edge", "firefox"]) {
  let desktop, browser;
  try {
    const profile = join(bin, "profile-" + b);
    const folder = join(
      bin,
      b === "chrome" ? "chrome-extension" : "extension-" + b,
    );
    fs.mkdirSync(profile);
    fs.cpSync(join(input, b), folder, { recursive: true });
    const env = {
      ...process.env,
      RANGEDESK_SMOKE: profile,
      RANGEDESK_SOURCE:
        source + (b === "chrome" ? "/connect/proposal" : "/proposal"),
    };
    const ext = JSON.parse(fs.readFileSync(folder + "/manifest.json", "utf8"));
    const host = {
      name: "org.rangedesk.desktop",
      description: "RangeDesk test",
      type: "stdio",
      path: join(bin, "rangedesk-host.exe"),
    };
    const firefox = b === "firefox";
    if (!firefox) {
      const der = Buffer.from(ext.key, "base64");
      const id = Array.from(
        createHash("sha256").update(der).digest("hex").slice(0, 32),
        (c) => "abcdefghijklmnop"[parseInt(c, 16)],
      ).join("");
      host.allowed_origins = ["chrome-extension://" + id + "/"];
    } else host.allowed_extensions = ["links@rangedesk.org"];
    ext.host_permissions = ["http://127.0.0.1/*"];
    fs.writeFileSync(folder + "/manifest.json", JSON.stringify(ext));
    if (b !== "chrome")
      fs.appendFileSync(
        folder + "/background.js",
        "\nchrome.runtime.onInstalled.addListener(async()=>{ const ok=await sendLink(" +
          JSON.stringify(source + "/tiny.bin") +
          ");await fetch(" +
          JSON.stringify(notify + "/" + b + "/") +
          "+ok)})",
      );
    if (b === "chrome") {
      // Guest-only simulated selection, through the actual player message channel.
      fs.writeFileSync(
        join(folder, "probe.js"),
        `
        (async()=>{
          for(let n=0; n<80 && !document.querySelector("rangedesk-download"); n++) await new Promise(r=>setTimeout(r,50));
          const data=scanPage().players;
          const valid=data[0].choices.map(c=>c.height).join(",")==="1080,720" && data[1].kind==="Audio" && !!document.querySelector("rangedesk-download");
          await fetch("/players/"+valid);
          if(!valid)return;
          const response=await chrome.runtime.sendMessage({action:"player",url:data[0].choices[1].url});
          await fetch("/chrome/"+!!response?.ok);
        })().catch(()=>fetch("/players/error"));
      `,
      );
      fs.appendFileSync(
        join(folder, "background.js"),
        `
         chrome.runtime.onInstalled.addListener(async()=>{
           await chrome.scripting.registerContentScripts([{id:"rd-test",js:["probe.js"],matches:["http://127.0.0.1/*"],allFrames:true,runAt:"document_idle"}]);
           await chrome.tabs.create({url:${JSON.stringify(notify + "/media-test")}});
         });
      `,
      );
    }
    const native = join(bin, b + ".json");
    fs.writeFileSync(native, JSON.stringify(host));
    const vendor = {
      chrome: "Google/Chrome",
      edge: "Microsoft/Edge",
      firefox: "Mozilla",
    }[b];
    const key = ["HKCU", "Software", vendor, "NativeMessagingHosts", host.name]
      .join("/")
      .replaceAll("/", "\\");
    if (b !== "chrome")
      execFileSync("reg.exe", [
        "add",
        key,
        "/ve",
        "/t",
        "REG_SZ",
        "/d",
        native,
        "/f",
      ]);
    let exe = "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
    if (b !== "edge") {
      const dir = join(bin, "browser-" + b);
      fs.mkdirSync(dir);
      execFileSync("tar.exe", [
        "-xf",
        input + "/" + b + "-test.tar",
        "-C",
        dir,
      ]);
      exe = join(dir, b + ".exe");
      if (firefox)
        execFileSync("tar.exe", ["-xf", input + "/webext-test.tar", "-C", bin]);
    }
    const version = execFileSync("powershell.exe", [
      "-NoProfile",
      "-Command",
      "(Get-Item -LiteralPath '" + exe + "').VersionInfo.FileVersion",
    ])
      .toString()
      .trim();
    log(b + " " + version);
    desktop = child(bin + "/rangedesk.exe", [], env);
    for (let i = 0; i < 100 && !fs.existsSync(profile + "/pipe.id"); i++)
      await wait(100);
    await wait(1100);
    if (firefox)
      browser = child(
        process.execPath,
        [
          join(bin, "node_modules/web-ext/bin/web-ext.js"),
          "run",
          "--source-dir",
          folder,
          "--no-input",
          "--no-reload",
          "--firefox",
          exe,
          "--args=-headless",
        ],
        { ...env, MOZ_HEADLESS: "1" },
      );
    else
      browser = child(
        exe,
        [
          "--headless=new",
          "--no-first-run",
          "--no-default-browser-check",
          "--user-data-dir=" + join(bin, b + "-temp"),
          "--load-extension=" + folder,
          "about:blank",
        ],
        env,
      );
    for (let i = 0; i < 150 && !fs.existsSync(profile + "/result.json"); i++)
      await wait(100);
    const report = JSON.parse(
      fs.readFileSync(profile + "/result.json", "utf8"),
    );
    if (
      report.jobs?.length === 1 &&
      report.jobs[0].state === "completed" &&
      report.jobs[0].bytes === "1024" &&
      callbacks.includes("/" + b + "/true") &&
      (b !== "chrome" || callbacks.includes("/players/true"))
    )
      log("PASS " + b + " one approved download");
    else log("FAIL " + b + " " + report.error);
  } catch (e) {
    log("FAIL " + b + " " + e.message);
  } finally {
    for (const proc of [browser, desktop])
      if (proc?.exitCode === null) proc.kill();
    await wait(700);
  }
}
fixture.kill();
callback.close();
process.exit(0);
