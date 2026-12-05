package app.palestra.coach;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

public class RestReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context context, Intent intent) {
        String a = intent == null ? null : intent.getAction();
        if (a == null) return;
        if (RestNotifier.ACTION_ALARM.equals(a)) {
            final PendingResult pr = goAsync(); // tiene vivo il processo finche' il suono non finisce
            RestNotifier.onAlarm(context.getApplicationContext(), new Runnable() {
                @Override public void run() { try { pr.finish(); } catch (Exception ignored) {} }
            });
        } else if (RestNotifier.ACTION_MINUS.equals(a)) {
            RestNotifier.adjust(context, -RestNotifier.STEP_SEC);
        } else if (RestNotifier.ACTION_PLUS.equals(a)) {
            RestNotifier.adjust(context, RestNotifier.STEP_SEC);
        } else if (RestNotifier.ACTION_STOP.equals(a)) {
            RestNotifier.stop(context);
        } else if (RestNotifier.ACTION_START_DEFAULT.equals(a)) {
            RestPrefs.startDefault(context);
        } else if (RestNotifier.ACTION_EXTRA_30.equals(a)) {
            RestState cur = RestState.load(context);
            RestNotifier.start(context, System.currentTimeMillis() + 30_000L, 30, cur.label, cur.mode, cur.vol);
        } else if (RestNotifier.ACTION_SET_DONE.equals(a)) {
            final PendingResult pr = goAsync();
            new Thread(new Runnable() {
                @Override public void run() {
                    try { SetLog.onAction(context.getApplicationContext()); }
                    finally { try { pr.finish(); } catch (Exception ignored) {} }
                }
            }, "set-done").start();
        }
    }
}
