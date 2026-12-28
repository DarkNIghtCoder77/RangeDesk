"""Offline tests. No credentials, requests, or installed Python packages needed."""
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "apps/native-host"))
import video


class PublicFiles(unittest.TestCase):
    def setUp(self):
        self.link = "https://cdn.fbcdn.net/a.mp4?t=example"
        self.file = dict(url=self.link, ext="mp4", protocol="https")
        self.data = dict(formats=[self.file])

    def test_only_public_files(self):
        self.assertEqual(video.candidates("Facebook", self.data), [(self.link, "movie")])
        for kw in (dict(availability="private"), dict(availability="subscriber_only"),
                   dict(availability="unlisted"), dict(is_live=True), dict(is_private=True),
                   dict(has_drm=True), dict(_type="playlist")):
            self.assertFalse(video.candidates("Facebook", {**self.data, **kw}))

    def test_block_unknown_origins_and_playlists(self):
        for url in ("https://cdn.fbcdn.net.evil.org/a.mp4", "file:///movie.mp4",
                    "https://user@cdn.fbcdn.net/a.mp4", "https://127.0.0.1/x.mp4",
                    "https://cdn.fbcdn.net/a.m3u8", "http://cdn.fbcdn.net/a.mp4"):
            self.assertFalse(video.media_url("Facebook", url))
        for kw in (dict(manifest_url="https://x/a.mpd"), dict(fragments=[1]),
                   dict(has_drm=True), dict(acodec="none"), dict(vcodec="none")):
            self.assertFalse(video.candidates("Facebook", {"formats": [{**self.file, **kw}]}))

    def test_separate_tracks_require_audio(self):
        base = "https://cdn.googlevideo.com/videoplayback?"
        v = dict(url=base+"v", ext="mp4", vcodec="avc1", acodec="none", width=1920,
                 height=1080, protocol="https")
        a = dict(url=base+"a", ext="m4a", acodec="mp4a.40.2", vcodec="none", protocol="https")
        self.assertFalse(video.candidates("YouTube", {"formats": [v]}))
        self.assertEqual(video.candidates("YouTube", {"formats": [v, a]}),
                         [(a["url"], "audio"), (v["url"], "video")])

    def test_uhd_webm_requires_matching_audio_and_verified_dimensions(self):
        base = "https://cdn.googlevideo.com/videoplayback?"
        v = dict(url=base+"video", ext="webm", vcodec="vp9", acodec="none", width=3840,
                 height=2160, protocol="https")
        a = dict(url=base+"audio", ext="webm", acodec="opus", vcodec="none", protocol="https")
        self.assertEqual(video.candidates("YouTube", {"formats": [v, a]}),
                         [(a["url"], "audio-webm"), (v["url"], "video-webm")])
        self.assertFalse(video.candidates("YouTube", {"formats": [v, dict(a, acodec="vorbis")]}))

        def element(tag, body):
            return bytes.fromhex(tag) + bytes([128 + len(body)]) + body

        def webm(entry):
            return (element("1a45dfa3", element("4282", b"webm"))
                    + element("18538067", element("1654ae6b", element("ae", entry))))

        v = element("86", b"V_VP9") + element("e0", bytes.fromhex("b0820f00ba820870"))
        self.assertEqual(video.webm_size(webm(v), "video-webm"), (3840, 2160))
        self.assertIsNone(video.webm_size(webm(v)[:-1], "video-webm"))
        self.assertIsNone(video.webm_size(webm(v + element("6d80", b"")), "video-webm"))
        self.assertIsNone(video.webm_size(webm(v), "audio-webm"))
        self.assertEqual(video.webm_size(webm(element("86", b"A_OPUS")), "audio-webm"), (0, 0))

    def test_truncated_headers(self):
        for b in (b"", b"not a video", b"\x00\x00\x00\x00moov", b"\xff\xff\xff\xffftyp"):
            self.assertIsNone(video.dimensions(b))
        self.assertEqual(video.reason(Exception("SSL CERTIFICATE error")), "certificate")


if __name__ == "__main__":
    unittest.main()
