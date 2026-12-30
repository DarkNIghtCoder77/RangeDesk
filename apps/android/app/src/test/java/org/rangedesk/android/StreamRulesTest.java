package org.rangedesk.android;

import java.io.IOException;
import java.util.*;
import org.junit.Test;
import static org.junit.Assert.*;

public class StreamRulesTest {
    @Test public void finitePublicPlaylists()throws Exception{
        assertEquals("HLS",StreamRules.detect("\uFEFF#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=280000\nlow.m3u8\n"));
        assertEquals("HLS",StreamRules.detect("#EXTM3U\n#EXT-X-KEY:METHOD=NONE\n#EXTINF:3,\n1.ts\n#EXT-X-ENDLIST\n"));
        assertEquals("DASH",StreamRules.detect("<?xml version='1.0'?><MPD type=\"static\"><Period/></MPD>"));
        assertEquals(75_000_000,StreamRules.estimate(600_000_000L,1_000_000L));
        assertEquals(-1,StreamRules.estimate(20_000_000L,-1));
        assertFalse(StreamRules.adaptive("1080p"));
        assertTrue(StreamRules.adaptive("HLS Original"));
    }
    @Test public void rejectsLiveAndProtectedMedia(){
        for(String sample:List.of("#EXTM3U\n#EXTINF:2,\nseg.ts","<MPD type='dynamic'/>"))
            assertEquals(StreamRules.LIVE,assertThrows(IOException.class,()->StreamRules.detect(sample)).getMessage());
        for(String sample:List.of("#EXTM3U\n#EXT-X-KEY:METHOD=AES-128,URI=\"key\"",
                "#EXTM3U\n#EXT-X-SESSION-KEY:METHOD=SAMPLE-AES,URI=\"key\"",
                "<MPD><ContentProtection/></MPD>","<MPD><x:ContentProtection/></MPD>",
                "<!DOCTYPE doc><MPD></MPD>"))
            assertEquals(StreamRules.PROTECTED,assertThrows(IOException.class,()->StreamRules.detect(sample)).getMessage());
        assertThrows(IOException.class,()->StreamRules.detect("<html>sign in</html>"));
    }
    @Test public void privateDestinationsRejected(){
        for(String url:List.of("file:///etc/hosts","http://127.0.0.1/","http://10.0.2.2/file","http://[::1]/","http://169.254.169.254/","http://user@site.test/"))
            assertThrows(IOException.class,()->StreamRules.validate(url,new HashSet<>()));
    }
    @Test public void playerAndNestedPlaylists()throws Exception{
        WebMedia page=new WebMedia();
        String master="https://example.org/Film/master.m3u8?token=foo";
        page.read("<video src='blob:https://example.org/123'><source src='master.m3u8?token=foo#t=1'></video>","https://example.org/Film/");
        page.offer("https://example.org/Film/v1/index.m3u8","");
        page.offer("https://example.org/Film/audio/index.m3u8","");
        assertEquals(List.of(master),page.sources());
        assertTrue(page.files.isEmpty());
        assertEquals("Film",StreamRules.title(master));
        assertEquals("DASH",StreamRules.kind("https://example.org/source.MPD?foo=1"));
        assertEquals("",StreamRules.kind("https://example.org/?src=movie.mpd"));
        assertEquals(List.of(master),WebMedia.discover(master).sources());
    }
    @Test public void manifestWithoutFileExtension(){
        WebMedia page=new WebMedia();
        page.read("<video><source type='application/dash+xml' src='/play?key=1'></video>","https://example.org/");
        page.offer("https://example.org/play?key=1","");
        assertEquals(List.of("https://example.org/play?key=1"),page.sources());
        assertTrue(page.files.isEmpty());
        assertEquals("HLS",WebMedia.streamType("application/vnd.apple.mpegURL; charset=utf-8"));
    }
}
