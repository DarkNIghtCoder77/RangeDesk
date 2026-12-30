package org.rangedesk.android;


import android.app.*;
import android.content.*;
import android.database.Cursor;
import android.net.Uri;
import android.os.*;
import java.io.*;
import java.util.*;
import java.util.concurrent.*;

public class TransferService extends Service {
    static final ExecutorService worker=Executors.newSingleThreadExecutor();
    static volatile String current="";
    static volatile Downloader running;
    static volatile long speed;
    private static final Object gate=new Object();
    private Vault vault;
    private boolean busy;
    private int latest;
    private volatile boolean quit;
    private PowerManager.WakeLock cpu;
    private long renewed;
    private synchronized void keepAwake(){
        if(quit)return;
        long t=SystemClock.elapsedRealtime();
        if(!cpu.isHeld()||t-renewed>240_000){
            cpu.acquire(300_000L);
            renewed=t;
        }
    }
    private synchronized void sleepAllowed(){
        if(cpu!=null&&cpu.isHeld())cpu.release();
    }
    private final Handler handler=new Handler(Looper.getMainLooper());
    private Notification note(String label,String detail){
        PendingIntent tap=PendingIntent.getActivity(this,0,new Intent(this,MainActivity.class)
                .addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP|Intent.FLAG_ACTIVITY_SINGLE_TOP),PendingIntent.FLAG_IMMUTABLE);
        Notification.Builder b=new Notification.Builder(this,"transfers").setSmallIcon(android.R.drawable.stat_sys_download)
                .setContentTitle(label).setContentText(detail).setContentIntent(tap).setOngoing(true).setOnlyAlertOnce(true)
                .setCategory(Notification.CATEGORY_PROGRESS).setShowWhen(false);
        if(Build.VERSION.SDK_INT>=31)b.setForegroundServiceBehavior(Notification.FOREGROUND_SERVICE_IMMEDIATE);
        String id=current;
        Downloader d=running;
        if(!id.isEmpty()&&d!=null){
            long total=d.segmentTotal>0?d.segmentTotal:d.total;
            long done=d.segmentTotal>0?d.segmentDone.get():d.done.get();
            b.setProgress(100,(int)Math.min(100,done*100.0/Math.max(1,total)),total<=0);
            Intent pause=new Intent(this,TransferService.class).setAction("pause."+id);
            b.addAction(new Notification.Action.Builder(null,"Pause",PendingIntent.getService(this,0,pause,PendingIntent.FLAG_IMMUTABLE)).build());
        }
        return b.build();
    }
    private static boolean initialized;
    static boolean init(Vault v){
        synchronized(gate){
            if(initialized)return false;
            initialized=true;
            if(running==null)v.getWritableDatabase().execSQL("UPDATE jobs SET state='queued' WHERE state='active'");
            try(Cursor c=v.getReadableDatabase().rawQuery("SELECT 1 FROM jobs WHERE state='queued' LIMIT 1",null)){
                return c.moveToFirst();
            }
        }
    }
    static void enqueue(Context c,Media.Choice m){
        Vault.get(c).getWritableDatabase().execSQL("INSERT INTO jobs(id,name,url,audio,page,quality,created,state) VALUES(?,?,?,?,?,?,?,'queued')",
            new Object[]{UUID.randomUUID().toString(),m.name,m.url,m.audio,m.page,m.quality,System.currentTimeMillis()});
        start(c);
    }
    static void start(Context c){
        try{c.startForegroundService(new Intent(c,TransferService.class));}
        catch(RuntimeException e){Vault.get(c).getWritableDatabase().execSQL("UPDATE jobs SET state='paused' WHERE state='queued'");}
    }
    static void toggle(Context c,String id,boolean resume){
        synchronized(gate){
            Vault.get(c).getWritableDatabase().execSQL("UPDATE jobs SET state=? WHERE id=? AND state!='completed'",
                    new Object[]{resume?"queued":"paused",id});
            if(!resume&&current.equals(id)&&running!=null)running.stopped=true;
        }
        if(resume)start(c);
    }
    static File folder(Context c,String id){
        return new File(c.getNoBackupFilesDir(),"partial/"+UUID.fromString(id));
    }
    static void cleanup(File dir){
        File[] files=dir.listFiles();
        if(files!=null)for(File f:files)f.delete();
        dir.delete();
    }
    static void remove(Context c,String id){
        synchronized(gate){
            if(current.equals(id)&&running!=null)running.stopped=true;
            Vault.get(c).getWritableDatabase().delete("jobs","id=?",new String[]{id});
        }
        File f=folder(c,id);
        Vault.io.execute(()->{if(!current.equals(id))cleanup(f);});
    }
    static boolean deleteSelected(Vault vault,String id,String expectedUri){
        synchronized(gate){
            try(Cursor c=vault.getReadableDatabase().rawQuery("SELECT state,uri FROM jobs WHERE id=?",new String[]{id})){
                if(!c.moveToFirst()||!Objects.equals(expectedUri,c.getString(1)))return false;
                if(!"completed".equals(c.getString(0))){
                    remove(vault.context,id);
                    return true;
                }
            }
        }
        // Completed rows never re-enter the queue. Keep them on a storage failure.
        if(!vault.deletePublished(expectedUri))return false;
        return vault.getWritableDatabase().delete("jobs","id=? AND state='completed' AND uri=?",new String[]{id,expectedUri})==1;
    }
    @Override public void onCreate(){
        super.onCreate();
        vault=Vault.get(this);
        cpu=getSystemService(PowerManager.class).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK,"RangeDesk:transfer");
        cpu.setReferenceCounted(false);
        getSystemService(NotificationManager.class).createNotificationChannel(new NotificationChannel("transfers","Downloads",NotificationManager.IMPORTANCE_LOW));
    }
    @Override public int onStartCommand(Intent i,int flags,int startId){
        latest=startId;
        if(!busy)startForeground(22,note("RangeDesk","Preparing downloads"));
        init(vault);
        if(i!=null&&i.getAction()!=null&&i.getAction().startsWith("pause."))
            toggle(this,i.getAction().substring(6),false);
        if(!busy){busy=true;next();}
        return START_STICKY;
    }
    void next(){
        if(quit)return;
        worker.execute(()->{
            if(quit)return;
            String id=null;Media.Choice m=null;
            synchronized(gate){
                try(Cursor c=vault.getReadableDatabase().rawQuery("SELECT id,name,url,audio,page,quality FROM jobs WHERE state='queued' ORDER BY created LIMIT 1",null)){
                    if(c.moveToFirst()){
                        id=c.getString(0);m=new Media.Choice(c.getString(2));m.name=c.getString(1);
                        m.audio=c.getString(3);m.page=c.getString(4);m.quality=c.getString(5);
                        current=id;running=new Downloader();speed=0;
                        vault.getWritableDatabase().execSQL("UPDATE jobs SET state='active',message='' WHERE id=?",new Object[]{id});
                    }
                }
            }
            if(id==null){
                handler.post(()->{
                    if(quit)return;
                    try(Cursor c=vault.getReadableDatabase().rawQuery("SELECT 1 FROM jobs WHERE state='queued' LIMIT 1",null)){
                        if(c.moveToFirst()){next();return;}
                    }
                    busy=false;sleepAllowed();stopForeground(STOP_FOREGROUND_REMOVE);stopSelfResult(latest);
                });
            }else{
                try{keepAwake();runJob(id,m);}finally{
                    sleepAllowed();
                    synchronized(gate){running=null;current="";speed=0;}
                    try(Cursor c=vault.getReadableDatabase().rawQuery("SELECT state FROM jobs WHERE id=?",new String[]{id})){
                        if(!c.moveToFirst()||c.getString(0).equals("completed"))cleanup(folder(this,id));
                    }
                    handler.post(this::next);
                }
            }
        });
    }
    void runJob(String id,Media.Choice m){
        File dir=folder(this,id);dir.mkdirs();
        ScheduledExecutorService ticker=Executors.newSingleThreadScheduledExecutor();
        ticker.scheduleWithFixedDelay(new Runnable(){
            int ticks;
            public void run(){
                Downloader d=running;
                if(quit||d==null||!current.equals(id))return;
                keepAwake();
                long bytes=d.done.get();
                speed=d.meter.sample(SystemClock.elapsedRealtime());
                if(ticks++%4!=0)return;
                vault.getWritableDatabase().execSQL("UPDATE jobs SET done=?,total=? WHERE id=? AND state='active'",new Object[]{bytes,d.total,id});
                if(ticks%8==1){
                    String amount=d.segmentTotal>0?d.segmentDone.get()+" / "+d.segmentTotal+" segments":Rules.size(bytes)+(d.total>0?" / "+Rules.size(d.total):"");
                    String rate=d.segmentTotal>0&&d.segmentDone.get()==d.segmentTotal?"Saving MP4":TransferMeter.format(speed);
                    getSystemService(NotificationManager.class).notify(22,note(m.name,amount+"   ·   "+rate));
                }
            }
        },250,250,TimeUnit.MILLISECONDS);
        try{
            for(int attempt=0; ;attempt++){
                Downloader d=running;d.check();
                try{
                    File result=d.fetch(dir,m);
                    d.check();
                    if(m.page.isEmpty()&&d.filename!=null)m.name=d.filename;
                    if(d.type.equals("application/octet-stream")){
                        String ext=m.name.substring(m.name.lastIndexOf('.')+1).toLowerCase(Locale.ROOT);
                        String mime=android.webkit.MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext);
                        if(mime!=null)d.type=mime;
                    }
                    Uri uri=vault.publish(result,m.name,d.type,false);
                    long n=result.length();
                    // A user can cancel a large transfer while its MediaStore copy is being written.
                    try{
                        synchronized(gate){
                            d.check();
                            vault.getWritableDatabase().execSQL("UPDATE jobs SET state='completed',done=?,total=?,uri=?,name=?,message=?,url='',audio='',page='' WHERE id=?",
                                    new Object[]{n,n,uri.toString(),m.name,d.meter.report(),id});
                        }
                    }catch(Exception e){vault.deletePublished(uri.toString());throw e;}
                    return;
                }catch(Downloader.Expired e){
                    if(m.page.isEmpty()||attempt>=2)throw e;
                    d.check();
                    Media.Choice replacement=null;
                    for(Media.Choice ch:Media.resolve(this,m.page,true,()->d.stopped,()->{}))if(ch.quality.equals(m.quality))replacement=ch;
                    if(replacement==null)throw new IOException("This quality is no longer available");
                    synchronized(gate){
                        d.check();running=new Downloader();
                        m.url=replacement.url;m.audio=replacement.audio;
                        vault.getWritableDatabase().execSQL("UPDATE jobs SET url=?,audio=? WHERE id=?",new Object[]{m.url,m.audio,id});
                    }
                }
            }
        }catch(Exception ex){
            if(StreamRules.adaptive(m.quality))android.util.Log.i("RangeDesk","Stream transfer "+ex.getClass().getSimpleName()+" at "+(ex.getStackTrace().length>0?ex.getStackTrace()[0]:"unknown"));
            String detail=ex instanceof IOException?String.valueOf(ex.getMessage()):"Could not process this file on this device";
            if(detail.contains("://"))detail="Unable to reach file server";
            android.util.Log.i("RangeDesk","Transfer "+ex.getClass().getSimpleName());
            vault.getWritableDatabase().execSQL("UPDATE jobs SET state=?,message=?,done=?,total=? WHERE id=? AND state='active'",
                new Object[]{running.stopped?"paused":"failed",detail,running.done.get(),running.total,id});
        }finally{
            ticker.shutdownNow();
            try{ticker.awaitTermination(3,TimeUnit.SECONDS);}catch(InterruptedException ignored){}
        }
    }
    @Override public void onTimeout(int startId,int type){
        quit=true;
        synchronized(gate){
            if(running!=null)running.stopped=true;
            vault.getWritableDatabase().execSQL("UPDATE jobs SET state='paused' WHERE state IN ('active','queued')");
        }
        sleepAllowed();stopForeground(STOP_FOREGROUND_REMOVE);stopSelf();
    }
    @Override public void onDestroy(){quit=true;sleepAllowed();super.onDestroy();}
    @Override public IBinder onBind(Intent i){return null;}
}
