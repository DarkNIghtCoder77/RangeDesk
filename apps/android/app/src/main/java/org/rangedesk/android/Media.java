package org.rangedesk.android;


import android.content.Context;
import android.media.*;
import android.net.Uri;
import com.chaquo.python.Python;
import com.chaquo.python.android.AndroidPlatform;
import org.json.*;
import java.io.*;
import java.nio.ByteBuffer;
import java.util.*;
import java.util.concurrent.*;
import java.util.function.BooleanSupplier;

final class Media {
    static final ExecutorService lookup=Executors.newSingleThreadExecutor();
    static class Choice {
        String url,audio="",page="",name,quality="";
        long size=-1;
        Choice(String link){
            url=link;
            String end=Uri.parse(url).getLastPathSegment();
            name=Rules.safe(end==null?"Download":end);
        }
        String label(){return quality+"    ·    "+Rules.size(size);}
    }
    static String page(String link)throws IOException{
        String canonical=Rules.canonical(link);
        if(!canonical.isEmpty()||Rules.site(link).isEmpty())return canonical;
        // Some Facebook share links redirect to a numeric post.
        if(Rules.site(link).equals("fb.watch") || (Rules.site(link).equals("facebook.com")&&Uri.parse(link).getPath().startsWith("/share/"))){
            for(int i=0;i<5;i++){
                java.net.HttpURLConnection h=(java.net.HttpURLConnection)new java.net.URL(link).openConnection();
                try{
                    h.setInstanceFollowRedirects(false); h.setConnectTimeout(8000);h.setReadTimeout(8000);
                    if(h.getResponseCode()/100!=3)break;
                    link=new java.net.URL(h.getURL(),h.getHeaderField("Location")).toString();
                    if(!link.startsWith("https://")||!Rules.site(link).equals("facebook.com"))break;
                    canonical=Rules.canonical(link);
                    if(!canonical.isEmpty())return canonical;
                }finally{h.disconnect();}
            }
        }
        throw new IOException("Open the public video or reel and share its individual link.");
    }
    static final class LookupFailure extends IOException {
        final String reason;
        LookupFailure(String reason){
            super(switch(reason){
                case "verification" -> "YouTube asked for a human check. This public lookup is unavailable right now. You can open the video or try again later.";
                case "restricted" -> "This video has an account, age or audience restriction. Only public files are supported.";
                case "signin" -> "The site requires sign-in for this request. RangeDesk only downloads files available without an account.";
                case "busy" -> "The site is limiting requests. Wait before trying again.";
                case "timeout","connection" -> "The site did not respond. Check your connection and try again.";
                default -> "No accessible public MP4 with sound ("+reason+"). Try another public video.";
            });
            this.reason=reason;
        }
    }
    static List<Choice> resolve(Context c,String page,boolean fresh,BooleanSupplier cancelled,Runnable retrying)throws Exception{
        for(int attempt=0;;attempt++){
            if(cancelled.getAsBoolean())throw new InterruptedIOException();
            try{return lookupOnce(c,page,fresh||attempt>0);}
            catch(LookupFailure failure){
                if(!Rules.retryLookup(failure.reason,attempt))throw failure;
                retrying.run();
                for(int n=0;n<10;n++){
                    if(cancelled.getAsBoolean())throw new InterruptedIOException();
                    Thread.sleep(200);
                }
            }
        }
    }
    private static synchronized List<Choice> lookupOnce(Context c,String page,boolean fresh)throws Exception{
        if(!Python.isStarted())Python.start(new AndroidPlatform(c.getApplicationContext()));
        String json=Python.getInstance().getModule("video").callAttr("resolve",page,fresh).toString();
        JSONObject data=new JSONObject(json);
        JSONArray arr=data.optJSONArray("files");
        List<Choice> out=new ArrayList<>();
        Choice audio=null;
        if(arr!=null) for(int i=0;i<arr.length();i++){
            JSONObject f=arr.getJSONObject(i);
            if(!"mp4".equals(f.optString("ext","mp4")))continue;
            Choice ch=new Choice(f.getString("url"));
            ch.page=page; ch.audio=f.optString("audioUrl","");
            ch.name=Rules.safe(f.getString("name"));
            ch.size=f.getLong("bytes");
            ch.quality=Math.min(f.getInt("width"),f.getInt("height"))+"p";
            out.add(ch);
            if(audio==null){
                audio=new Choice(ch.audio.isEmpty()?ch.url:ch.audio);
                audio.page=page;
                audio.name=ch.name.replaceFirst(" - [0-9]+p\\.mp4$","")+".m4a";
                audio.quality="Audio only";
            }
        }
        if(out.isEmpty()){
            String why=data.optString("reason","unsupported");
            android.util.Log.i("RangeDesk","Lookup "+why+" "+data.optString("kind"));
            throw new LookupFailure(why);
        }
        out.add(audio);
        return out;
    }
    private static int select(MediaExtractor e,String type)throws IOException{
        for(int i=0;i<e.getTrackCount();i++){
            String mime=e.getTrackFormat(i).getString(MediaFormat.KEY_MIME);
            if(mime!=null&&mime.startsWith(type+"/")){e.selectTrack(i);return i;}
        }
        throw new IOException("Missing "+type+" track");
    }
    static void mux(File video,File audio,File dest,BooleanSupplier stop)throws IOException{
        MediaExtractor[] tracks=video==null?new MediaExtractor[]{new MediaExtractor()}:
            new MediaExtractor[]{new MediaExtractor(),new MediaExtractor()};
        MediaMuxer m=new MediaMuxer(dest.getPath(),MediaMuxer.OutputFormat.MUXER_OUTPUT_MPEG_4);
        try{
            int[] ids=new int[tracks.length];
            int[] samples=new int[tracks.length];
            for(int i=0;i<tracks.length;i++){
                boolean film=tracks.length==2&&i==0;
                tracks[i].setDataSource((film?video:audio).getPath());
                MediaFormat fmt=tracks[i].getTrackFormat(select(tracks[i],film?"video":"audio"));
                ids[i]=m.addTrack(fmt);
            }
            m.start();
            ByteBuffer data=ByteBuffer.allocateDirect(1024*1024);
            MediaCodec.BufferInfo info=new MediaCodec.BufferInfo();
            while(true){
                if(stop.getAsBoolean())throw new InterruptedIOException();
                int t=-1;
                for(int j=0;j<tracks.length;j++)if(tracks[j].getSampleTime()>=0&&
                        (t<0||tracks[j].getSampleTime()<tracks[t].getSampleTime()))t=j;
                if(t<0)break;
                MediaExtractor e=tracks[t];
                long size=e.getSampleSize();
                if(size<0||size>32*1024*1024)throw new IOException("Unsupported media sample");
                if(size>data.capacity())data=ByteBuffer.allocateDirect((int)size);
                data.clear();
                int read=e.readSampleData(data,0);
                if(read<0)throw new IOException("Truncated track");
                info.set(0,read,e.getSampleTime(),(e.getSampleFlags()&MediaExtractor.SAMPLE_FLAG_SYNC)!=0?MediaCodec.BUFFER_FLAG_KEY_FRAME:0);
                m.writeSampleData(ids[t],data,info);samples[t]++;
                e.advance();
            }
            for(int count:samples)if(count==0)throw new IOException("Empty track");
            m.stop();
        }finally{
            for(MediaExtractor e:tracks)e.release();
            m.release();
        }
    }
}
