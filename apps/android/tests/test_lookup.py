"""No network or personal account needed. Exercise the Android Python entry point."""
import json
import sys
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "app/src/main/python"))
import video

PAGE = "https://www.youtube.com/watch?v=1234567890a"


def ok(expiry=10000, audio_expiry=10000):
    base = "https://test.googlevideo.com/videoplayback?expire="
    return {"status": "ok", "files": [{"url": base + str(expiry), "audioUrl": base + str(audio_expiry)}]}


class LookupTests(unittest.TestCase):
    def setUp(self):
        video._recent.clear()
        wall = patch("video.time.time", return_value=1000)
        wall.start()
        self.addCleanup(wall.stop)

    def test_error_messages(self):
        for message, expected in (
                ("Sign in to confirm you’re not a bot", "verification"),
                ("Sign in to confirm your age", "restricted"),
                ("This is a private video. Sign in", "restricted"),
                ("HTTP Error 503: temporarily unavailable. Sign in", "connection"),
                ("Connection timed out. Sign in", "timeout"),
                ("HTTP Error 429: Too Many Requests", "busy"),
                ("Login required", "signin")):
            self.assertEqual(video.reason(Exception(message)), expected)

    def test_no_negative_cache(self):
        with patch("video.public_files", side_effect=[Exception("Sign in"), ok()]) as lookup:
            self.assertEqual(json.loads(video.resolve(PAGE))["reason"], "signin")
            self.assertEqual(json.loads(video.resolve(PAGE)), ok())
            self.assertEqual(lookup.call_count, 2)

    def test_cached_then_explicit_refresh(self):
        with patch("video.public_files", side_effect=[ok(), ok(20000)]) as lookup:
            self.assertEqual(json.loads(video.resolve(PAGE)), ok())
            self.assertEqual(json.loads(video.resolve(PAGE)), ok())
            self.assertEqual(lookup.call_count, 1)
            self.assertEqual(json.loads(video.resolve(PAGE, True)), ok(20000))

    def test_near_expiry_audio_invalidates_all(self):
        with patch("video.public_files", side_effect=[ok(audio_expiry=1010), ok()]) as lookup:
            video.resolve(PAGE)
            self.assertEqual(json.loads(video.resolve(PAGE)), ok())
            self.assertEqual(lookup.call_count, 2)

    def test_cache_time_limit(self):
        with patch("video.public_files", return_value=ok()) as lookup:
            with patch("video.time.monotonic", return_value=5):
                video.resolve(PAGE)
            with patch("video.time.monotonic", return_value=186):
                video.resolve(PAGE)
            self.assertEqual(lookup.call_count, 2)


if __name__ == "__main__":
    unittest.main()
