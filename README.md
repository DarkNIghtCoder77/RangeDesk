<p align="center">
  <img src="apps/desktop/src-tauri/icons/128x128.png" width="84" height="84" alt="RangeDesk download arrow">
</p>
<h1 align="center">RangeDesk</h1>
<p align="center"><strong>Open-source download manager for Windows</strong></p>
<p align="center">
  <a href="https://github.com/DarkNIghtCoder77/RangeDesk/actions/workflows/ci.yml"><img alt="Automated checks" src="https://github.com/DarkNIghtCoder77/RangeDesk/actions/workflows/ci.yml/badge.svg"></a>
  <a href="docs/build.md"><img alt="Windows x64" src="https://img.shields.io/badge/Windows-x64-1554dc"></a>
  <a href="docs/architecture.md"><img alt="Rust and Tauri 2" src="https://img.shields.io/badge/Rust-Tauri%202-172945"></a>
  <a href="LICENSE"><img alt="MIT license" src="https://img.shields.io/badge/License-MIT-08785a"></a>
</p>
<p align="center">
  <a href="#get-started">Get started</a> ·
  <a href="docs/browser-setup.md">Connect Chrome</a> ·
  <a href="docs/using-rangedesk.md">User guide</a> ·
  <a href="docs/verification.md">Real-world tests</a> ·
  <a href="docs/build.md">Build from source</a>
</p>

RangeDesk brings resumable HTTP downloads, batch queues and browser integration to one Windows desktop app. Click a website’s download button to review the file, or copy several links and press **Ctrl+N**. Your queue and download history stay on your computer.

<p align="center">
  <a href="docs/screenshots/download-review.png"><img src="docs/screenshots/download-review.png" width="930" alt="RangeDesk Add download window over Sublime Text in Chrome showing a 26.84 MiB ZIP, destination and Start button"></a>
  <br><sub>Chrome caught the download after a website script started it. RangeDesk displayed the ZIP name and size before saving.</sub>
</p>

## Get started

1. **Build the app** using the [Windows build guide](docs/build.md). Version 0.1.11 is a development build. The repository contains source code. Running `pnpm package` produces an unsigned Windows installer and a portable ZIP.
2. **Start a download.** Copy a file link, press **Ctrl+N** and check the destination. Press **Enter** to start. Multiple links open Batch Add.
3. **Connect Chrome** if you want website buttons and video controls. Select **Add to Chrome** in RangeDesk, then follow the [illustrated setup steps](docs/browser-setup.md#chrome). Refresh previously opened tabs.
4. **Double-click a download** to see the live transfer rate, remaining time, active connections and saved ranges. Closing this window leaves the transfer running.

## What you can do

| Task | How RangeDesk handles it |
| --- | --- |
| Download a large file | Uses up to 16 parallel HTTP range requests on eligible files of 16 MiB or more. The server, network and disk determine actual speed. |
| Resume after a restart | Saves completed ranges locally. **Refresh URL** checks that a replacement link points to the same file before reusing saved data. |
| Save a group of files | Batch Add checks for duplicates, finds files on supported public pages and lets you review the selection. |
| Organize transfers | Set category folders, queue priorities, scheduled starts and bandwidth limits. |
| Verify a download | Enter a publisher’s SHA-256 checksum before starting, or inspect the calculated hash after completion. |
| Save video or audio | Choose an available resolution up to 4K, or select **Audio only · MP3** on supported videos. Conversion runs locally. |

## Screenshots

<table>
  <tr>
    <td width="50%" valign="top"><a href="docs/alpine-16.jpg"><img src="docs/alpine-16.jpg" alt="Alpine Linux ISO downloading with 16 active connections and 22 saved ranges"></a><br><strong>Live transfer details</strong><br>Each row shows an active request. Saved ranges can outnumber connections.</td>
    <td width="50%" valign="top"><a href="docs/screenshots/audio-options.png"><img src="docs/screenshots/audio-options.png" alt="RangeDesk Chrome extension showing 1080p, 720p and MP3 on a public USGS video"></a><br><strong>Choose video quality or MP3</strong><br>The player menu lists the formats available for that specific video.</td>
  </tr>
  <tr>
    <td width="50%" valign="top"><a href="docs/screenshots/firefox-redirect.png"><img src="docs/screenshots/firefox-redirect.png" alt="Chrome showing RangeDesk after Mozilla's redirect chain, with the Firefox installer size and application icon"></a><br><strong>Website download buttons</strong><br>Review the final file after a redirect. Start, queue or cancel the download.</td>
    <td width="50%" valign="top"><a href="docs/screenshots/mp3-downloads.png"><img src="docs/screenshots/mp3-downloads.png" alt="RangeDesk showing three completed MP3 downloads from public YouTube, Facebook and Instagram videos"></a><br><strong>Audio downloads</strong><br>All three test files decoded with sound and played in the Windows media player.</td>
  </tr>
</table>

[See test details and playback measurements](docs/verification.md) · [Compare four and sixteen connections](PROGRESS.md#connection-comparison)

## Browser integration and privacy

**Chrome and Edge** can hand off direct file links, JavaScript-triggered downloads and redirects. When an export exists only in a tab, RangeDesk asks for confirmation and the browser saves it. Chrome may show a canceled entry when the desktop takes over. Hold **Ctrl** while clicking to keep the download in the browser. **Firefox** supports direct links and player controls.

On supported public **YouTube, Facebook and Instagram** posts, open **↓ Download** on the player. Choose a quality or MP3, then **Send to RangeDesk**. Availability depends on the files offered to signed-out visitors. Private watch pages, protected streams and live broadcasts are unsupported. Only save content you have permission to download.

RangeDesk checks the clipboard when you open **Add URL**. It stores history locally, protects saved URLs with Windows DPAPI and does not import browser cookies. See [permissions and local data](docs/privacy.md) before enabling the extension.

## Development

The app uses a Rust transfer engine, SQLite, Tauri 2 and React. A native messaging host connects the browser extensions to the desktop. To run the development app after [installing prerequisites](docs/build.md), use PowerShell.

```powershell
git clone https://github.com/DarkNIghtCoder77/RangeDesk.git
cd RangeDesk
pnpm install --frozen-lockfile
pnpm build
pnpm dev
```

[Architecture](docs/architecture.md) · [Test plan](docs/test-plan.md) · [Contributing](CONTRIBUTING.md) · [Report a security issue](SECURITY.md)

## License

RangeDesk source code is available under the [MIT License](LICENSE). Third-party tools, media, trademarks and screenshots of other products retain their respective rights. Packaged builds run FFmpeg separately under its [own license](docs/ffmpeg-notice.txt). See the [third-party notices](docs/third-party-notices.txt).
