package org.rangedesk.android;


import android.net.Uri;
import java.io.*;
import java.net.*;
import java.nio.file.*;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicLong;
import java.util.regex.*;

final class Downloader {
    static class Expired extends IOException {
        Expired(int code){super("HTTP "+code+". The link may have expired.");}
    }
    private final Set<HttpURLConnection> open=ConcurrentHashMap.newKeySet();
    volatile boolean stopped;
    final AtomicLong done=new AtomicLong();
    volatile long total=-1;
    volatile int parts;
    volatile int segmentTotal;
    final java.util.concurrent.atomic.AtomicInteger segmentDone=new java.util.concurrent.atomic.AtomicInteger();
    final Set<String> streamHosts=ConcurrentHashMap.newKeySet();
    volatile boolean freshOnly;
    final TransferMeter meter=new TransferMeter();
    String type;
    String filename;
    void cancel(){
        stopped=true;
        for(HttpURLConnection h:open)h.disconnect();
    }
    void check()throws InterruptedIOException {
        if(stopped||Thread.currentThread().isInterrupted())throw new InterruptedIOException();
    }
    void close(HttpURLConnection h){
        open.remove(h);h.disconnect();
    }
    HttpURLConnection request(String url,long start,long end,String tag)throws IOException{
        return request(url,start,end,tag,false);
    }
    HttpURLConnection request(String url,long start,long end,String tag,boolean stream)throws IOException{
        for(int i=0;i<8;i++){
            check();
            if(!Rules.web(url))throw new IOException("Invalid download link");
            if(stream)StreamRules.validate(url,streamHosts);
            HttpURLConnection h=(HttpURLConnection)new URL(url).openConnection();
            open.add(h);
            try{
                h.setInstanceFollowRedirects(false);h.setConnectTimeout(12000);h.setReadTimeout(18000);
                h.setRequestProperty("Accept-Encoding","identity");
                if(start>=0)h.setRequestProperty("Range","bytes="+start+"-"+end);
                if(tag!=null)h.setRequestProperty("If-Range",tag);
                int code=h.getResponseCode();
                if(code==200||code==206)return h;
                if(code==403||code==410||code==401)throw new Expired(code);
                if(code<300||code>=400||h.getHeaderField("Location")==null)throw new IOException("HTTP "+code);
                String next=new URL(h.getURL(),h.getHeaderField("Location")).toString();
                if(url.startsWith("https://")&&!next.startsWith("https://"))throw new IOException("Insecure redirect");
                url=next;
            }catch(IOException|RuntimeException e){close(h);throw e;}
            close(h);
        }
        throw new IOException("Too many redirects");
    }
    final class Track {
        final String url;
        String etag,version,mime,proposed;
        long size;
        int count;
        Track(String link)throws Exception{
            url=link;
            HttpURLConnection h=request(url,0,0,null);
            try{
                mime=Objects.toString(h.getContentType(),"application/octet-stream").split(";")[0].trim().toLowerCase(Locale.ROOT);
                if(mime.equals("text/html")||mime.contains("xhtml")||mime.contains("mpegurl")||mime.contains("dash+xml"))
                    throw new IOException("Page or playlist link. Choose a direct file in Browser.");
                String cd=Objects.toString(h.getHeaderField("Content-Disposition"),"");
                Matcher name=Pattern.compile("(?i)filename\\*?=(?:UTF-8''|\")?([^\";]+)").matcher(cd);
                if(name.find())proposed=Rules.safe(Uri.decode(name.group(1)));
                boolean ranged=h.getResponseCode()==206;
                if(ranged){
                    Matcher r=Pattern.compile("bytes 0-0/([0-9]+)").matcher(Objects.toString(h.getHeaderField("Content-Range"),""));
                    if(!r.matches())throw new IOException("Invalid server range response");
                    size=Long.parseLong(r.group(1));
                    etag=h.getHeaderField("ETag");
                    if(etag!=null&&etag.startsWith("\""))version=Vault.digest(url+"\n"+etag+"\n"+size);
                    else etag=null;
                    Uri u=Uri.parse(url);
                    if(u.getHost().endsWith(".googlevideo.com")&&u.getQueryParameter("lmt")!=null&&
                            u.getQueryParameter("itag")!=null&&u.getQueryParameter("id")!=null&&
                            String.valueOf(size).equals(u.getQueryParameter("clen"))){
                        version=Vault.digest(u.getQueryParameter("id")+":"+u.getQueryParameter("itag")+":"+size+":"+u.getQueryParameter("lmt"));
                    }
                }else size=h.getContentLengthLong();
                count=Rules.splits(size,version!=null);
            }finally{close(h);}
        }
        File fetch(File dir,String prefix)throws Exception{
            check();
            parts=count;
            freshOnly=version==null;
            File dest=new File(dir,prefix);
            File mark=new File(dir,prefix+".version");
            if(version==null){
                Files.deleteIfExists(mark.toPath());
                HttpURLConnection h=request(url,-1,0,null);
                try{
                    if(h.getResponseCode()!=200 || (h.getContentType()!=null && h.getContentType().startsWith("text/html")))
                        throw new IOException("File changed or requires sign-in");
                    try(InputStream in=h.getInputStream();FileOutputStream out=new FileOutputStream(dest)){
                        byte[] b=new byte[65536];int n;
                        while((n=in.read(b))!=-1){check();out.write(b,0,n);done.addAndGet(n);meter.received.addAndGet(n);}
                    }
                    if(dest.length()==0||(size>=0&&size!=dest.length()))throw new IOException("Incomplete transfer");
                    return dest;
                }finally{close(h);}
            }
            String stamp=version+":"+count;
            boolean reusable=dest.isFile()&&dest.length()==size&&mark.exists()&&stamp.equals(new String(Files.readAllBytes(mark.toPath())));
            if(!reusable){
                Files.deleteIfExists(mark.toPath());
                for(int i=0;i<16;i++)Files.deleteIfExists(new File(dir,prefix+i+".pos").toPath());
                try(RandomAccessFile f=new RandomAccessFile(dest,"rw")){f.setLength(0);f.setLength(size);}
                Files.write(mark.toPath(),stamp.getBytes());
            }
            ExecutorService pool=Executors.newFixedThreadPool(count);
            List<Future<Void>> results=new ArrayList<>();
            try{
                for(int i=0;i<count;i++){
                    final int index=i;
                    results.add(pool.submit(()->{range(dest,new File(dir,prefix+index+".pos"),index);return null;}));
                }
                for(Future<Void> result:results)result.get();
            }catch(ExecutionException e){
                if(e.getCause() instanceof Exception)throw (Exception)e.getCause();
                throw new IOException("Download worker stopped");
            }finally{
                pool.shutdownNow();
                while(!pool.awaitTermination(1,TimeUnit.SECONDS)){
                    for(HttpURLConnection h:open)h.disconnect();
                }
            }
            return dest;
        }
        void range(File file, File pos,int index)throws Exception{
            long begin=Rules.boundary(size,index,count), end=Rules.boundary(size,index+1,count),at=begin;
            if(pos.exists()){
                try(DataInputStream in=new DataInputStream(new FileInputStream(pos))){
                    long saved=in.readLong();
                    if(saved>=begin&&saved<=end)at=saved;
                }catch(EOFException ignored){}
            }
            done.addAndGet(at-begin);
            if(at==end)return;
            HttpURLConnection h=request(url,at,end-1,etag);
            try{
                String expected="bytes "+at+"-"+(end-1)+"/"+size;
                if(h.getResponseCode()!=206||!expected.equals(h.getHeaderField("Content-Range"))
                        ||(etag!=null&&!etag.equals(h.getHeaderField("ETag"))))
                    throw new IOException("Server changed the requested file or range");
                try(InputStream in=h.getInputStream(); RandomAccessFile f=new RandomAccessFile(file,"rw")){
                    f.seek(at);
                    byte[] b=new byte[65536];
                    long last=at;
                    try{
                        while(at<end){
                            check();int n=in.read(b,0,(int)Math.min(end-at,b.length));
                            if(n<0)throw new EOFException("Connection closed. Tap resume.");
                            f.write(b,0,n);at+=n;done.addAndGet(n);meter.received.addAndGet(n);
                            if(at-last>=4*1024*1024){save(f,pos,at);last=at;}
                        }
                    }finally{save(f,pos,at);}
                }
            }finally{close(h);}
        }
        void save(RandomAccessFile f,File pos,long at)throws IOException{
            f.getFD().sync();
            try(DataOutputStream out=new DataOutputStream(new FileOutputStream(pos))){out.writeLong(at);}
        }
    }
    File fetch(File dir,Media.Choice ch)throws Exception{
        if(StreamRules.adaptive(ch.quality))return new StreamTransfer(this,dir).save(ch);
        Track main=new Track(ch.url),sound=ch.audio.isEmpty()?null:new Track(ch.audio);
        total=sound==null?main.size:main.size+sound.size;
        if(total>0 && total>dir.getUsableSpace()-16L*1024*1024)
            throw new IOException("Free more storage to download and export this file.");
        type=main.mime;filename=main.proposed;
        meter.begin(android.os.SystemClock.elapsedRealtime());
        File primary=main.fetch(dir,"main");
        File alt=sound==null?primary:sound.fetch(dir,"audio");
        meter.end(android.os.SystemClock.elapsedRealtime());
        parts=0;
        if(sound==null&&!ch.quality.equals("Audio only"))return primary;
        File mixed=new File(dir,"mixed.mp4");
        type=sound==null?"audio/mp4":"video/mp4";
        Media.mux(sound==null?null:primary,alt,mixed,()->stopped);
        return mixed;
    }
}
