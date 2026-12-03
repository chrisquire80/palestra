package app.palestra.coach;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

public class ReminderReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context context, Intent intent) {
        String a = intent == null ? null : intent.getAction();
        if (ReminderScheduler.ACTION_TRAIN.equals(a) || ReminderScheduler.ACTION_WEIGH.equals(a)) {
            ReminderScheduler.onFired(context, a);
        }
    }
}
