# Verification log

Each entry records what was tested in that version. Read the [current test report](docs/verification.md) for the latest browser behavior, and see [GitHub Actions](https://github.com/DarkNIghtCoder77/RangeDesk/actions/workflows/ci.yml) for hosted check results.

## 0.1.11 · Scripted downloads, redirects and MP3 playback

The [release checks](docs/verification.md#windows-sandbox-results) covered both desktop editions and the bundled and standalone Chrome extensions. Each edition saved one 64 MiB file with a matching SHA-256.

[Windows and Chrome results](docs/verification.md) include the two publisher downloads, a generated file, a redirected export, and three signed-out audio checks. Browser-only files keep their original browser transfer. Real sites can change their links, login requirements and formats.

## 0.1.10 · Clipboard and download review

A disposable Windows session prefilled Add URL from a copied PDF, waited for Start, verified the completed file, canceled an installer proposal and converted a five-second local test video to an MP3. The MP3 decoded with a peak of −20.7 dBFS and no video track. The test left no downloaded media.

## 0.1.9 · Automatic player buttons and Windows playback

Installed the Windows build and reloaded the unpacked Chrome extension. An ordinary local HTTP video page displayed **↓ Download** by default and listed its 360p MP4 without using the popup toggle. A fresh offline guest verified player detection and a native download in Chrome, plus the native connections in Edge and Firefox. A separate installer check passed install, restart recovery, SHA-256 and uninstall.

The mixed batch initially hit a temporary 403 on a public YouTube link. A later run decoded all videos but stalled in the Windows seek check for 4K. After limiting bitrate spikes and shortening keyframe intervals, the final four-video run passed full decoding, SHA-256, non-silent audio, and Windows WPF MediaPlayer checks for advancing playback and nonblack pixels at two points in each video.

| Public sample | MP4 dimensions | Audio peak | Midpoint seek including 300 ms playback |
| --- | --- | --- | --- |
| YouTube sunrise | 3840 × 2160 | −13.9 dBFS | 369 ms |
| YouTube geyser basin | 1920 × 1080 | −1.5 dBFS | 498 ms |
| Facebook geyser | 640 × 1136 | −23 dBFS | 357 ms |
| Instagram bear safety | 1280 × 720 | −1.1 dBFS | 375 ms |

The repair check used a generated 720p VP9/Opus input and verified that the original SHA-256 did not change. Its compatible copy also passed both Windows seek and frame checks. Test videos were deleted. The suite passed 36 Rust, 21 desktop, 12 extension and 10 Python tests, plus strict Clippy.

## 0.1.8 · Chrome setup and batch downloads

In the [mixed video batch check](docs/test-plan.md#mixed-public-video-batch), the first pass completed three downloads and the 1080p YouTube job stopped at zero with **Needs Action**. The exact cause was not recorded. A new run with the same four links and one click on **Find & download** completed all four. The highest verified resolutions were 1920 × 1080 and 3840 × 2160 on YouTube, 640 × 1136 on Facebook and 1280 × 720 on Instagram. All four files passed size, SHA-256 and complete audio/video decoding checks before deletion. No individual format was selected manually.

In Windows Sandbox, **Add to Chrome** registered the per-user helper, copied the extension folder path and opened the offline illustrated tutorial in Chrome. The [setup instructions](docs/browser-setup.md) cover Chrome's one-time **Load unpacked** step. The portable archive contains the tested desktop and host binaries, extension, scanner and self-contained tutorial.

The desktop test pasted the public IANA HTTP methods and status code registry pages plus a duplicate. **Review files** listed two CSV and two TXT files. All four downloads completed, passed SHA-256 checks and were deleted. Automated tests also cover **Find & download**. The cleanup removed more than 13 GB of prior test downloads and temporary test files, retaining the screenshots and final 4K test recording.

All 76 automated checks passed across Rust, desktop, extension and Python. Strict Clippy, desktop and host smoke tests, clean installation, recovery after forced termination and uninstall also passed.

## 0.1.7 · YouTube 4K and resume across an app restart

The signed-out Chrome extension on [Real Wave Sounds at Sunrise](https://www.youtube.com/watch?v=cnc0Wi1uHw0) offered [eight qualities](docs/uhd-qualities.png) from 144p to 2160p. The isolated test selected the default 3840 × 2160 WebM. The desktop test driver approved one proposal and opened the progress window, then paused, exited, relaunched and resumed. Normal use still requires approval and a double-click to open progress.

| Check | Observed result |
| --- | --- |
| Input | 427,434,618 video bytes and 2,424,348 audio bytes |
| Paused and reopened | 157,108,332 bytes in 45 saved ranges, including all audio |
| Resumed | 272,750,634 remaining payload bytes. The original 45 ranges and hashes were retained. Final coverage had no gaps or overlaps. |
| Transfer speed | [10.96 MiB/s with 16 active connections](docs/uhd-speed.png). Highest sampled rate was 11.28 MiB/s. Rates depend on server and network conditions. |
| Output | 429,957,287 bytes, 3840 × 2160, 217.417 seconds. File SHA-256 matched the desktop record. |
| Playback | Chrome advanced decoded video frames, audio and time at the start, midpoint and near the end, then reached the end. FFmpeg decoded both full tracks without errors. |

The local test recording combines the extension tab, the running desktop in Windows Sandbox and a Chrome playback session. It is silent. The saved WebM has its original sound. Recording and decoding tools are test dependencies only.

The earlier three social MP4s and three publisher MP4s played and passed full decoding. The original silent OpenCV test file decoded in FFmpeg but its MPEG-4 Part 2 video did not play in Chrome. A separate H.264 copy passed the browser test. No private social accounts were accessed.

The 34 Rust, 27 desktop and extension, and five helper tests passed. Strict Clippy, two-launch desktop checks and native messaging smoke tests passed. Resume for a pair of tracks requires both original links and matching source versions. An expired pair still needs a new selection.

The new build also downloaded the three public MP4s below again. Their hashes matched desktop history and full audio and video decoding passed. The packaged installer passed offline Windows Sandbox setup, browser component checks, forced-exit recovery, resumed hash verification and uninstall with the completed file preserved.

## 0.1.6 · Direct public video downloads

[RangeDesk history](docs/social-downloads.jpg) and [YouTube quality selection](docs/social-qualities.png) show a signed-out Chrome for Testing 145 session. Each selection used the original platform and its own media servers, with no catalog searches or pasted URLs. An isolated debug desktop approved the three browser proposals during the test. The released app asks for review.

| Public page | Highest file offered in this run | Saved bytes | Duration |
| --- | --- | ---: | ---: |
| [YouTube · USGS Shoshone Geyser Basin](https://www.youtube.com/watch?v=tLzsNOh6w3Q) | 1920 × 1080 | 52,371,679 | 193.33 s |
| [Facebook · Yellowstone Old Faithful](https://www.facebook.com/YellowstoneNPS/videos/1513394395342576/) | 640 × 1136 | 4,177,751 | 46.77 s |
| [Instagram · Yellowstone bear safety](https://www.instagram.com/yellowstonenps/reel/DXh9gcRkyNV/) | 1280 × 720 | 18,615,197 | 63.66 s |

The YouTube menu offered 1080p, 720p, 480p, 360p, 240p and 144p. The desktop combined the selected video and audio without re-encoding. Facebook offered 640p and 224p in portrait orientation. Instagram offered 720p. None offered 4K. Both tracks of each saved file decoded successfully. SHA-256, file size, origin and unique native request IDs were checked against SQLite. The desktop screenshots were captured by reopening a copy of that test history.

A separate early check of “Me at the zoo” did not produce a verified download. A clean guest needed the bundled Mozilla CA set to verify HTTPS. The first parallel audio test also found a missing runtime guard on the audio worker. The final three-site run used those fixes and kept the test WebView's approval timer active while in the background. Availability varies by post. Two-track downloads restart on resume. Private watch pages, DRM, live streams and account-based extraction are unsupported.

The 30 Rust tests, 26 desktop and extension tests and four offline helper tests passed. Formatting, strict Clippy, desktop and native messaging smoke checks passed. A clean Windows Sandbox install verified the bundled interpreter, trust store, helper, Chrome files, recovery after a forced exit, resumed file hash and uninstall.

## 0.1.5 · Video sources and owner links

[Desktop download history](docs/video-downloads.jpg) and [verified MP4 quality options](docs/video-qualities.png) were captured from the test. The extension opens a page for authorized links, or a search of NASA’s public library. Published files and the website’s playback stream are distinct sources. The test used public Chrome pages with no imported sessions. Each file went to the Windows desktop through native messaging in a fresh Sandbox. The debug driver reviewed the exact test destinations and assigned descriptive filenames. The release build still asks the user to review downloads.

| Starting page | Origin of the bytes | Verified result |
| --- | --- | --- |
| NASA’s Perseverance video on YouTube | NASA Image and Video Library | 3840 × 2160 and 1280 × 720, 205.03 s |
| NASA’s Thanksgiving video on Facebook | NASA Image and Video Library | 1920 × 1080, 165.97 s |
| NASA Johnson’s spacewalk reel on Instagram | No direct download identified | Reel unavailable |
| Owner link form opened from Instagram | Separate local file with a temporary access ticket | 1280 × 720, 4 s. Without the ticket, the server returned HTTP 403 |

The other Facebook Roman telescope clip did not have a verified matching copy. The tests do not establish direct access to platform streams or private watch pages. Each successful download matched its recorded SHA-256 and decoded at the beginning, middle and end. Screenshots show the desktop reopening the actual isolated transfer history. A failed first handoff exposed a rejected extension fragment. A regression test now checks the exact source tab path with an optional fragment. Passed 29 Rust tests, 14 desktop UI tests, ten extension tests, Clippy, two launches, a native host check, packaging and a clean install, recovery and uninstall in Windows Sandbox. [Reproduce the live check](docs/test-plan.md#archived-015-catalog-test).

<a id="connection-comparison"></a>

## 0.1.4 · 16 connections and Chrome player controls

Maximum speed allows up to 16 active ranges per eligible download. The default per-host budget is 16, with 32 requests across all jobs. Older maximum-speed defaults are upgraded once. A custom budget can reduce the actual concurrency. Small files, incomplete final batches and retries can use fewer connections.

Two fresh tests downloaded the same 270 MiB Alpine 3.22.1 x86_64 ISO in the Windows debug app over HTTPS. RangeDesk and a separate Python check matched the [published SHA-256](https://dl-cdn.alpinelinux.org/alpine/v3.22/releases/x86_64/alpine-standard-3.22.1-x86_64.iso.sha256) for both copies.

| Active requests | Live screenshot | Full elapsed | Average including verification | Saved ranges |
| --- | --- | --- | --- | --- |
| 4 | [11.25 MiB/s](docs/alpine-4.jpg) | 26.60 s | 10.15 MiB/s | 67 |
| 16 | [11.33 MiB/s](docs/alpine-16.jpg) | 26.90 s | 10.04 MiB/s | 68 |

This single comparison showed a 0.31 second increase in total time with 16 connections. In a separate local 128 MiB fixture with 50 ms of server delay, four requests took 2.00 s and 16 took 1.68 s. Source and network conditions affect the result.

The [Chrome setup screen](docs/chrome-setup.jpg) is available from the puzzle button or Settings. It registers a per-user host with a fixed extension ID. An offline Windows Sandbox verified registration, discovery of two video qualities plus audio, a simulated quality choice and one approved download. Chrome for Testing 145.0.7632.6, Edge 159.0.4402.78 and Firefox 142.0.1 passed the native handoff. Chrome logged a network service restart and Edge logged offline update failures before successful handoffs. A separate headless Chrome test opened the actual [player menu](docs/chrome-player.png) and switched from 1080p to 720p over locally generated WebM files. The test enabled the packaged scripts only on loopback. No live social platform was tested. See the [browser guide](docs/browser-setup.md) for optional player permissions and limitations.

Passed 29 Rust, 13 React and four extension tests, strict Clippy, web and desktop builds, two launches, native host smoke tests and an offline install, crash recovery, SHA-256 and uninstall check. The installed copy included the Chrome folder and helper.

## 0.1.3 · Expired links and live internet test

On Windows, a temporary local redirect expired with HTTP 403 after RangeDesk saved four 4 MiB ranges of a real 270 MiB Alpine Linux ISO. Replacing the link in the progress window with Alpine’s direct HTTPS URL retained the 16 MiB and finished the remaining 254 MiB in approximately 25.2 seconds including verification. The [screenshot at 62%](docs/alpine-speed.jpg) shows 11.29 MiB/s with four concurrent requests. The completed transfer contained 67 ranges, comprising 65 of 4 MiB, one of 8 MiB and one of 2 MiB. This count depends on the source and measured speed. The SHA-256 matched Alpine’s published digest in RangeDesk, Python and PowerShell. This test controlled the expiry response locally. It did not exercise a provider's private token issuer.

Passed 28 Rust tests, 11 React tests and one extension test. The offline tests include gap-only resume with a pinned checksum and byte comparison on unpinned links. See [reproduction steps](docs/test-plan.md#optional-expired-link-test-against-a-real-iso).

## 0.1.2 · Maximum speed

Maximum speed is the default for new and existing profiles. The status bar and Settings → Limits show the mode. Switching it on during a download bypasses saved caps and lets up to four workers run per eligible file. Disabling it restores custom limits. This version also buffers file writes, combines adjacent ranges on large files, and keeps live meter updates out of synchronous database commits.

| 128 MiB release test | Run 1 | Run 2 | Run 3 | Median | Body requests |
| --- | ---: | ---: | ---: | ---: | ---: |
| Fixed 4 MiB ranges | 625 ms | 680 ms | 635 ms | 635 ms | 32 |
| Maximum speed | 459 ms | 471 ms | 488 ms | 471 ms | 17 |

Both modes peaked at four requests and had no bandwidth cap. All six hashes matched the independent reference. This loopback fixture included 50 ms of simulated delay per request. The median time fell by 25.8% on this fixture. No public provider was used to measure a speed gain. See [test commands](docs/test-plan.md#maximum-speed).

Windows x64 passed 26 Rust tests, ten React tests and one extension test, strict Clippy, formatting, production frontend builds, embedded desktop builds, two desktop launches and the native host smoke test. Both launches displayed Maximum speed and returned the expected 32 MiB file hash. The [offline Windows Sandbox install](docs/verification-windows.txt) resumed after a forced exit at 8 MiB. The restarted app used four requests despite a legacy single-worker setting and saved file, queue and global caps of 1 KiB/s. The installed app fetched only missing intervals after its validation probe. The completed file passed SHA-256 verification both before and after uninstall.

## 0.1.1 · Separate progress window

Windows x64 checks on 28 December 2026 passed. With real loopback downloads, a single click selected a row, a double-click opened its progress window and another double-click reused its native window handle. Pause and Resume worked. After Hide, the main row advanced from 69% to 73%. Reopening the view and letting the transfer finish closed just that window. A second run confirmed that the title-bar close button also left the transfer running. All five jobs completed. The UI tests also cover Enter for Details, stale and unrelated updates, optional reveal, keeping completed items open and changing the file cap.

The engine test observed four disjoint live ranges, lifted a 1 KiB/s cap during a transfer, paused and resumed, then verified the file hash. All 22 Rust tests, eight React tests and the extension test passed. Formatting, strict Clippy, TypeScript, the embedded build, both desktop launches and the native bridge smoke test passed. The unsigned installer passed install, forced termination, resume, SHA-256 and uninstall in a new offline Windows Sandbox. The browser results below are from 0.1.0.

## Phase 1

Native Windows x64 debug Tauri app, two independent launches with isolated SQLite history and a loopback server via scripts/smoke.ps1. The webview invoked add, list and cancel. The 33,554,432 byte file matched the independent scripts/reference.py SHA-256 aa670d72978731485c77ffc77ff7d6a95564669f1063cf03a535d8b78a827375. The slow transfer stopped at 2%. No slow.bin appeared. The second launch rendered 1 completed and 1 canceled. Folder picker and Explorer were not automated.

## Phase 2

Passed process kill at 8 MiB. On recovery the probe was followed by six 4 MiB gap requests beginning at byte 8,388,608 with If-Range. Exact bytes and independent SHA-256 passed. Same-size replacement was rejected and a fresh attempt verified against all replacement bytes. Engine suite also covered ignored ranges, weak validators, unknown and empty sizes, redirects, collisions, 429 delay, invalid ranges, random overlaps and offsets above 4 GiB. Repeated the native smoke test successfully.

## Phase 3

In the first Windows debug loopback test of 32 MiB, workers / observed peak / elapsed were 1 / 1 / 514.866 ms, 2 / 2 / 393.119 ms, 4 / 4 / 357.255 ms. All three matched the Phase 1 SHA-256. Two simultaneous jobs shared a measured per-host cap of two. The ignored-range test counted one GET and matched the same hash. These single local observations do not predict Internet performance.

## Phase 4

Windows Rust tests passed for overnight windows, stopping a queue, preserving a manual pause after reopening history, and 1 KiB at 1 KiB/s in 1.014 s. A React test imported two valid entries from four mixed lines with category destinations, using a mocked command. Desktop smoke passed twice with the updated shell. Tray interaction and OS notification delivery have not been observed manually.

## Phase 5

A native framed request from scripts/host-smoke.py reached the real desktop through the Windows named pipe. The synthetic approval resulted in one completed 1024-byte job despite repeated requests. Missing app, unknown path field, non-HTTP URL, identity echo and status checks passed. The extension background fallback passed with a mocked browser API. scripts/test-registration.ps1 created and removed test registrations for Chrome, Edge and Firefox in a separate HKCU subtree. The host user's installed browser profiles and registrations were left alone.

During the final verification pass, headless browser tests also ran inside an offline Windows Sandbox. Each instrumented extension invoked its existing sendLink function on installation. Each browser received a successful response and the desktop recorded exactly one completed 1,024-byte file after automated approval.

| Browser | Version tested | Result |
| --- | --- | --- |
| Google Chrome for Testing | 145.0.7632.6 | Passed |
| Microsoft Edge | 159.0.4402.78 | Passed |
| Firefox Nightly with web-ext 9.4.0 | 142.0.1 | Passed |

Chrome reported a network service restart before the successful callback. Edge reported offline model update failures. The automated test did not click the context menu or popup. The diagnostic hook and callback permission exist only in the disposable guest.

## Phase 6

Passed the x64 NSIS install, recovery and uninstall check in a clean offline Windows Sandbox. The first test exposed an unavailable WebView2 version in the guest registry. A runtime installer repair was unsuccessful. The app now checks for the existing runtime in Program Files when registration is stale. Two subsequent fresh guests passed without installing an extra runtime. The final installed executable transferred the first 8 MiB of a seeded job, was killed, validated the resource, fetched only missing intervals and matched the independent SHA-256. Silent uninstall removed the application and the downloaded file retained its original hash. See [the Windows test record](docs/verification-windows.txt).

Desktop layout and Add download were inspected on Windows. The final Rust suite reported 21 passed. Two React tests and one extension test passed. The frozen install, pnpm dev smoke, web build, formatting, strict Clippy, debug desktop smoke, native messaging smoke and pnpm package passed. The original phase 6 checks ran locally on unsigned builds. The public repository and hosted checks followed in 0.1.11.

## Next acceptance check

Manually select a link through each browser's context menu and picker, decline one draft, approve another and check the saved path. Repeat on Windows 10 with a physical installation. See [test plan](docs/test-plan.md) for exact commands.

## Remaining limitations

- Windows x64 is the tested target. Linux and macOS are experimental. Native messaging currently requires Windows. Full screen-reader, elevated scaling, Explorer, picker, tray and notification checks are outstanding.
- Real HTTPS was verified separately by downloading the 502,941-byte RFC 9110 text with RangeDesk and curl. Both returned SHA-256 21c1cdce6ab0e5509b04d84a28000836c7a087cf786efe6f04877ebfff47232a. Broad testing against public file providers and actual disk exhaustion remain outstanding. Fault tests use injected write and database errors.
- Resume requires matching size and strong ETag. Changed effective URLs require an explicit refresh with a pinned checksum or a successful comparison of saved intervals. Incomplete intervals are downloaded again. A grouped request can include four base intervals. Per-host budgets use the submitted hostname. Queue timing uses the OS time zone. Queue rate limits are chosen at dispatch. Per-file limits can change during a transfer.
- History and storage are in the engine crate. This is a development version. The builds are unsigned. External security and license reviews and browser store publication are still pending.
