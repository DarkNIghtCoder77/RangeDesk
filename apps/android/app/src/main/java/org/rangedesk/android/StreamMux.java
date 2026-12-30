package org.rangedesk.android;


import androidx.media3.common.*;
import androidx.media3.common.util.*;
import androidx.media3.extractor.*;
import androidx.media3.extractor.mp4.FragmentedMp4Extractor;
import androidx.media3.extractor.ts.*;
import androidx.media3.muxer.BufferInfo;
import androidx.media3.muxer.Mp4Muxer;
import java.io.*;
import java.nio.ByteBuffer;
import java.util.*;

/** Feed ordered transport streams, ADTS or fragmented MP4 into a single MP4. */
@UnstableApi
final class StreamMux {
    private static final class Packet {
        final byte[] data;
        final long time;
        final int flags;
        Packet(byte[] data,long time,int flags){this.data=data;this.time=time;this.flags=flags;}
    }
    private static final class Track implements TrackOutput {
        Format fmt;
        byte[] buf=new byte[32768];
        int fill,index;
        long base=C.TIME_UNSET,latest;
        final ArrayDeque<Packet> pending=new ArrayDeque<>();
        @Override public void format(Format f){
            if(f.drmInitData!=null)throw new IllegalArgumentException(StreamRules.PROTECTED);
            if(fmt==null)fmt=f;
        }
        void reserve(int n){
            if(n<0||n>32*1024*1024-fill)throw new IllegalArgumentException("Invalid stream sample.");
            if(fill+n>buf.length)buf=Arrays.copyOf(buf,Math.max(fill+n,buf.length*2));
        }
        @Override public void sampleData(ParsableByteArray data,int count,int part){
            if(part!=SAMPLE_DATA_PART_MAIN)throw new IllegalArgumentException(StreamRules.PROTECTED);
            reserve(count);data.readBytes(buf,fill,count);fill+=count;
        }
        @Override public int sampleData(DataReader in,int count,boolean allowEnd,int part)throws IOException{
            if(part!=SAMPLE_DATA_PART_MAIN)throw new IOException(StreamRules.PROTECTED);
            reserve(count);int n=in.read(buf,fill,count);
            if(n<0&&!allowEnd)throw new EOFException("Truncated sample.");
            if(n>0)fill+=n;
            return n;
        }
        @Override public void sampleMetadata(long time,int flags,int size,int offset,CryptoData crypto){
            if(crypto!=null||(flags&C.BUFFER_FLAG_ENCRYPTED)!=0)throw new IllegalArgumentException(StreamRules.PROTECTED);
            if(offset<0||size<0||size>fill-offset||pending.size()>1024)throw new IllegalArgumentException("Invalid media timeline.");
            int start=fill-offset-size;
            if(size>0&&time!=C.TIME_UNSET){
                if(base==C.TIME_UNSET)base=time;
                long relative=Math.max(0,time-base);
                pending.add(new Packet(Arrays.copyOfRange(buf,start,start+size),relative,flags&C.BUFFER_FLAG_KEY_FRAME));
                latest=Math.max(latest,relative);
            }
            if(offset>0)System.arraycopy(buf,fill-offset,buf,0,offset);
            fill=offset;
        }
    }
    private static final class Reader implements ExtractorOutput,Closeable {
        final List<File> files;
        final Downloader net;
        final boolean wantVideo,wantAudio;
        final Map<Integer,TrackOutput> tracks=new HashMap<>();
        final PositionHolder seek=new PositionHolder();
        final DefaultExtractorInput input;
        final Extractor extractor;
        Track video,audio;
        int next;
        InputStream stream;
        boolean ended;
        Reader(List<File> list,Downloader d,boolean v,boolean a)throws IOException{
            files=list;net=d;wantVideo=v;wantAudio=a;
            byte[] header=new byte[600];int read;
            try(InputStream in=new FileInputStream(files.get(0))){read=in.read(header);}
            String mark=read>=8?new String(header,4,4,java.nio.charset.StandardCharsets.US_ASCII):"";
            if(mark.equals("ftyp")||mark.equals("moov")||mark.equals("styp")||mark.equals("sidx")){
                extractor=new FragmentedMp4Extractor();
            }else if((header[0]&255)==0xff||header[0]=='I'&&header[1]=='D'&&header[2]=='3'){
                extractor=new AdtsExtractor();
            }else{
                // HLS transport streams already mark access units. Detecting slice boundaries
                // as well can split delimiter, SEI and picture NALs into separate MP4 samples.
                extractor=new TsExtractor(TsExtractor.MODE_HLS,new TimestampAdjuster(0),
                    new DefaultTsPayloadReaderFactory(0));
            }
            input=new DefaultExtractorInput(this::read,0,C.LENGTH_UNSET);
            extractor.init(this);
        }
        int read(byte[] b,int off,int len)throws IOException{
            net.check();
            while(true){
                if(stream==null){
                    if(next>=files.size())return C.RESULT_END_OF_INPUT;
                    stream=new BufferedInputStream(new FileInputStream(files.get(next++)),65536);
                }
                int n=stream.read(b,off,len);if(n!=-1)return n;
                stream.close();stream=null;
            }
        }
        @Override public TrackOutput track(int id,int type){
            TrackOutput t=tracks.get(id);
            if(t==null){
                if(type==C.TRACK_TYPE_VIDEO&&wantVideo&&video==null)t=video=new Track();
                else if(type==C.TRACK_TYPE_AUDIO&&wantAudio&&audio==null)t=audio=new Track();
                else t=new DiscardingTrackOutput();
                tracks.put(id,t);
            }
            return t;
        }
        @Override public void endTracks(){}
        @Override public void seekMap(SeekMap map){}
        void step()throws IOException{
            net.check();
            int state=extractor.read(input,seek);
            if(state==Extractor.RESULT_END_OF_INPUT)ended=true;
            if(state==Extractor.RESULT_SEEK)throw new IOException("This stream requires a seekable source.");
        }
        void prepare()throws IOException{
            while(!ended&&((wantVideo&&(video==null||video.fmt==null))||(wantAudio&&(audio==null||audio.fmt==null)))){
                step();
                if(input.getPosition()>12*1024*1024)break;
            }
            if(wantVideo&&(video==null||video.fmt==null))throw new IOException("The chosen stream has no readable video track.");
            if(wantAudio&&(audio==null||audio.fmt==null))throw new IOException("The chosen stream has no readable audio track.");
        }
        void pump()throws IOException{
            while(!ended&&(video==null||video.pending.isEmpty())&&(audio==null||audio.pending.isEmpty()))step();
        }
        @Override public void close()throws IOException{extractor.release();if(stream!=null)stream.close();}
    }
    static void join(List<File> picture,List<File> sound,File dest,Downloader d,long duration)throws Exception{
        try(Reader v=new Reader(picture,d,true,sound.isEmpty());
            Reader a=sound.isEmpty()?null:new Reader(sound,d,false,true)){
            v.prepare();if(a!=null)a.prepare();
            Track video=v.video,audio=a==null?v.audio:a.audio;
            try(FileOutputStream out=new FileOutputStream(dest);
                Mp4Muxer mux=new Mp4Muxer.Builder(out).build()){
                video.index=mux.addTrack(video.fmt);audio.index=mux.addTrack(audio.fmt);
                while(true){
                    d.check();v.pump();if(a!=null)a.pump();
                    Packet vp=video.pending.peek(),ap=audio.pending.peek();
                    if(vp==null&&ap==null)break;
                    Track track=ap==null||vp!=null&&vp.time<=ap.time?video:audio;
                    Packet p=track.pending.remove();
                    mux.writeSampleData(track.index,ByteBuffer.wrap(p.data),new BufferInfo(p.time,p.data.length,p.flags));
                }
                if(video.base==C.TIME_UNSET||audio.base==C.TIME_UNSET)throw new IOException("An audio or video track is empty.");
                if(duration>0&&Math.min(video.latest,audio.latest)<duration-Math.max(2_000_000,duration/100)){
                    throw new IOException("A stream ended early. Check the playlist and try again.");
                }
            }
        }
    }
}
