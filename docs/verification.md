# RangeDesk 0.1.11 verification

The live tests ran in Windows Sandbox with a fresh browser profile, except for the installed-app check on GitHub. All screenshots below show the running software. Results describe these samples and can change as websites update their players, redirects and permissions.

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
