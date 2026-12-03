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
    static final int API_VERSION = 2;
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
        RestNotifier.start(app, (long) endAtMs, totalSec, clean(label), mode, (float) vol);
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

    private static String clean(String s) {
        if (s == null) return "";
        s = s.trim();
        return s.length() > 60 ? s.substring(0, 60) : s;
    }
}
