package app.palestra.coach;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.drawable.Icon;

import org.json.JSONObject;

/**
 * Notifica ongoing della sessione (esercizio e serie).
 * Mentre il recupero e' acceso non viene pubblicata: in evidenza resta il conto alla rovescia.
 * «Serie fatta», se c'e' una serie armata, e' un'altra notifica e non questa.
 */
final class SessionNotifier {
    static final String CH = "palestra_session_v1";
    static final int ID = 7103;
    private static final String PREFS = "session";

    private SessionNotifier() {}

    static void ensureChannel(Context ctx) {
        NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) return;
        NotificationChannel ch = new NotificationChannel(CH, ctx.getString(R.string.ch_session_name), NotificationManager.IMPORTANCE_DEFAULT);
        ch.setDescription(ctx.getString(R.string.ch_session_desc));
        ch.setSound(null, null);
        ch.enableVibration(false);
        ch.setShowBadge(false);
        ch.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        nm.createNotificationChannel(ch);
    }

    static void apply(Context ctx, String json) {
        boolean active = false;
        String exercise = "";
        int set = 0;
        int of = 0;
        boolean save = false;
        try {
            JSONObject o = new JSONObject(json == null || json.isEmpty() ? "{}" : json);
            active = o.optBoolean("active", false);
            exercise = o.optString("exercise", "");
            set = o.optInt("set", 0);
            of = o.optInt("of", 0);
            save = o.optBoolean("save", false);
        } catch (Exception ignored) {}
        if (exercise.length() > 40) exercise = exercise.substring(0, 40);
        ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
                .putBoolean("active", active)
                .putString("exercise", exercise)
                .putInt("set", set)
                .putInt("of", of)
                .putBoolean("save", save)
                .putLong("updatedAt", System.currentTimeMillis())
                .apply();
        render(ctx);
        try { TodayWidget.updateAll(ctx); } catch (Exception ignored) {}
    }

    /** Riga live della sessione attiva (per il Widget Home), oppure "" se nessuna sessione e' aperta. */
    static String activeSummary(Context ctx) {
        SharedPreferences p = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        boolean active = p.getBoolean("active", false);
        long updatedAt = p.getLong("updatedAt", 0);
        if (!active || (System.currentTimeMillis() - updatedAt) > SessionCopy.FRESH_MS) return "";
        return SessionCopy.line(p.getString("exercise", ""), p.getInt("set", 0), p.getInt("of", 0), p.getBoolean("save", false));
    }

    /** Il recupero e' appena partito o appena finito: mostra o toglie la notifica di sessione. */
    static void onRestBoundary(Context ctx) {
        render(ctx);
    }

    static void render(Context ctx) {
        SharedPreferences p = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        boolean active = p.getBoolean("active", false);
        long updatedAt = p.getLong("updatedAt", 0);
        boolean rest = false;
        try {
            rest = RestState.load(ctx).running;
        } catch (Exception ignored) {}
        if (!SessionCopy.ownNotification(active, rest, updatedAt, System.currentTimeMillis())) {
            cancel(ctx);
            return;
        }
        ensureChannel(ctx);
        String line = SessionCopy.line(p.getString("exercise", ""), p.getInt("set", 0), p.getInt("of", 0), p.getBoolean("save", false));
        long left = updatedAt + SessionCopy.FRESH_MS - System.currentTimeMillis();
        if (left < 60_000L) left = 60_000L;
        int defSec = RestPrefs.seconds(ctx);
        Intent restIntent = new Intent(ctx, RestReceiver.class).setAction(RestNotifier.ACTION_START_DEFAULT);
        PendingIntent restPi = PendingIntent.getBroadcast(ctx, 22, restIntent, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        Notification.Action restAction = new Notification.Action.Builder(
                Icon.createWithResource(ctx, R.drawable.ic_stat_timer),
                "▶ " + defSec + "s",
                restPi
        ).build();
        Notification n = new Notification.Builder(ctx, CH)
                .setSmallIcon(R.drawable.ic_stat_timer)
                .setContentTitle(ctx.getString(R.string.app_name) + " · " + ctx.getString(R.string.ch_session_name))
                .setContentText(line)
                .setOngoing(true)
                .setOnlyAlertOnce(true)
                .setLocalOnly(true)
                .setAutoCancel(false)
                .setCategory(Notification.CATEGORY_PROGRESS)
                .setVisibility(Notification.VISIBILITY_PUBLIC)
                .setColor(ctx.getColor(R.color.notif_accent))
                .setContentIntent(openSession(ctx))
                .addAction(restAction)
                .setTimeoutAfter(left)
                .setShowWhen(false)
                .build();
        NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
        try {
            if (nm != null) nm.notify(ID, n);
        } catch (SecurityException ignored) {}
    }

    static void cancel(Context ctx) {
        NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
        try {
            if (nm != null) nm.cancel(ID);
        } catch (Exception ignored) {}
    }

    private static PendingIntent openSession(Context ctx) {
        Intent i = new Intent(ctx, MainActivity.class)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP)
                .putExtra(MainActivity.EXTRA_OPEN_SESSION, true)
                .putExtra(MainActivity.EXTRA_OPEN_FOCUS, true);
        return PendingIntent.getActivity(ctx, 21, i, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }
}
