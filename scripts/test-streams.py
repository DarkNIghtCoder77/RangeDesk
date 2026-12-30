"""Offline checks for public VOD playlist parsing."""
from pathlib import Path
import sys
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "apps/native-host"))
import streams

URL = "https://example.org/master.m3u8"


class Playlists(unittest.TestCase):
    def test_hls(self):
        master = ('#EXTM3U\n#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="a",URI="a.m3u8"\n'
                  '#EXT-X-STREAM-INF:BANDWIDTH=1000000,RESOLUTION=1280x720,AUDIO="a"\nv.m3u8\n')
        media = ('#EXTM3U\n#EXTINF:5,\n#EXT-X-BYTERANGE:24@1\npart.mp4\n'
                 '#EXTINF:5,\n#EXT-X-BYTERANGE:8\npart.mp4\n#EXT-X-ENDLIST\n')
        with patch.object(streams, "fetch", side_effect=lambda url: (url, media)):
            self.assertEqual(streams.hls(URL, master, None)["choices"], [{"height": 720, "bytes": 1250000}])
            self.assertEqual(streams.hls(URL, master, 720)["audio"][1], ["https://example.org/part.mp4",25,8])

    def test_dash(self):
        data = """<MPD mediaPresentationDuration="PT12S"><Period>
            <AdaptationSet mimeType="video/mp4"><SegmentTemplate initialization="i.mp4" media="$RepresentationID$-$Time$.m4s">
            <SegmentTimeline><S d="4" r="-1"/></SegmentTimeline></SegmentTemplate>
            <Representation id="v" height="480" codecs="avc1"/></AdaptationSet>
            <AdaptationSet mimeType="audio/mp4"><Representation id="a" codecs="mp4a">
            <SegmentTemplate media="a-$Number%03d$.m4s" duration="4"/></Representation></AdaptationSet>
            </Period></MPD>"""
        track = streams.dash(URL, data, 480)
        self.assertEqual(track["video"][-1][0], "https://example.org/v-8.m4s")
        self.assertEqual(track["audio"][0][0], "https://example.org/a-001.m4s")

    def test_protection(self):
        for sample in ('#EXTM3U\n#EXT-X-KEY:METHOD=AES-128,URI="x"', '#EXTM3U\n#EXTINF:3,\ns.ts'):
            with self.assertRaises(streams.Unsupported):
                streams.hls_track(URL, sample)
        for sample in ('<MPD type="dynamic"/>', '<MPD><ContentProtection/></MPD>', '<!DOCTYPE x><MPD/>'):
            with self.assertRaises(streams.Unsupported):
                streams.dash(URL, sample, None)

    def test_invalid(self):
        for ref in ("file:///secret", "http://host/path", "https://u:p@site/path"):
            with self.assertRaises(streams.Unsupported):
                streams.address(URL, ref)
        with self.assertRaises(ValueError):
            streams.public_address("127.0.0.1", 80)


if __name__ == "__main__":
    unittest.main()
