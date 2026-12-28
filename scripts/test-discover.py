"""Offline scanner checks. No files or network requests are made."""
from pathlib import Path
import socket
import sys
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "apps/native-host"))
import discover


class Discovery(unittest.TestCase):
    def test_extract_links_without_crawling(self):
        base = "https://download.example/files/"
        html = """<a href="x.zip">Archive</a><a href="x.zip#top">duplicate</a>
        <a download href="/get?file=3">Click</a><a href="https://cdn.example/get">Download</a>
        <a href="/home">Homepage</a><a href="/a.pdf">Sign in</a>
        <video><source src="/clip.mp4"><source src="/list.m3u8"></video>
        <img src="/beacon.jpg"><audio src="javascript:alert(2)"></audio>"""
        calls = []

        def fetch(url, page):
            calls.append((url, page))
            if page:
                links = discover.Links(base)
                links.feed(html)
                return links
            if url.endswith("a.pdf"):
                return None  # server actually returned an HTML login page
            return {"url": url}

        result = discover.discover(base, fetch)
        self.assertEqual([x["url"] for x in result["files"]], [
            base+"x.zip", "https://download.example/get?file=3",
            "https://cdn.example/get", "https://download.example/clip.mp4"])
        self.assertEqual(sum(page for _, page in calls), 1)

    def test_checked_direct_and_empty(self):
        url = "https://files.example/offer?id=2"
        self.assertEqual(discover.discover(url, lambda u, _: {"url": u})["files"], [{"url": url}])
        self.assertFalse(discover.discover(url, lambda u, _: discover.Links(u))["files"])

    def test_origin_and_network_filter(self):
        for url in ["javascript:a", "data:,foo", "file:///user", "https://a@e.org/file",
                    "https://u:p@a.org/", "https://a.org/x.mpd", "http://downgrade.org/file.pdf"]:
            self.assertIsNone(discover.web_link(url, "https://e.org/"))
        for addr in ["127.0.0.1", "192.168.1.1", "169.254.169.254", "::1", "fc00::1"]:
            with patch.object(socket, "getaddrinfo", return_value=[(0, 0, 0, "", (addr, 80))]):
                with self.assertRaises(ValueError):
                    discover.public_address("host", 80)

    def test_post_aliases_and_highest_choice(self):
        pages = [
            ("https://youtu.be/cnc0Wi1uHw0?t=20", "https://www.youtube.com/watch?v=cnc0Wi1uHw0"),
            ("https://m.youtube.com/shorts/cnc0Wi1uHw0", "https://www.youtube.com/watch?v=cnc0Wi1uHw0"),
            ("https://www.facebook.com/name/videos/12567899/", "https://www.facebook.com/watch/?v=12567899"),
            ("https://www.instagram.com/name/reel/abcdefg/?igsh=x", "https://www.instagram.com/reel/abcdefg/"),
        ]
        for raw, expected in pages:
            self.assertEqual(discover.public_post(raw), expected)
        with patch.object(discover.video, "public_files", return_value={"files": [
                {"height": 2160, "audioUrl": "audio"}, {"height": 720}]}) as helper:
            files = discover.discover(pages[0][0])["files"]
            self.assertEqual(len(files), 1)
            self.assertEqual(files[0]["audioUrl"], "audio")
            helper.assert_called_once_with(pages[0][1])

    def test_bound_candidate_list(self):
        links = discover.Links("https://files.example/")
        links.feed("".join(f'<a href="{i}.zip">file</a>' for i in range(120)))
        self.assertEqual(len(links.urls), discover.LIMIT)
        self.assertTrue(links.limited)


if __name__ == "__main__":
    unittest.main()
