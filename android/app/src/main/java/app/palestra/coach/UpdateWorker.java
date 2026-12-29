package app.palestra.coach;

import android.content.Context;
import androidx.annotation.NonNull;
import androidx.work.Constraints;
import androidx.work.ExistingPeriodicWorkPolicy;
import androidx.work.NetworkType;
import androidx.work.PeriodicWorkRequest;
import androidx.work.WorkManager;
import androidx.work.Worker;
import androidx.work.WorkerParameters;
import java.util.concurrent.TimeUnit;

/** Network-only unique periodic check. Android can delay it during Doze; it never downloads an APK. */
public final class UpdateWorker extends Worker {
    private static final String NAME="palestra-app-update-check";
    public UpdateWorker(@NonNull Context context,@NonNull WorkerParameters parameters){super(context,parameters);}
    @NonNull @Override public Result doWork(){
        Context c=getApplicationContext();
        if(!UpdateChecker.enabled(c))return Result.success();
        UpdateChecker.State s=UpdateChecker.checkAndEmit(c,false);
        return s.error.isEmpty()?Result.success():Result.retry();
    }
    static void schedule(Context c){
        if(!UpdateChecker.enabled(c))return;
        PeriodicWorkRequest request=new PeriodicWorkRequest.Builder(UpdateWorker.class,6,TimeUnit.HOURS)
                .setConstraints(new Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build()).build();
        WorkManager.getInstance(c).enqueueUniquePeriodicWork(NAME,ExistingPeriodicWorkPolicy.KEEP,request);
    }
    static void cancel(Context c){WorkManager.getInstance(c).cancelUniqueWork(NAME);}
}
