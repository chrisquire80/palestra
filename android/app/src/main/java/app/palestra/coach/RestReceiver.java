package app.palestra.coach;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.os.Build;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.os.VibratorManager;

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
            confirmHaptic(context);
            final PendingResult pr = goAsync();
            new Thread(new Runnable() {
                @Override public void run() {
                    try {
                        SetLog.onAction(context.getApplicationContext(), intent.getStringExtra(RestNotifier.EXTRA_SET_REQUEST));
                        TodayWidget.updateAll(context.getApplicationContext());
                    } finally { try { pr.finish(); } catch (Exception ignored) {} }
                }
            }, "set-done").start();
        }
    }

    private static void confirmHaptic(Context ctx) {
        try {
            Vibrator v = null;
            if (Build.VERSION.SDK_INT >= 31) {
                VibratorManager vm = (VibratorManager) ctx.getSystemService(Context.VIBRATOR_MANAGER_SERVICE);
                if (vm != null) v = vm.getDefaultVibrator();
            } else {
                v = (Vibrator) ctx.getSystemService(Context.VIBRATOR_SERVICE);
            }
            if (v == null || !v.hasVibrator()) return;
            if (Build.VERSION.SDK_INT >= 29) {
                v.vibrate(VibrationEffect.createPredefined(VibrationEffect.EFFECT_CLICK));
            } else {
                v.vibrate(VibrationEffect.createOneShot(18, VibrationEffect.DEFAULT_AMPLITUDE));
            }
        } catch (Exception ignored) {}
    }
}
