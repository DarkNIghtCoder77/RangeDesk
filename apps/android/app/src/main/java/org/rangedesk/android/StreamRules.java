package org.rangedesk.android;


import java.io.*;
import java.net.*;
import java.util.*;
import java.util.regex.Pattern;

/** Validation shared by the public media picker and the background transfer. */
final class StreamRules {
    static final int MAX_PLAYLIST=2*1024*1024, MAX_PIECES=25000;
    static final String PROTECTED="Encrypted or protected streams cannot be saved.";
    static final String LIVE="This is a live stream. Choose a finished video with an end time.";
    static String kind(String url){
        if(!Rules.web(url))return "";
        String path=URI.create(url).getPath().toLowerCase(Locale.ROOT);
        if(path.endsWith(".m3u8")||path.endsWith(".m3u"))return "HLS";
        if(path.endsWith(".mpd"))return "DASH";
        return "";
    }
    static boolean adaptive(String quality){
        return quality!=null&&(quality.startsWith("HLS ")||quality.startsWith("DASH "));
    }
    static String detect(String data)throws IOException{
        if(data.startsWith("\uFEFF"))data=data.substring(1);
        String text=data.trim();
        if(text.startsWith("#EXTM3U")){
            if(Pattern.compile("(?im)^\\s*#EXT-X-(SESSION-)?KEY:(?!\\s*METHOD=NONE(?:\\s*$|,))").matcher(text).find())
                throw new IOException(PROTECTED);
            if(text.contains("#EXTINF:")&&!text.contains("#EXT-X-ENDLIST"))throw new IOException(LIVE);
            return "HLS";
        }
        if(Pattern.compile("(?i)<(?:\\w+:)?MPD(?:\\s|>)").matcher(text).find()){
            if(Pattern.compile("(?i)<!DOCTYPE|<!ENTITY|<(?:\\w+:)?ContentProtection\\b|<cenc:pssh\\b").matcher(text).find())
                throw new IOException(PROTECTED);
            if(Pattern.compile("(?i)type\\s*=\\s*['\"]dynamic['\"]").matcher(text).find())throw new IOException(LIVE);
            return "DASH";
        }
        throw new IOException("The link did not return an HLS or DASH playlist.");
    }
    static boolean local(InetAddress a){
        if(a.isAnyLocalAddress()||a.isSiteLocalAddress()||a.isLinkLocalAddress()||a.isLoopbackAddress()||a.isMulticastAddress())return true;
        byte[] b=a.getAddress();
        return b.length==16?(b[0]&0xfe)==0xfc:
            (b[0]&255)==0||((b[0]&255)==100&&(b[1]&192)==64);
    }
    static void validate(String url,Set<String> hosts)throws IOException{
        if(!Rules.web(url))throw new IOException("Invalid stream address.");
        String host=URI.create(url).getHost().toLowerCase(Locale.ROOT);
        if(hosts.contains(host))return;
        if(hosts.size()>=48)throw new IOException("Too many hosts in this playlist.");
        for(InetAddress address:InetAddress.getAllByName(host)){
            if(local(address))throw new IOException("Public stream URLs only.");
        }
        hosts.add(host);
    }
    static long estimate(long durationUs,long bitsPerSecond){
        return durationUs>0&&bitsPerSecond>0?(long)(durationUs/8_000_000.0*bitsPerSecond):-1;
    }
    static String title(String url){
        String path=URI.create(url).getPath();
        String[] words=path.split("/");
        for(int i=words.length-1;i>=0;i--){
            String name=words[i].replaceFirst("(?i)\\.(?:m3u8?|mpd)$","").replaceAll("[_-]+"," ").trim();
            if(name.length()>2&&name.length()<=64&&!name.matches("(?i)master|index|playlist|manifest|hls|dash|video|stream|prog index"))
                return Rules.safe(name);
        }
        return URI.create(url).getHost();
    }
}
