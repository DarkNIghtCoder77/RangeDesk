# Reproducible checks

## Browser buttons and MP3 verification

Run these in Windows PowerShell on an x64 test machine with Windows Sandbox and its command-line tool. Install the prerequisites from [Build](build.md), Python Playwright with Chrome for Testing, and imageio-ffmpeg. Run the commands from the repository root. Use the `-ChromeFolder` parameter for a different Chrome for Testing directory.

```powershell
pnpm build
python scripts/stage-video.py
cargo build --locked --release -p rangedesk-host
node scripts/stage-chrome.mjs
cargo build --locked -p rangedesk -p rangedesk-host --features custom-protocol
.\scripts\social-sandbox.ps1 -Quick
.\scripts\social-sandbox.ps1 -LiveWeb
.\scripts\social-sandbox.ps1 -LiveAudio
```

Quick uses a generated test tone, a simulated installer header and an isolated clipboard. LiveWeb visits the official Firefox and Sublime Text websites. It cancels the installer and checks the portable ZIP without opening or extracting it. LiveAudio downloads three public nature and educational clips, verifies the MP3 streams, measures volume and tests Windows playback. Both live checks require internet access. Temporary downloads are removed. Screenshots and reports stay in the ignored artifacts directory. The desktop automation code runs only in debug builds using the sandbox profile.


## Mixed public video batch

After building the desktop with the embedded frontend and staging the helper and guide as for the Chrome setup test, run `./scripts/social-sandbox.ps1 -Mixed` with Windows Sandbox, Python Playwright and imageio-ffmpeg installed. Allow about 505 MB of video traffic plus metadata and format probes. Public links can expire or change.

The debug desktop dispatches one paste event for four public links, clicks **Find & download** once and waits for the queue. The guest separately queries the available formats, checks the highest verified resolution against the decoded dimensions, verifies the SHA-256 and size, and decodes both tracks through FFmpeg. After checking for H.264, AAC and a non-silent audio signal, the guest copies the four MP4 files to the temporary output directory. On the host the Windows WPF MediaPlayer checks audio and video streams, seeks to two points, and tests for advancing playback and visible pixels. The test closes the player, discards the sandbox and deletes the temporary media even on failure. Successful runs leave PNG screenshots, `native.json` and `verification.json` under `artifacts/mixed-tests/<run ID>/`.

## Local checks

Run commands from the project root in PowerShell. See [the setup notes](../README.md) for dependencies and the shell environment. All HTTP fixtures bind only to loopback. The default 32 MiB payload contains byte values (31 × offset + floor(offset / 251) + floor(offset / 65536)) modulo 256. The independent Python implementation streams the digest in 64 KiB blocks.

| Check | Command | Expected observation |
| --- | --- | --- |
| Reference | `python scripts/reference.py` | aa670d72978731485c77ffc77ff7d6a95564669f1063cf03a535d8b78a827375 |
| Web UI and extension | `pnpm test` | Mixed batch, event ordering, double-click only, live controls, completion behavior and missing-host fallback |
| Web and extension builds | `pnpm build` | dist in each frontend |
| Engine and protocol | `cargo test --workspace -- --nocapture` | Out-of-process kill at 8 MiB, revalidation, replacement, retries, scheduling, byte identity, concurrency and fault checks |
| Embedded webview | `cargo build --workspace --features tauri/custom-protocol` then `.\scripts\smoke.ps1` | Webview invokes real desktop commands. A canceled transfer publishes nothing. Relaunch renders both jobs. |
| Separate progress window | `.\scripts\smoke.ps1 -InspectProgress` after the embedded build | Starts local transfers in a temporary profile. Follow the checks below and close the main window to stop the fixture. |
| Development launch | `.\scripts\smoke.ps1 -Dev` | Runs pnpm dev against an isolated fixture and exits automatically |
| Browser bridge | `python scripts/host-smoke.py` | One framed link through the real host and pipe with a synthetic approval, no duplicate job |
| Registration | `.\scripts\test-registration.ps1` | Separate HKCU test registrations for all three manifest types are removed |
| Installed app | `pnpm package`, `cargo build -p rangedesk-engine --example installed`, then `.\scripts\windows-sandbox.ps1` | Clean offline install, a seeded queued job runs in the installed app, forced termination, resume, hash and uninstall preservation |

The installed-app driver runs only as the Windows Sandbox account. It builds the initial history through the public engine and releases a held job by changing its queued flag while the app is closed. The installed executable handles the transfer, crash recovery, verification and publication. The app has no release-mode test control channel. The sandbox script prints the isolated result directory and disposes of the guest even on failure.

### Maximum speed

Run `python scripts/reference.py --large` for an independent 128 MiB SHA-256. The expected value is `ede6bbf0730f21c948a341c7f839a239eae47f2e4a8655982b5c07069dc2874f`. Run the following three times from a quiet release build and compare the median elapsed times.

```powershell
cargo test --release -p rangedesk-engine --test transfers large_file_speed_comparison -- --exact --nocapture
```

The loopback fixture adds 50 ms before responding to each request. For this comparison only, the server also holds the first body responses until it sees the configured number of overlapping requests or a three-second timeout. The one-byte range probe skips that wait. Timing includes the synchronization delay. The first configuration uses four requests with fixed 4 MiB ranges. The other two use Maximum speed with host budgets of four and 16. The sample includes probing, transfer, disk writes, integrity verification and publication. Timing is observational. The test checks length, SHA-256 and peak concurrency. The regular suite also switches to Maximum speed during an active transfer with three simultaneous 1 KiB/s caps and tests a pause and restart. The installed test starts in single-worker mode and restarts with legacy settings and saved caps.

### Separate progress window on Windows

1. Confirm transfers start without a popup. Select a row once and press Enter to inspect Details. Close Details and double-click a downloading row.
2. Check the native title and the live file and connection bars. Double-click the same row again and confirm the original window comes forward. A different row should open a separate window.
3. Pause and resume. In Settings → Limits, turn off Maximum speed before trying a new file cap. Re-enable Maximum speed while the cap is active and check that the speed limiter tab updates. Hide the window and check that the main table keeps updating. Repeat with the title-bar close button.
4. Reopen before completion. Check automatic close, then double-click a completed row and confirm the window stays open. In a second transfer, uncheck **Close when complete** and select **Show the file in its folder**. Check that Explorer highlights the file after verification.

### Optional internet comparison

After the embedded debug build, run `python scripts/internet-smoke.py --connections 4`. Double-click the queued ISO, clear **Close when complete**, then click **Resume**. Capture live speed and the connection count, wait for VERIFIED, and close the app. Repeat with `--connections 16`. Each run uses a fresh directory and transfers 270 MiB from the same Alpine URL. Compare the complete elapsed times, including disk writes and verification. The SQLite polling interval is approximately 100 ms. The instantaneous rate in a screenshot is a different measurement. Keep the two verified.json reports and check the digest against Alpine's release checksum.

### Optional expired-link test against a real ISO

This Windows check uses Python 3.11 or newer and at least 270 MiB of network data and disk space. Close other RangeDesk instances. Run `pnpm build`, `cargo build --workspace --features tauri/custom-protocol` and then `python scripts/internet-smoke.py`. The script uses a fresh debug profile in .scratch and prints the replacement URL.

A loopback server redirects a probe and four body requests to the [public Alpine ISO](https://dl-cdn.alpinelinux.org/alpine/v3.22/releases/x86_64/), then returns 403. Alpine's CDN serves the actual file bytes. Double-click the row when it needs attention and clear **Close when complete**. Paste the printed direct URL into **Refresh URL** and choose **Resume**. Check the speed and live connection count. At completion, inspect the saved range count. The script compares the original and completed range lists, checks coverage without gaps, and verifies the final file independently against [Alpine's SHA-256](https://dl-cdn.alpinelinux.org/alpine/v3.22/releases/x86_64/alpine-standard-3.22.1-x86_64.iso.sha256). Wait for VERIFIED in the console, then close the app. The ISO is retained in the test profile and never executed.

For an offline reproduction run `cargo test -p rangedesk-engine --test transfers expired_link` and `cargo test -p rangedesk-engine --test transfers refreshed_link`. The first asserts that requests resume at byte 8,388,608 after the new probe. The second checks rejection of a same-size file with identical ETag and different content, weak validators and ignored ranges, then completes with a valid replacement and no supplied checksum.

### Optional real HTTPS comparison

The following uses certificate verification and an independent SHA-256 from curl. It requires Internet access. The rest of the transfer suite uses loopback.

```powershell
New-Item -ItemType Directory -Force .scratch
curl.exe --fail --silent --show-error --max-time 20 https://www.rfc-editor.org/rfc/rfc9110.txt -o .scratch/reference-rfc.txt
cargo run -p rangedesk-engine --example https -- (Get-FileHash -LiteralPath .scratch/reference-rfc.txt).Hash
```

### Optional browser integration run

Run `npm.cmd install --prefix .tools/web-ext-runner web-ext@9.4.0 --ignore-scripts --no-audit --no-fund`, build the embedded debug app, and run `.\scripts\browser-sandbox.ps1` with the paths to unpacked Chrome for Testing and Firefox test binaries via `-ChromeFolder` and `-FirefoxFolder`. The defaults point to this checkout's available browser cache. The script stages archives under .tools and uses the Edge installation in an offline Windows Sandbox. Use fresh archives after changing browser versions. The guest test uses a temporary background hook, a loopback-only callback permission and disposable browser profiles. The desktop approval comes from the debug smoke driver. For Chrome, the desktop registers the bundled host. A guest-only script loads the real player controls on a loopback fixture, checks a 1080p and 720p source and an audio element, then simulates a 720p selection through the player message channel using a synthetic 1 KiB payload. Check the guest log for each browser separately. A successful native test does not establish that the user-facing picker works in every browser.

### Manual follow-up

- Review context menus, the link picker, direct media, dismissal, missing host and removal in each target browser version. Record the exact browser and OS versions.
- Test HTTPS on a trusted direct link. Test disconnection, access denial, redirects between origins, slow storage and real disk exhaustion.
- Check high DPI and keyboard use, screen-reader labels, tray close and exit, OS notifications and overnight schedule changes across sleep.
- Repeat clean install and uninstall on Windows 10 and on physical Windows 11. Validate the portable folder separately. Non-Windows desktop support is experimental.
### Chrome setup and Batch Add

After packaging and a custom-protocol debug build, run `./scripts/social-sandbox.ps1 -Setup`. The guest uses a temporary Chrome for Testing installation. It pastes two IANA registry pages and a duplicate, verifies the review list, downloads four text and CSV files, checks the stored SHA-256 hashes, and removes those files. Inspect the Chrome guide, batch screenshots and hashes in `artifacts/setup-tests`. Check that no downloaded files remain. Offline checks run with `python -B scripts/test-discover.py` and `pnpm test`.

### YouTube 4K, restart and playback in 0.1.7

Build as described below. With Playwright's Chromium and FFmpeg tools installed, run `./scripts/social-sandbox.ps1 -Uhd`. This optional integration check downloads about 410 MiB plus page traffic. Only the disposable Sandbox and the test tabs are recorded. The test driver selects the highest quality from the actual extension menu and opens the transfer window through the same native command as a double-click.

Check `artifacts/uhd-tests` for the quality screenshot, recordings, signed-link-free range report and playback checks. The app pauses beyond 36%, exits, reopens its profile and resumes. The harness requires the original job, file generation, saved ranges and hashes to survive. It verifies complete non-overlapping coverage of the two inputs and checks the output SHA-256. Chrome must decode a 3840 × 2160 file, advance audio and video at three positions, seek and reach the end. FFmpeg decodes both tracks from start to finish. With earlier test files present, `python scripts/check-playback.py --previous` checks those files too. The silent OpenCV fixture uses a separate H.264 copy for browser playback.

### Public video downloads

Build with `pnpm build` and `cargo build --workspace --features tauri/custom-protocol`. Use Python 3.11 or later with Playwright, OpenCV and imageio-ffmpeg installed. The packaging step stages SHA-256 pinned dependencies with `python scripts/stage-video.py`. Run `./scripts/social-sandbox.ps1 -ChromeFolder <folder>` on Windows with Windows Sandbox enabled. This is an optional network test using real public videos.

The test registers a native host only inside a disposable VM. It uses Chrome for Testing with no login, pre-enables the packaged player scripts on the three sites and clicks the visible player and send buttons. Only the isolated debug app approves the test proposals automatically. The normal release asks for review. Check the three source domains, unique request IDs, actual frame dimensions, presence of both tracks, full audio and video decode and SHA-256 in `artifacts/social-tests/verification.json`. The test fails if any of the posts or formats are unavailable. Both social test modes remove downloaded payloads and temporary browser copies after verification. The 4K run performs its own playback check before cleanup.

### Archived 0.1.5 catalog test

The following script targets the former player menu. Use the 0.1.5 source tree to reproduce it.

This network test uses an isolated Windows Sandbox and a Chrome for Testing build. It downloads about 431 MB of NASA files, plus page and catalog traffic. It stages the test binaries and leaves a unique test directory under .scratch. Test approvals are limited to a list of filenames in the debug desktop driver. The released app requires normal user review.

Build the frontend with `pnpm build` and the embedded debug desktop with `cargo build --workspace --features tauri/custom-protocol`. Install Playwright for Python, OpenCV and NumPy in the active Python environment. Use a full Chrome for Testing executable folder, with support for loading unpacked extensions. The test used Chrome for Testing 145.0.7632.6 and Playwright 1.58.0. Run `./scripts/video-sandbox.ps1 -ChromeFolder <folder>`. The Windows Sandbox feature and its command-line interface are required.

Check the guest log for each social page and the unmodified packaged scripts. A temporary manifest enables player buttons on the three test sites. The guest opens the publisher copy search for the NASA Mars landing on YouTube and the Thanksgiving message on Facebook. It selects 4K and 720p for the former, and 1080p for the latter. For Instagram it opens the owner-link form and pastes a separate local test URL with an expiring access ticket. The test asserts a 403 without the ticket, then confirms that the authorized file matches the locally generated fixture byte for byte. It does not download the Instagram reel.

Compare bytes, hashes, dimensions and frame samples in `artifacts/video-tests/verification.json`. The website UI and available files can change. If a title fails to match or a site requires sign-in, report that source as unavailable.
