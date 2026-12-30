# Android 0.1.5 verification

The signed APK ran on an Android 17 emulator using disposable test files. Two PNGs and one MP4 came from a local HTTP server. The Status tests used synthetic files in a WhatsApp status folder.

- **Downloads** · Long-press selected a file. A second tap added another. A separate offline receiver opened both shared files and confirmed their SHA-256 values. Deleting them left the third download intact. Canceling a selected active 64 MiB test transfer left no completed file.
- **Status and Saved** · Saving three items twice left three gallery files. The receiver read the two photos and video through Android's share sheet from both tabs with matching hashes. The Photos filter selected just the two photos. Deleting temporary copies left the original files and gallery copies untouched. Deleting gallery copies left the archive intact.
- **Retention** · In a separate debug install, test records simulated different import dates without changing the device clock. Disabling auto-save left five timestamps unchanged and blocked a new import. After moving one photo and one video past 30 days, reopening the app removed both temporary files while auto-save was off. The other three deadlines, all six originals and all five gallery files were intact. Re-enabling imported only the new photo, with 30 days remaining. Android may defer the scheduled cleanup until the next permitted job or app open.

| Confirm deletion | Share three files | Preview the deadline |
| --- | --- | --- |
| ![Confirm deletion](screenshots/0.1.5/downloads-confirm.png) | ![Share three files](screenshots/0.1.5/share.png) | ![Preview the deadline](screenshots/0.1.5/expiry.png) |

| Auto-save off | Two items expired | Auto-save on again |
| --- | --- | --- |
| ![Auto-save off](screenshots/0.1.5/timers-off.png) | ![Two items expired](screenshots/0.1.5/after-expiration.png) | ![Auto-save on again](screenshots/0.1.5/timers-on.png) |

All 19 JVM tests and 5 Python tests passed. Lint reported 0 errors and 30 warnings. The APK passed signature and alignment checks and uses the same signing certificate as 0.1.4. SHA-256 is `1334e59a2faa7971d2ab64ff5841205a248f81c5cf84e4e63a7decf66bf05e72`.

# Android 0.1.4 verification

The signed APK ran on the Android 17 Medium Phone emulator. The [hls.js player](screenshots/0.1.4/hls.png) exposed Apple's public HLS stream. After pressing Home the service remained active with a partial wake lock, including a ten-second screen-off interval. The [432p download](screenshots/0.1.4/completed.png) finished at 91.1 MB with the launcher still in front. The wake lock was released. FFmpeg decoded 17,999 frames and stereo AAC with a peak of −2.9 dB.

The existing app's notification permission was off, so a separate debug install of the same implementation received permission in the disposable emulator. The [expanded notification](screenshots/0.1.4/expanded.png) showed 25 of 201 segments at 3.54 MiB/s. Tapping Pause [stopped the transfer](screenshots/0.1.4/pause.png) at 90.2 MB. The [resumed transfer](screenshots/0.1.4/resumed.png) was at 93.4 MB and 4.19 MiB/s. The file appeared in Downloads while the emulator was asleep. The [completed 720p file](screenshots/0.1.4/finished.png) decoded to 35,999 frames with stereo AAC and a peak of −2.9 dB. Test media and the disposable test app were removed. The release install and its original notification preference were retained.

The 16 JVM tests and 5 Python tests passed. Lint reported 0 errors and 30 warnings. Signature verification and APK alignment passed. Release SHA-256 is `b1a1ca9a9b09d45eaae8eaee4a8367c756d3b410bbb75b738dae751c95c64407`.

# Android 0.1.3 verification

The signed 0.1.3 APK ran on the Medium Phone Android 17 x86-64 emulator. Both public players below were opened in RangeDesk's built-in browser. Tapping the floating download button opened the quality menu. The app selected the highest available resolution in each case. No login or manual playlist entry in Add URL was needed.

| Public player | Available resolutions | Live transfer sample | Saved MP4 and audio check |
| --- | --- | --- | --- |
| [hls.js with Apple's test stream](https://hlsjs.video-dev.org/demo/?src=https%3A%2F%2Fdevstreaming-cdn.apple.com%2Fvideos%2Fstreaming%2Fexamples%2Fimg_bipbop_adv_example_ts%2Fmaster.m3u8) · [capture](screenshots/0.1.3/hls-player.png) | [1080p, 720p, 540p, 432p, 360p, 270p](screenshots/0.1.3/hls-quality.png) | [1.48 MiB/s early in the transfer](screenshots/0.1.3/hls-speed.png), [5.30 MiB/s after resume](screenshots/0.1.3/hls-recovery.png) | [1920 × 1080 at 60 fps](screenshots/0.1.3/hls-play.png), 35,999 frames, 48 kHz stereo AAC, peak −2.9 dB |
| [DASH-IF with GPAC's counter](https://reference.dashif.org/dash.js/latest/samples/dash-if-reference-player/index.html?mpd=https%3A%2F%2Fdownload.tsi.telecom-paristech.fr%2Fgpac%2FDASH_CONFORMANCE%2FTelecomParisTech%2Fmp4-live%2Fmp4-live-mpd-AV-NBS.mpd&autoLoad=true) · [capture](screenshots/0.1.3/dash-player.png) | [1080p, 720p, 360p, 180p](screenshots/0.1.3/dash-quality.png) | [4.47 MiB/s](screenshots/0.1.3/dash-speed.png) | [1920 × 1080 at 25 fps](screenshots/0.1.3/dash-play.png), 15,000 frames, 44.1 kHz mono AAC, peak −1.0 dB |

The 1080p HLS transfer encountered a DNS failure. After the connection recovered, tapping Resume showed 196 of 201 pieces saved. The [completion screen](screenshots/0.1.3/completed.png) shows 570.7 MB for HLS and 60.4 MB for DASH. The HLS average of 5.07 MiB/s over 5.64 seconds covers only the final attempt. DASH averaged 3.27 MiB/s over 18.30 seconds for 126 pieces, including initialization data. There were up to eight concurrent segment requests. These are measured samples on one connection.

During development an HLS file with audio failed to decode video. The transport stream reader now respects access unit delimiters. The corrected 720p run also passed full decode after a [manual pause](screenshots/0.1.3/hls-paused.png) and [resume](screenshots/0.1.3/hls-resumed.png). The 1080p tests above used the final APK. Both saved files played on Android and FFmpeg decoded both streams to the end with `-xerror -af volumedetect -f null -`. Their durations were 600.04 and 600.24 seconds respectively. The peak levels confirm non-silent audio in the files. Test downloads and host copies were deleted and the guest download folder was verified empty.

The [MDN HTML video example](https://interactive-examples.mdn.mozilla.net/pages/tabbed/video.html) also showed a [floating button](screenshots/0.1.3/html5-player.png) and [WebM and MP4 choices](screenshots/0.1.3/html5-choices.png). For this page the check stopped at the chooser. The button can sit at the top of the browser for embedded players when RangeDesk cannot measure the video element. This run did not retest the 0.1.2 social links.

Run `gradlew.bat testDebugUnitTest lintDebug assembleRelease` and `python -B tests/test_lookup.py`. All 16 JVM tests and 5 Python tests passed. Lint reported zero errors and 30 warnings. APK signature verification and ZIP alignment passed. SHA-256 of the signed APK is `0306fda1b41ccbdced659ac764d57856132e766be9891932d91730c775ab5f3b`.

# Android 0.1.2 verification

The installed Medium Phone Android 17 emulator ran the signed build. All 11 JVM and 5 Python tests passed. Reproduce with `gradlew.bat testDebugUnitTest lintDebug assembleRelease` and `python -B tests/test_lookup.py`. APK signature and ZIP alignment passed. Android lint reported zero errors and 23 warnings. The release APK SHA-256 is `1d9979a22d613fb7d59873aeb95e4fe5f9f23d90b8111f293950f0fba80ae605`.

| Public test video | Highest verified option | Live reading | Transfer average | Full decode |
| --- | --- | --- | --- | --- |
| [YouTube, USGS](https://www.youtube.com/watch?v=tLzsNOh6w3Q) | [1080p](screenshots/0.1.2/youtube-quality.png) | [6.06 MiB/s at 52%](screenshots/0.1.2/youtube-speed.png) | 5.12 MiB/s | 5,798 frames, audio peak −1.5 dB |
| [Facebook, Yellowstone](https://www.facebook.com/YellowstoneNPS/videos/1513394395342576/) | [640p](screenshots/0.1.2/facebook-quality.png) | [3.41 MiB/s at 76%](screenshots/0.1.2/facebook-live.png) | 4.00 MiB/s | 1,399 frames, audio peak −22.9 dB |
| [Instagram, Yellowstone](https://www.instagram.com/yellowstonenps/reel/DXh9gcRkyNV/) | [720p](screenshots/0.1.2/instagram-quality.png) | [9.47 MiB/s at 59%](screenshots/0.1.2/instagram-speed.png) | 7.06 MiB/s | 1,908 frames, audio peak −1.1 dB |

The [completed transfers](screenshots/0.1.2/verified.png) show the average transfer times. YouTube used 16 ranges for the large video track. Instagram and Facebook used one connection each. These are individual runs on different sources and file sizes. The Facebook speed image comes from the captured emulator screen after refining the short-transfer meter. The earlier Facebook run averaged 4.06 MiB/s. The final run produced the same file hash. YouTube and Instagram ran before that final display adjustment in 0.1.2.

The first lookup for the public YouTube video encountered a [human check](screenshots/0.1.2/youtube-check.png). A later check from the built-in browser succeeded without signing in. Reopening the quality chooser also succeeded. YouTube can still require verification on later attempts. Normal public playback can succeed even when the separate file lookup fails. One Facebook lookup also needed **Try again**. FFmpeg decoded all outputs to the end and measured non-silent audio. All test media and temporary copies were removed after testing.

# Android 0.1.1 verification

Tested on the installed Medium Phone Android 17 emulator in a temporary session. APK signing and ZIP alignment passed. Eight JVM tests passed, including the HTML page with a media file extension. Android lint reported zero errors and 22 warnings. SHA-256 of the signed APK is `f4a6951e0aa878b988fc2e86384828ccb94e95d12ee1ebbebd288abdfec3ce04` (case insensitive).

| Source and entry point | Result | Full decode |
| --- | --- | --- |
| [NASA Tidal Locking](https://science.nasa.gov/moon/tidal-locking/) shared article | [4 choices](screenshots/0.1.1/nasa-choices.png), first MP4 downloaded | 600 frames at 1000 × 600 |
| [Mozilla flower example](https://interactive-examples.mdn.mozilla.net/pages/tabbed/video.html) in WebView | [WebM and MP4](screenshots/0.1.1/mdn-choices.png), MP4 downloaded | 150 frames at 960 × 540 |
| [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Simple-tidal-comparison-of-earth-moon.webm) shared article ending in .webm | [3 choices](screenshots/0.1.1/wiki-choices.png), 480p WebM downloaded | 600 frames at 800 × 480 |
| JavaScript-only player on loopback | [Found the file after Play](screenshots/0.1.1/js-detected.png) and downloaded it | Output matched the 107,025 byte fixture by SHA-256 |
| Live canvas on loopback | [No complete file found](screenshots/0.1.1/no-file.png) | No file created |

The NASA article download was repeated in the final APK with an identical hash. The final APK also repeated detection on the two local players. Facebook returned [640p, 224p and audio](screenshots/0.1.1/quality.png). Two YouTube lookups requested sign-in during this session. Site availability varies. No private session data was provided.

To reproduce the local player test, supply your own silent MP4 to `python tests/player_server.py clip.mp4`, then run `adb reverse tcp:17866 tcp:17866` on a test device. In RangeDesk open `http://127.0.0.1:17866/`, tap Play, then Find video or audio. The initial HTML contains no file URL. The button requests an address, fetches the MP4 and gives the player a blob URL. The `/stream` page instead renders a live canvas without an underlying file.

The recordings and screenshots are for demonstration. Test downloads were removed after verification. The following section describes the previous Android 15 run.

# Android 0.1.0 verification

Tests used an isolated Android 15 x86-64 emulator. The ARM64 build is included in the same APK. A physical phone and live WhatsApp account were not used. Screenshots in this folder show the actual application with synthetic status media. The desktop project was unchanged.

## Release checks

- Android Gradle build, 4 JVM tests and lint completed. Lint reported 0 errors and 20 warnings, including broad storage access, WebView JavaScript, UI allocations and resource strings.
- APK signature and 16 KB ZIP alignment checks passed. The signed release installed and launched on a fresh app installation with notifications and storage access off.
- SHA-256 of the supplied APK is `4ad655c51e3e4b817646746706ece5c5e4e666db67d683a43f30c2e988a70f1e`.
- SHA-256 of its local signing certificate is `7030a130356858d0d5fc6b3b7a67f1201d389a0056076e7889cc484435af6b4c`.

## Real public media

Sent text links using Android ACTION_SEND. A separate YouTube WebView test opened the mobile page, tapped **Find video or audio**, selected audio and downloaded M4A. FFmpeg decoded the outputs through the end and measured the following peak sample levels. These tests checked for decodable tracks and non-silent audio, without relying on emulator speakers.

| Source | Output tested | Bytes | Duration | Audio peak |
| --- | --- | ---: | ---: | ---: |
| [USGS Shoshone Geyser Basin](https://www.youtube.com/watch?v=tLzsNOh6w3Q) | 1920 × 1080 MP4 | 52,384,651 | 193.33 s | −1.5 dB |
| Same source via WebView | M4A | 3,130,811 | 193.33 s | −1.5 dB |
| [Yellowstone on Facebook](https://www.facebook.com/YellowstoneNPS/videos/1513394395342576/) | 640 × 1136 MP4 | 4,177,751 | 46.81 s | −22.9 dB |
| Same Facebook source, development build | M4A | 288,877 | 46.81 s | −22.9 dB |
| [Yellowstone on Instagram](https://www.instagram.com/yellowstonenps/reel/DXh9gcRkyNV/) | 1280 × 720 MP4 | 18,615,197 | 63.73 s | −1.1 dB |
| [USGS Steamboat Geyser](https://www.youtube.com/watch?v=fR47e-3tVR8), development build | 640 × 360 MP4 | 51,765,382 | 1,202.42 s | −10.5 dB |

The first Shoshone lookup required sign-in. A later public lookup worked and the signed build downloaded 1080p at the highest listed resolution. Steamboat offered up to 2160p. The 3.3 GB 2160p option was inspected only. Authenticated and protected playback are outside these tests.

The signed release accepted Facebook and Instagram together as one batch, including the Instagram profile path. Both output files had identical SHA-256 hashes to the individually downloaded and decoded files. The signed release also displayed all six synthetic statuses after granting All files access.

[Browser](screenshots/webview-youtube.png) · [1080p choices](screenshots/youtube-1080p.png) · [2160p choices](screenshots/youtube-quality.png) · [Facebook choices](screenshots/facebook-quality.png) · [Instagram choices](screenshots/instagram-quality.png) · [Batch input](screenshots/batch.png) · [16 connections](screenshots/youtube-progress.png) · [Completed](screenshots/release-completed.png)

## Range integrity and recovery

The local Python fixture serves a deterministic file via a JavaScript button, HTTP 302 and Content-Disposition. It deliberately limits throughput. To reproduce with a test emulator, run `python tests/range_server.py`, run `adb reverse tcp:17865 tcp:17865` for that emulator, then enter `http://127.0.0.1:17865/` in RangeDesk.

The development build transferred 12,582,912 bytes using 16 ranges, paused, and was force-stopped. A manual resume after reopening requested nonzero offsets in the saved ranges. The final file contained 67,108,921 bytes. SHA-256 matched the generated fixture exactly at `46103a32d723dd3b6e973d9fceece4056a061855f0aa91c6cca05626d177e900`. The signed release repeated the browser click and showed a confirmation with the redirected file name and size. Automatic social-link refresh on an actual 403 was not exercised on Android.

## Retention checks

The development build imported five synthetic images and one generated MP4 from the Android/media WhatsApp status path. The video played in the viewer and exported to Movies/RangeDesk. Two database creation times in the isolated test app were backdated by 30 days, one exported and one unsaved. Forcing job 30 through Android JobScheduler removed both private files, left four temporary copies, preserved all six source files and retained the gallery video. The saved file appeared in [Saved after cleanup](screenshots/saved-after-cleanup.png). The host clock was unchanged. Unit tests also cover the exact expiration boundary.

The downloaded videos, audio, test binary, temporary test media, and disposable emulator and system image were removed after validation.
