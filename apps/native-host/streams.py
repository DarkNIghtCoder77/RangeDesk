"""Resolve a user-selected public, finite playlist into bounded media requests."""
import http.client
import json
import math
import re
import ssl
import sys
import socket
import xml.etree.ElementTree as ET
from urllib.parse import urldefrag, urljoin, urlsplit

import certifi
from discover import public_address

MAX = 25000
PROTECTED = "Protected or encrypted streams cannot be downloaded."
LIVE = "Only finished videos can be saved."


class Unsupported(Exception):
    pass


def address(base, ref):
    url = urldefrag(urljoin(base, ref)).url
    u = urlsplit(url)
    if (len(url) > 8192 or not u.hostname or u.scheme not in ("http", "https")
            or u.username is not None or u.password is not None or "\\" in url
            or u.port not in (None, 80, 443) or re.search(r"[\x00-\x20]", url)
            or (base.startswith("https:") and u.scheme != "https")):
        raise Unsupported("Invalid public stream URL.")
    return url


def fetch(url):
    ctx = ssl.create_default_context(cafile=certifi.where())
    for _ in range(6):
        u = urlsplit(address("", url))
        host = u.hostname.encode("idna").decode()
        port = u.port or (443 if u.scheme == "https" else 80)
        ip = public_address(host, port)
        conn = (http.client.HTTPSConnection(host, port, timeout=9, context=ctx)
                if u.scheme == "https" else http.client.HTTPConnection(host, port, timeout=9))
        conn._create_connection = lambda _, *args: socket.create_connection((ip, port), *args)
        try:
            conn.request("GET", (u.path or "/") + ("?" + u.query if u.query else ""),
                         headers={"User-Agent": "RangeDesk/1.0", "Accept-Encoding": "identity"})
            with conn.getresponse() as res:
                if res.status in (301, 302, 303, 307, 308):
                    url = address(url, res.getheader("Location"))
                    continue
                if res.status != 200:
                    raise Unsupported("Playlist returned HTTP " + str(res.status))
                body = res.read(2097153)
                if len(body) > 2097152:
                    raise Unsupported("Playlist too large.")
                return url, body.decode("utf-8-sig").strip()
        finally:
            conn.close()
    raise Unsupported("Too many playlist redirects.")


def attrs(line):
    return {k: v.strip('"') for k, v in re.findall(r'([A-Z0-9-]+)=("[^"]*"|[^,]*)', line.partition(":")[2])}


def hls_lines(text):
    if not text.startswith("#EXTM3U"):
        raise Unsupported("Expected an HLS playlist.")
    if re.search(r"(?m)^ *#EXT-X-(SESSION-)?KEY:(?! *METHOD=NONE(?:,|$))", text):
        raise Unsupported(PROTECTED)
    return [s.strip() for s in text.splitlines() if s.strip()]


def hls_track(url, text=None):
    if text is None:
        url, text = fetch(url)
    lines = hls_lines(text)
    if "#EXT-X-ENDLIST" not in lines:
        raise Unsupported(LIVE)
    pieces = []
    offset, length, duration = 0, 0, 0

    def add(ref, span):
        nonlocal offset
        if len(pieces) >= MAX:
            raise Unsupported("Too many segments.")
        length = 0
        if span:
            size, _, pos = span.partition("@")
            length = int(size)
            if pos:
                offset = int(pos)
            if length <= 0 or offset < 0:
                raise Unsupported("Invalid HLS range.")
        pieces.append([address(url, ref), offset if length else 0, length])
        offset = offset + length if length else 0

    span = ""
    for line in lines:
        if line in ("#EXT-X-GAP", "#EXT-X-DISCONTINUITY"):
            raise Unsupported("This video changes format or contains gaps.")
        if line.startswith("#EXT-X-MAP:"):
            if pieces:
                raise Unsupported("Multiple HLS initializations are unsupported.")
            a = attrs(line)
            add(a["URI"], a.get("BYTERANGE"))
        elif line.startswith("#EXT-X-BYTERANGE:"):
            span = line.split(":", 1)[1]
        elif line.startswith("#EXTINF:"):
            duration += float(line.partition(":")[2].split(",")[0])
        elif not line.startswith("#"):
            add(line, span)
            span = ""
    if not pieces or duration <= 0:
        raise Unsupported("No HLS segments found.")
    return pieces, duration


def hls(url, text, height):
    lines = hls_lines(text)
    audio, variants = {}, {}
    for line in lines:
        if line.startswith("#EXT-X-MEDIA:"):
            a = attrs(line)
            if a.get("TYPE") == "AUDIO" and a.get("URI"):
                group = a["GROUP-ID"]
                if group not in audio or a.get("DEFAULT") == "YES":
                    audio[group] = address(url, a["URI"])
    for i, line in enumerate(lines):
        if not line.startswith("#EXT-X-STREAM-INF:"):
            continue
        a = attrs(line)
        codecs = a.get("CODECS", "").lower()
        if codecs and ("avc" not in codecs or any(x in codecs for x in ("ac-3", "ec-3", "opus"))):
            continue
        h = int(a.get("RESOLUTION", "0x0").split("x")[-1])
        rate = int(a.get("AVERAGE-BANDWIDTH", a.get("BANDWIDTH", 0)))
        if 0 <= h <= 8640 and (h not in variants or variants[h][0] < rate):
            variants[h] = (rate, address(url, lines[i+1]), audio.get(a.get("AUDIO")))
    if not variants and "#EXTINF:" in text:
        variants[0] = (0, url, None)
    if not variants:
        raise Unsupported("No compatible HLS video was found.")
    key = max(variants) if height is None else height
    if key not in variants:
        raise Unsupported("This quality is no longer available.")
    _, picture, sound = variants[key]
    pieces, seconds = hls_track(picture, text if picture == url else None)
    if height is None:
        return {"kind": "HLS", "choices": [
            {"height": h, "bytes": int(seconds * variants[h][0] / 8)} for h in sorted(variants, reverse=True)[:24]]}
    return {"video": pieces, "audio": hls_track(sound)[0] if sound else []}


def duration(value):
    m = re.fullmatch(r"P(?:(\d+)D)?T(?:(\d+)H)?(?:(\d+)M)?(?:([\d.]+)S)?", value)
    if not m:
        raise Unsupported("No finite DASH duration.")
    d, h, m, s = (float(v or 0) for v in m.groups())
    return ((24*d+h)*60+m)*60+s


def dash_track(url, chain, seconds):
    a, timeline, listing = {}, None, None
    for node in chain:
        base = node.findtext("BaseURL")
        if base:
            url = address(url, base.strip())
        template = node.find("SegmentTemplate")
        if template is not None:
            a.update(template.attrib)
            if template.find("SegmentTimeline") is not None:
                timeline = template.find("SegmentTimeline")
        if node.find("SegmentList") is not None:
            listing = node.find("SegmentList")
    if listing is not None:
        rows = []
        for child in listing:
            if child.tag not in ("Initialization", "SegmentURL"):
                continue
            span = child.get("range", child.get("mediaRange"))
            start, end = map(int, span.split("-")) if span else (0, -1)
            rows.append([address(url, child.get("sourceURL", child.get("media", ""))), start, end-start+1])
        if not 0 < len(rows) <= MAX:
            raise Unsupported("Invalid DASH list.")
        return rows
    if "media" not in a:
        raise Unsupported("This DASH layout is unsupported.")
    rep = chain[-1]
    first = int(a.get("startNumber", "1"))
    scale = int(a.get("timescale", "1"))
    times = []
    if timeline is None:
        delta = int(a["duration"])
        count = math.ceil(seconds*scale/delta)
        if not 0 < count < MAX:
            raise Unsupported("Invalid DASH duration.")
        times = [i*delta for i in range(count)]
    else:
        t = 0
        entries = timeline.findall("S")
        for i, entry in enumerate(entries):
            t = int(entry.get("t", t))
            delta = int(entry.get("d"))
            count = int(entry.get("r", 0))+1
            if count == 0:
                stop = int(entries[i+1].get("t")) if i+1 < len(entries) else seconds*scale+int(a.get("presentationTimeOffset", 0))
                count = math.ceil((stop-t)/delta)
            if not 0 < count < MAX-len(times):
                raise Unsupported("Invalid DASH timeline.")
            times.extend(t+n*delta for n in range(count))
            t += count*delta

    def piece(path, number=0, t=0):
        def fmt(m):
            value = {"RepresentationID": rep.get("id"), "Bandwidth": rep.get("bandwidth"),
                     "Number": number, "Time": t}[m[1]]
            return str(value).zfill(int(m[2] or 0))
        path = re.sub(r"\$(RepresentationID|Bandwidth|Number|Time)(?:%0(\d{1,2})d)?\$", fmt, path)
        return [address(url, path), 0, 0]

    rows = [piece(a["initialization"])] if a.get("initialization") else []
    return rows + [piece(a["media"], first+i, t) for i, t in enumerate(times)]


def dash(url, text, height):
    if re.search(r"<!DOCTYPE|<!ENTITY|ContentProtection|cenc:pssh", text, re.I):
        raise Unsupported(PROTECTED)
    root = ET.fromstring(text)
    for n in root.iter():
        n.tag = n.tag.split("}")[-1]
    if root.tag != "MPD" or root.get("type", "static") != "static":
        raise Unsupported(LIVE)
    if len(root.findall("Period")) != 1:
        raise Unsupported("Only single-period DASH is supported.")
    period = root.find("Period")
    seconds = duration(period.get("duration") or root.get("mediaPresentationDuration", ""))
    videos, audio = {}, None
    for group in period.findall("AdaptationSet"):
        for rep in group.findall("Representation"):
            a = {**group.attrib, **rep.attrib}
            codec = a.get("codecs", "")
            mime = a.get("mimeType", a.get("contentType", ""))
            rate = int(a.get("bandwidth", 0))
            item = rate, [root, period, group, rep]
            if (mime.startswith("audio") or "mp4a" in codec) and (not codec or "mp4a" in codec):
                if not audio or rate > audio[0]:
                    audio = item
            elif (mime.startswith("video") or "avc" in codec) and (not codec or "avc" in codec):
                h = int(a.get("height", 0))
                if 0 <= h <= 8640 and (h not in videos or rate > videos[h][0]):
                    videos[h] = item
    if not videos or not audio:
        raise Unsupported("No compatible DASH video and audio pair.")
    if height is None:
        return {"kind": "DASH", "choices": [
            {"height": h, "bytes": int(seconds*(videos[h][0]+audio[0])/8)} for h in sorted(videos, reverse=True)[:24]]}
    if height not in videos:
        raise Unsupported("This quality is no longer available.")
    return {"video": dash_track(url, videos[height][1], seconds), "audio": dash_track(url, audio[1], seconds)}


def resolve(query):
    url, text = fetch(query["url"])
    parse = hls if text.startswith("#EXTM3U") else dash
    result = parse(url, text, query.get("height"))
    if "video" in result:
        hosts = {}
        for track in ("video", "audio"):
            for link, _, _ in result[track]:
                u = urlsplit(link)
                if not u.hostname.isascii():
                    raise Unsupported("Unsupported stream hostname.")
                if u.hostname not in hosts:
                    if len(hosts) >= 48:
                        raise Unsupported("Too many stream hosts.")
                    hosts[u.hostname] = public_address(u.hostname, u.port or (443 if u.scheme == "https" else 80))
        result["hosts"] = hosts
    return result


if __name__ == "__main__":
    try:
        output = resolve(json.load(sys.stdin))
    except Unsupported as error:
        output = {"error": str(error)}
    except (OSError, http.client.HTTPException):
        output = {"error": "Network error reading playlist."}
    except Exception:
        output = {"error": "Unsupported or inaccessible playlist."}
    print(json.dumps(output, separators=(",", ":")))
