package app.palestra.coach;

import android.content.Context;
import android.content.SharedPreferences;

import org.json.JSONException;
import org.json.JSONObject;

/** Stato del recupero, persistito: sopravvive alla morte del processo (alarm e azioni delle notifiche lo rileggono). */
final class RestState {
    boolean running;
    boolean done;
    long endAt;
    int totalSec;
    String label = "";
    String mode = "tapping";
    float vol = 0.9f;
    long updatedAt;

    private static final String PREFS = "rest";

    static RestState load(Context ctx) {
        SharedPreferences p = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        RestState s = new RestState();
        s.running = p.getBoolean("running", false);
        s.done = p.getBoolean("done", false);
        s.endAt = p.getLong("endAt", 0);
        s.totalSec = p.getInt("totalSec", 0);
        s.label = p.getString("label", "");
        s.mode = p.getString("mode", "tapping");
        s.vol = p.getFloat("vol", 0.9f);
        s.updatedAt = p.getLong("updatedAt", 0);
        return s;
    }

    void save(Context ctx) {
        updatedAt = System.currentTimeMillis();
        ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
                .putBoolean("running", running).putBoolean("done", done)
                .putLong("endAt", endAt).putInt("totalSec", totalSec)
                .putString("label", label).putString("mode", mode)
                .putFloat("vol", vol).putLong("updatedAt", updatedAt).apply();
    }

    /** Copia dei campi: il tick costruisce la notifica da questa, non dall'oggetto che ±15s muta. */
    RestState copy() {
        RestState c = new RestState();
        c.running = running;
        c.done = done;
        c.endAt = endAt;
        c.totalSec = totalSec;
        c.label = label;
        c.mode = mode;
        c.vol = vol;
        c.updatedAt = updatedAt;
        return c;
    }

    String toJson() {
        try {
            JSONObject o = new JSONObject();
            o.put("running", running);
            o.put("done", done);
            o.put("endAt", endAt);
            o.put("total", totalSec);
            o.put("label", label);
            o.put("updatedAt", updatedAt);
            return o.toString();
        } catch (JSONException e) {
            return "{}";
        }
    }
}
