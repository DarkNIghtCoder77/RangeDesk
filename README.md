<p align="center">
  <img src="apps/desktop/src-tauri/icons/128x128.png" width="84" height="84" alt="RangeDesk download arrow">
</p>
<h1 align="center">RangeDesk</h1>
<p align="center"><strong>Open-source download manager for Windows and Android</strong></p>
<p align="center">
  <a href="https://github.com/DarkNIghtCoder77/RangeDesk/actions/workflows/ci.yml"><img alt="Automated checks" src="https://github.com/DarkNIghtCoder77/RangeDesk/actions/workflows/ci.yml/badge.svg"></a>
  <a href="docs/downloads/README.md"><img alt="Windows x64" src="https://img.shields.io/badge/Windows-x64-1554dc"></a>
  <a href="apps/android/README.md"><img alt="Android 11 and later" src="https://img.shields.io/badge/Android-11%2B-08785a"></a>
  <a href="LICENSE"><img alt="MIT license" src="https://img.shields.io/badge/License-MIT-334155"></a>
</p>
<p align="center">Queue links, pick a video quality and keep downloading in the background.<br>Use the Chrome extension on Windows or share a link directly to RangeDesk on Android.</p>

<p align="center">
  <a href="https://github.com/DarkNIghtCoder77/RangeDesk/releases/download/v0.1.13/RangeDesk-0.1.13-windows-x64-unsigned-setup.exe"><img width="236" height="62" src="docs/downloads/windows.svg" alt="Download the Windows x64 installer, 46.1 MiB"></a>
  <a href="https://github.com/DarkNIghtCoder77/RangeDesk/releases/download/android-v0.1.5/RangeDesk-Android-0.1.5.apk"><img width="236" height="62" src="docs/downloads/android.svg" alt="Download the Android APK, 50.5 MiB"></a>
  <br>
  <a href="https://github.com/DarkNIghtCoder77/RangeDesk/releases/download/v0.1.13/RangeDesk-0.1.13-windows-x64-portable.zip"><img width="236" height="62" src="docs/downloads/portable.svg" alt="Download the portable Windows x64 ZIP, 61.0 MiB"></a>
  <a href="https://github.com/DarkNIghtCoder77/RangeDesk/releases/download/v0.1.13/RangeDesk-0.1.13-chrome-extension.zip"><img width="236" height="62" src="docs/downloads/chrome.svg" alt="Download the Chrome extension ZIP, 29.8 KiB"></a>
</p>
<p align="center">
  <a href="https://github.com/DarkNIghtCoder77/RangeDesk/releases/tag/v0.1.13"><strong>Windows &amp; Chrome 0.1.13</strong></a> ·
  <a href="https://github.com/DarkNIghtCoder77/RangeDesk/releases/tag/android-v0.1.5"><strong>Android 0.1.5</strong></a> ·
  <a href="https://github.com/DarkNIghtCoder77/RangeDesk/releases/download/v0.1.13/SHA256SUMS.txt">Windows checksums</a> ·
  <a href="https://github.com/DarkNIghtCoder77/RangeDesk/releases/download/android-v0.1.5/SHA256SUMS.txt">Android checksum</a>
</p>
<p align="center">
  <a href="https://darknightcoder77.github.io/RangeDesk/"><strong>RangeDesk website</strong></a> ·
  <a href="#get-started">Get started</a> ·
  <a href="#windows-and-chrome">Windows and Chrome</a> ·
  <a href="#android">Android</a> ·
  <a href="docs/verification.md">Test results</a> ·
  <a href="#development">Build from source</a>
</p>

## Get started

| Download | Setup |
| --- | --- |
| [Windows installer](https://github.com/DarkNIghtCoder77/RangeDesk/releases/download/v0.1.13/RangeDesk-0.1.13-windows-x64-unsigned-setup.exe) | On Windows 10 or 11 x64, run the installer and open RangeDesk from Start. Both Windows editions include the Chrome extension. |
| [Android APK](https://github.com/DarkNIghtCoder77/RangeDesk/releases/download/android-v0.1.5/RangeDesk-Android-0.1.5.apk) | On Android 11 or later (ARM64 or x86-64), open the signed APK in Files. If prompted, allow this source to install it. You can revoke that permission afterward. |
| [Portable Windows ZIP](https://github.com/DarkNIghtCoder77/RangeDesk/releases/download/v0.1.13/RangeDesk-0.1.13-windows-x64-portable.zip) | Choose **Extract All** and run `rangedesk.exe`. Keep the extracted files together. |
| [Chrome extension ZIP](https://github.com/DarkNIghtCoder77/RangeDesk/releases/download/v0.1.13/RangeDesk-0.1.13-chrome-extension.zip) | Requires the Windows app. Click **Add to Chrome** in RangeDesk. At `chrome://extensions`, enable **Developer mode** and **Load unpacked**. Select the bundled folder or the extracted ZIP folder containing `manifest.json`. |

The Windows builds are unsigned. [Verify the file checksum](docs/downloads/README.md#verify-a-download) before running it. When upgrading, exit the desktop app from the tray, update the app and reload the matching extension. Refresh any open video tabs.

## Windows and Chrome

**New in v0.1.13** · Play a video, open **↓ Download** and choose a resolution or MP3. The extension can detect public HLS and DASH playlists even when a custom player displays a temporary blob address. Select **Send to RangeDesk**, review the file and press **Start**. You can then close the tab.

| 1. Choose the source and quality in Chrome | 2. Confirm the size and destination in RangeDesk |
| --- | --- |
| [![Chrome extension offering HLS qualities from 270p to 1080p and MP3](docs/screenshots/v0.1.13/HLS-qualities.png)](docs/screenshots/v0.1.13/HLS-qualities.png) | [![Windows Add download window with estimated size and Start button](docs/screenshots/v0.1.13/HLS-review.png)](docs/screenshots/v0.1.13/HLS-review.png) |
| [![DASH player with 1080p, 720p, 360p and 180p choices](docs/screenshots/v0.1.13/DASH-qualities.png)](docs/screenshots/v0.1.13/DASH-qualities.png) | [![Both HLS and DASH downloads complete in the desktop app](docs/screenshots/v0.1.13/DASH-complete.png)](docs/screenshots/v0.1.13/DASH-complete.png) |

**Background downloads** · Close the main window during a transfer to keep the queue running in the system tray. Click the tray icon to return, or right-click and choose **Exit and checkpoint downloads** to stop. Keep your PC awake and connected.

[Set up Chrome with screenshots](docs/browser-setup.md#chrome) · [Windows user guide](docs/using-rangedesk.md) · [Stream tests](docs/verification.md#background-downloads-and-streams-in-v0113)

## Android

**Share → RangeDesk** sends a link from another app. You can also paste a batch in **Add URL** or play a video in **Open browser** and tap **↓ Download**. Choose a compatible quality or audio only where offered. Allow notifications to see progress and pause transfers outside the app.

| Detect the player | Choose quality | Resume a transfer | Find the saved file |
| --- | --- | --- | --- |
| ![Android browser with a Download HLS button](apps/android/screenshots/0.1.4/hls.png) | ![Android quality menu up to 1080p](apps/android/screenshots/0.1.3/hls-quality.png) | ![Resumed Android transfer showing 4.19 MiB per second](apps/android/screenshots/0.1.4/resumed.png) | ![The completed 720p download on Android](apps/android/screenshots/0.1.4/finished.png) |

**New in Android 0.1.5** · Long-press a download or status to select it. Tap more items or use **Select all** in the current filter. Share or delete the selection, or save multiple statuses to the gallery at once.

| Select downloads | Save multiple statuses | Manage gallery copies |
| --- | --- | --- |
| ![Select downloads](apps/android/screenshots/0.1.5/downloads-select.png) | ![Save multiple statuses](apps/android/screenshots/0.1.5/status-all.png) | ![Manage gallery copies](apps/android/screenshots/0.1.5/saved-select.png) |

**WhatsApp Status** · Optionally keep a private 30-day archive of statuses already viewed and stored on your device. Save a separate copy before it expires if you have permission to keep it. Turning off auto-save stops new imports. Existing timers keep counting down, and gallery copies have no expiry. Only this feature needs **All files access**. Ordinary downloads work without it.

[Android installation and usage](apps/android/README.md) · [Status and privacy](apps/android/README.md#whatsapp-status) · [Emulator screenshots and playback tests](apps/android/TESTING.md)

Both apps support compatible public, unencrypted on-demand HLS and DASH streams. Available qualities vary by source. Live broadcasts, DRM and media requiring account cookies are unsupported. Only download content you have permission to save.

## More Windows features

| Task | How RangeDesk handles it |
| --- | --- |
| Download a large file | Uses up to 16 parallel HTTP range requests on eligible files of 16 MiB or more. The server, network and disk determine actual speed. |
| Resume after a restart | Saves completed ranges locally and [refreshes expired links for eligible YouTube downloads](docs/using-rangedesk.md#automatic-youtube-recovery). **Refresh URL** checks that a replacement link points to the same file before reusing saved data. |
| Save a group of files | Batch Add checks for duplicates, finds files on supported public pages and lets you review the selection. |
| Organize transfers | Set category folders, queue priorities, scheduled starts and bandwidth limits. |
| Verify a download | Enter a publisher’s SHA-256 checksum before starting, or inspect the calculated hash after completion. |
| Save video or audio | Choose an available resolution up to 4K, or select **Audio only · MP3** on supported videos. Conversion runs locally. |

## More Windows screenshots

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

## Windows browser integration and privacy

**Chrome and Edge** can hand off direct file links, JavaScript-triggered downloads and redirects. When an export exists only in a tab, RangeDesk asks for confirmation and the browser saves it. Chrome may show a canceled entry when the desktop takes over. Hold **Ctrl** while clicking to keep the download in the browser. **Firefox** supports direct links and player controls.

On supported public **YouTube, Facebook and Instagram** posts, open **↓ Download** on the player. Choose a quality or MP3, then **Send to RangeDesk**. Availability depends on the files offered to signed-out visitors. Private watch pages, protected streams and live broadcasts are unsupported. Only save content you have permission to download.

RangeDesk checks the clipboard when you open **Add URL**. It stores history locally, protects saved URLs with Windows DPAPI and does not import browser cookies. See [permissions and local data](docs/privacy.md) before enabling the extension.

## Development

The [Android project](apps/android/README.md#build) uses Gradle and the Android SDK. Run its build commands from `apps/android`.

The Windows app uses a Rust transfer engine, SQLite, Tauri 2 and React. A native messaging host connects the browser extensions to the desktop. To run the development app after [installing prerequisites](docs/build.md), use PowerShell.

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
