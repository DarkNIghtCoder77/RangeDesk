package org.rangedesk.android;


import android.os.SystemClock;
import java.io.*;
import java.net.HttpURLConnection;
import java.nio.file.Files;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicInteger;

@androidx.annotation.OptIn(markerClass=androidx.media3.common.util.UnstableApi.class)
final class StreamTransfer {
    private final Downloader net;
    private final File dir;
    StreamTransfer(Downloader net,File dir){this.net=net;this.dir=dir;}

    File save(Media.Choice choice)throws Exception{
        net.check();
        StreamCatalog.Variant v=StreamCatalog.read(net,choice.url).plan(choice.quality);
        List<StreamCatalog.Piece> pieces=new ArrayList<>(v.picture);
        pieces.addAll(v.sound);
        StringBuilder identity=new StringBuilder(choice.quality).append('\n').append(v.picture.size());
        for(StreamCatalog.Piece piece:pieces)identity.append('\n').append(Vault.digest(piece.stamp()));
        String digest=Vault.digest(identity.toString());
        File fingerprint=new File(dir,"playlist.version");
        if(!fingerprint.isFile()||!new String(Files.readAllBytes(fingerprint.toPath())).equals(digest)){
            File[] stale=dir.listFiles();
            if(stale!=null)for(File f:stale)Files.deleteIfExists(f.toPath());
            Files.write(fingerprint.toPath(),digest.getBytes());
        }
        net.total=StreamRules.estimate(v.duration,v.rate);
        net.segmentTotal=pieces.size();
        List<File> local=new ArrayList<>();
        List<Integer> todo=new ArrayList<>();
        for(int i=0;i<pieces.size();i++){
            File f=new File(dir,"segment-"+i);
            local.add(f);
            if(f.isFile()&&f.length()>0&&(pieces.get(i).length<0||f.length()==pieces.get(i).length)){
                net.done.addAndGet(f.length());net.segmentDone.incrementAndGet();
            }else todo.add(i);
        }
        if(net.total>0&&dir.getUsableSpace()<3*net.total-net.done.get()+32L*1024*1024)
            throw new IOException("Free more space for the segments and final MP4.");
        net.meter.begin(SystemClock.elapsedRealtime());
        if(!todo.isEmpty()){
            int concurrency=Math.min(8,todo.size());net.parts=concurrency;
            ExecutorService pool=Executors.newFixedThreadPool(concurrency);
            CompletionService<Void> result=new ExecutorCompletionService<>(pool);
            AtomicInteger next=new AtomicInteger();
            try{
                for(int n=0;n<concurrency;n++)result.submit(()->{
                    try{
                        for(int j=next.getAndIncrement();j<todo.size();j=next.getAndIncrement()){
                            net.check();int i=todo.get(j);
                            fetch(pieces.get(i),local.get(i));
                            net.segmentDone.incrementAndGet();
                        }
                    }finally{synchronized(net){net.parts--;}}
                    return null;
                });
                for(int n=0;n<concurrency;n++)result.take().get();
            }catch(ExecutionException ex){
                if(ex.getCause() instanceof IOException error)throw error;
                throw new IOException("A segment could not be downloaded.",ex);
            }finally{
                pool.shutdownNow();
                while(!pool.awaitTermination(1,TimeUnit.SECONDS)){/* Workers check cancellation on every read. */}
            }
        }
        net.meter.end(SystemClock.elapsedRealtime());net.total=net.done.get();net.parts=0;
        net.check();
        File dest=new File(dir,"export.mp4");
        net.type="video/mp4";
        StreamMux.join(local.subList(0,v.picture.size()),local.subList(v.picture.size(),local.size()),dest,net,v.duration);
        verify(dest);
        return dest;
    }

    // Check the saved container before publishing a finished download in MediaStore.
    private void verify(File file)throws IOException{
        android.media.MediaMetadataRetriever media=new android.media.MediaMetadataRetriever();
        try{
            media.setDataSource(file.getAbsolutePath());
            if(!"yes".equals(media.extractMetadata(android.media.MediaMetadataRetriever.METADATA_KEY_HAS_AUDIO)))
                throw new IOException("The saved stream has no audio track.");
            android.graphics.Bitmap frame=media.getScaledFrameAtTime(0,
                    android.media.MediaMetadataRetriever.OPTION_CLOSEST_SYNC,320,180);
            if(frame==null)throw new IOException("The saved stream has no playable video frame.");
            frame.recycle();
        }catch(RuntimeException error){
            throw new IOException("Android could not read this video format.",error);
        }finally{media.release();}
    }

    private void fetch(StreamCatalog.Piece piece,File dest)throws Exception{
        File tmp=new File(dir,dest.getName()+".part");
        for(int attempt=0;attempt<3;attempt++){
            net.check();
            long count=0;
            boolean ranged=piece.length>0;
            long start=ranged?piece.offset:-1,end=ranged?start+piece.length-1:0;
            HttpURLConnection h=null;
            try{
                h=net.request(piece.url,start,end,null,true);
                String type=Objects.toString(h.getContentType(),"").toLowerCase(Locale.ROOT);
                if(type.contains("html")||type.contains("json")||type.contains("xml")||type.contains("mpegurl"))
                    throw new IOException("A segment returned a page instead of video.");
                if(ranged){
                    String range=Objects.toString(h.getHeaderField("Content-Range"),"");
                    if(h.getResponseCode()!=206||!range.startsWith("bytes "+start+"-"+end+"/"))
                        throw new IOException("Server did not return the requested segment range.");
                }else if(h.getResponseCode()!=200)throw new IOException("Incomplete segment response.");
                long expected=ranged?piece.length:h.getContentLengthLong();
                try(InputStream input=h.getInputStream();FileOutputStream output=new FileOutputStream(tmp)){
                    byte[] b=new byte[65536];int n;
                    while((n=input.read(b))!=-1){
                        net.check();output.write(b,0,n);count+=n;
                        net.done.addAndGet(n);net.meter.received.addAndGet(n);
                    }
                }
                if(count==0||expected>=0&&count!=expected)throw new EOFException("Truncated stream segment.");
                Files.move(tmp.toPath(),dest.toPath(),java.nio.file.StandardCopyOption.REPLACE_EXISTING);
                return;
            }catch(IOException error){
                net.done.addAndGet(-count);
                if(error instanceof Downloader.Expired||attempt==2||net.stopped||Thread.currentThread().isInterrupted())throw error;
                Thread.sleep(350L*(attempt+1));
            }finally{
                if(h!=null)net.close(h);
                tmp.delete();
            }
        }
    }
}
