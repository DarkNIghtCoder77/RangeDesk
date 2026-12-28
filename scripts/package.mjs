import {
  mkdir,
  readdir,
  copyFile,
  cp,
  writeFile,
  readFile,
} from "node:fs/promises";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { writeGuide } from "./chrome-guide.mjs";
import { join } from "node:path";
// The MinGW tar on some developer PATHs creates a TAR even with a .zip name.
const tar = join(process.env.SystemRoot, "System32", "tar.exe");
const out = "artifacts";
await mkdir(out, { recursive: true });
const installers = "target/release/bundle/nsis";
const { version, productName } = JSON.parse(
  await readFile("apps/desktop/src-tauri/tauri.conf.json", "utf8"),
);
const installer = (await readdir(installers)).find(
  (s) => s.includes("_" + version + "_x64") && s.endsWith("-setup.exe"),
);
if (!installer) throw Error("No x64 NSIS installer found");
const setup = productName + "-" + version + "-windows-x64-unsigned-setup.exe";
const list = [setup, "rangedesk.exe", "rangedesk-host.exe", "browser-host.ps1"];
list.push(await writeGuide(out, version));
await copyFile(join(installers, installer), join(out, setup));
for (const f of list.slice(1, 3))
  await copyFile("target/release/" + f, join(out, f));
await copyFile("scripts/browser-host.ps1", join(out, "browser-host.ps1"));
for (const browser of ["chrome", "edge", "firefox"]) {
  const zip = browser + "-extension.zip";
  execFileSync(tar, [
    "-a",
    "-cf",
    join(out, zip),
    "-C",
    "apps/extension/dist/" + browser,
    ".",
  ]);
  list.push(zip);
}
if ((await readdir("target/release")).includes("WebView2Loader.dll")) {
  await copyFile(
    "target/release/WebView2Loader.dll",
    join(out, "WebView2Loader.dll"),
  );
  list.push("WebView2Loader.dll");
}
for (const [from, name] of [
  ["LICENSE", "LICENSE.txt"],
  ["docs/browser-setup.md", "browser-setup.md"],
  ["docs/third-party-notices.txt", "third-party-notices.txt"],
]) {
  await copyFile(from, join(out, name));
  list.push(name);
}
await cp("apps/extension/dist/chrome", join(out, "chrome-extension"), {
  recursive: true,
});
await cp(".tools/video-helper", join(out, "video-helper"), { recursive: true });
const portable = productName + "-" + version + "-windows-x64-portable.zip";
execFileSync(tar, [
  "-a",
  "-cf",
  join(out, portable),
  "-C",
  out,
  ...list.slice(1),
  "chrome-extension",
  "video-helper",
]);
list.push(portable);
for (const name of list.filter((s) => s.endsWith(".zip"))) {
  const bytes = await readFile(join(out, name));
  if (bytes.readUInt32LE() !== 0x04034b50) throw Error("Invalid ZIP " + name);
}
const hashes = [];
for (const f of list)
  hashes.push(
    createHash("sha256")
      .update(await readFile(join(out, f)))
      .digest("hex") +
      "  " +
      f,
  );
for (const dir of ["chrome-extension", "video-helper"])
  for (const ent of await readdir(join(out, dir), {
    recursive: true,
    withFileTypes: true,
  })) {
    if (!ent.isFile()) continue;
    const f = join(ent.parentPath, ent.name)
      .slice(out.length + 1)
      .replaceAll("\\", "/");
    hashes.push(
      createHash("sha256")
        .update(await readFile(join(out, f)))
        .digest("hex") +
        "  " +
        f,
    );
  }
await writeFile(join(out, "SHA256SUMS.txt"), hashes.join("\n") + "\n");
console.log(hashes.join("\n"));
