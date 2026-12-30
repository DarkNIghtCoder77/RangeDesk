"""Validate the static GitHub Pages site, including project-path links and downloads."""
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import urljoin, urlsplit
import json
import xml.etree.ElementTree as ET

ROOT = Path(__file__).resolve().parents[1] / "docs"
BASE = "https://darknightcoder77.github.io/RangeDesk/"
RELEASES = "https://github.com/DarkNIghtCoder77/RangeDesk/releases/download/"


class Page(HTMLParser):
    def __init__(self, path):
        super().__init__()
        self.tags = {}
        self.ids = set()
        self.schema = []
        self.reading_json = False
        self.feed(path.read_text(encoding="utf-8"))
        self.close()

    def handle_starttag(self, tag, attributes):
        attrs = dict(attributes)
        self.tags.setdefault(tag, []).append(attrs)
        if "id" in attrs:
            assert attrs["id"] not in self.ids, attrs["id"]
            self.ids.add(attrs["id"])
        if tag == "script" and attrs.get("type") == "application/ld+json":
            self.reading_json = True

    def handle_data(self, data):
        if self.reading_json:
            self.schema.extend(json.loads(data)["@graph"])

    def handle_endtag(self, tag):
        if tag == "script":
            self.reading_json = False


def check():
    site = ET.parse(ROOT / "sitemap.xml")
    ns = "{http://www.sitemaps.org/schemas/sitemap/0.9}"
    assert site.getroot().tag == ns + "urlset"
    urls = [loc.text for loc in site.iterfind(f"{ns}url/{ns}loc")]
    expected = [BASE, BASE+"windows/", BASE+"android/"]
    assert sorted(urls) == sorted(expected), urls
    # The plain-text fallback must list each canonical URL exactly once.
    text_urls = (ROOT / "sitemap.txt").read_text(encoding="utf-8").splitlines()
    assert sorted(text_urls) == sorted(urls), text_urls
    assert "Sitemap: "+BASE+"sitemap.xml" in (ROOT / "robots.txt").read_text()
    pages = {url: Page(ROOT / url[len(BASE):] / "index.html") for url in urls}
    for url, page in pages.items():
        tags = page.tags
        assert len(tags["title"]) == len(tags["h1"]) == 1
        meta = {a.get("property", a.get("name")): a.get("content") for a in tags["meta"]}
        assert meta["description"] and "noindex" not in meta["robots"]
        assert meta["og:url"] == url and meta["og:image"].startswith(BASE)
        assert (ROOT / meta["og:image"][len(BASE):]).is_file()
        assert [a["href"] for a in tags["link"] if a["rel"] == "canonical"] == [url]
        links = {a["href"] for a in tags["a"]}
        downloads = {v for v in links if v.startswith(RELEASES) and not v.endswith(".txt")}
        assert len(downloads) == (4 if url == BASE else 3 if "windows/" in url else 1)
        apps = [o for o in page.schema if o["@type"] == "SoftwareApplication"]
        assert apps and all(app["downloadUrl"] in downloads for app in apps)
        for kind, attr in [("a","href"),("use","href"),("link","href"),("script","src"),("img","src")]:
            for item in tags[kind]:
                if kind == "img":
                    assert "alt" in item
                if attr not in item:
                    continue
                target = urljoin(url, item[attr])
                if not target.startswith(BASE):
                    assert target.startswith("https://github.com/DarkNIghtCoder77/RangeDesk"), target
                    continue
                dest, _, fragment = target.partition("#")
                if dest in pages:
                    assert not fragment or fragment in pages[dest].ids, target
                else:
                    file = ROOT / dest[len(BASE):]
                    assert file.is_file(), file
                    if fragment:
                        assert ET.parse(file).find(".//*[@id='"+fragment+"']") is not None
        print("OK", url)


if __name__ == "__main__":
    check()
