"""Verify local playback, seek and full decode. The UHD test records the player tab."""
import hashlib
import json
import os
import subprocess
import sys
from pathlib import Path

import imageio_ffmpeg
from playwright.sync_api import sync_playwright

directory = Path(sys.argv[2]) if sys.argv[1:2] == ["--guest-output"] else Path("artifacts/uhd-tests")
directory.mkdir(parents=True, exist_ok=True)
chrome = Path(os.environ["LOCALAPPDATA"]) / "ms-playwright/chromium-1208/chrome-win64/chrome.exe"
uhd = "--previous" not in sys.argv
if uhd:
    report = json.loads((directory / "resume.json").read_text())
    files = [directory / report["file"]]
    with files[0].open("rb") as src:
        assert hashlib.file_digest(src, "sha256").hexdigest() == report["sha256"]
else:
    files = sorted(Path("artifacts/social-tests").glob("*.mp4")) + sorted(Path("artifacts/video-tests").glob("*.mp4"))
assert files
results = []
with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=chrome, headless=True,
                                args=["--mute-audio", "--autoplay-policy=no-user-gesture-required"])
    for file in files:
        print("Testing", file.name, flush=True)
        playable = file
        # The historical silent OpenCV fixture uses MPEG-4 Part 2, unsupported
        # by Chrome. Preserve that original for full decode, test H.264 separately.
        if file.name == "Private test - 720p.mp4" and b"mp4v" in file.read_bytes():
            playable = directory / "Private test - Chrome copy.mp4"
            subprocess.run([imageio_ffmpeg.get_ffmpeg_exe(), "-nostdin", "-v", "error", "-xerror",
                            "-protocol_whitelist", "file", "-i", str(file), "-an", "-c:v",
                            "libx264", "-pix_fmt", "yuv420p", "-y", str(playable)], check=True)
        size = {"width": 1280, "height": 720}
        options = dict(record_video_dir=directory / "recordings", record_video_size=size) if uhd else {}
        context = browser.new_context(viewport=size, **options)
        page = context.new_page()
        page.goto(playable.resolve().as_uri(), wait_until="domcontentloaded")
        page.wait_for_function("document.querySelector('video')?.readyState>=2 || document.querySelector('video')?.error", timeout=15000)
        data = page.locator("video").evaluate("""async v=>{
          if(v.error)throw Error(v.error.message)
          v.controls=true;await v.play()
          return {width:v.videoWidth,height:v.videoHeight,duration:v.duration}
        }""")
        if uhd:
            assert (data["width"], data["height"]) == (3840, 2160)
        data.update(file=file.name, chromeFile=playable.name, checks=[])
        duration = data["duration"]
        for i, at in enumerate([0, duration * 0.5, max(duration * 0.7, duration - 3)]):
            if i:
                page.locator("video").evaluate("""async (v,t)=>{v.currentTime=t;await v.play()}""", at)
            page.wait_for_function("""t=>{const v=document.querySelector("video");return !v.seeking&&v.currentTime>=t&&!v.paused}""", arg=at, timeout=15000)
            def reading():
                return page.locator("video").evaluate("""v=>({time:v.currentTime,frames:v.getVideoPlaybackQuality().totalVideoFrames,
                    audio:v.webkitAudioDecodedByteCount,error:v.error?.message||null})""")
            before = reading()
            page.mouse.move(610 + i * 10, 682, steps=4)
            page.wait_for_timeout(2300 if uhd and i < 2 else 530)
            after = reading()
            assert after["time"] > before["time"] and after["frames"] > before["frames"] and not after["error"], (before, after)
            if uhd:
                assert after["audio"] > before["audio"]
            data["checks"].append(dict(before=before, after=after))
            if uhd and i == 1:
                page.screenshot(path=directory / "playback.png")
        page.wait_for_function("document.querySelector('video').ended", timeout=15000)
        data["reachedEnd"] = True
        video = page.video
        context.close()
        if uhd:
            video.save_as(directory / "player.webm")
        print("Played", data["width"], data["height"], round(duration, 2), after, flush=True)
        results.append(data)
    browser.close()
for file, data in zip(files, results):
    args = [imageio_ffmpeg.get_ffmpeg_exe(), "-nostdin", "-v", "error", "-xerror",
            "-protocol_whitelist", "file", "-i", str(file), "-map", "0:v:0", "-map",
            "0:a:0" if uhd or file.parent.name == "social-tests" else "0:a:0?", "-f", "null", "-"]
    subprocess.run(args, check=True)
    data["fullDecode"] = True
    print("Decoded to EOF", file.name, flush=True)
(directory / ("playback.json" if uhd else "previous-playback.json")).write_text(json.dumps(results, indent=2))
