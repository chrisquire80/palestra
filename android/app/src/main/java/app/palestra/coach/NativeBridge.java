package app.palestra.coach;

import android.content.Context;
import android.webkit.JavascriptInterface;

/**
 * Ponte JS -> nativo, esposto come window.PalestraNative. Tutti i metodi arrivano su un thread del WebView.
 * Nessun token o dato personale passa di qui: solo orari di fine recupero, etichetta, suono e colori del tema.
 */
final class NativeBridge {
    static final int API_VERSION = 1;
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

    private static String clean(String s) {
        if (s == null) return "";
        s = s.trim();
        return s.length() > 60 ? s.substring(0, 60) : s;
    }
}
