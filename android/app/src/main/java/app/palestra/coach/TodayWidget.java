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
import java.time.ZoneId;
import java.time.ZonedDateTime;
import java.util.Date;
import java.util.Locale;

/** Widget Home: recupero con controlli rapidi oppure scheda di oggi, progresso settimanale, streak e livello. */
public class TodayWidget extends AppWidgetProvider {
    @Override
    public void onUpdate(Context context, AppWidgetManager manager, int[] ids) {
        for (int id : ids) update(context, manager, id);
    }

    @Override
    public void onAppWidgetOptionsChanged(Context context, AppWidgetManager manager, int id, android.os.Bundle options) {
        update(context, manager, id);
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
        int ink = dark ? 0xFFF6F3EA : 0xFF16140F;
        int muted = dark ? 0xFFB4AF9F : 0xFF5A5448;
        int accent = dark ? 0xFFD4F05A : 0xFF2F6B10;
        int btnInk = dark ? 0xFF14170F : 0xFFFFFFFF;
        int stopInk = dark ? 0xFFFF9C94 : 0xFFB42318;

        WidgetSnapshot snap = WidgetSnapshot.load(ctx);
        RestState rest = RestState.load(ctx);
        long now = System.currentTimeMillis();
        boolean timing = WidgetChrono.showCountdown(rest.running, rest.endAt, now);

        String liveSession = SessionNotifier.activeSummary(ctx);
        String headline = timing ? "Recupero" : (!liveSession.isEmpty() ? "Allenamento" : snap.headline);
        String sub = timing
                ? (rest.label == null || rest.label.isEmpty() ? "In corso" : CountdownTitle.of(rest.label, 42))
                : (!liveSession.isEmpty() ? liveSession : snap.sub);
        String level = snap.level > 0 ? ("Livello " + snap.level + " · " + snap.levelName) : "Livello";
        int goal = Math.max(snap.goal, 1);
        int pct = snap.level > 0 ? Math.min(100, (int) Math.round(snap.week * 100.0 / goal)) : 0;
        String goalText = snap.level > 0
                ? (snap.week + "/" + goal + (snap.week >= goal ? " ✓" : ""))
                : "0/" + goal;
        String streakText;
        String xpText;
        if (snap.level > 0) {
            String weeks = snap.streak == 1 ? "1 settimana" : (snap.streak + " settimane");
            streakText = "🔥 " + weeks;
            xpText = itInt(snap.xp) + " XP";
        } else {
            streakText = "Prima sessione in attesa";
            xpText = "";
        }

        RemoteViews v = new RemoteViews(ctx.getPackageName(), R.layout.widget_today);
        v.setInt(R.id.widget_root, "setBackgroundResource", dark ? R.drawable.widget_bg_dark : R.drawable.widget_bg_light);
        v.setInt(R.id.widget_footer, "setBackgroundResource", dark ? R.drawable.widget_footer_dark : R.drawable.widget_footer_light);
        v.setInt(R.id.widget_rest_btn, "setBackgroundResource", dark ? R.drawable.widget_btn_dark : R.drawable.widget_btn_light);
        int ctrlBg = dark ? R.drawable.widget_ctrl_dark : R.drawable.widget_ctrl_light;
        v.setInt(R.id.widget_focus_btn, "setBackgroundResource", ctrlBg);
        v.setInt(R.id.widget_btn_minus, "setBackgroundResource", ctrlBg);
        v.setInt(R.id.widget_btn_plus, "setBackgroundResource", ctrlBg);
        v.setInt(R.id.widget_btn_stop, "setBackgroundResource", ctrlBg);

        v.setTextColor(R.id.widget_kicker, accent);
        v.setTextColor(R.id.widget_headline, ink);
        v.setTextColor(R.id.widget_sub, muted);
        v.setTextColor(R.id.widget_balance, accent);
        v.setTextColor(R.id.widget_chrono, accent);
        v.setTextColor(R.id.widget_level, accent);
        v.setTextColor(R.id.widget_goal_badge, accent);
        v.setTextColor(R.id.widget_streak, muted);
        v.setTextColor(R.id.widget_xp, ink);
        v.setTextColor(R.id.widget_focus_btn, ink);
        v.setTextColor(R.id.widget_rest_btn, btnInk);
        v.setTextColor(R.id.widget_btn_minus, ink);
        v.setTextColor(R.id.widget_btn_plus, ink);
        v.setTextColor(R.id.widget_btn_stop, stopInk);

        v.setTextViewText(R.id.widget_headline, headline);
        v.setTextViewText(R.id.widget_sub, sub);
        String balanceLabel = applyBalance(v, snap, muted, accent, stopInk);
        v.setTextViewText(R.id.widget_level, level);
        v.setTextViewText(R.id.widget_goal_badge, goalText);
        v.setTextViewText(R.id.widget_streak, streakText);
        v.setTextViewText(R.id.widget_xp, xpText);
        int heightDp = 0;
        try {
            android.os.Bundle options = mgr.getAppWidgetOptions(id);
            if (options != null) heightDp = options.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT, 0);
        } catch (Exception ignored) {}
        boolean showProgress = WidgetFit.showProgress(heightDp, timing);
        boolean showMeta = WidgetFit.showMeta(heightDp, timing);
        v.setViewVisibility(R.id.widget_week_progress, (dark && showProgress) ? View.VISIBLE : View.GONE);
        v.setViewVisibility(R.id.widget_week_progress_light, (!dark && showProgress) ? View.VISIBLE : View.GONE);
        v.setViewVisibility(R.id.widget_footer_meta, showMeta ? View.VISIBLE : View.GONE);
        v.setProgressBar(dark ? R.id.widget_week_progress : R.id.widget_week_progress_light, 100, pct, false);

        if (timing) {
            long base = WidgetChrono.countdownBase(SystemClock.elapsedRealtime(), now, rest.endAt);
            v.setViewVisibility(R.id.widget_timer_controls, View.VISIBLE);
            v.setViewVisibility(R.id.widget_rest_btn, View.GONE);
            v.setChronometer(R.id.widget_chrono, base, null, true);
            v.setChronometerCountDown(R.id.widget_chrono, true);

            v.setOnClickPendingIntent(R.id.widget_btn_minus, restBroadcast(ctx, 33, RestNotifier.ACTION_MINUS));
            v.setOnClickPendingIntent(R.id.widget_btn_plus, restBroadcast(ctx, 34, RestNotifier.ACTION_PLUS));
            v.setOnClickPendingIntent(R.id.widget_btn_stop, restBroadcast(ctx, 31, RestNotifier.ACTION_STOP));
        } else {
            v.setChronometer(R.id.widget_chrono, SystemClock.elapsedRealtime(), null, false);
            v.setViewVisibility(R.id.widget_timer_controls, View.GONE);
            v.setViewVisibility(R.id.widget_rest_btn, View.VISIBLE);
            int defSec = RestPrefs.seconds(ctx);
            v.setTextViewText(R.id.widget_rest_btn, "▶ " + defSec + "s");
            v.setOnClickPendingIntent(R.id.widget_rest_btn, restBroadcast(ctx, 32, RestNotifier.ACTION_START_DEFAULT));
        }

        String desc = headline + ". " + sub + ". " + (balanceLabel.isEmpty() ? "" : balanceLabel + ". ") + level + ". " + streakText + " " + xpText;
        if (timing) desc = "Recupero, fine alle " + new SimpleDateFormat("HH:mm", Locale.ITALY).format(new Date(rest.endAt)) + ". " + desc;
        v.setContentDescription(R.id.widget_root, desc);

        Intent openFocus = new Intent(ctx, MainActivity.class)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP)
                .putExtra(MainActivity.EXTRA_OPEN_FOCUS, true);
        PendingIntent focusPi = PendingIntent.getActivity(ctx, 35, openFocus, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        v.setOnClickPendingIntent(R.id.widget_focus_btn, focusPi);

        Intent open = new Intent(ctx, MainActivity.class).setAction(Intent.ACTION_MAIN)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP)
                .putExtra(MainActivity.EXTRA_OPEN_BALANCE, true);
        PendingIntent pi = PendingIntent.getActivity(ctx, 30, open, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        v.setOnClickPendingIntent(R.id.widget_root, pi);
        v.setOnClickPendingIntent(R.id.widget_balance, pi);
        mgr.updateAppWidget(id, v);
    }

    private static String applyBalance(RemoteViews v, WidgetSnapshot snap, int muted, int good, int bad) {
        if (!snap.hasSoFar) {
            v.setViewVisibility(R.id.widget_balance, View.GONE);
            return "";
        }
        ZonedDateTime now = ZonedDateTime.now(ZoneId.of("Europe/Rome"));
        String today = now.toLocalDate().toString();
        v.setViewVisibility(R.id.widget_balance, View.VISIBLE);
        if (!today.equals(snap.soFarDate)) {
            v.setTextViewText(R.id.widget_balance, "Apri l’app per oggi");
            v.setTextColor(R.id.widget_balance, muted);
            return "Apri l’app per oggi";
        }
        int minute = now.getHour() * 60 + now.getMinute();
        boolean scheduled = snap.mealMin != null && snap.mealMin.length > 0;
        BalanceSoFar.Result r = BalanceSoFar.compute(
                snap.hasPlan, snap.plan, snap.delta, snap.resting, snap.activity,
                scheduled ? snap.mealMin : null, scheduled ? snap.mealKcal : null,
                minute, snap.goalMode, snap.goalTarget);
        if (!r.hasBalance) {
            v.setTextViewText(R.id.widget_balance, "Senza piano");
            v.setTextColor(R.id.widget_balance, muted);
            return "Senza piano";
        }
        // A scheduled meal is not evidence that it was eaten. Report a
        // partial log without judging it against a daily nutrition target.
        String label = snap.confirmedKcal >= 0
                ? "Registrate " + itInt(snap.confirmedKcal) + " kcal · " + snap.confirmedCount + "/" + snap.plannedCount + " pasti"
                : r.label.replace("Bilancio oggi", "Stima oggi");
        v.setTextViewText(R.id.widget_balance, label);
        v.setTextColor(R.id.widget_balance, muted);
        return label;
    }

    private static PendingIntent restBroadcast(Context ctx, int reqCode, String action) {
        Intent i = new Intent(ctx, RestReceiver.class).setAction(action);
        return PendingIntent.getBroadcast(ctx, reqCode, i, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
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
