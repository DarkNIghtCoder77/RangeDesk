"""One-level discovery for Batch Add. Runs only after a desktop user action."""
import concurrent.futures
import contextlib
import http.client
import ipaddress
import json
import os
import re
import socket
import ssl
import sys
import time
from html.parser import HTMLParser
from urllib.parse import parse_qs, urldefrag, urljoin, urlsplit

import video

LIMIT = 64
MAX_PAGE = 1_048_576
FILE = re.compile(r"\.(?:7z|aac|apk|appimage|avi|bin|bz2|cab|csv|deb|dmg|docx?|epub|exe|flac|gif|gz|img|iso|jpe?g|json|m4a|m4v|md|mkv|mov|mp[34]|msi|od[st]|ogg|opus|pdf|png|pptx?|rar|rpm|rtf|srt|tar|tgz|tiff?|txt|wav|webm|webp|xlsx?|xz|zip|zst)$", re.I)
STREAM = re.compile(r"\.(?:m3u8|mpd|m4s|ism|f4m)$", re.I)
HTML = {"text/html", "application/xhtml+xml"}


def web_link(raw, base=""):
    try:
        if not raw or re.search(r"[\x00-\x1f\\]", raw):
            return
        url = urldefrag(urljoin(base, raw.strip())).url
        u = urlsplit(url)
        if (len(url) <= 8192 and u.hostname and not u.username and u.password is None
                and "@" not in u.netloc and u.scheme in ("http", "https")
                and u.port in (None, 80, 443) and not STREAM.search(u.path)
                and not (base.startswith("https:") and u.scheme != "https")):
            return url
    except (ValueError, UnicodeError):
        return


def public_post(url):
    u = urlsplit(url)
    host = re.sub(r"^(www|m|mobile)\.", "", u.hostname)
    path = u.path.rstrip("/")
    key = parse_qs(u.query).get("v", [""])[0]
    if host in ("youtube.com", "youtu.be"):
        if host == "youtu.be":
            key = path.lstrip("/")
        elif path != "/watch":
            m = re.fullmatch(r"/(?:shorts|embed)/([\w-]+)", path)
            key = m[1] if m else ""
        if re.fullmatch(r"[a-zA-Z0-9_-]{11}", key):
            return "https://www.youtube.com/watch?v=" + key
    elif host == "facebook.com":
        reel = re.fullmatch(r"/reel/([0-9]{5,25})", path)
        if reel:
            return "https://www.facebook.com/reel/" + reel[1]
        if path != "/watch":
            m = re.fullmatch(r"/(?:[^/]+/)?videos/(?:[^/]+/)?([0-9]+)", path)
            key = m[1] if m else ""
        if re.fullmatch(r"[0-9]{5,25}", key):
            return "https://www.facebook.com/watch/?v=" + key
    elif host == "instagram.com":
        post = re.fullmatch(r"/(?:[\w.]+/)?(reel|p)/([a-zA-Z0-9_-]{5,32})", path)
        if post:
            return "https://www.instagram.com/" + post[1] + "/" + post[2] + "/"


class Links(HTMLParser):
    def __init__(self, base):
        super().__init__()
        self.base = base
        self.urls = {}
        self.anchor = None
        self.media = False
        self.limited = False

    def add(self, url):
        if len(self.urls) < LIMIT:
            self.urls[url] = None
        elif url not in self.urls:
            self.limited = True

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if tag == "base":
            self.base = web_link(a.get("href"), self.base) or self.base
        if tag in ("video", "audio"):
            self.media = True
        if tag in ("a", "area"):
            self.anchor = None
            href = a.get("href") or ""
            if not href or href.startswith("#"):
                return
            url = web_link(href, self.base)
            if url:
                u = urlsplit(url)
                if ("download" in a or FILE.search(u.path) or re.search(r"(?:^|/)download(?:s|\.php)?(?:/|$)", u.path, re.I)
                        or "download" in parse_qs(u.query, keep_blank_values=True)):
                    self.add(url)
                elif tag == "a":
                    self.anchor = url
        if self.media and tag in ("audio", "video", "source"):
            url = web_link(a.get("src"), self.base)
            if url:
                self.add(url)

    def handle_data(self, data):
        if self.anchor and re.search(r"\bdownload\b", data, re.I):
            self.add(self.anchor)

    def handle_endtag(self, tag):
        if tag == "a":
            self.anchor = None
        if tag in ("video", "audio"):
            self.media = False


def public_address(host, port):
    addresses = socket.getaddrinfo(host, port, type=socket.SOCK_STREAM)
    for family, _, _, _, addr in addresses:
        ip = ipaddress.ip_address(addr[0])
        if not ip.is_global or ip.is_multicast or ip.is_loopback or ip.is_link_local:
            raise ValueError("Only public pages can be scanned")
    return next((a[4][0] for a in addresses if a[0] == socket.AF_INET), addresses[0][4][0])


def inspect(url, read_page, context, deadline):
    """Check each redirect. Connect to the checked address with the original TLS name."""
    for _ in range(6):
        if not url or time.monotonic() >= deadline:
            return
        u = urlsplit(url)
        host = u.hostname.encode("idna").decode("ascii")
        secure = u.scheme == "https"
        port = u.port or (443 if secure else 80)
        ip = public_address(host, port)
        timeout = min(7, max(1, deadline-time.monotonic()))
        if secure:
            conn = http.client.HTTPSConnection(host, port, timeout=timeout, context=context)
        else:
            conn = http.client.HTTPConnection(host, port, timeout=timeout)
        conn._create_connection = lambda unused, *args: socket.create_connection((ip, port), *args)
        try:
            target = (u.path or "/") + (("?" + u.query) if u.query else "")
            conn.request("GET", target, headers={"User-Agent": "RangeDesk/1.0", "Accept-Encoding": "identity"})
            with conn.getresponse() as res:
                if res.status in (301, 302, 303, 307, 308):
                    url = web_link(res.getheader("Location"), url)
                    continue
                if res.status not in (200, 206):
                    return
                mime = res.headers.get_content_type()
                filename = res.headers.get_filename()
                if mime in HTML and not (filename and res.headers.get_content_disposition() == "attachment"):
                    if read_page and res.getheader("Content-Encoding", "identity") == "identity":
                        body = res.read(MAX_PAGE+1)
                        page = Links(url)
                        page.feed(body[:MAX_PAGE].decode(res.headers.get_content_charset() or "utf8", "replace"))
                        page.limited |= len(body) > MAX_PAGE
                        return page
                    return
                if (res.getheader("Content-Length") == "0" or "mpegurl" in mime
                        or mime in ("application/dash+xml", "text/event-stream")):
                    return
                if not (filename or res.headers.get_content_disposition() == "attachment"
                        or FILE.search(u.path) or mime.startswith(("video/", "audio/", "image/", "application/"))
                        or mime in ("text/plain", "text/csv")):
                    return
                size = res.getheader("Content-Length", "")
                return {"url": url, "bytes": int(size) if size.isdigit() else 0,
                        "label": (filename or "").replace("\\", "/").split("/")[-1][:240]}
        finally:
            conn.close()


def discover(raw, fetch=None):
    url = web_link(raw)
    if not url:
        return {"files": [], "error": "Unsupported link"}
    post = public_post(url)
    if post:
        choices = video.public_files(post).get("files", [])
        return {"files": [dict(choices[0], post=post)]} if choices else {"files": [], "error": "No public video available"}
    if fetch is None:
        import certifi
        context = ssl.create_default_context(cafile=certifi.where())
        deadline = time.monotonic()+26

        def fetch(candidate, read_page):
            try:
                return inspect(candidate, read_page, context, deadline)
            except (OSError, ValueError, http.client.HTTPException, LookupError):
                return None

    root = fetch(url, True)
    if not isinstance(root, Links):
        return {"files": [root]} if root else {"files": [], "error": "Could not verify a file"}
    with concurrent.futures.ThreadPoolExecutor(max_workers=4) as workers:
        files = {item["url"]: item for item in workers.map(lambda u: fetch(u, False), root.urls) if item}
    return {"files": list(files.values()), "limited": root.limited}


if __name__ == "__main__":
    try:
        with open(os.devnull, "w") as quiet, contextlib.redirect_stdout(quiet), contextlib.redirect_stderr(quiet):
            result = discover(sys.stdin.buffer.read(8193).decode("utf8"))
    except Exception:
        result = {"files": [], "error": "Could not read this page"}
    print(json.dumps(result, separators=(",", ":")))
