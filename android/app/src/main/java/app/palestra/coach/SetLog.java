package app.palestra.coach;

import android.content.Context;
import android.content.SharedPreferences;
import android.os.PowerManager;

import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Serie pronta per «Serie fatta» sul blocco schermo. Il token resta solo in queste preferenze
 * private, mai nel JSON letto dalla pagina e mai nei log. La scrittura usa saveSession con lo
 * stesso requestId anche se il tasto viene premuto due volte.
 */
final class SetLog {
    private static final String PREFS = "setlog";
    private static final Object LOCK = new Object();
    private static String executingRequest = ""; // guarded by LOCK, independent of persisted crash state

    private SetLog() {}

    static boolean armReady(Context ctx, String json, String token) {
        if (json == null || token == null || token.isEmpty()) return false;
        try {
            JSONObject o = new JSONObject(json);
            String requestId = o.optString("requestId", "");
            String clientId = o.optString("clientId", "");
            String date = o.optString("date", "");
            String workout = o.optString("workout", "");
            String name = clip(o.optString("name", ""), 80);
            int serie = o.optInt("serie", 0);
            if (!requestId.matches("[A-Za-z0-9._:-]{8,80}")) return false;
            if (!clientId.matches("[A-Za-z0-9._:-]{4,40}")) return false;
            if (!date.matches("\\d{4}-\\d{2}-\\d{2}")) return false;
            if (workout.isEmpty() || workout.length() > 8 || serie < 1 || serie > 99) return false;
            if (name.isEmpty() || o.optBoolean("done", false) || !today().equals(date)) return false;
            synchronized (LOCK) {
                SharedPreferences p = prefs(ctx);
                reapInterrupted(p);
                if (SENDING(p)) return false;
                if (isAlreadyLogged(p, clientId)) return false;
                p.edit()
                        .putString("p_request", requestId)
                        .putString("p_client", clientId)
                        .putString("p_date", date)
                        .putString("p_workout", workout)
                        .putString("p_name", name)
                        .putInt("p_serie", serie)
                        .putString("p_reps", clip(o.optString("reps", ""), 24))
                        .putString("p_kg", clip(o.optString("kg", ""), 24))
                        .putString("p_rir", clip(o.optString("rir", ""), 24))
                        .putString("p_note", clip(o.optString("note", ""), 300))
                        .putInt("p_goal", Math.max(0, Math.min(7, o.optInt("weeklyGoal", 0))))
                        .putBoolean("p_ready", true)
                        .putString("p_status", SetLogMachine.ARMED)
                        .putLong("p_sending", 0)
                        .putString("p_token", token)
                        .apply();
            }
            RestNotifier.refreshSetDone(ctx);
            return true;
        } catch (Exception ignored) { return false; }
    }

    static void clearLegacyAction(Context ctx) {
        synchronized (LOCK) {
            SharedPreferences p = prefs(ctx);
            if (p.getBoolean("p_ready", false)) return;
            if (SetLogMachine.ARMED.equals(p.getString("p_status", ""))) clearPending(p);
            RestNotifier.cancelSetDone(ctx);
        }
    }

    static void clearReady(Context ctx) {
        synchronized (LOCK) {
            SharedPreferences p = prefs(ctx);
            if (p.getBoolean("p_ready", false) && SetLogMachine.ARMED.equals(p.getString("p_status", ""))) {
                clearPending(p);
            }
            RestNotifier.cancelSetDone(ctx);
        }
    }

    private static boolean isAlreadyLogged(SharedPreferences p, String clientId) {
        // Keep a receipt until Web consumes it. Do not let a stale render overwrite it.
        try {
            JSONArray done = new JSONArray(p.getString("done", "[]"));
            for (int i = 0; i < done.length(); i++) {
                JSONObject item = done.optJSONObject(i);
                if (item != null && clientId.equals(item.optString("clientId"))) return true;
            }
        } catch (Exception ignored) {}
        return false;
    }

    private static void reapInterrupted(SharedPreferences p) {
        if (SENDING(p) && executingRequest.isEmpty()
                && System.currentTimeMillis() - p.getLong("p_sending", 0) >= SetLogMachine.SENDING_STALE_MS) {
            movePendingToDone(p, "error", false, "Invio interrotto");
            clearPending(p);
        }
    }

    static String today() {
        java.text.SimpleDateFormat f = new java.text.SimpleDateFormat("yyyy-MM-dd", java.util.Locale.US);
        f.setTimeZone(java.util.TimeZone.getTimeZone("Europe/Rome"));
        return f.format(new java.util.Date());
    }

    /** Toglie la serie armata se non c'e' gia' una scrittura in corso. */
    static boolean release(Context ctx, String clientId) {
        synchronized (LOCK) {
            SharedPreferences p = prefs(ctx);
            String armedClient = p.getString("p_client", "");
            if (armedClient.isEmpty()) {
                // Older versions could leave a visible action with no armed series.
                RestNotifier.cancelSetDone(ctx);
                return true;
            }
            if (!armedClient.equals(clientId)) return true;
            if (!executingRequest.isEmpty() || !machine(p).canRelease(System.currentTimeMillis())) return false;
            clearPending(p);
            // Do not rely on refreshing the countdown: it may be changing on another thread.
            RestNotifier.cancelSetDone(ctx);
            return true;
        }
    }

    static void clearArmed(Context ctx) {
        boolean tell = false;
        synchronized (LOCK) {
            SharedPreferences p = prefs(ctx);
            String st = p.getString("p_status", SetLogMachine.NONE);
            if (SetLogMachine.SENDING.equals(st)
                    || (p.getBoolean("p_ready", false) && SetLogMachine.ARMED.equals(st))) return;
            if (SetLogMachine.ERROR.equals(st)) {
                movePendingToDone(p, "error", false, p.getString("p_error", "Registrazione non riuscita"));
                tell = true;
            } else if (SetLogMachine.OK.equals(st)) {
                tell = true;
            }
            if (!SetLogMachine.NONE.equals(st)) clearPending(p);
        }
        if (tell) MainActivity.notifyJs("palestraSetLogged", null);
    }

    /** Nome, serie e carico per le notifiche. Il token non esce da queste preferenze. */
    static Face face(Context ctx) {
        synchronized (LOCK) {
            return readFace(prefs(ctx));
        }
    }

    /** Serializes notify with release/ack, so an old face cannot be posted after cancellation. */
    static void withNotificationFace(Context ctx, java.util.function.Consumer<Face> publish) {
        synchronized (LOCK) {
            publish.accept(readFace(prefs(ctx)));
        }
    }

    private static Face readFace(SharedPreferences p) {
        return new Face(p.getString("p_status", SetLogMachine.NONE), p.getString("p_name", ""),
                p.getInt("p_serie", 0), p.getString("p_reps", ""), p.getString("p_kg", ""), p.getString("p_rir", ""),
                p.getString("p_request", ""), p.getBoolean("p_ready", false), p.getString("p_date", ""));
    }

    static final class Face {
        final String status;
        final String name;
        final int serie;
        final String reps;
        final String kg;
        final String rir;
        final String requestId;

        final boolean readyMode;
        final String date;

        Face(String status, String name, int serie, String reps, String kg, String rir, String requestId,
             boolean readyMode, String date) {
            this.status = status == null || status.isEmpty() ? SetLogMachine.NONE : status;
            this.name = name == null ? "" : name;
            this.serie = serie;
            this.reps = reps == null ? "" : reps;
            this.kg = kg == null ? "" : kg;
            this.rir = rir == null ? "" : rir;
            this.requestId = requestId == null ? "" : requestId;
            this.readyMode = readyMode;
            this.date = date;
        }
    }

    static String statusJson(Context ctx) {
        synchronized (LOCK) {
            try {
                SharedPreferences p = prefs(ctx);
                reapInterrupted(p);
                JSONObject root = new JSONObject();
                String st = p.getString("p_status", SetLogMachine.NONE);
                if (!SetLogMachine.NONE.equals(st) && !p.getString("p_client", "").isEmpty()) {
                    root.put("pending", pendingJson(p));
                }
                root.put("done", new JSONArray(p.getString("done", "[]")));
                return root.toString();
            } catch (Exception e) {
                return "{\"done\":[]}";
            }
        }
    }

    static void ack(Context ctx, String clientId) {
        if (clientId == null || clientId.isEmpty()) return;
        synchronized (LOCK) {
            try {
                SharedPreferences p = prefs(ctx);
                JSONArray src = new JSONArray(p.getString("done", "[]"));
                JSONArray next = new JSONArray();
                for (int i = 0; i < src.length(); i++) {
                    JSONObject o = src.optJSONObject(i);
                    if (o == null || clientId.equals(o.optString("clientId"))) continue;
                    next.put(o);
                }
                p.edit().putString("done", next.toString()).apply();
                if (clientId.equals(p.getString("p_client", "")) && SetLogMachine.OK.equals(p.getString("p_status", ""))) {
                    clearPending(p);
                    RestNotifier.cancelSetDone(ctx);
                }
            } catch (Exception ignored) {}
        }
    }

    /** Dal tasto della notifica. Non parte una seconda richiesta se la prima e' riuscita o e' ancora in corso. */
    static void onAction(Context ctx, String expectedRequest) {
        final Context app = ctx.getApplicationContext();
        String body;
        String token;
        synchronized (LOCK) {
            SharedPreferences p = prefs(app);
            SetLogMachine m = machine(p);
            RestState rest = RestState.load(app);
            long now = System.currentTimeMillis();
            if (!SetDoneCopy.canOfferReady(m.status, p.getBoolean("p_ready", false),
                    p.getString("p_date", ""), today(), rest.running, rest.endAt, now)) return;
            if (!executingRequest.isEmpty() || !m.onNotificationTap(expectedRequest, now)) return;
            p.edit().putString("p_status", SetLogMachine.SENDING).putLong("p_sending", m.sendingAt).apply();
            token = p.getString("p_token", "");
            if (token == null || token.isEmpty()) {
                p.edit().putString("p_status", SetLogMachine.ERROR).apply();
                movePendingToDone(p, "error", false, "Manca la configurazione");
                clearPending(p);
                RestNotifier.refreshSetDone(app);
                MainActivity.notifyJs("palestraSetLogged", null);
                return;
            }
            body = GasBodies.saveSession(token, p.getString("p_request", ""), p.getString("p_date", ""),
                    p.getString("p_workout", ""), p.getString("p_name", ""), p.getString("p_client", ""),
                    p.getInt("p_serie", 1), p.getString("p_reps", ""), p.getString("p_kg", ""),
                    p.getString("p_rir", ""), p.getString("p_note", ""), p.getInt("p_goal", 0), false);
            executingRequest = expectedRequest;
        }
        RestNotifier.refreshSetDone(app);
        PowerManager.WakeLock wl = null;
        try {
            PowerManager pm = (PowerManager) app.getSystemService(Context.POWER_SERVICE);
            if (pm != null) {
                try {
                    wl = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "palestra:setlog");
                    wl.setReferenceCounted(false);
                    wl.acquire(45000L);
                } catch (RuntimeException ignored) {}
            }
            GasClient.Reply reply = GasClient.post(body);
            synchronized (LOCK) {
                SharedPreferences p = prefs(app);
                if (!expectedRequest.equals(p.getString("p_request", "")) || !SetLogMachine.SENDING.equals(p.getString("p_status", ""))) return;
                if (reply.ok) {
                    p.edit().putString("p_status", SetLogMachine.OK).remove("p_token").apply();
                    movePendingToDone(p, "ok", reply.replayed, "");
                } else {
                    String err = reply.needsConfirm ? "Conferma nell’app" : (reply.error.isEmpty() ? "Registrazione non riuscita" : reply.error);
                    // On failure the Web can durably accept the same request; no stale retry action.
                    movePendingToDone(p, "error", false, strip(err, p.getString("p_token", "")));
                    clearPending(p);
                }
            }
        } finally {
            synchronized (LOCK) {
                if (expectedRequest.equals(executingRequest)) executingRequest = "";
            }
            if (wl != null) try { wl.release(); } catch (Exception ignored) {}
            RestNotifier.refreshSetDone(app);
            MainActivity.notifyJs("palestraSetLogged", null);
        }
    }

    private static boolean SENDING(SharedPreferences p) {
        return SetLogMachine.SENDING.equals(p.getString("p_status", ""));
    }

    private static SetLogMachine machine(SharedPreferences p) {
        SetLogMachine m = new SetLogMachine();
        m.status = p.getString("p_status", SetLogMachine.NONE);
        m.requestId = p.getString("p_request", "");
        m.sendingAt = p.getLong("p_sending", 0);
        return m;
    }

    private static JSONObject pendingJson(SharedPreferences p) throws Exception {
        JSONObject o = new JSONObject();
        o.put("status", p.getString("p_status", SetLogMachine.NONE));
        o.put("requestId", p.getString("p_request", ""));
        o.put("clientId", p.getString("p_client", ""));
        o.put("date", p.getString("p_date", ""));
        o.put("workout", p.getString("p_workout", ""));
        o.put("name", p.getString("p_name", ""));
        o.put("serie", p.getInt("p_serie", 0));
        o.put("reps", p.getString("p_reps", ""));
        o.put("kg", p.getString("p_kg", ""));
        o.put("rir", p.getString("p_rir", ""));
        o.put("note", p.getString("p_note", ""));
        o.put("weeklyGoal", p.getInt("p_goal", 0));
        return o;
    }

    private static void movePendingToDone(SharedPreferences p, String status, boolean replayed, String error) {
        try {
            if (p.getString("p_client", "").isEmpty()) return;
            JSONArray arr = new JSONArray(p.getString("done", "[]"));
            JSONObject o = pendingJson(p);
            o.put("status", status);
            o.put("replayed", replayed);
            if (error != null && !error.isEmpty()) o.put("error", error);
            arr.put(o);
            while (arr.length() > 20) {
                JSONArray cut = new JSONArray();
                for (int i = arr.length() - 20; i < arr.length(); i++) cut.put(arr.get(i));
                arr = cut;
            }
            p.edit().putString("done", arr.toString()).apply();
        } catch (Exception ignored) {}
    }

    private static void clearPending(SharedPreferences p) {
        p.edit()
                .remove("p_request").remove("p_client").remove("p_date").remove("p_workout")
                .remove("p_name").remove("p_serie").remove("p_reps").remove("p_kg")
                .remove("p_rir").remove("p_note").remove("p_goal").remove("p_token")
                .putString("p_status", SetLogMachine.NONE).putLong("p_sending", 0)
                .remove("p_error").remove("p_ready")
                .apply();
    }

    private static String strip(String msg, String token) {
        if (msg == null) return "";
        if (token != null && token.length() > 8) msg = msg.replace(token, "");
        if (msg.length() > 140) msg = msg.substring(0, 140);
        return msg;
    }

    private static String clip(String s, int max) {
        if (s == null) return "";
        s = s.trim();
        return s.length() > max ? s.substring(0, max) : s;
    }

    private static SharedPreferences prefs(Context ctx) {
        return ctx.getApplicationContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }
}
