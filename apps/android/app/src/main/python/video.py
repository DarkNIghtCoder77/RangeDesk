"""Anonymous discovery of public, unencrypted MP4 and WebM files."""
import concurrent.futures
import contextlib
import json
import os
import re
import ssl
import sys
import time
from collections import OrderedDict
import urllib.request
from urllib.parse import parse_qs, urlsplit

# Input contains only the post's public ID. Never forward tracking parameters,
# profile paths, browser state, arbitrary extractor options or redirect URLs.
PAGES = {
    "YouTube": r"https://www\.youtube\.com/watch\?v=([a-zA-Z0-9_-]{11})",
    "Instagram": r"https://www\.instagram\.com/(?:reel|p)/([a-zA-Z0-9_-]{5,32})/",
    "Facebook": r"https://www\.facebook\.com/(?:watch/\?v=|reel/)([0-9]{5,25})",
}
CDNS = {
    "YouTube": ("googlevideo.com",),
    "Facebook": ("fbcdn.net",),
    "Instagram": ("cdninstagram.com", "fbcdn.net"),
}


def media_url(site, raw):
    if not isinstance(raw, str) or len(raw) > 8192 or not raw.isascii():
        return False
    try:
        u = urlsplit(raw)
        return (u.scheme == "https" and u.hostname == u.netloc and not u.fragment
                and any(u.hostname.endswith("." + d) for d in CDNS[site])
                and (u.path == "/videoplayback" if site == "YouTube"
                     else u.path.lower().endswith(".mp4"))
                and not re.search(r"[\x00-\x20\\]", raw))
    except ValueError:
        return False


def boxes(buf, start=0):
    while start + 8 <= len(buf):
        size = int.from_bytes(buf[start:start + 4])
        kind = buf[start + 4:start + 8]
        if size < 8 or start + size > len(buf):
            return
        yield kind, buf[start + 8:start + size]
        start += size


def dimensions(buf, role="movie"):
    """Require clear, self-contained MP4 files with the expected tracks."""
    root = dict(boxes(buf))
    moov = root.get(b"moov", b"")
    if b"ftyp" not in root or any(k in moov for k in
            (b"pssh", b"encv", b"enca", b"tenc")):
        return
    audio = False
    size = None
    for kind, track in boxes(moov):
        if kind != b"trak":
            continue
        atoms = dict(boxes(track))
        media = dict(boxes(atoms.get(b"mdia", b"")))
        handler = media.get(b"hdlr", b"")[8:12]
        if handler == b"soun":
            audio = True
        tk = atoms.get(b"tkhd", b"")
        if handler == b"vide" and len(tk) in (84, 96):
            w, h = int.from_bytes(tk[-8:-6]), int.from_bytes(tk[-4:-2])
            if min(w, h) >= 32 and max(w, h) <= 16384:
                size = w, h
    if role == "movie":
        return size if audio and b"mvex" not in moov else None
    if b"mvex" not in moov or b"moof" not in root:
        return None
    if role == "audio":
        return (0, 0) if audio and not size and b"mp4a" in moov else None
    return size if not audio and any(x in moov for x in (b"avc1", b"av01", b"vp09")) else None


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, url):
        if media_url("YouTube", req.full_url) and media_url("YouTube", url):
            return urllib.request.Request(url, headers={"Range": req.get_header("Range")})
        return None


def ebml(buf):
    i = 0
    while i < len(buf):
        n = 9 - buf[i].bit_length()
        if n > 4 or i + n >= len(buf):
            return
        tag = int.from_bytes(buf[i:i+n])
        i += n
        n = 9 - buf[i].bit_length()
        if n > 8 or i + n > len(buf):
            return
        size = int.from_bytes(buf[i:i+n]) & ((1 << (7*n)) - 1)
        i += n
        if tag != 0x18538067 and i + size > len(buf):
            return
        yield tag, buf[i:i+size]
        i += size


def webm_size(buf, role):
    root = dict(ebml(buf))
    if dict(ebml(root.get(0x1A45DFA3, b""))).get(0x4282) != b"webm":
        return
    tracks = dict(ebml(root.get(0x18538067, b""))).get(0x1654AE6B, b"")
    entries = [dict(ebml(b)) for tag, b in ebml(tracks) if tag == 0xAE]
    if len(entries) != 1 or 0x6D80 in entries[0]:
        return
    t = entries[0]
    if role == "audio-webm":
        return (0, 0) if t.get(0x86) == b"A_OPUS" else None
    if role == "video-webm" and t.get(0x86) in (b"V_VP9", b"V_AV1"):
        fields = dict(ebml(t.get(0xE0, b"")))
        size = tuple(int.from_bytes(fields.get(k, b"")) for k in (0xB0, 0xBA))
        if min(size) >= 32 and max(size) <= 16384:
            return size


def inspect(url, role="movie"):
    import certifi
    limit = 524288 if role == "movie" else 65536
    req = urllib.request.Request(url, headers={"Range": f"bytes=0-{limit - 1}"})
    tls = urllib.request.HTTPSHandler(context=ssl.create_default_context(cafile=certifi.where()))
    with urllib.request.build_opener(NoRedirect, tls).open(req, timeout=9) as res:
        webm = role.endswith("-webm")
        types = ("video/webm", "audio/webm") if webm else ("video/mp4", "audio/mp4", "application/octet-stream")
        if res.headers.get_content_type() not in types:
            return None
        if res.status == 206:
            match = re.fullmatch(r"bytes 0-\d+/(\d+)", res.headers.get("Content-Range", ""))
            length = int(match[1]) if match else 0
        else:
            length = int(res.headers.get("Content-Length", 0)) if res.status == 200 else 0
        size = (webm_size if webm else dimensions)(res.read(limit), role)
        if size and length > 0:
            return {"url": res.geturl(), "width": size[0], "height": size[1], "bytes": length}


def formats(site, data):
    if (data.get("availability") not in (None, "public") or data.get("has_drm")
            or data.get("is_live") or data.get("is_private")
            or data.get("live_status") in ("is_live", "is_upcoming")
            or data.get("_type", "video") != "video"):
        return []
    files = []
    for f in reversed(data.get("formats", [])):
        if (f.get("protocol") != "https" or f.get("ext") not in ("mp4", "m4a", "webm") or f.get("has_drm")
                or f.get("fragments") or f.get("manifest_url") or f.get("is_from_start")
                or not media_url(site, f.get("url"))):
            continue
        files.append(f)
    return files


def candidates(site, data):
    files = formats(site, data)
    links = {f["url"]: "movie" for f in files if f.get("ext") == "mp4"
             and f.get("acodec") != "none" and f.get("vcodec") != "none"}
    if site != "YouTube":
        return list(links.items())[:6]
    audio = next((f for f in files if f.get("ext") == "m4a" and f.get("vcodec") == "none"
                  and str(f.get("acodec")).startswith("mp4a")), None)
    if audio:
        links[audio["url"]] = "audio"
        best = {}
        for f in files:
            codec = str(f.get("vcodec", ""))[:4]
            if f.get("ext") != "mp4" or codec not in ("avc1", "av01", "vp09") or f.get("acodec") != "none":
                continue
            lines = min(f.get("height") or 0, f.get("width") or 0)
            if lines and (lines not in best or codec == "avc1"):
                best[lines] = f["url"]
        for lines in sorted(best, reverse=True)[:8]:
            links[best[lines]] = "video"
    opus = next((f for f in files if f.get("ext") == "webm" and f.get("vcodec") == "none"
                 and f.get("acodec") == "opus"), None)
    if opus:
        links[opus["url"]] = "audio-webm"
        webm = {}
        for f in files:
            if (f.get("ext") == "webm" and f.get("acodec") == "none"
                    and str(f.get("vcodec")).startswith(("vp9", "vp09", "av01"))):
                lines = min(f.get("width") or 0, f.get("height") or 0)
                if lines and (lines > 1080 or not audio):
                    webm.setdefault(lines, f["url"])
        for lines in sorted(webm, reverse=True)[:6]:
            links[webm[lines]] = "video-webm"
    return list(links.items())[:18]


def public_files(page):
    import yt_dlp
    for site, pattern in PAGES.items():
        match = re.fullmatch(pattern, page)
        if match:
            break
    else:
        return {"status": "invalid"}
    args = ("--ignore-config --no-plugin-dirs --no-cache-dir --no-playlist "
            "--no-js-runtimes --no-remote-components --simulate --no-check-formats "
            "--no-progress --quiet --no-warnings --socket-timeout 8 --retries 0 "
            "--extractor-retries 0 --no-geo-bypass").split()
    opts = yt_dlp.parse_options(args).ydl_opts
    opts["ignoreerrors"] = False
    with yt_dlp.YoutubeDL(opts) as ydl:
        data = ydl.extract_info(page, download=False)
    if not data or (site != "Instagram" and str(data.get("id")) != match[1]):
        return {"status": "unavailable"}
    if site == "Instagram" and data.get("display_id", data.get("id")) != match[1]:
        return {"status": "unavailable"}
    links = candidates(site, data)
    if not links:
        return {"status": "unavailable", "reason": "no_files"}
    failures = set()
    results, tracks, audio = {}, [], {}
    with concurrent.futures.ThreadPoolExecutor(max_workers=6) as pool:
        for role, future in [(role, pool.submit(inspect, url, role)) for url, role in links]:
            try:
                file = future.result()
            except Exception as err:
                failures.add(reason(err))
                continue
            if file:
                ext = "webm" if role.endswith("-webm") else "mp4"
                if role.startswith("audio"):
                    audio[ext] = file
                    continue
                if role.startswith("video"):
                    tracks.append((ext, file))
                    continue
                lines = min(file["width"], file["height"])
                if lines not in results or file["bytes"] > results[lines]["bytes"]:
                    results[lines] = file
    for ext, file in tracks:
        if ext in audio:
            file.update(audioUrl=audio[ext]["url"], bytes=file["bytes"] + audio[ext]["bytes"], ext=ext)
            results.setdefault(min(file["width"], file["height"]), file)
    if not results:
        return {"status": "unavailable", "reason": sorted(failures)[0] if failures else "unsupported"}
    title = data.get("title") or match[1]
    if site == "Instagram" or title.startswith("Facebook video"):
        title = data.get("description") or title
    if site == "Facebook":
        title = max(title.split("|"), key=len)
    title = re.sub(r"^.*?reactions\s*", "", title)
    title = " ".join(re.sub(r"[^\w ()-]", " ", title).split())
    if len(title) > 38:
        title = title[:39].rsplit(" ", 1)[0]
    title = title[:38].strip()
    files = []
    for lines, file in sorted(results.items(), reverse=True):
        file["name"] = f"{site} - {title or match[1]} - {lines}p.{file.get('ext', 'mp4')}"
        files.append(file)
        if len(json.dumps(files, separators=(",", ":"))) > 61500:
            files.pop()
            break
    return {"status": "ok", "files": files}


def reason(exc):
    text = " ".join(str(exc).casefold().replace("’", "'").split())
    # A login prompt can be included as generic advice in unrelated errors.
    # Match concrete causes before considering that advice.
    if any(s in text for s in ("private video", "members-only", "age-restricted",
                               "confirm your age", "restricted to", "subscribers-only")):
        return "restricted"
    if any(s in text for s in ("not a bot", "unusual traffic", "verify you are human",
                               "verify that you're human", "captcha")):
        return "verification"
    if any(s in text for s in ("rate limit", "too many requests", "http error 429")):
        return "busy"
    if any(s in text for s in ("temporarily unavailable", "http error 502", "http error 503",
                               "http error 504", "connection reset", "remote end closed",
                               "temporary failure in name resolution")):
        return "connection"
    for key, label in (("certificate", "certificate"), ("timed out", "timeout"),
                       ("http error 403", "denied"), ("sign in", "signin"),
                       ("login required", "signin"), ("log in", "signin"),
                       ("http error 401", "signin"), ("urlopen", "connection")):
        if key in text:
            return label
    return "unavailable"


# Access is serialized by Media.resolve. Store only successful, verified public
# YouTube results in RAM, never an account session or a failed response.
_recent = OrderedDict()


def _usable_seconds(result):
    if result.get("status") != "ok" or not result.get("files"):
        return 0
    lifetime = 180
    for file in result["files"]:
        for url in (file["url"], file.get("audioUrl")):
            if not url:
                continue
            if not media_url("YouTube", url):
                return 0
            try:
                deadline = int(parse_qs(urlsplit(url).query)["expire"][0])
            except (KeyError, ValueError, IndexError):
                return 0
            lifetime = min(lifetime, deadline - time.time() - 120)
    return lifetime


def resolve(page, fresh=False):
    youtube = bool(re.fullmatch(PAGES["YouTube"], page))
    for key, (until, _) in list(_recent.items()):
        if until <= time.monotonic():
            del _recent[key]
    cached = _recent.pop(page, None)
    if youtube and cached and not fresh and _usable_seconds(cached[1]) > 0:
        _recent[page] = cached
        return json.dumps(cached[1], separators=(",", ":"))
    try:
        with open(os.devnull, "w") as quiet, contextlib.redirect_stderr(quiet), contextlib.redirect_stdout(quiet):
            result = public_files(page)
    except Exception as err:
        result = {"status": "unavailable", "reason": reason(err), "kind": type(err).__name__}
    if youtube:
        seconds = _usable_seconds(result)
        if seconds > 0:
            _recent[page] = (time.monotonic() + seconds, result)
            while len(_recent) > 6:
                _recent.popitem(last=False)
    return json.dumps(result, separators=(",", ":"))


if __name__ == "__main__":
    # Protocol only. Do not leak diagnostics or URLs via command-line arguments.
    try:
        with open(os.devnull, "w") as quiet, contextlib.redirect_stderr(quiet), contextlib.redirect_stdout(quiet):
            result = public_files(sys.stdin.buffer.read(512).decode("ascii"))
    except Exception as err:
        result = {"status": "unavailable", "reason": reason(err)}
    print(json.dumps(result, separators=(",", ":")))
