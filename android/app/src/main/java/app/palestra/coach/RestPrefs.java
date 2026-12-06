package app.palestra.coach;

import android.content.Context;

/** Durata e suono del recupero scelti nella PWA, usati dal riquadro e dalla scorciatoia. */
final class RestPrefs {
    private static final String PREFS = "restprefs";

    private RestPrefs() {}

    static void save(Context ctx, int seconds, String mode, float vol) {
        int s = seconds;
        if (s < 30) s = 30;
        if (s > 300) s = 300;
        s = Math.round(s / 15f) * 15;
        if (s < 30) s = 30;
        if (!"tapping".equals(mode) && !"beep".equals(mode) && !"off".equals(mode)) mode = "tapping";
        if (vol < 0.2f) vol = 0.2f;
        if (vol > 1f) vol = 1f;
        ctx.getApplicationContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
                .putInt("sec", s).putString("mode", mode).putFloat("vol", vol).apply();
    }

    static int seconds(Context ctx) {
        return ctx.getApplicationContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE).getInt("sec", 90);
    }

    static void setWatchOnly(Context ctx, boolean on) {
        ctx.getApplicationContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
                .putBoolean("watchOnly", on).apply();
    }

    static boolean isWatchOnly(Context ctx) {
        return ctx.getApplicationContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE)
                .getBoolean("watchOnly", false);
    }

    /** Avvia il recupero predefinito. Se uno e' gia' in corso non lo azzera. */
    static boolean startDefault(Context ctx) {
        Context app = ctx.getApplicationContext();
        RestState cur = RestState.load(app);
        if (cur.running && cur.endAt > System.currentTimeMillis() + 500) return false;
        android.content.SharedPreferences p = app.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        int sec = p.getInt("sec", 90);
        String mode = p.getString("mode", "tapping");
        float vol = p.getFloat("vol", 0.9f);
        RestNotifier.start(app, System.currentTimeMillis() + sec * 1000L, sec, "", mode, vol);
        return true;
    }
}
