package app.palestra.coach;

import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.graphics.drawable.Icon;
import android.media.AudioAttributes;
import android.net.Uri;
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
    /** Canale Solo Watch: alta priorita' per inoltro immediato a Zepp/Amazfit, ma muto e senza vibrazione sul telefono. */
    static final String CH_DONE_WATCH_OLD = "palestra_rest_watch_v1";
    static final String CH_DONE_WATCH_OLD2 = "palestra_rest_watch_v2";
    static final String CH_DONE_WATCH = "palestra_rest_watch_v3";
    /** Canale a parte, importanza DEFAULT: cosi' il tasto sta sul blocco schermo senza diventare un secondo chip. */
    static final String CH_SET = "palestra_set_done_v1";
    static final int ID_COUNT = 7101;
    static final int ID_DONE = 7102;
    static final int ID_SET = 7104;
    /** Se il processo muore la notifica non resta per sempre. Non si rinnova a ogni ±15s, cosi' chi la chiude non se la ritrova. */
    static final long SET_DONE_TIMEOUT_MS = 3L * 60L * 60L * 1000L;
    static final String ACTION_ALARM = "app.palestra.coach.REST_ALARM";
    static final String ACTION_MINUS = "app.palestra.coach.REST_MINUS";
    static final String ACTION_PLUS = "app.palestra.coach.REST_PLUS";
    static final String ACTION_STOP = "app.palestra.coach.REST_STOP";
    static final String ACTION_SET_DONE = "app.palestra.coach.SET_DONE";
    static final String ACTION_START_DEFAULT = "app.palestra.coach.REST_START_DEFAULT";
    static final String ACTION_EXTRA_30 = "app.palestra.coach.REST_EXTRA_30";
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

        try { nm.deleteNotificationChannel(CH_DONE_WATCH_OLD); } catch (Exception ignored) {}
        try { nm.deleteNotificationChannel(CH_DONE_WATCH_OLD2); } catch (Exception ignored) {}
        NotificationChannel watchCh = new NotificationChannel(CH_DONE_WATCH, ctx.getString(R.string.ch_done_watch_name), NotificationManager.IMPORTANCE_HIGH);
        watchCh.setDescription(ctx.getString(R.string.ch_done_watch_desc));
        // URI audio silenzioso (50ms a 0 dB): Android e Zepp vedono il canale come alerting con suono e lo inoltrano all'Amazfit, ma il telefono resta muto.
        Uri silentUri = Uri.parse("android.resource://" + ctx.getPackageName() + "/" + R.raw.rest_silent);
        AudioAttributes notifAttr = new AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_NOTIFICATION)
                .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                .build();
        watchCh.setSound(silentUri, notifAttr);
        watchCh.enableVibration(true);
        watchCh.setVibrationPattern(new long[]{0, 20});
        watchCh.setShowBadge(false);
        watchCh.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        nm.createNotificationChannel(watchCh);

        NotificationChannel setCh = new NotificationChannel(CH_SET, ctx.getString(R.string.ch_set_name), NotificationManager.IMPORTANCE_DEFAULT);
        setCh.setDescription(ctx.getString(R.string.ch_set_desc));
        setCh.setSound(null, null);
        setCh.enableVibration(false);
        setCh.setShowBadge(false);
        setCh.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        nm.createNotificationChannel(setCh);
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
        SetLog.Face face = SetLog.face(ctx);
        boolean showLoad = SetDoneCopy.visible(face.status);
        Notification.Builder b = new Notification.Builder(ctx, CH_COUNT)
                .setSmallIcon(R.drawable.ic_stat_timer)
                .setContentTitle(CountdownTitle.of(s.label))
                .setSubText(CountdownTitle.STATE)
                .setContentText(CountdownDetail.line(hhmm(s.endAt),
                        showLoad ? face.reps : "", showLoad ? face.kg : "", showLoad ? face.rir : ""))
                .setWhen(s.endAt)
                .setShowWhen(true)
                .setUsesChronometer(true)
                .setChronometerCountDown(true)
                .setOngoing(true)
                .setOnlyAlertOnce(true)
                .setLocalOnly(true)
                .setAutoCancel(false)
                .setCategory(Notification.CATEGORY_PROGRESS)
                .setVisibility(Notification.VISIBILITY_PUBLIC)
                .setColor(ctx.getColor(R.color.notif_chalk))
                .setContentIntent(openApp(ctx))
                .setTimeoutAfter(Math.max(5000, s.endAt - now + 30000))
                .addAction(action(ctx, R.drawable.ic_action_minus, CountdownNote.MINUS, ACTION_MINUS, 11))
                .addAction(action(ctx, R.drawable.ic_action_plus, CountdownNote.PLUS, ACTION_PLUS, 12))
                .addAction(action(ctx, R.drawable.ic_action_stop, CountdownNote.STOP, ACTION_STOP, 13));
        // Android 16 (API 36+): promozione Live Update sul blocco schermo e chip nella barra di stato.
        b.getExtras().putBoolean("android.requestPromotedOngoing", true);
        // Niente setStyle e niente RemoteViews, neanche solo sulla vista espansa.
        // setCustomContentView + DecoratedCustomViewStyle (messi dalla 1.0.3 quando una serie e' armata)
        // falliscono hasPromotableCharacteristics: containsCustomViews e' vero per content, big e heads-up,
        // e DecoratedCustomViewStyle non e' fra gli stili promossi. Dopo «Fatto» il cronometro spariva dal blocco schermo.
        // I tasti restano tre (MAX_ACTION_BUTTONS). Un'azione contestuale non aggiunge il quarto: su una notifica
        // promossa getContextualActions() e' vuoto. «Serie fatta» e' la notifica ID_SET.
        // Niente setColorized: una notifica colorata non e' promuovibile, tranne CallStyle. Il gesso tinge solo
        // l'icona e il nome (setColor). Niente large icon: sulla card promossa l'icona e' gia' nell'intestazione
        // e un'icona grande accorcia il titolo, che e' la riga dove spariva la serie.
        // Niente ProgressStyle. compileSdk e' 36, ma il progresso e' un intero che l'app deve riscrivere: il sistema
        // non lo fa scorrere. Una barra fedele vorrebbe un aggiornamento al secondo; tra un ±15s e l'altro resterebbe
        // ferma. Il cronometro (setUsesChronometer + setChronometerCountDown) scorre da solo. targetSdk resta 34.
        return b.build();
    }

    /** Ripubblica il conto alla rovescia se e' ancora in corso (dopo «Serie fatta»). */
    static void refresh(Context ctx) {
        RestState s = RestState.load(ctx);
        if (!s.running) {
            cancelSetDone(ctx);
            return;
        }
        ensureChannels(ctx);
        postCountdown(ctx, s);
        postSetDone(ctx);
    }

    /**
     * Notifica non promossa. Il tocco sul corpo registra la serie (stesso broadcast del tasto),
     * finche' non e' gia' registrata: allora apre l'app. Importanza DEFAULT, senza promozione,
     * cosi' non ruba il chip del cronometro. Non e' ongoing: un ongoing non promosso su Android 16 resta nella tendina.
     */
    private static void postSetDone(Context ctx) {
        SetLog.Face face = SetLog.face(ctx);
        if (!SetDoneCopy.visible(face.status)) {
            cancelSetDone(ctx);
            return;
        }
        ensureChannels(ctx);
        boolean logged = SetDoneCopy.logged(face.status);
        boolean tapWrites = SetDoneCopy.tappable(face.status);
        Notification.Builder b = new Notification.Builder(ctx, CH_SET)
                .setSmallIcon(R.drawable.ic_stat_timer)
                .setContentTitle(ctx.getString(logged ? R.string.set_logged : R.string.set_done))
                .setContentText(SetDoneCopy.text(face.name, face.serie, face.status))
                .setOngoing(false)
                .setOnlyAlertOnce(true)
                .setAutoCancel(false)
                .setCategory(Notification.CATEGORY_STATUS)
                .setVisibility(Notification.VISIBILITY_PUBLIC)
                .setColor(ctx.getColor(R.color.notif_accent))
                .setContentIntent(tapWrites ? receiverIntent(ctx, ACTION_SET_DONE, 14) : openApp(ctx))
                .setShowWhen(false)
                .setTimeoutAfter(SET_DONE_TIMEOUT_MS);
        if (tapWrites) {
            b.addAction(action(ctx, R.drawable.ic_action_done, ctx.getString(R.string.set_done), ACTION_SET_DONE, 14));
        }
        if (SetDoneCopy.requestsPromotion()) {
            b.getExtras().putBoolean("android.requestPromotedOngoing", true);
        }
        NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
        try {
            if (nm != null) nm.notify(ID_SET, b.build());
        } catch (SecurityException ignored) {}
    }

    private static void cancelSetDone(Context ctx) {
        NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
        try {
            if (nm != null) nm.cancel(ID_SET);
        } catch (Exception ignored) {}
    }

    /** Rimuove la notifica "Fine recupero" appena l'utente riapre Palestra. */
    static void cancelDone(Context ctx) {
        NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
        try {
            if (nm != null) nm.cancel(ID_DONE);
        } catch (Exception ignored) {}
    }

    private static PendingIntent openFocus(Context ctx) {
        Intent i = new Intent(ctx, MainActivity.class)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP)
                .putExtra(MainActivity.EXTRA_OPEN_FOCUS, true);
        return PendingIntent.getActivity(ctx, 17, i, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }

    private static void touchSurfaces(Context ctx) {
        try { TodayWidget.updateAll(ctx); } catch (Exception ignored) {}
        try { RestTileService.requestUpdate(ctx); } catch (Exception ignored) {}
        try { IslandOverlay.sync(ctx); } catch (Exception ignored) {}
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
        open(ctx, endAt, totalSec, label, mode, vol, true);
    }

    /** Riallineo dalla PWA (±15s in scheda): il cronometro si aggiorna, «Serie fatta» no. Cosi' se l'utente l'ha chiusa non torna. */
    static void realign(Context ctx, long endAt, int totalSec, String label, String mode, float vol) {
        open(ctx, endAt, totalSec, label, mode, vol, false);
    }

    private static void open(Context ctx, long endAt, int totalSec, String label, String mode, float vol, boolean syncSet) {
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
        if (syncSet) postSetDone(ctx);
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
        cancelSetDone(ctx);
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
        SetLog.Face face = SetLog.face(ctx);
        String watchDetail = SetDoneCopy.visible(face.status)
                ? CountdownDetail.load(face.reps, face.kg, face.rir) : "";
        SetLog.clearArmed(ctx);
        ensureChannels(ctx);
        touchSurfaces(ctx);
        NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
        nm.cancel(ID_COUNT);
        cancelSetDone(ctx);
        IslandOverlay.showDoneFlash(ctx);
        boolean notifOn = nm.areNotificationsEnabled();
        boolean watchOnly = RestPrefs.isWatchOnly(ctx);
        Notification n = new Notification.Builder(ctx, WatchCopy.doneChannel(watchOnly))
                .setSmallIcon(R.drawable.ic_stat_timer)
                .setContentTitle(WatchCopy.doneTitle())
                .setContentText(WatchCopy.doneBody(s.label, watchDetail))
                .setCategory(Notification.CATEGORY_MESSAGE)
                .setVisibility(Notification.VISIBILITY_PUBLIC)
                .setLocalOnly(false)
                .setAutoCancel(true)
                .setColor(ctx.getColor(R.color.notif_accent))
                .setContentIntent(openFocus(ctx))
                .addAction(action(ctx, R.drawable.ic_action_plus, "+30s", ACTION_EXTRA_30, 15))
                .addAction(action(ctx, R.drawable.ic_stat_timer, "Ripeti", ACTION_START_DEFAULT, 16))
                .setTimeoutAfter(10 * 60 * 1000L)
                .build();
        try { nm.notify(ID_DONE, n); } catch (SecurityException ignored) {}
        SessionNotifier.onRestBoundary(ctx);
        if (!notifOn && !watchOnly) { // senza permesso notifiche il canale non vibra: vibra direttamente
            Vibrator v = (Vibrator) ctx.getSystemService(Context.VIBRATOR_SERVICE);
            if (v != null && v.hasVibrator()) {
                v.vibrate(VibrationEffect.createWaveform(VIBRATE, -1), new AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_NOTIFICATION).build());
            }
        }
        if (!WatchCopy.shouldPlayPhoneSound(s.mode, watchOnly)) {
            if (watchOnly && TelegramDirect.isConfigured(ctx)) {
                String body = WatchCopy.doneBody(s.label, watchDetail);
                String ping = "⏱ <b>" + WatchCopy.doneTitle() + "</b>" + (body.isEmpty() ? "" : ("\n" + body));
                TelegramDirect.sendWatchPingAsync(ctx, ping, whenFinished);
                return;
            }
            whenFinished.run();
            return;
        }
        SoundPlayer.play(ctx, s.mode, s.vol, whenFinished);
    }
}
