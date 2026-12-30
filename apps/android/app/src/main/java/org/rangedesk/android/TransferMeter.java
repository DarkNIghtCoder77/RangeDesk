package org.rangedesk.android;


import java.util.Locale;
import java.util.concurrent.atomic.AtomicLong;

/** Network payload only. Excludes resumed bytes, metadata, muxing and gallery export. */
final class TransferMeter {
    final AtomicLong received=new AtomicLong();
    private volatile long started=-1,finished=-1;
    private long lastTime=-1,lastBytes;
    private volatile long recent;
    void begin(long now){started=now;}
    void end(long now){finished=now;}
    static long rate(long bytes,long millis){
        return bytes<=0||millis<=0?0:Math.round(bytes*1000.0/millis);
    }
    synchronized long sample(long now){
        if(started<0)return 0;
        if(finished>=0)return average();
        long elapsed=now-(lastTime<0?started:lastTime);
        if(elapsed>=400){
            long bytes=received.get();
            recent=rate(bytes-lastBytes,elapsed);
            lastBytes=bytes;lastTime=now;
        }
        return recent;
    }
    synchronized long displayRate(long now){
        if(finished>=0)return average();
        if(recent>0)return recent;
        // A small file can finish between the first two service samples.
        if(started>=0&&now-started>=100)return rate(received.get(),now-started);
        return 0;
    }
    long average(){
        long end=finished;
        return started<0||end<0?0:rate(received.get(),end-started);
    }
    static String format(long perSecond){
        if(perSecond<1024)return perSecond+" B/s";
        if(perSecond<1048576)return String.format(Locale.US,"%.1f KiB/s",perSecond/1024.0);
        return String.format(Locale.US,"%.2f MiB/s",perSecond/1048576.0);
    }
    String report(){
        long average=average();
        if(average<=0)return "";
        return "Avg "+format(average)+"   ·   "+String.format(Locale.US,"%.2f s",(finished-started)/1000.0);
    }
}
