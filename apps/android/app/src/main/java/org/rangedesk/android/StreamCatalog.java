package org.rangedesk.android;


import android.net.Uri;
import androidx.media3.common.*;
import androidx.media3.exoplayer.dash.DashSegmentIndex;
import androidx.media3.exoplayer.dash.manifest.*;
import androidx.media3.exoplayer.hls.playlist.*;
import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.util.*;

@androidx.annotation.OptIn(markerClass=androidx.media3.common.util.UnstableApi.class)
final class StreamCatalog {
    static final class Piece {
        final String url;
        final long offset,length;
        Piece(String url,long offset,long length)throws IOException{
            if(!Rules.web(url)||offset<0||length==0||length< -1||length>Long.MAX_VALUE-offset)
                throw new IOException("Invalid media segment.");
            this.url=url;this.offset=offset;this.length=length;
        }
        String stamp(){return url+"\n"+offset+"+"+length;}
    }
    static final class Variant {
        final String quality;
        final int height;
        final long rate;
        long duration;
        String video,audio;
        Representation dashVideo,dashAudio;
        HlsMediaPlaylist loaded;
        Variant(String kind,int h,long bps,long us){
            rate=bps;height=h;duration=us;
            quality=kind+" "+(h>0?h+"p":bps>0?bps/1000+" kbps":"Original");
        }
        final List<Piece> picture=new ArrayList<>(),sound=new ArrayList<>();
    }
    private final Downloader net;
    private final String original;
    private final TreeMap<Integer,Variant> variants=new TreeMap<>(Collections.reverseOrder());
    private String base;
    private String kind;
    private HlsMultivariantPlaylist parent;
    private StreamCatalog(Downloader net,String url){this.net=net;original=url;}
    private byte[] load(String url)throws IOException{
        HttpURLConnection h=net.request(url,-1,0,null,true);
        try(InputStream in=h.getInputStream();ByteArrayOutputStream out=new ByteArrayOutputStream()){
            base=h.getURL().toString();
            int n;byte[] b=new byte[16384];
            while((n=in.read(b))!=-1){
                net.check();
                if(out.size()+n>StreamRules.MAX_PLAYLIST)throw new IOException("Playlist exceeds the size limit.");
                out.write(b,0,n);
            }
            byte[] raw=out.toByteArray();
            kind=StreamRules.detect(new String(raw,StandardCharsets.UTF_8));
            return raw;
        }finally{net.close(h);}
    }
    private static boolean videoSupported(Format f){
        String c=Objects.toString(f.codecs,"").toLowerCase(Locale.ROOT);
        return f.drmInitData==null&&(c.isEmpty()||c.contains("avc1")||c.contains("avc3")||c.contains("hvc1")||c.contains("hev1"));
    }
    private static boolean audioSupported(Format f){
        return f.drmInitData==null&&(f.codecs==null||f.codecs.contains("mp4a"));
    }
    private void offer(Variant v){
        int key=v.height>0?v.height:-(int)Math.min(Integer.MAX_VALUE,Math.max(0,v.rate/1000));
        Variant prev=variants.get(key);
        if(prev==null||v.rate>prev.rate)variants.put(key,v);
    }
    private void readDash(DashManifest manifest)throws IOException{
        if(manifest.dynamic)throw new IOException(StreamRules.LIVE);
        if(manifest.getPeriodCount()!=1)throw new IOException("Only single-period DASH videos are supported.");
        long us=manifest.getPeriodDurationUs(0);
        if(us<=0)throw new IOException("DASH video has no end time.");
        List<Representation> pictures=new ArrayList<>();
        Representation audio=null;
        for(AdaptationSet a:manifest.getPeriod(0).adaptationSets){
            for(Representation r:a.representations){
                Format f=r.format;
                if(f.drmInitData!=null)throw new IOException(StreamRules.PROTECTED);
                if(f.containerMimeType!=null&&!f.containerMimeType.contains("mp4"))continue;
                if(a.type==C.TRACK_TYPE_VIDEO&&videoSupported(f))pictures.add(r);
                if(a.type==C.TRACK_TYPE_AUDIO&&audioSupported(f)&&(audio==null||f.bitrate>audio.format.bitrate))audio=r;
            }
        }
        if(audio==null)throw new IOException("No compatible AAC audio track was found.");
        for(Representation r:pictures){
            Variant v=new Variant("DASH",r.format.height,(long)r.format.bitrate+audio.format.bitrate,us);
            v.dashVideo=r;v.dashAudio=audio;offer(v);
        }
    }
    private void readHls(HlsPlaylist play)throws IOException{
        if(play instanceof HlsMediaPlaylist single){
            Variant v=new Variant("HLS",0,-1,single.durationUs);
            v.video=base;v.loaded=single;offer(v);return;
        }
        parent=(HlsMultivariantPlaylist)play;
        if(!parent.sessionKeyDrmInitData.isEmpty())throw new IOException(StreamRules.PROTECTED);
        for(HlsMultivariantPlaylist.Variant item:parent.variants){
            Format f=item.format;
            if(!videoSupported(f)||(f.roleFlags&C.ROLE_FLAG_TRICK_PLAY)!=0)continue;
            String c=Objects.toString(f.codecs,"");
            if(c.contains("ac-3")||c.contains("ec-3")||c.contains("opus"))continue;
            long rate=f.averageBitrate>0?f.averageBitrate:f.bitrate;
            Variant v=new Variant("HLS",f.height,rate,0);
            v.video=item.url.toString();
            if(item.audioGroupId!=null){
                for(HlsMultivariantPlaylist.Rendition sound:parent.audios){
                    if(sound.url==null||!item.audioGroupId.equals(sound.groupId)||!audioSupported(sound.format))continue;
                    if(v.audio==null||(sound.format.selectionFlags&C.SELECTION_FLAG_DEFAULT)!=0)v.audio=sound.url.toString();
                }
            }
            offer(v);
        }
    }
    private HlsMediaPlaylist child(String url)throws IOException{
        byte[] bytes=load(url);
        if(!"HLS".equals(kind))throw new IOException("Inconsistent playlist format.");
        HlsPlaylist h=new HlsPlaylistParser(parent,null).parse(Uri.parse(base),new ByteArrayInputStream(bytes));
        if(!(h instanceof HlsMediaPlaylist p)||!p.hasEndTag)throw new IOException(StreamRules.LIVE);
        return p;
    }
    static StreamCatalog read(Downloader net,String url)throws IOException{
        StreamCatalog cat=new StreamCatalog(net,url);
        byte[] raw=cat.load(url);
        ByteArrayInputStream input=new ByteArrayInputStream(raw);
        Uri source=Uri.parse(cat.base);
        try{
            if(cat.kind.equals("HLS"))cat.readHls(new HlsPlaylistParser().parse(source,input));
            else cat.readDash(new DashManifestParser().parse(source,input));
        }catch(RuntimeException error){throw new IOException("Malformed media playlist.",error);}
        if(cat.variants.isEmpty())throw new IOException("No compatible H.264 or HEVC video was found.");
        return cat;
    }
    List<Media.Choice> choices()throws IOException{
        List<Media.Choice> choices=new ArrayList<>();
        Variant first=variants.firstEntry().getValue();
        if(first.video!=null&&first.loaded==null)first.duration=child(first.video).durationUs;
        for(Variant v:variants.values()){
            Media.Choice ch=new Media.Choice(original);
            ch.quality=v.quality;
            ch.name=Rules.safe(v.quality+" - "+StreamRules.title(original)+".mp4");
            ch.size=StreamRules.estimate(v.duration>0?v.duration:first.duration,v.rate);
            choices.add(ch);
        }
        return choices;
    }
    private void appendDash(Representation r,long duration,List<Piece> out)throws IOException{
        String root=r.baseUrls.get(0).url;
        DashSegmentIndex index=r.getIndex();
        if(index==null){
            // A SegmentBase file stores the whole track in one resource.
            if(r.getIndexUri()==null)throw new IOException("No segment index in DASH representation.");
            out.add(new Piece(root,0,-1));return;
        }
        long count=index.getSegmentCount(duration);
        if(count<=0||count>StreamRules.MAX_PIECES)throw new IOException("Unsupported DASH segment count.");
        RangedUri init=r.getInitializationUri();
        if(init!=null)out.add(new Piece(init.resolveUriString(root),init.start,init.length));
        long first=index.getFirstSegmentNum();
        for(long k=0;k<count;k++){
            RangedUri u=index.getSegmentUrl(first+k);
            out.add(new Piece(u.resolveUriString(root),u.start,u.length));
        }
    }
    private static Piece piece(HlsMediaPlaylist p,HlsMediaPlaylist.Segment s)throws IOException{
        if(s.drmInitData!=null||s.fullSegmentEncryptionKeyUri!=null)throw new IOException(StreamRules.PROTECTED);
        String link=new URL(new URL(p.baseUri),s.url).toString();
        return new Piece(link,s.byteRangeOffset,s.byteRangeLength);
    }
    private void appendHls(HlsMediaPlaylist p,List<Piece> out)throws IOException{
        if(!p.hasEndTag)throw new IOException(StreamRules.LIVE);
        if(p.protectionSchemes!=null)throw new IOException(StreamRules.PROTECTED);
        if(p.segments.isEmpty()||p.segments.size()>StreamRules.MAX_PIECES)throw new IOException("Invalid HLS segment count.");
        HlsMediaPlaylist.Segment first=p.segments.get(0);
        if(first.initializationSegment!=null)out.add(piece(p,first.initializationSegment));
        for(HlsMediaPlaylist.Segment s:p.segments){
            if(s.hasGapTag||s.relativeDiscontinuitySequence!=first.relativeDiscontinuitySequence||
                    s.initializationSegment!=first.initializationSegment)
                throw new IOException("The playlist contains gaps or changes format midway.");
            out.add(piece(p,s));
        }
    }
    Variant plan(String quality)throws IOException{
        for(Variant v:variants.values())if(v.quality.equals(quality)){
            if(v.dashVideo!=null){
                appendDash(v.dashVideo,v.duration,v.picture);
                if(v.dashAudio!=null)appendDash(v.dashAudio,v.duration,v.sound);
            }else{
                HlsMediaPlaylist video=v.loaded!=null?v.loaded:child(v.video);
                v.duration=video.durationUs;appendHls(video,v.picture);
                if(v.audio!=null)appendHls(child(v.audio),v.sound);
            }
            return v;
        }
        throw new IOException("This quality is no longer available. Check the playlist again.");
    }
}
