"""Opt-in Windows GUI test. Downloads a real Alpine ISO, never executes it."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import sqlite3
import subprocess
import tempfile
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

URL = "https://dl-cdn.alpinelinux.org/alpine/v3.22/releases/x86_64/alpine-standard-3.22.1-x86_64.iso"
SHA = "96d1b44ea1b8a5a884f193526d92edb4676054e9fa903ad2f016441a0fe13089"
parser=argparse.ArgumentParser()
parser.add_argument("--connections",type=int,choices=[4,16],help="Queue a full direct download instead of simulating link expiry")
connections=parser.parse_args().connections
root = Path(__file__).resolve().parents[1]
(root / ".scratch").mkdir(exist_ok=True)
work = Path(tempfile.mkdtemp(prefix="alpine-", dir=root / ".scratch"))
guard = threading.Lock()
allowed = 4


class ExpiringLink(BaseHTTPRequestHandler):
    """Only issues redirects. All payload bytes come from the public CDN."""

    def log_message(self, *args):
        pass

    def do_GET(self):
        global allowed
        if self.path != "/internet-expiry":
            self.send_error(404)
            return
        with guard:
            expired = allowed == 0
            if not expired and self.headers.get("Range") != "bytes=0-0":
                allowed -= 1
        if expired:
            # Give other in-flight requests time to finish their first ranges.
            time.sleep(3)
        self.send_response(403 if expired else 302)
        if not expired:
            self.send_header("Location", URL + "?download=1")
        self.send_header("Content-Length", "0")
        self.send_header("Cache-Control", "no-store")
        self.end_headers()


def report(name, data):
    (work / name).write_text(json.dumps(data, indent=2), encoding="utf-8")


print("Isolated profile", work, flush=True)
if not connections:
    print("After HTTP 403, paste this fresh link into Refresh URL", URL, flush=True)
with ThreadingHTTPServer(("127.0.0.1", 0), ExpiringLink) as gate:
    threading.Thread(target=gate.serve_forever, daemon=True).start()
    source = f"alpine-{connections}" if connections else f"http://127.0.0.1:{gate.server_port}/internet-expiry"
    app = subprocess.Popen(
        [root / "target/debug/rangedesk.exe"],
        env={**os.environ, "RANGEDESK_SMOKE": str(work), "RANGEDESK_SOURCE": source},
    )
    db = work / "history.sqlite"
    last = None
    start = None
    retained = []
    while app.poll() is None:
        time.sleep(0.1)
        if not db.exists():
            continue
        try:
            with sqlite3.connect(db.as_uri() + "?mode=ro", uri=True) as conn:
                row = conn.execute("SELECT snapshot FROM downloads WHERE snapshot LIKE '%alpine-standard-3.22.1-x86_64.iso%' LIMIT 1").fetchone()
            conn.close()
        except sqlite3.OperationalError:
            continue
        if not row:
            continue
        job = json.loads(row[0])
        status = job["state"]
        ranges = sorted((int(a), int(b)) for a,b in job["ranges"])
        total = sum(b-a for a,b in ranges)
        key = (job["attempt"],status,len(ranges))
        if key == last:
            continue
        last = key
        if start is None and job["host"] == "dl-cdn.alpinelinux.org" and job["attempt"] >= (1 if connections else 2):
            start = time.monotonic()
        print(key,total,job["error"],flush=True)
        if status == "needs_action" and "403" in job["error"] and not retained:
            retained = ranges
            report("expired.json", {"generation":job["generation"],"bytes":total,"ranges":retained,"error":job["error"]})
        if status == "completed":
            elapsed = time.monotonic()-start if start is not None else None
            with (work / "alpine-standard-3.22.1-x86_64.iso").open("rb") as f:
                digest = hashlib.file_digest(f,"sha256").hexdigest()
            assert elapsed is not None
            if not connections:
                assert retained and all(span in ranges for span in retained)
                expired = json.loads((work / "expired.json").read_text(encoding="utf-8"))
                assert job["generation"] == expired["generation"]
            assert ranges[0][0]==0 and ranges[-1][1]==283115520
            assert all(a[1]==b[0] for a,b in zip(ranges,ranges[1:]))
            assert SHA==job["hash"]==digest
            result={"source":URL,"sha256":digest,"generation":job["generation"],"bytes":total,"saved_before_refresh":sum(b-a for a,b in retained),"elapsed_after_refresh":elapsed,"range_count":len(ranges),"ranges":ranges}
            if connections:
                result["elapsed_seconds"]=result.pop("elapsed_after_refresh")
                result["connections"]=connections
                result["mib_per_second"]=270/elapsed
                print("TIMED",connections,elapsed,270/elapsed,flush=True)
            report("verified.json",result)
            print("VERIFIED",digest,len(ranges),"committed ranges",flush=True)
            break
    gate.shutdown()
    app.wait()
    if not (work/"verified.json").exists():
        raise SystemExit("Window closed before verification")
