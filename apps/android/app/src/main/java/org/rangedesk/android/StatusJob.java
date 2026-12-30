package org.rangedesk.android;

import android.app.job.*;
import android.content.*;
import java.util.concurrent.TimeUnit;

public class StatusJob extends JobService {
    public static void schedule(Context c){
        JobScheduler scheduler=c.getSystemService(JobScheduler.class);
        if(scheduler.getPendingJob(30)==null){
            scheduler.schedule(new JobInfo.Builder(30,new ComponentName(c,StatusJob.class))
                    .setPeriodic(TimeUnit.MINUTES.toMillis(15)).setPersisted(true).build());
        }
    }
    @Override public boolean onStartJob(JobParameters p){
        Vault.io.execute(()->{
            try{Vault.get(this).scan();} finally{jobFinished(p,false);}
        });
        return true;
    }
    @Override public boolean onStopJob(JobParameters p){return true;}
}
