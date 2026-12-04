package app.palestra.coach;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.res.Configuration;
import android.os.SystemClock;
import android.view.View;
import android.widget.RemoteViews;

import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;

/** Widget Home: recupero in corso oppure scheda di oggi, streak settimanale e livello. */
public class TodayWidget extends AppWidgetProvider {
    @Override
    public void onUpdate(Context context, AppWidgetManager manager, int[] ids) {
        for (int id : ids) update(context, manager, id);
    }

    static void updateAll(Context ctx) {
        Context app = ctx.getApplicationContext();
        AppWidgetManager mgr = AppWidgetManager.getInstance(app);
        int[] ids = mgr.getAppWidgetIds(new ComponentName(app, TodayWidget.class));
        for (int id : ids) update(app, mgr, id);
    }

    private static void update(Context ctx, AppWidgetManager mgr, int id) {
        boolean dark = (ctx.getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK)
                == Configuration.UI_MODE_NIGHT_YES;
        int bg = dark ? 0xFF1A1D16 : 0xFFFFFCF6;
        int ink = dark ? 0xFFF6F3EA : 0xFF16140F;
        int muted = dark ? 0xFFB4AF9F : 0xFF5A5448;
        int accent = dark ? 0xFFD4F05A : 0xFF2F6B10;

        WidgetSnapshot snap = WidgetSnapshot.load(ctx);
        RestState rest = RestState.load(ctx);
        long now = System.currentTimeMillis();
        boolean timing = WidgetChrono.showCountdown(rest.running, rest.endAt, now);

        String headline = timing ? "Recupero" : snap.headline;
        String sub = timing ? (rest.label == null || rest.label.isEmpty() ? "In corso" : rest.label) : snap.sub;
        String level = snap.level > 0 ? ("Livello " + snap.level + " · " + snap.levelName) : "Livello";
        String meta;
        if (snap.level > 0) {
            String weeks = snap.streak == 1 ? "1 settimana" : (snap.streak + " settimane");
            meta = "🔥 " + weeks + " · " + snap.week + "/" + Math.max(snap.goal, 1) + " · " + itInt(snap.xp) + " XP";
        } else {
            meta = "Streak e XP dopo la prima sessione";
        }

        RemoteViews v = new RemoteViews(ctx.getPackageName(), R.layout.widget_today);
        v.setInt(R.id.widget_root, "setBackgroundColor", bg);
        v.setTextColor(R.id.widget_kicker, accent);
        v.setTextColor(R.id.widget_headline, ink);
        v.setTextColor(R.id.widget_sub, muted);
        v.setTextColor(R.id.widget_chrono, accent);
        v.setTextColor(R.id.widget_level, accent);
        v.setTextColor(R.id.widget_meta, muted);
        v.setTextColor(R.id.widget_rest_btn, accent);
        v.setTextViewText(R.id.widget_headline, headline);
        v.setTextViewText(R.id.widget_sub, sub);
        v.setTextViewText(R.id.widget_level, level);
        v.setTextViewText(R.id.widget_meta, meta);
        if (timing) {
            // null = DateUtils.formatElapsedTime: mm:ss, oppure h:mm:ss solo oltre l'ora.
            long base = WidgetChrono.countdownBase(SystemClock.elapsedRealtime(), now, rest.endAt);
            v.setViewVisibility(R.id.widget_chrono, View.VISIBLE);
            v.setChronometer(R.id.widget_chrono, base, null, true);
            v.setChronometerCountDown(R.id.widget_chrono, true);
            v.setTextViewText(R.id.widget_rest_btn, "■ Ferma");
            Intent stopIntent = new Intent(ctx, RestReceiver.class).setAction(RestNotifier.ACTION_STOP);
            PendingIntent stopPi = PendingIntent.getBroadcast(ctx, 31, stopIntent, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
            v.setOnClickPendingIntent(R.id.widget_rest_btn, stopPi);
        } else {
            v.setChronometer(R.id.widget_chrono, SystemClock.elapsedRealtime(), null, false);
            v.setViewVisibility(R.id.widget_chrono, View.GONE);
            int defSec = RestPrefs.seconds(ctx);
            v.setTextViewText(R.id.widget_rest_btn, "▶ " + defSec + "s");
            Intent startIntent = new Intent(ctx, RestReceiver.class).setAction(RestNotifier.ACTION_START_DEFAULT);
            PendingIntent startPi = PendingIntent.getBroadcast(ctx, 32, startIntent, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
            v.setOnClickPendingIntent(R.id.widget_rest_btn, startPi);
        }
        String desc = headline + ". " + sub + ". " + level + ". " + meta;
        if (timing) desc = "Recupero, fine alle " + new SimpleDateFormat("HH:mm", Locale.ITALY).format(new Date(rest.endAt)) + ". " + desc;
        v.setContentDescription(R.id.widget_root, desc);

        Intent open = new Intent(ctx, MainActivity.class).setAction(Intent.ACTION_MAIN)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent pi = PendingIntent.getActivity(ctx, 30, open, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        v.setOnClickPendingIntent(R.id.widget_root, pi);
        mgr.updateAppWidget(id, v);
    }

    static String itInt(int n) {
        String s = Integer.toString(Math.abs(n));
        StringBuilder b = new StringBuilder();
        for (int i = 0; i < s.length(); i++) {
            if (i > 0 && (s.length() - i) % 3 == 0) b.append('.');
            b.append(s.charAt(i));
        }
        return n < 0 ? "-" + b : b.toString();
    }
}
