package org.rangedesk.android;
import org.junit.Test;
import static org.junit.Assert.*;
public class RulesTest {
    @Test public void expiration(){
        long start=1700000000000L;
        assertEquals(30,Rules.days(start,start));
        assertEquals(30,Rules.days(start,start-10));
        assertEquals(29,Rules.days(start,start+Rules.DAY));
        assertEquals(1,Rules.days(start,start+Rules.TTL-1));
        assertEquals(0,Rules.days(start,start+Rules.TTL));
        assertEquals(0,Rules.days(start,start+Rules.TTL+1));
    }
    @Test public void chunks(){
        long size=34_000_015L;
        assertEquals(16,Rules.splits(size,true));
        assertEquals(1,Rules.splits(size,false));
        assertEquals(1,Rules.splits(1024,true));
        long sum=0;
        for(int i=0;i<16;i++){
            long length=Rules.boundary(size,i+1,16)-Rules.boundary(size,i,16);
            assertTrue(length==size/16||length==size/16+1);sum+=length;
        }
        assertEquals(size,sum);
    }
    @Test public void links(){
        assertEquals(2,Rules.links("From https://abc.org/p.mp4\nhttps://abc.org/p.mp4 http://example.org/").size());
        assertFalse(Rules.web("file:///sdcard/a"));
        assertFalse(Rules.web("https://u:p@example.org/path"));
        assertEquals("",Rules.canonical("https://youtube.com.example.net/watch?v=tLzsNOh6w3Q"));
        assertFalse(Rules.safe("../a:b.mp4").contains("/"));
    }
    @Test public void share(){
        String id="https://www.youtube.com/watch?v=tLzsNOh6w3Q";
        assertEquals(id,Rules.canonical("https://youtu.be/tLzsNOh6w3Q?si=foo"));
        assertEquals(id,Rules.canonical("https://youtube.com/shorts/tLzsNOh6w3Q"));
        assertEquals(id,Rules.canonical("https://m.youtube.com/watch?v=tLzsNOh6w3Q&t=44"));
        assertEquals("https://www.facebook.com/watch/?v=123456789",Rules.canonical("https://www.facebook.com/Test/videos/123456789/"));
        assertEquals("https://www.instagram.com/reel/abcdefgh/",Rules.canonical("https://instagram.com/reels/abcdefgh/?igsh=tracking"));
        assertEquals("https://www.instagram.com/reel/abcdefgh/",Rules.canonical("https://instagram.com/yellowstonenps/reel/abcdefgh/"));
    }
}
