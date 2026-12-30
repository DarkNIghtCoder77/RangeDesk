# Browser integration on Windows

## Chrome

1. Install RangeDesk 0.1.13 or extract the complete portable ZIP to a permanent private folder. Leave the app, native host, video-helper and extension folders together.
2. In RangeDesk, choose **Add to Chrome** on the toolbar. Click the blue **Add to Chrome** button. RangeDesk registers its native helper for this Windows account, enables proposals, copies the extension folder path and opens Chrome. If automatic copying is unavailable, click **Copy path**.
3. Go to `chrome://extensions` if needed. Turn on **Developer mode** in the upper right. Click **Load unpacked**, paste the copied path with **Ctrl+V** in the folder dialog and choose **Select Folder**. The folder must contain manifest.json. Check the blue switch on the RangeDesk card. Chrome requires this step for an unpublished development extension. The setup panel includes screenshots of each step. See [Chrome's guide](https://developer.chrome.com/docs/extensions/get-started/tutorial/hello-world#load-unpacked).
4. On a web page, click the extension. **Media** lists video and audio files. Select an available quality, click **Download**, then review the file in RangeDesk. **Page links** lists up to 250 links for review in batches of up to 64. The browser's usual download command remains available.
5. Download buttons appear automatically on players where the browser allows site access. Reload any tabs already open when you enabled the extension. Click **↓ Download** over a player, select the quality, then **Send to RangeDesk**. Turn off **Show download buttons on websites** to hide the controls. To restrict site access, use Chrome’s extension settings.
6. To remove this integration, choose **Disconnect** in RangeDesk and remove the extension from Chrome before uninstalling or moving the folder. To move it, reconnect and reload the correct unpacked folder. If you have no other browser integrations, turn off browser proposals in General.

<details>
<summary>Show the Chrome controls for loading the extension</summary>

Turn on **Developer mode**. Chrome will show the **Load unpacked** button.

![Developer mode and Load unpacked in Chrome](../apps/desktop/public/guide/load.png)

Select the folder that contains `manifest.json`. Check that the RangeDesk switch is on. The arrow reloads the extension after an update. Version numbers in this illustration can differ from the installed version.

![Enabled RangeDesk card in Chrome with its reload button](../apps/desktop/public/guide/card.png)

</details>

The expected Chrome extension ID is `hjjlgjlmalcindkplmhknmeoidfpjfem`. No manual ID entry is needed. If the browser cannot send a link, open the app, repeat **Add to Chrome** and reload the extension.

## Background downloads and custom players

Start playback, then choose **↓ Download** on the player. For public HLS or DASH streams, the extension shows source hosts and available resolutions. Select a quality, choose **Send to RangeDesk**, and review the estimate and destination. Select **Start** before closing the browser tab. RangeDesk can then save and combine the tracks independently. The amount shown with ≈ is based on the advertised bitrate.

Closing the main window during a download sends RangeDesk to the Windows system tray by default. Click the tray icon to reopen it. Right-click and choose **Exit and checkpoint downloads** to stop the app. Settings → General has separate options for background downloads and keeping the app in the tray when idle. Downloads need an awake computer with network access.

The extension uses player sources and the page's resource timing entries. A player can display a temporary blob address while it fetches a real playlist. When a page loads several videos or ads, confirm that you picked the right source. RangeDesk supports finite unencrypted HLS and single-period DASH clips with compatible AVC and AAC tracks. Some layouts, encrypted media, live broadcasts, and sources requiring account cookies or special request headers are unavailable.

## Download links

Click a direct file link such as an EXE, PDF or ZIP to open a separate confirmation window. Check the file type, name, destination and size. **Start** begins the download, **Download later** queues it, and **Cancel** discards it. If more links arrive, review each in turn. **Size unknown** means the server did not provide a usable length. A **Source** size describes the input before conversion.

The extension handles ordinary left clicks on HTTP or HTTPS file links and links with a download attribute. In Chrome and Edge the extension also checks downloads that follow a website button click, a JavaScript action or a redirect. Chrome may ask for permission to manage downloads after an upgrade. Refresh any open pages after reloading the extension.

When the browser reports a download, RangeDesk checks whether the final URL provides a usable file size without login cookies. If so, use **Start** or **Download later** in RangeDesk. Chrome can briefly list a canceled attempt because RangeDesk takes over the transfer. Do not retry that entry in Chrome unless you want another copy.

For a generated blob or data link, or a file whose size cannot be verified, **Save with your browser** keeps the existing transfer in Chrome. Choose **Start** to continue, or **Cancel** to discard it. This choice expires after 90 seconds. Browser-managed files use browser download settings and progress. A long delay before the download, a missing site permission, an unmatched click, or a blocked download can leave the action entirely in Chrome.

Hold Ctrl while clicking, or turn off **Open download links in RangeDesk** to leave downloads with the browser. If the desktop cannot accept the request, the extension falls back to the browser. Firefox supports direct link capture and the player controls.

## Video sources

Reload the extension in the browser after upgrading, then reload any open video tabs. Check that the extension manager shows 0.1.13. When switching between installations, reconnect the desktop and load the matching unpacked extension.

Open an individual public YouTube video or Short, Facebook video or Reel, or Instagram post or Reel. Click **↓ Download** on the player, select a resolution or **Audio only · MP3**, and choose **Send to RangeDesk**. If player buttons are disabled, open the extension and click **Show video qualities**. Review the destination and approve the download in the desktop app. No pasted link, catalog search or separate Python installation is needed.

The menu lists verified sizes, with the highest quality selected. Labels use the shorter side in pixels, so vertical videos may have unusual labels. RangeDesk saves new public video downloads as MP4 with H.264 video and AAC audio. It copies compatible tracks and converts the others locally. Preparing a 4K MP4 takes extra time and space. The final size can differ from the combined input size.

Double-click the download to view the transfer rate and active connections. Choose **Pause** to keep the saved portions of both tracks, then **Resume** to continue, even after closing and reopening RangeDesk. Keep the temporary files in the destination folder.

New YouTube jobs can [refresh expired media links automatically](using-rangedesk.md#automatic-youtube-recovery). Update both the desktop app and extension to 0.1.13 so the app receives the public video ID. **Refresh URL** remains available for single-file downloads.

For older files with playback problems, click **Repair video** and choose the original. The app creates a separate compatible MP4 in the same folder. If a track is missing, download the original post again.

The helper runs signed out. Individual posts can be unavailable due to region, rate limits, login requirements or unsupported formats. Protected streams, live streams, DRM and restricted posts are outside this feature. A feed containing unrelated videos has no single post ID. Open the specific post to download.

- **A file on the current page**. If the publisher supplies a direct file, choose the available quality in the player menu. The extension checks standard media elements and visible file download links associated with a single player.
- **An owner-provided link**. Choose **Use owner download link** in a player menu or the extension popup. Paste up to eight authorized HTTPS video links in the extension tab, one per line, and choose **Check files**. Select a quality, then choose **Send to RangeDesk**. A private file needs a working direct link that authorizes the download without account cookies. A watch page alone will not work. If the server disallows metadata checks by the extension, use the direct URL in RangeDesk’s **Add URL** dialog.
- **Optional catalog search** remains available from the extension popup on NASA pages. The player’s social video menu never uses the catalog. Any catalog files come from NASA's own servers.

The desktop always asks for review before a new transfer. Sites that provide only protected playback or require a signed-in browser may require their official export workflow.

## What the picker can download

The picker looks at ordinary HTML video and audio sources and direct media links. It can list 720p, 1080p and other resolutions when a page provides them. Source means there is no known resolution. For a video with sound, **Audio only · MP3** saves the audio track. RangeDesk uses a separate audio source when available. For combined files it transfers the source and extracts audio locally. The final MP3 size can differ from the source size. On YouTube, Facebook, Instagram and other sites a player may have only a browser-local stream, a protected source or a URL requiring sign-in. Use the site's own download or export option in that case. The extension does not import sessions, join stream fragments, decrypt protected media or intercept browser traffic. Only download files you have permission to save. The extension reads limited metadata to check file choices. Review each proposed download in the desktop app.

## Edge and Firefox

Use the portable package. Start RangeDesk and enable browser proposals in Settings → General. Extract the matching extension ZIP. Use **Load unpacked** in Edge and copy the installed ID. In Firefox, temporarily load the extracted manifest from the debugging page. These are development builds. From the portable folder, run the applicable command with your extension ID.

```powershell
.\browser-host.ps1 -Browser edge -ExtensionId 'abcdefghijklmnopabcdefghijklmnop' -HostPath .\rangedesk-host.exe
.\browser-host.ps1 -Browser firefox -HostPath .\rangedesk-host.exe
```

Right-click a direct link and choose **Download with RangeDesk**. To remove a companion run the matching command, remove the extension and then disable proposals if no longer needed.

```powershell
.\browser-host.ps1 -Browser edge -Uninstall
.\browser-host.ps1 -Browser firefox -Uninstall
```

The Windows host reads one little-endian length-prefixed UTF-8 JSON message per invocation. Browser-specific manifests are generated at registration time. Chromium uses exact allowed origins and Firefox uses the fixed ID links@rangedesk.org. The host attempts to start the sibling desktop executable if needed. It never launches downloaded files. The desktop records the request ID with the job. A presented proposal awaits a decision. An accepted response requires a stored job. Pending drafts and the most recent declined IDs are held in memory.

References include [Chrome native messaging](https://developer.chrome.com/docs/extensions/develop/concepts/native-messaging), [Edge native messaging](https://learn.microsoft.com/en-us/microsoft-edge/extensions/developer-guide/native-messaging) and [Firefox native messaging](https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/Native_messaging).
