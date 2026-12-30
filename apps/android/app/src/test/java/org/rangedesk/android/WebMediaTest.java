package org.rangedesk.android;

import org.junit.Test;
import java.util.*;
import static org.junit.Assert.*;

public class WebMediaTest {
    @Test public void pageWithVideoSuffix() throws Exception {
        try(java.net.ServerSocket server=new java.net.ServerSocket(0,1,java.net.InetAddress.getByName("127.0.0.1"))){
            Thread serve=new Thread(()->{
                try(java.net.Socket connection=server.accept()){
                    connection.setSoTimeout(3000);
                    java.io.BufferedReader headers=new java.io.BufferedReader(new java.io.InputStreamReader(connection.getInputStream()));
                    String line;
                    while((line=headers.readLine())!=null&&!line.isEmpty()){}
                    byte[] page="<video><source data-height='480' src='/media/file.webm'></video>".getBytes();
                    connection.getOutputStream().write(("HTTP/1.1 200 OK\r\nContent-Type: text/html\r\nContent-Length: "+page.length+"\r\nConnection: close\r\n\r\n").getBytes());
                    connection.getOutputStream().write(page);
                }catch(java.io.IOException e){throw new AssertionError(e);}
            });serve.start();
            String base="http://127.0.0.1:"+server.getLocalPort();
            WebMedia m=WebMedia.discover(base+"/wiki/File:example.webm");
            assertNotNull(m);assertEquals("480p  ·  WEBM",m.files.get(base+"/media/file.webm"));serve.join(2000);
        }
    }
    @Test public void htmlVariants(){
        WebMedia m=new WebMedia();
        m.read("<video src='../clip.mp4#t=3'><source src='/clip.mp4'><source src='/alt.webm'></video>"+
                "<audio src='sound.m4a?x=1&amp;y=2'></audio><picture><source src='image.png'></picture>"+
                "<meta property='og:video' content='https://cdn.example/test.mp4'><a download href='/manual.pdf'>PDF</a>",
                "https://example.com/watch/123");
        assertEquals(Arrays.asList("https://example.com/clip.mp4","https://example.com/alt.webm",
                "https://example.com/watch/sound.m4a?x=1&y=2","https://cdn.example/test.mp4"),new ArrayList<>(m.files.keySet()));
    }
    @Test public void excludesStreams(){
        WebMedia m=new WebMedia();
        for(String s:Arrays.asList("blob:https://example.com/123","https://example.com/master.m3u8?t=3","https://example.com/x.mpd",
                "https://example.com/seg-02.mp4","file:///data/test.mp4","https://example.com/fragment.m4s","https://example.com/01.ts",
                "https://example.com/image.jpg","https://example.com/unsafe.apk"))m.offer(s,"");
        assertTrue(m.files.isEmpty());assertTrue(m.stream);
    }
    @Test public void observesPlaybackAndLimits(){
        assertTrue(WebMedia.plausibleRequest("https://example.com/a.mp4?q=token",Collections.emptyMap()));
        assertTrue(WebMedia.plausibleRequest("https://example.com/fetch?x=1",Collections.singletonMap("Sec-Fetch-Dest","video")));
        assertFalse(WebMedia.plausibleRequest("https://example.com/banner.png",Collections.emptyMap()));
        WebMedia m=new WebMedia();
        for(int i=0;i<50;i++)m.offer("https://example.com/"+i+".webm","");
        assertEquals(WebMedia.LIMIT,m.files.size());
    }
}
