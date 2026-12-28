import { copyFile, mkdir } from "node:fs/promises";
for (const [browser, manifest] of [
  ["chrome", "chromium"],
  ["edge", "chromium"],
  ["firefox", "firefox"],
]) {
  const out = "dist/" + browser + "/";
  await mkdir(out, { recursive: true });
  for (const file of [
    "background.js",
    "popup.js",
    "media.js",
    "overlay.js",
    "links.js",
    "sources.js",
  ])
    await copyFile("dist/js/" + file, out + file);
  for (const file of ["popup.html", "popup.css", "sources.html", "sources.css"])
    await copyFile("src/" + file, out + file);
  await copyFile("manifests/" + manifest + ".json", out + "manifest.json");
  await copyFile("../desktop/src-tauri/icons/128x128.png", out + "icon.png");
}
