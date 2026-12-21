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
import android.os.Handler;
import android.os.Looper;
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
    static final String EXTRA_SET_REQUEST = "setRequest";
    static final String ACTION_SET_DONE = "app.palestra.coach.SET_DONE";
    static final String ACTION_START_DEFAULT = "app.palestra.coach.REST_START_DEFAULT";
    static final String ACTION_EXTRA_30 = "app.palestra.coach.REST_EXTRA_30";
    static final long[] VIBRATE = {0, 40, 24, 40, 24, 40, 24, 40, 24, 40, 24, 40, 60, 420};
    static final int STEP_SEC = 15;

    /** Cancello del ripubblico. Il lock è l'istanza: notify e cancel stanno nella stessa sezione. */
    private static final CountdownTicks TICKS = new CountdownTicks();
    /** Stato di questo processo. I tick non rileggono le preferenze: apply() può essere in ritardo. */
    private static RestState liveState;
    private static Handler tickHandler;
    private static Runnable tickTask;
    private static boolean tickPending;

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

    // Ogni notifica deve poter registrare solo la serie che mostra. URI unica impedisce
    // che FLAG_UPDATE_CURRENT del prossimo set riscriva il PendingIntent precedente.
    private static PendingIntent setIntent(Context ctx, String requestId) {
        Intent i = new Intent(ctx, RestReceiver.class).setAction(ACTION_SET_DONE)
                .setData(Uri.parse("palestra://set/" + Uri.encode(requestId)))
                .putExtra(EXTRA_SET_REQUEST, requestId);
        return PendingIntent.getBroadcast(ctx, 14, i, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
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
        boolean showLoad = !face.readyMode && SetDoneCopy.visible(face.status);
        int barTotal = RestProgress.barTotal(s.totalSec, s.endAt, now);
        int elapsed = RestProgress.elapsed(s.totalSec, s.endAt, now);
        Notification.Builder b = new Notification.Builder(ctx, CH_COUNT)
                .setSmallIcon(R.drawable.ic_stat_timer)
                .setContentTitle(CountdownTitle.of(s.label))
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
        // Niente RemoteViews. setCustomContentView + DecoratedCustomViewStyle falliscono
        // hasPromotableCharacteristics (containsCustomViews, stile non ammesso).
        // I tasti restano tre (MAX_ACTION_BUTTONS). «Serie fatta» è la notifica ID_SET.
        // Niente setSubText: sulla card promossa titolo, subText e cronometro sono una riga sola
        // e «Recupero» tagliava la serie. Niente setColorized: col flag uiRichOngoing una notifica
        // colorizzata non è promuovibile. setColor tinge solo l'icona. Niente large icon.
        // ProgressStyle (API 36) è uno stile ammesso. Il sistema non fa avanzare l'intero: lo riscrive
        // il tick ogni secondo. Sotto API 36 resta lo stile standard. targetSdk resta 34.
        if (RestProgress.useBar(Build.VERSION.SDK_INT, barTotal)) {
            int[] seg = RestProgress.segments(barTotal);
            CountdownBars.apply(b, ctx, elapsed, seg[0], ctx.getColor(R.color.notif_chalk),
                    seg[1], ctx.getColor(R.color.notif_warn));
        }
        return b.build();
    }

    /** Ripubblica il conto alla rovescia se e' ancora in corso (dopo «Serie fatta»). */
    static void refresh(Context ctx) {
        RestState snap = snapshot(ctx);
        if (snap == null || !snap.running) {
            refreshSetDone(ctx);
            return;
        }
        boolean still;
        synchronized (TICKS) {
            // Stesso lock di Ferma: se il recupero si è spento nel frattempo non si riaccende il tick.
            still = liveState != null && liveState.running && liveState.endAt == snap.endAt
                    && liveState.totalSec == snap.totalSec;
            if (still) ensureTickLocked(ctx);
        }
        if (!still) return;
        ensureChannels(ctx);
        publish(ctx, snap, buildCountdown(ctx, snap));
        refreshSetDone(ctx);
    }

    /**
     * Se il processo è stato ucciso e l'utente riapre l'app, il cronometro di sistema è ancora
     * in moto ma la barra no. Riparte il tick solo se il recupero è acceso e nessuno sta già scrivendo.
     */
    static void ensureTicking(Context ctx) {
        RestState snap;
        synchronized (TICKS) {
            if (TICKS.isLive() && tickPending) return;
            snap = liveState != null ? liveState.copy() : RestState.load(ctx);
            if (!snap.running || snap.endAt <= System.currentTimeMillis()) return;
            if (liveState == null) liveState = snap;
            ensureTickLocked(ctx);
        }
        ensureChannels(ctx);
        publish(ctx, snap, buildCountdown(ctx, snap));
    }

    /**
     * Notifica non promossa. Il tocco sul corpo registra la serie (stesso broadcast del tasto),
     * finche' non e' gia' registrata: allora apre l'app. Importanza DEFAULT, senza promozione,
     * cosi' non ruba il chip del cronometro. Non e' ongoing: un ongoing non promosso su Android 16 resta nella tendina.
     */
    static void refreshSetDone(Context ctx) {
        // Keep the SetLog lock through notify/cancel, not just through Face creation.
        SetLog.withNotificationFace(ctx, face -> postSetDone(ctx, face));
    }

    private static void postSetDone(Context ctx, SetLog.Face face) {
        RestState currentRest = snapshot(ctx);
        if (face.requestId.isEmpty() || !SetDoneCopy.canOfferReady(face.status, face.readyMode, face.date,
                SetLog.today(), currentRest.running, currentRest.endAt, System.currentTimeMillis())) {
            cancelSetDone(ctx);
            return;
        }
        ensureChannels(ctx);
        boolean logged = SetDoneCopy.logged(face.status);
        boolean tapWrites = SetDoneCopy.tappable(face.status) && !face.requestId.isEmpty();
        Notification.Builder b = new Notification.Builder(ctx, CH_SET)
                .setSmallIcon(R.drawable.ic_stat_timer)
                .setContentTitle(ctx.getString(R.string.app_name) + " · " + ctx.getString(logged ? R.string.set_logged : R.string.set_done))
                .setContentText(SetDoneCopy.text(face.name, face.serie, face.status))
                .setOngoing(false)
                .setOnlyAlertOnce(true)
                .setAutoCancel(false)
                .setCategory(Notification.CATEGORY_STATUS)
                .setVisibility(Notification.VISIBILITY_PUBLIC)
                .setColor(ctx.getColor(R.color.notif_accent))
                .setContentIntent(tapWrites ? setIntent(ctx, face.requestId) : openApp(ctx))
                .setShowWhen(false)
                .setTimeoutAfter(SET_DONE_TIMEOUT_MS);
        if (tapWrites) {
            b.addAction(new Notification.Action.Builder(Icon.createWithResource(ctx, R.drawable.ic_action_done), ctx.getString(R.string.set_done), setIntent(ctx, face.requestId)).build());
        }
        if (SetDoneCopy.requestsPromotion()) {
            b.getExtras().putBoolean("android.requestPromotedOngoing", true);
        }
        NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
        try {
            if (nm != null) nm.notify(ID_SET, b.build());
        } catch (SecurityException ignored) {}
    }

    /** Cancels only the set action; the rest countdown and alarm remain untouched. */
    static void cancelSetDone(Context ctx) {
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
        publish(ctx, s, buildCountdown(ctx, s));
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
        RestState snap;
        synchronized (TICKS) {
            liveState = s;
            s.save(ctx);
            TICKS.disarm();
            removeTickLocked();
            int token = TICKS.arm();
            NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
            nm.cancel(ID_DONE);
            scheduleAlarm(ctx, endAt);
            scheduleLocked(ctx, token);
            snap = s.copy();
        }
        publish(ctx, snap, buildCountdown(ctx, snap));
        // Even manual realignment can put the session back into recovery after expiry.
        if (syncSet || endAt > System.currentTimeMillis()) cancelSetDone(ctx);
        touchSurfaces(ctx);
        SessionNotifier.onRestBoundary(ctx);
    }

    /** Dalle azioni della notifica: sposta la fine di deltaSec. Il totale cresce se +15s allunga il recupero. */
    static void adjust(Context ctx, int deltaSec) {
        RestState snap;
        synchronized (TICKS) {
            RestState s = liveState != null ? liveState : RestState.load(ctx);
            if (!s.running) return;
            long now = System.currentTimeMillis();
            s.endAt = Math.max(now + 1000, s.endAt + deltaSec * 1000L);
            s.totalSec = Math.max(s.totalSec, (int) Math.ceil((s.endAt - now) / 1000.0));
            liveState = s;
            s.save(ctx);
            scheduleAlarm(ctx, s.endAt);
            ensureTickLocked(ctx);
            snap = s.copy();
        }
        publish(ctx, snap, buildCountdown(ctx, snap));
        touchSurfaces(ctx);
    }

    static void stop(Context ctx) {
        synchronized (TICKS) {
            TICKS.disarm();
            removeTickLocked();
            RestState s = liveState != null ? liveState : RestState.load(ctx);
            s.running = false;
            s.done = false;
            liveState = s;
            s.save(ctx);
            cancelAlarm(ctx);
            NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
            nm.cancel(ID_COUNT);
            nm.cancel(ID_DONE);
        }
        SetLog.clearArmed(ctx);
        refreshSetDone(ctx);
        touchSurfaces(ctx);
        SessionNotifier.onRestBoundary(ctx);
    }

    /** Allarme scaduto: notifica di fine (alta priorita', vibrazione) + suono con audio focus transitorio. */
    static void onAlarm(final Context ctx, final Runnable whenFinished) {
        final RestState s;
        final boolean ended;
        synchronized (TICKS) {
            RestState cur = liveState != null ? liveState : RestState.load(ctx);
            long now = System.currentTimeMillis();
            if (!cur.running) {
                TICKS.disarm();
                removeTickLocked();
                ended = false;
                s = cur;
            } else if (cur.endAt > now + 1500) { // allarme vecchio (il recupero e' stato esteso): riprogramma
                scheduleAlarm(ctx, cur.endAt);
                ensureTickLocked(ctx);
                ended = false;
                s = cur;
            } else {
                TICKS.disarm();
                removeTickLocked();
                cur.running = false;
                cur.done = true;
                liveState = cur;
                cur.save(ctx);
                NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
                nm.cancel(ID_COUNT);
                ended = true;
                s = cur;
            }
        }
        if (!ended) { whenFinished.run(); return; }
        SetLog.Face face = SetLog.face(ctx);
        String watchDetail = !face.readyMode && SetDoneCopy.visible(face.status)
                ? CountdownDetail.load(face.reps, face.kg, face.rir) : "";
        SetLog.clearArmed(ctx);
        ensureChannels(ctx);
        touchSurfaces(ctx);
        NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
        nm.cancel(ID_COUNT);
        refreshSetDone(ctx);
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

    /** Stato da cui costruire la notifica, senza tenere il lock durante SetLog. */
    private static RestState snapshot(Context ctx) {
        synchronized (TICKS) {
            if (liveState != null) return liveState.copy();
            RestState loaded = RestState.load(ctx);
            if (loaded.running) liveState = loaded;
            return loaded.running ? loaded.copy() : loaded;
        }
    }

    /**
     * Pubblica solo se questo è ancora lo stesso recupero. Ferma e la fine disarmamo prima del cancel,
     * quindi un tick che ha già costruito la notifica non la rimette.
     */
    private static boolean publish(Context ctx, RestState snap, Notification n) {
        synchronized (TICKS) {
            RestState cur = liveState;
            if (cur == null || !cur.running || !snap.running) return false;
            if (cur.endAt != snap.endAt || cur.totalSec != snap.totalSec) return false;
            if (cur.endAt <= System.currentTimeMillis()) return false;
            NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
            try { nm.notify(ID_COUNT, n); } catch (SecurityException ignored) { return false; }
            return true;
        }
    }

    private static void ensureTickLocked(Context ctx) {
        if (!TICKS.isLive()) {
            scheduleLocked(ctx, TICKS.arm());
            return;
        }
        if (!tickPending) scheduleLocked(ctx, TICKS.epoch());
    }

    private static void scheduleLocked(final Context ctx, final int token) {
        if (tickHandler != null && tickTask != null) tickHandler.removeCallbacks(tickTask);
        final Context app = ctx.getApplicationContext();
        final Runnable task = new Runnable() {
            @Override public void run() { onTick(app, token, this); }
        };
        tickTask = task;
        tickPending = true;
        ticks().postDelayed(task, RestProgress.TICK_MS);
    }

    private static void onTick(Context app, int token, Runnable self) {
        RestState snap;
        synchronized (TICKS) {
            if (tickTask != self || !TICKS.epochMatches(token)) return;
            tickPending = false;
            RestState cur = liveState;
            long now = System.currentTimeMillis();
            if (cur == null || !TICKS.mayPost(token, cur.running, cur.endAt, now)) return;
            snap = cur.copy();
        }
        Notification n = buildCountdown(app, snap);
        synchronized (TICKS) {
            if (tickTask != self || !TICKS.epochMatches(token)) return;
            RestState cur = liveState;
            long now = System.currentTimeMillis();
            if (cur == null || !TICKS.mayPost(token, cur.running, cur.endAt, now)) return;
            if (cur.endAt != snap.endAt || cur.totalSec != snap.totalSec) {
                tickPending = true;
                ticks().postDelayed(self, RestProgress.TICK_MS);
                return;
            }
            try {
                NotificationManager nm = (NotificationManager) app.getSystemService(Context.NOTIFICATION_SERVICE);
                nm.notify(ID_COUNT, n);
            } catch (SecurityException ignored) {}
            if (tickTask == self && TICKS.epochMatches(token)) {
                tickPending = true;
                ticks().postDelayed(self, RestProgress.TICK_MS);
            }
        }
    }

    private static void removeTickLocked() {
        if (tickHandler != null && tickTask != null) tickHandler.removeCallbacks(tickTask);
        tickTask = null;
        tickPending = false;
    }

    private static Handler ticks() {
        if (tickHandler == null) tickHandler = new Handler(Looper.getMainLooper());
        return tickHandler;
    }
}
