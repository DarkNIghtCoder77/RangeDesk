"""Compare disk output with the desktop history and decode every frame and audio packet."""
import hashlib
import json
import sqlite3
import subprocess
import sys
from pathlib import Path

import cv2
import imageio_ffmpeg

root = Path(sys.argv[1])
summary = json.loads((root / "checks.json").read_text(encoding="utf8"))
dbfile = Path(sys.argv[1]) / "history.sqlite"
with sqlite3.connect(dbfile.resolve().as_uri() + "?mode=ro", uri=True) as db:
    rows = [json.loads(row[0]) for row in db.execute("SELECT snapshot FROM downloads")]
assert len(rows) == len(summary["checks"]) == 3
assert len(set(row["request_id"] for row in rows)) == 3
assert all(row["request_id"] for row in rows)
assert all("https://" not in json.dumps(row) for row in rows)
for item in summary["checks"]:
    name = item["file"]
    video = root / name
    site = name.split(" - ")[0]
    row = next(r for r in rows if r["name"] == name)
    assert row["state"] == "completed" and row["host"] == item["host"]
    assert item["host"].endswith({"YouTube": (".googlevideo.com",), "Instagram": (".cdninstagram.com", ".fbcdn.net"), "Facebook": (".fbcdn.net",)}[site])
    with video.open("rb") as f:
        digest = hashlib.file_digest(f, "sha256").hexdigest()
    assert row["hash"] == item["sha256"] == digest
    assert video.stat().st_size == int(item["bytes"]) == int(row["size"])
    clip = cv2.VideoCapture(str(video))
    width, height = [int(clip.get(key)) for key in (cv2.CAP_PROP_FRAME_WIDTH, cv2.CAP_PROP_FRAME_HEIGHT)]
    assert min(width, height) > 0 and name.endswith(str(min(width, height)) + "p.mp4")
    duration = round(clip.get(cv2.CAP_PROP_FRAME_COUNT) / clip.get(cv2.CAP_PROP_FPS), 2)
    clip.release()
    subprocess.run([imageio_ffmpeg.get_ffmpeg_exe(), "-nostdin", "-v", "error", "-xerror",
                    "-protocol_whitelist", "file", "-i", str(video), "-map", "0:v:0",
                    "-map", "0:a:0", "-f", "null", "-"], check=True)
    item.update(state=row["state"], width=width, height=height, duration=duration,
                videoAndAudioDecoded=True, verified=True)
    print(site, width, height, duration, digest)
(root / "verification.json").write_text(json.dumps(summary, indent=2))
