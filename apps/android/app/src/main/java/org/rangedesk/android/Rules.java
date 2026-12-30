package org.rangedesk.android;

import java.util.*;
import java.net.*;
import java.util.regex.*;

final class Rules {
    static final long DAY = 86_400_000L, TTL = 30 * DAY;
    static int days(long created, long now) {
        long left = TTL - Math.max(0, now - created);
        return left <= 0 ? 0 : (int)((left + DAY - 1) / DAY);
    }
    static String safe(String raw) {
        String name = raw.replaceAll("[\\\\/:*?\"<>|\\p{Cntrl}\\p{Cf}]", "_")
                .replaceFirst("^[. ]+", "").trim();
        if (name.length()>120) name=name.substring(0,98)+name.substring(name.length()-22);
        return name.isEmpty() ? "Download" : name;
    }
    static boolean web(String link) {
        try {
            URI uri = URI.create(link);
            return link.length()<=8192 && uri.getHost()!=null && uri.getUserInfo()==null &&
                    ("https".equalsIgnoreCase(uri.getScheme()) || "http".equalsIgnoreCase(uri.getScheme()));
        } catch(Exception e){return false;}
    }
    static List<String> links(String text) {
        LinkedHashSet<String> urls = new LinkedHashSet<>();
        Matcher m=Pattern.compile("https?://[^\\s<>\"，]+",Pattern.CASE_INSENSITIVE).matcher(text);
        while(m.find() && urls.size()<64) {
            String url=m.group().replaceFirst("[.,;)]+$","");
            if(web(url)) urls.add(url);
        }
        return new ArrayList<>(urls);
    }
    static String site(String link) {
        if(!web(link))return "";
        String h=URI.create(link).getHost().toLowerCase(Locale.ROOT);
        for(String site:new String[]{"youtube.com","youtu.be","instagram.com","facebook.com","fb.watch"})
            if(h.equals(site)||h.endsWith("."+site))return site;
        return "";
    }
    static String canonical(String link) {
        String host=site(link);
        if(host.isEmpty())return "";
        URI u=URI.create(link);
        String path=u.getRawPath();
        String query="?"+u.getRawQuery();
        if(host.equals("instagram.com")){
            Matcher m=Pattern.compile("/(?:[a-zA-Z0-9_.]{1,30}/)?(reels?|p)/([a-zA-Z0-9_-]{5,32})/?").matcher(path);
            if(m.matches())return "https://www.instagram.com/"+(m.group(1).equals("p")?"p":"reel")+"/"+m.group(2)+"/";
        }else if(host.equals("facebook.com")){
            Matcher m=Pattern.compile("/(?:videos|reel)/(?:[^/]+/)?([0-9]{5,25})/?$").matcher(path);
            if(m.find())return "https://www.facebook.com/"+(path.contains("/reel/")?"reel/":"watch/?v=")+m.group(1);
            m=Pattern.compile("[?&]v=([0-9]{5,25})(?:&|$)").matcher(query);
            if(m.find())return "https://www.facebook.com/watch/?v="+m.group(1);
        }else if(host.equals("youtube.com")||host.equals("youtu.be")){
            String pattern=host.equals("youtu.be")?"/":path.equals("/watch")?"[?&]v=":"^/(?:shorts|embed|live)/";
            Matcher m=Pattern.compile(pattern+"([a-zA-Z0-9_-]{11})(?:&|/?$)").matcher(path.equals("/watch")?query:path);
            if(m.find())return "https://www.youtube.com/watch?v="+m.group(1);
        }
        return "";
    }
    static int splits(long size, boolean verified) {
        if (!verified || size < 16L*1024*1024) return 1;
        return 16;
    }
    static boolean retryLookup(String reason,int attempt){
        return attempt==0&&("timeout".equals(reason)||"connection".equals(reason));
    }
    static long boundary(long size, int index, int count){
        return (size/count)*index + ((size%count)*index)/count;
    }
    static String size(long n){
        if (n < 0) return "Unknown size";
        if(n<1024) return n+" B";
        double v=n;
        for(String unit:new String[]{"KB","MB","GB","TB"}){
            v/=1024;
            if(v<1024 || unit.equals("TB")) return String.format(Locale.US,"%.1f %s",v,unit);
        }
        return "";
    }
}
