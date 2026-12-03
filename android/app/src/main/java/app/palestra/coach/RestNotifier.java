package app.palestra.coach;

import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.graphics.drawable.Icon;
import android.widget.RemoteViews;
import android.media.AudioAttributes;
import android.os.Build;
import android.os.VibrationEffect;
import android.os.Vibrator;

import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;

/** Countdown nativo (notifica ongoing con cronometro a ritroso) + allarme di fine recupero. */
final class RestNotifier {
    private RestNotifier() {}

    /** v2: importanza DEFAULT (ma muta, senza vibrazione) cosi' resta nella sezione principale del blocco schermo
     *  anche quando il telefono nasconde le notifiche "silenziose" (LOW). L'importanza di un canale non si cambia dopo la creazione. */
    static final String CH_COUNT = "palestra_rest_count_v2";
    static final String CH_COUNT_OLD = "palestra_rest_count_v1";
    static final String CH_DONE = "palestra_rest_done_v1";
    static final int ID_COUNT = 7101;
    static final int ID_DONE = 7102;
    static final String ACTION_ALARM = "app.palestra.coach.REST_ALARM";
    static final String ACTION_MINUS = "app.palestra.coach.REST_MINUS";
    static final String ACTION_PLUS = "app.palestra.coach.REST_PLUS";
    static final String ACTION_STOP = "app.palestra.coach.REST_STOP";
    static final String ACTION_SET_DONE = "app.palestra.coach.SET_DONE";
    static final long[] VIBRATE = {0, 40, 24, 40, 24, 40, 24, 40, 24, 40, 24, 40, 60, 420};
    static final int STEP_SEC = 15;

    static void ensureChannels(Context ctx) {
        NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
        try { nm.deleteNotificationChannel(CH_COUNT_OLD); } catch (Exception ignored) {}
        NotificationChannel count = new NotificationChannel(CH_COUNT, ctx.getString(R.string.ch_count_name), NotificationManager.IMPORTANCE_DEFAULT);
        count.setDescription(ctx.getString(R.string.ch_count_desc));
        count.setSound(null, null);
        count.enableVibration(false);
        count.setShowBadge(false);
        count.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        nm.createNotificationChannel(count);

        NotificationChannel doneCh = new NotificationChannel(CH_DONE, ctx.getString(R.string.ch_done_name), NotificationManager.IMPORTANCE_HIGH);
        doneCh.setDescription(ctx.getString(R.string.ch_done_desc));
        doneCh.setSound(null, null); // il suono lo riproduce SoundPlayer con audio focus a tempo
        doneCh.enableVibration(true);
        doneCh.setVibrationPattern(VIBRATE);
        doneCh.setShowBadge(false);
        doneCh.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        nm.createNotificationChannel(doneCh);
    }

    private static PendingIntent receiverIntent(Context ctx, String action, int req) {
        Intent i = new Intent(ctx, RestReceiver.class).setAction(action);
        return PendingIntent.getBroadcast(ctx, req, i, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }

    private static PendingIntent openApp(Context ctx) {
        Intent i = new Intent(ctx, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        return PendingIntent.getActivity(ctx, 0, i, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }

    private static String hhmm(long ms) {
        return new SimpleDateFormat("HH:mm", Locale.ITALY).format(new Date(ms));
    }

    private static Notification.Action action(Context ctx, int icon, String title, String act, int req) {
        return new Notification.Action.Builder(Icon.createWithResource(ctx, icon), title, receiverIntent(ctx, act, req)).build();
    }

    static Notification buildCountdown(Context ctx, RestState s) {
        long now = System.currentTimeMillis();
        String title = s.label.isEmpty() ? "Recupero" : "Recupero · " + s.label;
        Notification.Builder b = new Notification.Builder(ctx, CH_COUNT)
                .setSmallIcon(R.drawable.ic_stat_timer)
                .setContentTitle(title)
                .setContentText("Fine alle " + hhmm(s.endAt))
                .setWhen(s.endAt)
                .setShowWhen(true)
                .setUsesChronometer(true)
                .setChronometerCountDown(true)
                .setOngoing(true)
                .setOnlyAlertOnce(true)
                .setAutoCancel(false)
                .setCategory(Notification.CATEGORY_PROGRESS)
                .setVisibility(Notification.VISIBILITY_PUBLIC)
                .setColor(ctx.getColor(R.color.notif_accent))
                .setContentIntent(openApp(ctx))
                .setTimeoutAfter(Math.max(5000, s.endAt - now + 30000))
                .addAction(action(ctx, R.drawable.ic_action_minus, "−15s", ACTION_MINUS, 11))
                .addAction(action(ctx, R.drawable.ic_action_plus, "+15s", ACTION_PLUS, 12))
                .addAction(action(ctx, R.drawable.ic_action_stop, "Ferma", ACTION_STOP, 13));
        // Android 16 (QPR1+): "aggiornamento in tempo reale" = in evidenza sul blocco schermo e chip con il cronometro nella barra di stato.
        // Una notifica ongoing normale resta invece nella tendina. Le versioni precedenti ignorano l'extra.
        b.getExtras().putBoolean("android.requestPromotedOngoing", true);
        // Il cronometro di sistema (setUsesChronometer) e i tre tasti restano quelli di sempre.
        // «Serie fatta» sta nel corpo, solo quando c'e' una serie armata: il blocco schermo la mostra
        // senza togliere −15s / +15s / Ferma (il modello standard ne tiene al massimo tre).
        if (SetLog.showButton(ctx)) {
            RemoteViews rv = new RemoteViews(ctx.getPackageName(), R.layout.notification_set_done);
            boolean logged = SetLog.buttonLogged(ctx);
            rv.setTextViewText(R.id.set_done_btn, ctx.getString(logged ? R.string.set_logged : R.string.set_done));
            rv.setContentDescription(R.id.set_done_btn, logged
                    ? ctx.getString(R.string.set_logged)
                    : "Serie fatta, registra la serie nel diario");
            if (!logged) rv.setOnClickPendingIntent(R.id.set_done_btn, receiverIntent(ctx, ACTION_SET_DONE, 14));
            b.setCustomContentView(rv);
            b.setStyle(new Notification.DecoratedCustomViewStyle());
        }
        return b.build();
    }

    /** Ripubblica il conto alla rovescia se e' ancora in corso (dopo «Serie fatta»). */
    static void refresh(Context ctx) {
        RestState s = RestState.load(ctx);
        if (!s.running) return;
        ensureChannels(ctx);
        postCountdown(ctx, s);
    }

    private static void touchSurfaces(Context ctx) {
        try { TodayWidget.updateAll(ctx); } catch (Exception ignored) {}
        try { RestTileService.requestUpdate(ctx); } catch (Exception ignored) {}
    }

    static void postCountdown(Context ctx, RestState s) {
        NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
        try { nm.notify(ID_COUNT, buildCountdown(ctx, s)); } catch (SecurityException ignored) {}
    }

    private static PendingIntent alarmIntent(Context ctx) {
        return receiverIntent(ctx, ACTION_ALARM, 1);
    }

    static void scheduleAlarm(Context ctx, long endAt) {
        AlarmManager am = (AlarmManager) ctx.getSystemService(Context.ALARM_SERVICE);
        PendingIntent pi = alarmIntent(ctx);
        am.cancel(pi);
        try {
            if (Build.VERSION.SDK_INT < 31 || am.canScheduleExactAlarms()) {
                am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, endAt, pi);
            } else {
                am.setAlarmClock(new AlarmManager.AlarmClockInfo(endAt, openApp(ctx)), pi);
            }
        } catch (SecurityException e) {
            am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, endAt, pi);
        }
    }

    static void cancelAlarm(Context ctx) {
        AlarmManager am = (AlarmManager) ctx.getSystemService(Context.ALARM_SERVICE);
        am.cancel(alarmIntent(ctx));
    }

    static void start(Context ctx, long endAt, int totalSec, String label, String mode, float vol) {
        ensureChannels(ctx);
        RestState s = new RestState();
        s.running = true;
        s.done = false;
        s.endAt = endAt;
        s.totalSec = totalSec;
        s.label = label == null ? "" : label;
        s.mode = mode == null ? "tapping" : mode;
        s.vol = vol;
        s.save(ctx);
        NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
        nm.cancel(ID_DONE);
        scheduleAlarm(ctx, endAt);
        postCountdown(ctx, s);
        touchSurfaces(ctx);
        SessionNotifier.onRestBoundary(ctx);
    }

    /** Dalle azioni della notifica: sposta la fine di deltaSec. */
    static void adjust(Context ctx, int deltaSec) {
        RestState s = RestState.load(ctx);
        if (!s.running) return;
        long now = System.currentTimeMillis();
        s.endAt = Math.max(now + 1000, s.endAt + deltaSec * 1000L);
        s.totalSec = Math.max(s.totalSec, (int) Math.ceil((s.endAt - now) / 1000.0));
        s.save(ctx);
        scheduleAlarm(ctx, s.endAt);
        postCountdown(ctx, s);
        touchSurfaces(ctx);
    }

    static void stop(Context ctx) {
        RestState s = RestState.load(ctx);
        s.running = false;
        s.done = false;
        s.save(ctx);
        SetLog.clearArmed(ctx);
        cancelAlarm(ctx);
        NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
        nm.cancel(ID_COUNT);
        nm.cancel(ID_DONE);
        touchSurfaces(ctx);
        SessionNotifier.onRestBoundary(ctx);
    }

    /** Allarme scaduto: notifica di fine (alta priorita', vibrazione) + suono con audio focus transitorio. */
    static void onAlarm(final Context ctx, final Runnable whenFinished) {
        RestState s = RestState.load(ctx);
        long now = System.currentTimeMillis();
        if (!s.running) { whenFinished.run(); return; }
        if (s.endAt > now + 1500) { // allarme vecchio (il recupero e' stato esteso): riprogramma
            scheduleAlarm(ctx, s.endAt);
            whenFinished.run();
            return;
        }
        s.running = false;
        s.done = true;
        s.save(ctx);
        SetLog.clearArmed(ctx);
        ensureChannels(ctx);
        touchSurfaces(ctx);
        NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
        nm.cancel(ID_COUNT);
        boolean notifOn = nm.areNotificationsEnabled();
        Notification n = new Notification.Builder(ctx, CH_DONE)
                .setSmallIcon(R.drawable.ic_stat_timer)
                .setContentTitle("Recupero finito — vai!")
                .setContentText(s.label.isEmpty() ? "Prossima serie" : s.label)
                .setCategory(Notification.CATEGORY_EVENT)
                .setVisibility(Notification.VISIBILITY_PUBLIC)
                .setAutoCancel(true)
                .setColor(ctx.getColor(R.color.notif_accent))
                .setContentIntent(openApp(ctx))
                .setTimeoutAfter(10 * 60 * 1000L)
                .build();
        try { nm.notify(ID_DONE, n); } catch (SecurityException ignored) {}
        SessionNotifier.onRestBoundary(ctx);
        if (!notifOn) { // senza permesso notifiche il canale non vibra: vibra direttamente
            Vibrator v = (Vibrator) ctx.getSystemService(Context.VIBRATOR_SERVICE);
            if (v != null && v.hasVibrator()) {
                v.vibrate(VibrationEffect.createWaveform(VIBRATE, -1), new AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_NOTIFICATION).build());
            }
        }
        if ("off".equals(s.mode)) { whenFinished.run(); return; }
        SoundPlayer.play(ctx, s.mode, s.vol, whenFinished);
    }
}
