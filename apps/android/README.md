# RangeDesk for Android

[Android download and installation guide](https://darknightcoder77.github.io/RangeDesk/android/) · [RangeDesk website](https://darknightcoder77.github.io/RangeDesk/)

An open-source download manager for Android 11 and later. Version 0.1.5 supports 64-bit ARM phones and x86-64 Android devices. It includes a browser with player detection, HLS and DASH downloads, an Android share target, background transfers and an optional local archive for WhatsApp statuses.

| Play a video | Choose quality | Download |
| --- | --- | --- |
| ![Download HLS on the player](screenshots/0.1.3/hls-player.png) | ![DASH quality menu](screenshots/0.1.3/dash-quality.png) | ![HLS transfer](screenshots/0.1.3/hls-speed.png) |

## Install and start

1. [Download the signed APK](https://github.com/DarkNIghtCoder77/RangeDesk/releases/download/android-v0.1.5/RangeDesk-Android-0.1.5.apk) on your phone and open it in Files. If prompted, allow that source to install this APK. You can revoke that installation permission afterward.
2. Open **RangeDesk**. Downloads work without All files access. Allow notifications if you want progress outside the app.
3. In YouTube, Facebook, Instagram or Chrome, use **Share → RangeDesk → Start**. Choose an available quality or **Audio only** and press **Download**. This share action sends the link, without uploading the video or sending account cookies to a separate RangeDesk service.
4. Alternatively, tap **Add URL**. RangeDesk reads copied web links when you open the dialog. Paste up to 64 different links together for a batch. The app selects the highest verified MP4 quality with audio for each supported public post.
5. Files appear under **Downloads/RangeDesk**. Use the pause and resume controls on the list. Tap the row to open file details or remove a partial download. Clearing completed history leaves the downloaded file in place.

## Select multiple files

Long-press a row or thumbnail, then tap more items. **Select all** only includes the current filter. **Clear all**, the close button or Back cancels selection. Changing filters also clears it.

| List | Available actions |
| --- | --- |
| Downloads | Share completed files together. **Delete** removes selected completed files from storage and cancels selected unfinished transfers. To remove only a history entry, open the completed row and use **Clear history**. |
| Status | **Save to gallery** exports all selected photos and videos, reusing existing copies. **Share** gives the receiving app read access to the selected items. **Delete** removes only temporary copies. |
| Saved | Share or delete the selected gallery copies. Deletion leaves WhatsApp files and temporary copies in place. |

| Select downloads | Save multiple statuses | Manage gallery copies |
| --- | --- | --- |
| ![Select downloads](screenshots/0.1.5/downloads-select.png) | ![Save multiple statuses](screenshots/0.1.5/status-all.png) | ![Manage gallery copies](screenshots/0.1.5/saved-select.png) |

Check the confirmation before deleting. A receiving app can keep its own copy of anything you share.

## Background downloads

Start a download, then switch apps or lock your phone. RangeDesk runs transfers in a foreground service. A temporary partial wake lock keeps the processor available during the download and releases when the worker stops. Allow **Download notifications** in Settings to see progress and speed. Expand the notification and tap **Pause** to stop the transfer. Reopen the download list and tap **Resume** to continue.

The service restores interrupted jobs when Android restarts it or when you reopen the app. Manually paused jobs remain paused. The system can limit long-running work, especially after a force stop, a reboot or a data-sync timeout. Network availability and the original server determine whether partial data can be reused.

## Recovering a public video lookup

If a lookup times out or the connection drops, RangeDesk tries once more. **Try again** repeats just the failed links. An explicit verification or sign-in requirement stops automatic attempts. Use **Open video in browser** to view the original post. If the post is publicly playable, tap **Find video or audio** and then **Start** to check availability again. Playback alone does not guarantee a downloadable file. The app keeps verified YouTube choices in memory for up to three minutes, discards results close to expiry and requests a fresh list during expired-link recovery. It never imports account cookies.

Download cards show a live sample and a final average in MiB/s. The average counts newly transferred file bytes over the time spent fetching the tracks, including request latency. It excludes the initial quality lookup, saved bytes from earlier attempts, track combination and final export. [See the actual quality menus, speed readings and limitations](TESTING.md).

## Browser and media support

**Add URL** also accepts a public webpage. RangeDesk reads up to 1 MiB of its HTML and lists up to 24 candidate sources. Review the displayed file and host, select one, then tap **Download**. For ordinary pages with multiple candidates or a different media host, use one page at a time. The picker can include previews, ads or other clips from the same page.

**Open browser** opens Android WebView inside RangeDesk. Start playback and tap **↓ Download HLS**, **↓ Download DASH** or **↓ Download video** on the player. If the button is missing, tap **Find video or audio**. RangeDesk checks media elements, same-origin frames, accessible shadow roots and requests observed during playback. A custom player can use a temporary blob address and still expose a public playlist. Regular file downloads reached through JavaScript clicks or redirects open an Add download dialog.

The floating button works inside RangeDesk. Use Android's Share menu from other apps and external Chrome. Supported public YouTube, Facebook and Instagram posts use their site-specific lookup. The browser does not supply its account cookies to the download engine. Private posts, sign-in challenges, blobs without a backing media file, POST-only downloads and session-bound URLs can be unavailable. Public lookup can vary between attempts. Only download files you have permission to keep.

### HLS and DASH

Play a video in the browser or paste a public `.m3u8` or `.mpd` address into **Add URL**. Select a resolution and check the source host. The highest compatible resolution is selected initially. File sizes are estimates based on duration and bitrate. The player can request multiple tracks or load an advertisement, so check that the selected stream is the one you want.

RangeDesk downloads up to eight segments concurrently and assembles an MP4 locally. A pause keeps whole segments. Resume checks the selected quality, segment addresses and byte ranges. A changed playlist can require a restart. Keep space for the temporary segments, assembled file and final export. Once Android confirms an audio track and can decode a preview frame, RangeDesk publishes the MP4 to **Downloads/RangeDesk**.

Supported inputs include finished, unencrypted HLS with MPEG-TS or fragmented MP4 and static, single-period DASH with fragmented MP4. This path expects H.264 or HEVC video with AAC audio. Device codec support varies. Live streams, protected or encrypted media, midstream format changes, and some custom playback protocols are unsupported. See the [real player tests and screenshots](TESTING.md).

The embedded Python helper verifies public file candidates and checks for audio. For separate compatible tracks, Android's MediaExtractor and MediaMuxer create a single MP4 locally. Audio-only files use M4A. Available quality and playback depend on the source and device codecs. No upscaling is performed.

Large files use up to 16 parallel requests when byte ranges and a stable file identity are available. Progress is checkpointed in private storage. Unverified sources may restart from zero on resume. Expired links to supported posts trigger up to two fresh lookups of the selected quality. Partial data can only be reused when track identity matches. Make room for temporary tracks, the combined output and the final exported copy.

## WhatsApp Status

| Enable access | View the archive | Save a copy |
| --- | --- | --- |
| ![Android permission](screenshots/storage-access.png) | ![Test status archive](screenshots/status.png) | ![Status preview](screenshots/status-preview.png) |

1. Open **Status → Auto-save for 30 days → Open settings**. Turn on **Allow access to manage all files** for RangeDesk and go back. Android controls this [special access](https://developer.android.com/training/data-storage/manage-all-files). It grants broad access to shared files. Open-source distribution does not grant it automatically.
2. View a status in WhatsApp or WhatsApp Business. Return to **Status** and tap refresh if needed. The app can copy supported JPG, PNG, WebP and MP4 files that WhatsApp has stored in a readable `.Statuses` directory. It cannot fetch unseen, text-only, deleted or inaccessible statuses. Some WhatsApp versions and device vendors use other locations.
3. Tap a thumbnail for a preview. Use **Save to gallery** within 30 days for a separate copy in **Pictures/RangeDesk** or **Movies/RangeDesk**. The **Saved** tab lists these exports. Use the preview menu to remove a temporary copy early.
4. To stop importing, turn off auto-save. To revoke broad access, use **Settings → All files access**. Existing temporary copies remain subject to expiration. Uninstalling clears private copies and download checkpoints.

### Local retention and privacy

The app checks only the two status folders below and their legacy equivalents under shared storage. It does not read WhatsApp chats or contacts, and status media is never sent to a server by RangeDesk.

- `Android/media/com.whatsapp/WhatsApp/Media/.Statuses`
- `Android/media/com.whatsapp.w4b/WhatsApp Business/Media/.Statuses`

Open a preview to see the exact expiry date and time. Turning off auto-save stops new imports. Existing timers continue, even while auto-save is off. When you enable it again, only newly imported items get a fresh 30 days.

The 30-day clock starts when RangeDesk first copies each file. The temporary file is private to the app and excluded from backups. Expired items are filtered from the archive. Cleanup runs on app resume and during a [periodic Android job](https://developer.android.com/reference/android/app/job/JobInfo.Builder#setPeriodic(long)) requested every 15 minutes. Android can defer the job, particularly while the app is force-stopped or the device is asleep. Physical deletion can therefore happen after the deadline. The job leaves WhatsApp originals and gallery exports untouched. An expired file fingerprint prevents duplicate import while its source remains unchanged.

Active download links and partial progress are stored locally until completion or removal. Completed entries keep the file name, size and Android media URI. The browser can keep its own website data. Clear this under **Settings → Clear website data**. Prefer HTTPS because ordinary HTTP transfers lack transport encryption.

## Build

Install JDK 21, Android SDK platform 36, build tools 36.0.0 and Python 3.14. Set `JAVA_HOME` and `ANDROID_HOME`. The wrapper downloads Gradle and resolves the pinned build dependencies.

```powershell
.\gradlew.bat testDebugUnitTest lintDebug assembleDebug
.\gradlew.bat assembleRelease
```

For a locally signed Windows build, run `.\tools\sign-windows.ps1` after assembleRelease. The script creates a signing key on first use and protects its password with the current Windows account. The APK goes in `output/`. Keep `.local/signing/` private and securely backed up for updates. A different signing key cannot update an existing installation. The source archive excludes the keys and all generated builds.

See [verification and known limitations](TESTING.md). The original interface [concept](design/preview.png) is separate from the emulator screenshots.

## License

RangeDesk code is available under the [MIT License](LICENSE). Embedded and build dependencies retain their own terms. The project uses [AndroidX Media3](https://github.com/androidx/media), [Guava](https://github.com/google/guava), [jsoup](https://jsoup.org/license), [Chaquopy](https://chaquo.com/chaquopy/), [Python](https://www.python.org/), [yt-dlp](https://github.com/yt-dlp/yt-dlp), [certifi](https://github.com/certifi/python-certifi) and the Android SDK. RangeDesk is independent of the platforms it supports.
