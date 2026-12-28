import { mkdir, copyFile, readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { writeGuide } from "./chrome-guide.mjs";
const ext = JSON.parse(
  await readFile("apps/extension/dist/chrome/manifest.json", "utf8"),
);
const id = Array.from(
  createHash("sha256")
    .update(Buffer.from(ext.key, "base64"))
    .digest("hex")
    .slice(0, 32),
  (c) => "abcdefghijklmnop"[parseInt(c, 16)],
).join("");
if (
  !(await readFile("apps/desktop/src-tauri/src/chrome.rs", "utf8")).includes(
    "chrome-extension://" + id + "/",
  )
)
  throw Error("Native host and extension must have the same ID");
await mkdir(".tools/package-host", { recursive: true });
await writeGuide(".tools/package-host", ext.version);
await copyFile(
  "target/release/rangedesk-host.exe",
  ".tools/package-host/rangedesk-host.exe",
);
