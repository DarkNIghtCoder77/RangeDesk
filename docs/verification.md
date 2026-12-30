# RangeDesk verification

## Background downloads and streams in v0.1.13

The Windows Sandbox tests used an instrumented desktop build and Chrome for Testing. Both public players exposed playlists during playback. Each menu offered 1080p. The test selected smaller formats, closed the tab and decoded the complete ten-minute files. A separate check of the packaged Windows helper found the same six HLS and four DASH qualities.

| Player | Test selection | Completed download | Decoded video and audio |
| --- | --- | --- | --- |
| [hls.js with Apple's sample](screenshots/v0.1.13/HLS-qualities.png) | [270p](screenshots/v0.1.13/HLS-review.png) | [201 pieces](screenshots/v0.1.13/HLS-complete.png) | 18,000 frames, stereo, peak −2.9 dB |
| [DASH-IF with GPAC's sample](screenshots/v0.1.13/DASH-qualities.png) | [360p](screenshots/v0.1.13/DASH-review.png) | [126 pieces](screenshots/v0.1.13/DASH-complete.png) | 15,000 frames, mono, peak −1.0 dB |

A separate Windows test closed the main window during HLS playback capture, then paused and resumed the transfer with 2,272,356 bytes saved. [Background settings and format limits](browser-setup.md#background-downloads-and-custom-players)

On the Android 17 emulator, the signed Android 0.1.4 APK finished a 91.1 MB HLS file with the launcher in front. A separate debug installation tested notification controls and finished a 720p transfer while the screen was off. Both files decoded with stereo audio. [See the screenshots, speeds and test conditions](../apps/android/TESTING.md).

## YouTube recovery in v0.1.12

The Windows installer and portable edition each ran in a fresh Windows Sandbox with Chrome for Testing. Both used the [same public USGS video](https://www.youtube.com/watch?v=tLzsNOh6w3Q). The extension selected 1920 × 1080, the highest available resolution in both signed-out sessions. The installer used the bundled extension and the portable app used the separate Chrome extension ZIP.

Both downloads recovered automatically from HTTP 403 responses before the controlled test. To check recovery partway through, the test paused each transfer, closed the app and substituted expired test URLs in the sandbox record. It kept the saved files, track versions and range hashes intact. After reopening RangeDesk and pressing **Resume** once, the server returned HTTP 403. RangeDesk obtained fresh public links without asking for a replacement URL.

| Edition | Saved before expiry | Additional track data saved | Screenshots |
| --- | ---: | ---: | --- |
| Installer | 29,785,807 bytes (56%) | 22,586,811 bytes | [Refresh](screenshots/v0.1.12/installer-refresh.png) · [Resumed](screenshots/v0.1.12/installer-resumed.png) |
| Portable | 28,982,847 bytes (55%) | 23,389,771 bytes | [Resumed](screenshots/v0.1.12/portable-resumed.png) · [Completed](screenshots/v0.1.12/portable-progress.png) |

Each job retained all 13 saved ranges and hashes. The final 25 ranges covered all 52,372,618 track bytes without gaps or overlaps. After combining the tracks, each MP4 was 52,447,037 bytes and had the same SHA-256 as an uninterrupted download.

FFmpeg decoded both full tracks and measured a peak of −1.5 dBFS. Chrome and the Windows media player advanced near the beginning and at the midpoint. Windows also returned visible frames. Speakers were muted during these checks. The test videos were deleted.

[Measurements and hashes](sandbox-v0.1.12.json) · [Recovery guide](using-rangedesk.md#automatic-youtube-recovery) · [Install v0.1.12](downloads/README.md)

## Earlier checks with v0.1.11

The live tests ran in Windows Sandbox with a fresh browser profile, except for the installed-app check on GitHub. All screenshots below show the running software. Results describe these samples and can change as websites update their players, redirects and permissions.

## Windows Sandbox results

**Both Windows editions passed.** Each test used a fresh, offline Windows Sandbox with an empty RangeDesk queue and a new Chrome for Testing 145 profile. The installer, portable ZIP and standalone Chrome extension came from the [public v0.1.11 release](https://github.com/DarkNIghtCoder77/RangeDesk/releases/tag/v0.1.11). All three files matched the [published SHA-256 checksums](https://github.com/DarkNIghtCoder77/RangeDesk/releases/download/v0.1.11/SHA256SUMS.txt).

| Edition | First launch | Extension loaded in Chrome | Result |
| --- | --- | --- | --- |
| Windows installer | Finished the setup wizard and opened 0.1.11 | Bundled extension folder | [One completed file](screenshots/v0.1.11/installer-complete.png) |
| Portable ZIP | Extracted the ZIP and ran `rangedesk.exe` without installing | Separate extension ZIP, extracted first | [One completed file](screenshots/v0.1.11/portable-complete.png) |

| Installer setup | Portable first launch |
| --- | --- |
| [![Setup wizard confirming that RangeDesk is installed](screenshots/v0.1.11/installer-setup.png)](screenshots/v0.1.11/installer-setup.png) | [![Portable RangeDesk with an empty queue on first launch](screenshots/v0.1.11/portable-launch.png)](screenshots/v0.1.11/portable-launch.png) |

### How the Chrome test worked

1. **Add to Chrome** registered the native helper for the edition under test. Chrome’s **Developer mode → Load unpacked** dialog loaded the extension. All 12 files in the separate ZIP matched the files bundled with each edition.
2. A JavaScript button on a local page triggered an HTTP 302 redirect. The extension opened **Add download** with the final file name and size. Selecting **Start** sent the transfer to RangeDesk.
3. Each edition saved one 67,108,864-byte file. The server recorded 16 requests for 4 MiB each, covering the entire file without gaps or overlaps. Both saved files matched the independently calculated SHA-256.

| Extension enabled in Chrome | Download confirmation |
| --- | --- |
| [![Chrome showing RangeDesk 0.1.11 enabled after Load unpacked](screenshots/v0.1.11/chrome-extension.png)](screenshots/v0.1.11/chrome-extension.png) | [![Add download showing the portable test file and its 64 MiB size](screenshots/v0.1.11/download-prompt.png)](screenshots/v0.1.11/download-prompt.png) |

The range count describes the requests for this sample. It does not measure peak concurrency or internet speed. Both test files were deleted and the disposable Windows environments were closed.

[View the results and hashes in JSON](sandbox-v0.1.11.json) · [Install RangeDesk](downloads/README.md) · [Connect Chrome](browser-setup.md#chrome)

## Website buttons in Chrome

| Website or case | What happened | Check |
| --- | --- | --- |
| [Sublime Text](https://www.sublimetext.com/download) | The portable Windows button led to a page that started a ZIP download through JavaScript. | RangeDesk completed 28,153,947 bytes. An independent read matched its SHA-256 and byte count. Chrome discarded the original attempt. |
| [Firefox](https://www.firefox.com/en-US/) | The website started an installer request and the download server issued two HTTP 302 redirects. | The popup showed Firefox Installer.exe and 495.89 KiB. Cancel stopped the transfer. The installer was never run. |
| [GitHub](https://github.com/DarkNIghtCoder77/RangeDesk) | Clicking **Code → Download ZIP** in a regular Chrome profile opened the installed RangeDesk 0.1.11 app. | The dialog showed RangeDesk-main.zip and **Size unknown**. Cancel closed the dialog without saving a copy. |
| Delayed local export | A script requested an endpoint that redirected to a binary attachment. | RangeDesk used the server filename and saved exactly 8,192 expected bytes. |
| In-tab export | The page created a temporary blob with no public file URL. | Start let Chrome save the expected text. Cancel discarded a second export. |

![RangeDesk showing the ZIP and local export as complete](screenshots/zip-complete.png)

The ZIP check confirmed the archive signatures and compared the file with RangeDesk’s recorded SHA-256. It did not establish publisher authenticity. No downloaded software was executed. Test files were deleted.

## Audio-only playback

The extension selected **Audio only · MP3** on each public post. The desktop calculated a hash and size for each saved file. A separate check read the entire file, matched both values, decoded the MP3 with FFmpeg and measured its volume. Each file contained one audio stream and no video. Windows MediaPlayer also opened the files and advanced after seeking near the beginning and halfway through.

| Public source | Length | File size | Peak | Windows playback |
| --- | ---: | ---: | ---: | --- |
| [USGS on YouTube](https://www.youtube.com/watch?v=tLzsNOh6w3Q) | 3m 13s | 3,699,703 bytes | −1.5 dBFS | Passed |
| [Yellowstone on Facebook](https://www.facebook.com/YellowstoneNPS/videos/1513394395342576/) | 47s | 609,349 bytes | −22.9 dBFS | Passed |
| [Yellowstone on Instagram](https://www.instagram.com/yellowstonenps/reel/DXh9gcRkyNV/) | 1m 04s | 1,125,020 bytes | −1.1 dBFS | Passed |

The Facebook recording was noticeably quieter. The Windows player was muted during automation. Signal levels came from the decoded files. The three MP3s were deleted after testing.

![Completed MP3 jobs from all three public video sites](screenshots/mp3-downloads.png)

## Recovery and automated checks

Separate clean-profile tests sent one approved download from each of Chrome, Edge and Firefox to the desktop. Chrome also displayed the player controls. The scripted button and redirect tests above ran in Chrome.

The installer test interrupted an active download after 8 MiB had been saved. On restart the app requested the missing ranges and verified the completed SHA-256. Uninstalling preserved the downloaded test file in the isolated guest.

Local checks passed 26 desktop tests, 18 extension tests, 37 Rust tests and 10 Python tests. The [test plan](test-plan.md) lists the commands and environment. [Previous results](../PROGRESS.md) cover batch discovery, 4K video and connection limits.
