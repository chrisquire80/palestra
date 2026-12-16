package app.palestra.coach;

import android.content.Context;

import org.json.JSONArray;
import org.json.JSONObject;

/** Istantanea che la PWA calcola dal Log (scheda, streak, livello). Nessun token. */
final class WidgetSnapshot {
    String headline = "Palestra";
    String sub = "Apri l’app per vedere scheda, streak e livello";
    int level;
    String levelName = "";
    int xp;
    int streak;
    int week;
    int goal;
    boolean hasSoFar;
    String soFarDate = "";
    boolean hasPlan;
    int plan;
    int delta;
    int resting;
    int activity;
    int confirmedKcal = -1;
    int confirmedCount;
    int plannedCount;
    int[] mealMin = new int[0];
    int[] mealKcal = new int[0];
    String goalMode = "cut";
    int goalTarget = -400;

    private static final String PREFS = "widget";

    static WidgetSnapshot load(Context ctx) {
        WidgetSnapshot s = new WidgetSnapshot();
        String raw = ctx.getApplicationContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString("json", "");
        if (raw == null || raw.isEmpty()) return s;
        try {
            JSONObject o = new JSONObject(raw);
            s.headline = clip(o.optString("headline", s.headline), 60);
            s.sub = clip(o.optString("sub", s.sub), 90);
            s.level = Math.max(0, o.optInt("level", 0));
            s.levelName = clip(o.optString("levelName", ""), 24);
            s.xp = Math.max(0, o.optInt("xp", 0));
            s.streak = Math.max(0, o.optInt("streak", 0));
            s.week = Math.max(0, o.optInt("week", 0));
            s.goal = Math.max(0, o.optInt("goal", 0));
            JSONObject so = o.optJSONObject("soFar");
            if (so != null) {
                s.hasSoFar = true;
                s.soFarDate = clip(so.optString("date", ""), 10);
                s.hasPlan = so.has("plan") && !so.isNull("plan");
                s.plan = so.optInt("plan", 0);
                s.delta = so.optInt("delta", 0);
                s.resting = Math.max(0, so.optInt("rest", 0));
                s.activity = Math.max(0, so.optInt("activity", 0));
                s.confirmedKcal = so.optInt("confirmedKcal", -1);
                s.confirmedCount = Math.max(0, so.optInt("confirmedCount", 0));
                s.plannedCount = Math.max(0, so.optInt("plannedCount", 0));
                s.goalMode = so.optString("goal", "cut");
                s.goalTarget = so.optInt("target", -400);
                JSONArray meals = so.optJSONArray("meals");
                if (meals != null && meals.length() > 0) {
                    int n = Math.min(12, meals.length());
                    s.mealMin = new int[n];
                    s.mealKcal = new int[n];
                    for (int i = 0; i < n; i++) {
                        JSONObject row = meals.optJSONObject(i);
                        if (row == null) continue;
                        s.mealMin[i] = row.optInt("m", -1);
                        s.mealKcal[i] = Math.max(0, row.optInt("k", 0));
                    }
                }
            }
        } catch (Exception ignored) {}
        return s;
    }

    static void save(Context ctx, String json) {
        if (json == null) return;
        if (json.length() > 4000) json = json.substring(0, 4000);
        Context app = ctx.getApplicationContext();
        String prev = app.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString("json", "");
        if (json.equals(prev)) return;
        app.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString("json", json).apply();
        TodayWidget.updateAll(app);
    }

    private static String clip(String s, int max) {
        if (s == null) return "";
        s = s.trim();
        return s.length() > max ? s.substring(0, max) : s;
    }
}
