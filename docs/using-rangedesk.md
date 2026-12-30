# Using RangeDesk on Windows

## Download speed

**Maximum speed** is on by default, including when upgrading from 0.1.0 or 0.1.1. It applies to new, queued and resumed downloads. RangeDesk ignores saved file, queue and global bandwidth caps in this mode and uses up to 16 parallel requests on eligible files of 16 MiB or more. Server throttling, your connection, storage, other active jobs and the configured request budgets can limit actual speed.

Select **Maximum speed** on the status bar or open **Settings → Limits**. Uncheck it and save to use your previous caps and worker count. The choice persists across restarts. Turning maximum speed back on releases active bandwidth waits. The app retains the saved custom limits.

## Automatic YouTube recovery

For new public YouTube downloads, RangeDesk saves the video ID from the matching Chrome extension or from a supported page added in the desktop app. If a media URL returns HTTP 403 or 410, RangeDesk requests fresh links up to three times, with a longer wait after each failure. Double-click the download to see **Refreshing YouTube link**.

For paired video and audio, RangeDesk checks the formats, lengths, track versions and saved range hashes. It downloads a missing piece before opening more connections. Leave the partial files in the destination folder. If the public format is unavailable or requests keep failing, RangeDesk keeps the saved ranges. Try **Resume** later. If the source changed, review the warning before choosing **Restart**.

Older jobs without a saved video ID cannot refresh this way. To use automatic recovery, start a new download from the public video page with the updated app and extension.

## Replacing an expired link

1. Obtain a fresh download link for the same file. Double-click the interrupted download and open **Download status**, or select it and press **Enter** for Details.
2. Paste the new link into **Refresh URL** and choose **Resume**. The window shows how many connections are active and how many byte ranges have already been saved. A paused download also accepts a replacement.
3. RangeDesk checks range support, file size and the strong ETag. A changed URL can reuse saved ranges after those checks when an expected SHA-256 was supplied, with a final checksum check before publication. Without an expected checksum, RangeDesk also reads the saved ranges from the replacement source for comparison. This uses bandwidth without overwriting the partial. If verification fails, try another matching link or choose **Restart** to start a new partial.

Only complete, synced ranges are reusable. A server that cannot provide validated byte ranges requires starting from zero. RangeDesk does not obtain fresh private links automatically.

## Public HLS and DASH videos

Play the video and choose **↓ Download** in the matching extension. Select a quality, send it to RangeDesk, and confirm **Start**. An ≈ before the size marks an estimate. You can close the tab once the download starts. See [which streams are supported](browser-setup.md#background-downloads-and-custom-players).

## Daily use

- Press **Ctrl+N** to add a direct link. The default folder is Downloads. Leave the filename blank to consider the server suggestion. Existing files get a numbered alternative. Expand the verification section to supply a SHA-256 or, in custom mode, an individual speed cap.
- **Batch Add** accepts pasted URLs or a UTF-8 text file. Press **Ctrl+V** in the main window or paste several links into **Add URL**. Separate links with spaces or new lines. Select **Find & download** to start all detected downloads, or **Review files** to choose individual files and queue them now or later. Duplicate links are skipped. Turn off **Find files on pages** for direct links that should go straight to the queue, including single-use URLs or intranet files. Configure destination folders by category under Settings.
- The scanner checks public HTTP and HTTPS pages, attachments, download links and ordinary HTML media sources. A supported public YouTube, Facebook or Instagram post uses the highest verified quality. It examines up to 64 candidate links in the first MiB of each page. It does not crawl subpages, run page scripts, import logins or open saved files automatically.
- **Start now** respects queue schedules and capacity. **Download later** puts a job on hold until Resume. Drag rows to change the order within a priority. Use Ctrl or Shift for multiple selection and **Ctrl+F** for search.
- A single click selects a row. Downloads start without opening extra windows. Double-clicking the same row again brings its existing window forward. **Hide** and the progress window’s **×** leave the transfer running.
- **Download status** shows overall progress, time remaining and live connections. Each connection bar tracks its current byte range. Dark blue marks saved ranges and light blue marks incoming bytes. In custom mode, **Speed limiter** changes this file’s limit during the transfer. Enter 0 to remove it.
- **Close when complete** is enabled by default. **On completion** can reveal the saved file in its folder. These choices last while the progress window is open. You can double-click an already completed row to see its destination and SHA-256.
- Pause preserves verified segments. A server without strong range support requires restarting from zero. If a file changes, use the details dialog to start a new partial. A private or expired URL can be refreshed there.
- Cancel stops the job. Open Details to discard its partial. **Remove** clears history while keeping local files. **Delete file** on the context menu requires separate confirmation.
- Closing the window with active or queued transfers keeps the app in the system tray by default. Use **Settings → General** to change this. To stop all transfers and close the app, use **Exit and checkpoint downloads** in the tray menu. Settings → Scheduler manages queues, active limits and local-time start days. Schedules run only while the app is open or in the tray.
