package org.rangedesk.android;


import org.jsoup.Jsoup;
import org.jsoup.nodes.*;
import java.io.*;
import java.net.*;
import java.util.*;
import java.util.regex.Pattern;

/** Public file and playlist candidates, without forwarding browser session data. */
final class WebMedia {
    static final int LIMIT=24;
    static final int MAX_HTML=1024*1024;
    static final Pattern MEDIA=Pattern.compile("(?i).*\\.(mp4|m4v|mov|webm|ogv|ogg|mp3|m4a|wav|flac|opus|aac)$");
    static final Pattern PLAYLIST=Pattern.compile("(?i).*\\.(m3u8?|mpd|ism|isml)(/manifest)?$");
    static final Pattern PART=Pattern.compile("(?i).*(?:\\.(m4s|cmfv|cmfa|ts|vtt|srt)|/(?:chunk|init|seg(?:ment)?|frag(?:ment)?)[-_0-9]+\\.(?:mp4|webm))$");
    final LinkedHashMap<String,String> files=new LinkedHashMap<>();
    final LinkedHashSet<String> manifests=new LinkedHashSet<>();
    boolean stream;
    static boolean fileUrl(String url){
        if(!Rules.web(url))return false;
        return MEDIA.matcher(URI.create(url).getPath()).matches();
    }
    static boolean playlist(String url){
        return Rules.web(url)&&PLAYLIST.matcher(URI.create(url).getPath()).matches();
    }
    static String streamType(String type){
        String mime=Objects.toString(type,"").toLowerCase(Locale.ROOT);
        return mime.contains("mpegurl")?"HLS":mime.contains("dash+xml")?"DASH":"";
    }
    void manifest(String url){
        if(Rules.web(url)&&manifests.size()<LIMIT){
            String key=url.split("#",2)[0];
            manifests.add(key);files.remove(key);stream=true;
        }
    }
    static boolean plausibleRequest(String url,Map<String,String> headers){
        if(!Rules.web(url))return false;
        if(fileUrl(url)||playlist(url))return true;
        for(Map.Entry<String,String> e:headers.entrySet()){
            if(e.getKey().equalsIgnoreCase("Sec-Fetch-Dest")&&("video".equals(e.getValue())||"audio".equals(e.getValue())))return true;
            if(e.getKey().equalsIgnoreCase("Accept")&&e.getValue().matches("^(audio|video)/.*"))return true;
        }
        return false;
    }
    void offer(String link,String label){
        if(link==null)return;
        if(link.startsWith("blob:")||playlist(link)){
            if(!StreamRules.kind(link).isEmpty())manifest(link);
            stream=true;return;
        }
        if(!Rules.web(link)||files.size()>=LIMIT)return;
        URI uri=URI.create(link);
        String path=uri.getPath();
        if(PART.matcher(path).matches()||path.matches("(?i).*\\.(?:html?|svg|png|jpe?g|gif|webp|js|css|json|exe|apk|zip)$"))return;
        String key=link.split("#",2)[0];
        if(manifests.contains(key))return;
        String name=label==null?"":label.trim();
        if(name.isEmpty())name=path.substring(path.lastIndexOf('/')+1);
        name=Rules.safe(name);
        files.putIfAbsent(key,name);
    }
    void read(String html,String page){
        Document doc=Jsoup.parse(html,page);
        for(Element node:doc.select("video, audio, video source, audio source, meta[property=og:video], meta[property=og:video:url], meta[property=og:audio], [itemprop=contentUrl], a[download]")){
            if(files.size()>=LIMIT)break;
            String attr=node.hasAttr("src")?"src":node.hasAttr("content")?"content":node.hasAttr("href")?"href":null;
            if(attr==null)continue;
            String link=node.absUrl(attr);
            if(!streamType(node.attr("type")).isEmpty()){manifest(link);continue;}
            if(!(node.is("audio,video,source")||fileUrl(link)||playlist(link)))continue;
            String label=node.attr("label");
            String pixels=node.attr("data-height");
            if(label.isEmpty()&&pixels.matches("[1-9][0-9]{1,4}")&&fileUrl(link)){
                String path=URI.create(link).getPath();
                label=pixels+"p  ·  "+path.substring(path.lastIndexOf('.')+1).toUpperCase(Locale.ROOT);
            }
            offer(link,label);
        }
    }
    // A pasted page has no browser session. Parse public HTML only, never execute page code here.
    static WebMedia discover(String url)throws IOException{
        if(playlist(url)){WebMedia result=new WebMedia();result.offer(url,"");return result;}
        // A URL like /wiki/File:example.webm can still be a full HTML article.
        if(URI.create(url).getPath().matches("(?i).*\\.(?:exe|apk|msi|dmg|zip|rar|7z|gz|iso|pdf|tar|bin|jpg|jpeg|png|webp|gif|csv|txt|docx?|xlsx?|pptx?)$"))return null;
        Downloader net=new Downloader();
        HttpURLConnection h=net.request(url,-1,0,null);
        try{
            String type=Objects.toString(h.getContentType(),"").toLowerCase(Locale.ROOT);
            if(!streamType(type).isEmpty()){
                WebMedia result=new WebMedia();result.manifest(url);return result;
            }
            if(!type.startsWith("text/html")&&!type.startsWith("application/xhtml+xml"))return null;
            WebMedia result=new WebMedia();
            try(InputStream in=h.getInputStream();ByteArrayOutputStream html=new ByteArrayOutputStream()){
                byte[] b=new byte[16384];int n;
                while(html.size()<MAX_HTML&&(n=in.read(b,0,Math.min(b.length,MAX_HTML-html.size())))>0)html.write(b,0,n);
                result.read(html.toString("UTF-8"),h.getURL().toString());
            }
            return result;
        }finally{net.close(h);}
    }
    String message(){
        return stream?"No public file or compatible playlist found. Start the video and try again. Protected media cannot be saved.":
                "No media file was visible. Start playback in the browser, then tap Find video or audio again.";
    }
    // The first playlist request usually loads a master, followed by its audio and video renditions.
    List<String> sources(){
        List<String> result=new ArrayList<>();
        for(String link:manifests){
            String path=URI.create(link).getPath();
            if(path.matches("(?i).*/(?:master[^/]*|playlist|manifest)\\.m3u8")||!StreamRules.kind(link).equals("HLS"))
                result.add(link);
        }
        if(result.isEmpty()&&!manifests.isEmpty())result.add(manifests.iterator().next());
        return result;
    }
    static final String PLAYER="""
        (() => {
            let best=null,score=-1;
            for(const el of document.querySelectorAll('video,audio')){
                const r=el.getBoundingClientRect(), playing=!el.paused&&!el.ended;
                if(!playing && !el.currentSrc && !el.src)continue;
                if(r.bottom<=0||r.top>=innerHeight||r.width<40)continue;
                const size=r.width*r.height+(playing?1e9:0);
                if(size>score){
                    const vp=window.visualViewport;
                    best={url:el.currentSrc||el.src,blocked:!!el.mediaKeys,
                        top:r.top-(vp?.offsetTop||0),w:vp?.width||innerWidth};
                    score=size;
                }
            }
            if(best&&!best.blocked){
                const playlist=performance.getEntriesByType('resource').slice(-250).find(
                    e=>/mpegurl|dash\\+xml/i.test(e.contentType||'')||/\\.(m3u8|mpd)(?:[?#]|$)/i.test(e.name));
                if(playlist&&playlist.name.length<8192){
                    best.manifest=playlist.name;best.mime=playlist.contentType;
                }
            }
            return best;
        })()
        """;
    // Include same-origin frames and open shadow roots. Other players can still issue ordinary WebView requests.
    static final String SCAN="""
        (() => {
            const found=new Set(),manifests=new Set();
            let stream=false, protectedMedia=false;
            const take=(raw,base)=>{
                if(!raw||found.size>=48||raw.length>8192)return;
                try { found.add(new URL(raw,base).href); } catch {}
            };
            function scan(root,depth) {
                if(!root||depth>3||found.size>=48)return;
                for (const n of root.querySelectorAll('video,audio,video source,audio source')){
                    const player=n.closest('video,audio');
                    if(player?.mediaKeys){protectedMedia=true;continue;}
                    if(player?.srcObject){stream=true;continue;}
                    if(n.src&&n.src.length<=8192&&manifests.size<24&&/mpegurl|dash\\+xml/i.test(n.type||''))manifests.add(n.src);
                    take(n.currentSrc,n.baseURI);take(n.getAttribute('src'),n.baseURI);
                }
                for (const n of root.querySelectorAll('meta[property="og:video"],meta[property="og:video:url"],meta[property="og:audio"],[itemprop="contentUrl"],a[download]')){
                    const value=n.content||n.href;
                    if(value&&/\\.(mp4|m4v|mov|webm|ogv|ogg|mp3|m4a|wav|flac|opus|aac|m3u8|mpd)(?:[?#]|$)/i.test(value))take(value,n.baseURI);
                }
                for(const frame of Array.from(root.querySelectorAll('iframe')).slice(0,12)){
                    try{scan(frame.contentDocument,depth+1);}catch{}
                }
                let count=0;
                for(const el of root.querySelectorAll('*')){
                    if(++count>2000)break;
                    if(el.shadowRoot)scan(el.shadowRoot,depth+1);
                }
            }
            scan(document,0);
            for(const e of performance.getEntriesByType('resource').slice(-300)){
                if(e.name.length<=8192&&manifests.size<24&&/mpegurl|dash\\+xml/i.test(e.contentType||''))manifests.add(e.name);
                if(/\\.(m3u8|mpd)(?:[?#]|$)/i.test(e.name))take(e.name,location.href);
            }
            return {files:Array.from(found),manifests:Array.from(manifests),stream,protectedMedia};
        })()
        """;
}
