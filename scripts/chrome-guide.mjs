import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
export async function writeGuide(out, version) {
  const sections = [
    [
      "developer",
      "Turn on Developer mode",
      "Open a new tab with <kbd>Ctrl</kbd> + <kbd>T</kbd>. Type <code>chrome://extensions</code> in the address bar and press Enter. Turn on the switch in the upper right.",
    ],
    [
      "load",
      "Choose Load unpacked",
      "Click <b>Load unpacked</b>. In the folder dialog, press <kbd>Ctrl</kbd> + <kbd>V</kbd> to paste the path and click <b>Select Folder</b>. If needed, use <b>Copy path</b> in RangeDesk. The folder is called <code>chrome-extension</code> and contains <code>manifest.json</code>.",
    ],
    [
      "card",
      "Check the RangeDesk switch",
      "Look for the blue switch. Pin RangeDesk from Chrome’s puzzle menu. Download buttons appear automatically on allowed sites. Reload open video tabs. Turn the buttons off in the extension if you prefer.",
    ],
  ];
  let body = "";
  for (const [index, [name, title, text]] of sections.entries()) {
    const image = await readFile("apps/desktop/public/guide/" + name + ".png");
    body +=
      "<section><h2><span>" +
      (index + 1) +
      "</span>" +
      title +
      "</h2><p>" +
      text +
      '</p><img alt="' +
      title +
      '" src="data:image/png;base64,' +
      image.toString("base64") +
      '"></section>';
  }
  const file = "Chrome-setup.html";
  await writeFile(
    join(out, file),
    `<!doctype html><html lang="en"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>RangeDesk • Chrome setup</title>
<style>body{background:#f4f7fc;color:#162441;font:16px/1.5 "Segoe UI",sans-serif;margin:0}main{max-width:680px;margin:32px auto;padding:0 18px}header{padding:0 6px}small{font-weight:650;color:#134cee}h1,h2,p{margin:8px 0}h1{font-size:30px}h2{font-size:20px;display:flex;align-items:center;gap:12px}span{background:#134cee;color:white;display:inline-grid;place-items:center;width:30px;height:30px;border-radius:50%;font-size:16px}section{border:1px solid #dce2ed;background:#fff;padding:15px 24px;margin:16px 0;border-radius:14px;break-inside:avoid}p{color:#394967}img{display:block;max-width:100%;border-radius:8px;border:1px solid #dce2ed;margin:18px auto 10px}kbd,code{background:#ebf0fc;padding:2px 5px;border-radius:4px}footer{font-size:14px;color:#536480;padding:0 8px 24px}@media print{body{background:white;font-size:13px}main{margin:0 auto}section{padding:8px 18px;margin:9px 0}img{max-width:85%;margin:8px auto}}</style>
<main><header><small>RangeDesk ${version} &nbsp; / &nbsp; Windows</small><h1>Add RangeDesk to Chrome</h1>
<p>Install RangeDesk or extract the full portable ZIP to a permanent folder. In RangeDesk, choose <b>Settings → Chrome → Add to Chrome</b>. This connects the helper and copies the extension path. Complete these three steps in Chrome.</p></header>
${body}
<footer>Keep the extension folder in place. When updating the same installation, click the reload arrow on the RangeDesk card. If the folder moved, remove the old card and load the new folder. Managed browsers may restrict Developer mode.</footer></main></html>`,
  );
  return file;
}
