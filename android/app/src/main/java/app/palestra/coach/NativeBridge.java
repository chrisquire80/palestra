package app.palestra.coach;

import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.webkit.JavascriptInterface;

/**
 * Ponte JS -> nativo, esposto come window.PalestraNative. Tutti i metodi arrivano su un thread del WebView.
 * Nessun token o dato personale passa di qui: solo orari di fine recupero, etichetta, suono e colori del tema.
 */
final class NativeBridge {
    static final int API_VERSION = 5;
    private final MainActivity activity;
    private final Context app;

    NativeBridge(MainActivity activity) {
        this.activity = activity;
        this.app = activity.getApplicationContext();
    }

    @JavascriptInterface
    public int version() { return API_VERSION; }

    @JavascriptInterface
    public void startRest(double endAtMs, int totalSec, String label, String mode, double vol) {
        activity.ensureNotificationPermission();
        RestNotifier.start(app, (long) endAtMs, totalSec, clean(label), mode, (float) vol);
    }

    /** Stessa firma di startRest: riallinea fine/durata dopo +-15s fatti nella PWA. */
    @JavascriptInterface
    public void adjustRest(double endAtMs, int totalSec, String label, String mode, double vol) {
        RestNotifier.realign(app, (long) endAtMs, totalSec, clean(label), mode, (float) vol);
    }

    @JavascriptInterface
    public void stopRest() { RestNotifier.stop(app); }

    @JavascriptInterface
    public String getRest() { return RestState.load(app).toJson(); }

    /** Suono di prova / record: stesso player (focus transitorio e rilascio garantito). */
    @JavascriptInterface
    public void playSound(String kind, double vol) {
        SoundPlayer.play(app, kind, (float) vol, null);
    }

    @JavascriptInterface
    public void setTheme(String bgHex, boolean dark) { activity.applyTheme(bgHex, dark); }

    /**
     * Legge gli appunti SOLO su tocco esplicito di "Incolla dagli appunti" (la PWA lo chiama dal click).
     * Per privacy restituisce il testo solo se e' un link di configurazione o un codice; altro contenuto
     * (password, messaggi...) non arriva mai alla pagina: in quel caso "@nomatch". Appunti vuoti: "".
     */
    @JavascriptInterface
    public String readClipboard() {
        try {
            ClipboardManager cm = (ClipboardManager) app.getSystemService(Context.CLIPBOARD_SERVICE);
            if (cm == null || !cm.hasPrimaryClip()) return "";
            ClipData d = cm.getPrimaryClip();
            if (d == null || d.getItemCount() == 0) return "";
            CharSequence t = d.getItemAt(0).coerceToText(app);
            if (t == null || t.toString().trim().isEmpty()) return "";
            String cfg = MainActivity.extractConfig(t);
            return cfg != null ? cfg : "@nomatch";
        } catch (Exception e) {
            return "";
        }
    }

    /** Stato notifiche per la PWA: {"enabled","perm":"granted|ask|denied","channel","lock":"on|off|unknown"}. Nessun dato personale. */
    @JavascriptInterface
    public String notifStatus() { return activity.notifStatusJson(); }

    /** Su "Attiva": chiede il permesso se Android lo consente ancora, altrimenti apre le impostazioni notifiche di Palestra. */
    @JavascriptInterface
    public void fixNotifications() { activity.fixNotifications(); }

    /** Prova per l'utente: countdown di 20 secondi sul blocco schermo (stessa notifica del recupero vero). */
    @JavascriptInterface
    public void testCountdown() {
        activity.ensureNotificationPermission();
        RestNotifier.start(app, System.currentTimeMillis() + 20000L, 20, "Prova", "off", 0.8f);
    }

    /** Istantanea per il widget (scheda, streak, livello). Nessun token. */
    @JavascriptInterface
    public void setCoach(String json) { WidgetSnapshot.save(app, json); }

    /** Orari dei promemoria gia' scelti nella PWA. Nessun token. */
    @JavascriptInterface
    public void setReminders(String json) { ReminderScheduler.apply(app, json); }

    /** Durata e suono usati dal riquadro e dalla scorciatoia. */
    @JavascriptInterface
    public void setRestPrefs(int seconds, String mode, double vol) {
        RestPrefs.save(app, seconds, mode, (float) vol);
    }

    /**
     * Serie da registrare con «Serie fatta». Il token e' un argomento a parte e non entra nel JSON
     * che la pagina rilegge. Non viene scritto nei log.
     */
    @JavascriptInterface
    public void armSet(String json, String token) { SetLog.arm(app, json, token); }

    @JavascriptInterface
    public void releaseSet(String clientId) { SetLog.release(app, clientId); }

    @JavascriptInterface
    public String getSetLog() { return SetLog.statusJson(app); }

    @JavascriptInterface
    public void ackSetLog(String clientId) { SetLog.ack(app, clientId); }

    @JavascriptInterface
    public String healthStatus() { return HealthBridge.statusJson(app); }

    @JavascriptInterface
    public void healthRequest() { activity.requestHealthPermissions(); }

    @JavascriptInterface
    public void healthRead() { healthReadWindow(0); }

    /** Come healthRead, e in piu' la frequenza fra startMs e ora (sessione appena chiusa). */
    @JavascriptInterface
    public void healthReadWindow(double startMs) {
        final long start = startMs > 0 ? (long) startMs : 0L;
        new Thread(new Runnable() {
            @Override public void run() {
                MainActivity.notifyJs("palestraHealthResult", HealthBridge.readJson(app, start));
            }
        }, "hc-read").start();
    }

    /**
     * Sessione in corso: esercizio e serie. Durante il recupero la notifica non si somma al conto alla rovescia.
     * Nessun token.
     */
    @JavascriptInterface
    public void setSession(String json) {
        if (json != null && json.contains("\"active\":true")) activity.ensureNotificationPermission();
        SessionNotifier.apply(app, json);
    }

    @JavascriptInterface
    public void writeExercise(String json) {
        new Thread(new Runnable() {
            @Override public void run() { HealthBridge.writeExercise(app, json); }
        }, "hc-write").start();
    }

    @JavascriptInterface
    public String alarmStatus() {
        return "{\"exact\":" + ReminderScheduler.canExact(app) + "}";
    }

    @JavascriptInterface
    public void openBatterySettings() { activity.openBatterySettings(); }

    @JavascriptInterface
    public void openExactAlarmSettings() { activity.openExactAlarmSettings(); }

    /**
     * Salva o condivide un file gia' costruito dalla pagina (CSV o PDF dello storico).
     * Il contenuto non viene scritto nei log. mode: "save" (Download) o "share".
     */
    @JavascriptInterface
    public void exportFile(String name, String mime, String base64, String mode) {
        activity.exportFile(name, mime, base64, mode);
    }

    /** Stampa la pagina aperta (il riepilogo) con il dialogo di stampa di Android, che puo' salvare un PDF. */
    @JavascriptInterface
    public void printPage() { activity.printPage(); }

    private static String clean(String s) {
        if (s == null) return "";
        s = s.trim();
        return s.length() > 60 ? s.substring(0, 60) : s;
    }
}
