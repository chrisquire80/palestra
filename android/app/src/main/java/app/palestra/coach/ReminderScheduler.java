package app.palestra.coach;

import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;

import org.json.JSONArray;
import org.json.JSONObject;

/** Promemoria della PWA (Allenamento e Pesata) via AlarmManager, anche a app chiusa. */
final class ReminderScheduler {
    static final String PREFS = "reminders";
    static final String CH = "palestra_reminders_v1";
    static final String ACTION_TRAIN = "app.palestra.coach.REMIND_TRAINING";
    static final String ACTION_WEIGH = "app.palestra.coach.REMIND_WEIGH";
    static final int ID_TRAIN = 7201;
    static final int ID_WEIGH = 7202;

    private ReminderScheduler() {}

    static void ensureChannel(Context ctx) {
        NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
        NotificationChannel ch = new NotificationChannel(CH, "Promemoria", NotificationManager.IMPORTANCE_HIGH);
        ch.setDescription("Allenamento e pesata all’orario scelto in Palestra.");
        ch.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        ch.enableVibration(true);
        nm.createNotificationChannel(ch);
    }

    static void apply(Context ctx, String json) {
        if (json == null) return;
        if (json.length() > 4000) json = json.substring(0, 4000);
        SharedPreferences p = ctx.getApplicationContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        if (json.equals(p.getString("cfg", ""))) return;
        p.edit().putString("cfg", json).apply();
        reschedule(ctx);
    }

    static void reschedule(Context ctx) {
        Context app = ctx.getApplicationContext();
        ensureChannel(app);
        cancel(app, ACTION_TRAIN, 21);
        cancel(app, ACTION_WEIGH, 22);
        String raw = app.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString("cfg", "");
        if (raw == null || raw.isEmpty()) return;
        try {
            JSONObject o = new JSONObject(raw);
            long now = System.currentTimeMillis();
            JSONObject training = o.optJSONObject("training");
            if (training != null && training.optBoolean("enabled")) {
                int[] days = ints(training.optJSONArray("days"));
                int[] hm = hm(training.optString("time", "18:30"));
                long at = ReminderTimes.next(days, hm[0], hm[1], now);
                if (at > 0) schedule(app, ACTION_TRAIN, 21, at);
            }
            JSONObject weigh = o.optJSONObject("weighIn");
            if (weigh != null && weigh.optBoolean("enabled")) {
                int[] days = "weekly".equals(weigh.optString("freq"))
                        ? new int[]{clampDay(weigh.optInt("day", 1))}
                        : new int[]{1, 2, 3, 4, 5, 6, 7};
                int[] hm = hm(weigh.optString("time", "07:30"));
                long at = ReminderTimes.next(days, hm[0], hm[1], now);
                if (at > 0) schedule(app, ACTION_WEIGH, 22, at);
            }
        } catch (Exception ignored) {}
    }

    static void onFired(Context ctx, String action) {
        Context app = ctx.getApplicationContext();
        ensureChannel(app);
        String suggested = "A";
        try {
            JSONObject o = new JSONObject(app.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString("cfg", "{}"));
            suggested = o.optString("suggested", "A");
            if (suggested.length() > 8) suggested = suggested.substring(0, 8);
        } catch (Exception ignored) {}
        String title = app.getString(R.string.app_name) + (ACTION_WEIGH.equals(action) ? " · Pesata" : " · Allenamento");
        String body = ACTION_WEIGH.equals(action)
                ? "Ora della pesata."
                : ("È ora di allenarti. Tocca la scheda " + suggested + ".");
        int id = ACTION_WEIGH.equals(action) ? ID_WEIGH : ID_TRAIN;
        Intent open = new Intent(app, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent pi = PendingIntent.getActivity(app, 40 + id, open, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        Notification n = new Notification.Builder(app, CH)
                .setSmallIcon(R.drawable.ic_stat_timer)
                .setContentTitle(title)
                .setContentText(body)
                .setContentIntent(pi)
                .setAutoCancel(true)
                .setCategory(Notification.CATEGORY_REMINDER)
                .setVisibility(Notification.VISIBILITY_PUBLIC)
                .setColor(app.getColor(R.color.notif_accent))
                .build();
        try {
            NotificationManager nm = (NotificationManager) app.getSystemService(Context.NOTIFICATION_SERVICE);
            nm.notify(id, n);
        } catch (SecurityException ignored) {}
        reschedule(app);
    }

    static boolean canExact(Context ctx) {
        if (Build.VERSION.SDK_INT < 31) return true;
        AlarmManager am = (AlarmManager) ctx.getSystemService(Context.ALARM_SERVICE);
        return am != null && am.canScheduleExactAlarms();
    }

    private static void schedule(Context ctx, String action, int req, long at) {
        AlarmManager am = (AlarmManager) ctx.getSystemService(Context.ALARM_SERVICE);
        if (am == null) return;
        PendingIntent pi = pending(ctx, action, req);
        try {
            if (Build.VERSION.SDK_INT < 31 || am.canScheduleExactAlarms()) {
                am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi);
            } else {
                am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi);
            }
        } catch (SecurityException e) {
            try { am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi); } catch (Exception ignored) {}
        }
    }

    private static void cancel(Context ctx, String action, int req) {
        AlarmManager am = (AlarmManager) ctx.getSystemService(Context.ALARM_SERVICE);
        if (am != null) am.cancel(pending(ctx, action, req));
    }

    private static PendingIntent pending(Context ctx, String action, int req) {
        Intent i = new Intent(ctx, ReminderReceiver.class).setAction(action);
        return PendingIntent.getBroadcast(ctx, req, i, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }

    private static int[] ints(JSONArray arr) {
        if (arr == null) return new int[0];
        int n = 0;
        int[] tmp = new int[arr.length()];
        for (int i = 0; i < arr.length(); i++) {
            int d = arr.optInt(i, 0);
            if (d >= 1 && d <= 7) tmp[n++] = d;
        }
        int[] out = new int[n];
        System.arraycopy(tmp, 0, out, 0, n);
        return out;
    }

    private static int clampDay(int d) {
        return d >= 1 && d <= 7 ? d : 1;
    }

    private static int[] hm(String time) {
        int h = 18, m = 30;
        try {
            String[] bits = time.split(":");
            h = Integer.parseInt(bits[0]);
            m = Integer.parseInt(bits[1]);
        } catch (Exception ignored) {}
        if (h < 0 || h > 23) h = 18;
        if (m < 0 || m > 59) m = 0;
        return new int[]{h, m};
    }
}
