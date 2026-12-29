package app.palestra.coach;

import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.os.VibratorManager;
import android.webkit.JavascriptInterface;

/**
 * Ponte JS -> nativo, esposto come window.PalestraNative. Tutti i metodi arrivano su un thread del WebView.
 * Nessun token o dato personale passa di qui: solo orari di fine recupero, etichetta, suono e colori del tema.
 */
final class NativeBridge {
    static final int API_VERSION = 16;
    // Keep confirmed nutrition writes/deletes in user order, even during slow Health Connect calls.
    private static final java.util.concurrent.ExecutorService NUTRITION_QUEUE =
        java.util.concurrent.Executors.newSingleThreadExecutor();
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

    /** Modalita' Solo Watch / Silenzioso in palestra: muta suono e vibrazione telefono a fine recupero. */
    @JavascriptInterface
    public void setWatchOnly(boolean on) {
        RestPrefs.setWatchOnly(app, on);
    }

    @JavascriptInterface
    public boolean isWatchOnly() {
        return RestPrefs.isWatchOnly(app);
    }

    /** Telegram diretto dall'app (senza Google Drive): stato, salvataggio locale, rilevamento Chat ID e invio. */
    @JavascriptInterface
    public String telegramDirectStatus() {
        return TelegramDirect.statusJson(app);
    }

    @JavascriptInterface
    public String telegramDirectSave(String token, String chatId, boolean autoPostSave) {
        return TelegramDirect.saveConfig(app, token, chatId, autoPostSave);
    }

    @JavascriptInterface
    public void telegramDirectClear() {
        TelegramDirect.clearConfig(app);
    }

    @JavascriptInterface
    public void telegramDirectDetect(String token) {
        TelegramDirect.detectChatIdAsync(app, token);
    }

    @JavascriptInterface
    public void telegramDirectSend(String text, String kind) {
        TelegramDirect.sendAsync(app, text, kind);
    }

    /**
     * Serie da registrare con «Serie fatta». Il token e' un argomento a parte e non entra nel JSON
     * che la pagina rilegge. Non viene scritto nei log.
     */
    @JavascriptInterface
    public void armSet(String json, String token) {
        // Cached versions of the Web called this only after «Fatto». Do not revive that offer.
        SetLog.clearLegacyAction(app);
    }

    @JavascriptInterface
    public boolean armReadySet(String json, String token) { return SetLog.armReady(app, json, token); }

    @JavascriptInterface
    public void syncReadySet() { RestNotifier.refreshSetDone(app); }

    @JavascriptInterface
    public void clearReadySet() { SetLog.clearReady(app); }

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
    public void writeWeight(double kg, double timeMs) {
        final long at = timeMs > 0 ? (long) timeMs : 0L;
        new Thread(new Runnable() {
            @Override public void run() { HealthBridge.writeWeight(app, kg, at); }
        }, "hc-write-weight").start();
    }

    @JavascriptInterface
    public void writeNutrition(String json) {
        NUTRITION_QUEUE.execute(new Runnable() {
            @Override public void run() { HealthBridge.writeNutrition(app, json); }
        });
    }

    @JavascriptInterface
    public void deleteNutrition(String clientRecordId) {
        NUTRITION_QUEUE.execute(new Runnable() {
            @Override public void run() { HealthBridge.deleteNutrition(app, clientRecordId); }
        });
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

    /** Versione APK installata (es. "1.0.14"). */
    @JavascriptInterface
    public String appVersion() { return BuildConfig.VERSION_NAME; }

    /** Mantiene lo schermo acceso mentre l'app e' in primo piano (utile durante le serie). */
    @JavascriptInterface
    public void setKeepScreenOn(boolean on) { activity.setKeepScreenOn(on); }

    @JavascriptInterface
    public boolean isKeepScreenOn() { return activity.isKeepScreenOn(); }

    /** Avvia il riconoscimento vocale nativo Android (it-IT) e risponde su window.palestraVoiceResult(json). */
    @JavascriptInterface
    public void startVoiceInput(String prompt) { activity.startVoiceInput(prompt); }

    /** Attiva/disattiva il controllo recupero via tasti Volume Su/Giu' (+15s / -15s) in Focus Mode. */
    @JavascriptInterface
    public void setFocusMode(boolean on) { activity.setFocusMode(on); }

    /** Stato Isola Dinamica flottante: {"enabled":bool,"permitted":bool}. */
    @JavascriptInterface
    public String islandStatus() { return IslandOverlay.statusJson(app); }

    /** Attiva/disattiva Isola Dinamica flottante (apre permesso overlay se necessario). */
    @JavascriptInterface
    public void setIslandEnabled(boolean on) { IslandOverlay.setEnabled(app, on); }

    /** Controlla in background l'ultima release su GitHub e risponde su window.palestraUpdateResult(json). */
    @JavascriptInterface
    public void checkUpdate() { UpdateChecker.checkAsync(app, false); }

    /** Il pulsante della PWA apre le impostazioni native e forza il controllo senza cache. */
    @JavascriptInterface
    public void checkUpdateNow() { activity.runOnUiThread(() -> activity.startActivity(new Intent(activity, UpdateActivity.class).putExtra(UpdateActivity.FORCE, true))); }

    /** Apre le impostazioni native; solo un successivo tap esplicito avvia download e verifica. */
    @JavascriptInterface
    public void installUpdate(String url) {
        // La WebView non sceglie un URL da installare: il tap aprirà la stessa schermata nativa
        // della notifica; solo il pulsante nativo esplicito può avviare un download.
        activity.runOnUiThread(() -> activity.startActivity(new Intent(activity, UpdateActivity.class).putExtra(UpdateActivity.FORCE, true)));
        MainActivity.notifyJs("palestraUpdateProgress", "{\"stage\":\"idle\"}");
    }

    /** Apre il link di download della release GitHub nel browser di sistema (solo dominio GitHub di questo repo). */
    @JavascriptInterface
    public void openReleaseUrl(String url) {
        if (url == null) return;
        String u = url.trim();
        if (!u.startsWith("https://github.com/chrisquire80/palestra/")
                && !u.startsWith("https://objects.githubusercontent.com/")) return;
        try {
            Intent i = new Intent(Intent.ACTION_VIEW, Uri.parse(u)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            app.startActivity(i);
        } catch (Exception ignored) {}
    }

    /**
     * Feedback aptico nativo Android (VibrationEffect): molto piu' netto di navigator.vibrate in WebView.
     * kind: "tick" (stepper +-kg/rep), "click" (Fatto / toggle), "heavy" / "pr" (PR o fine sessione).
     */
    @JavascriptInterface
    public void haptic(String kind) {
        try {
            Vibrator vib = null;
            if (Build.VERSION.SDK_INT >= 31) {
                VibratorManager vm = (VibratorManager) app.getSystemService(Context.VIBRATOR_MANAGER_SERVICE);
                if (vm != null) vib = vm.getDefaultVibrator();
            } else {
                vib = (Vibrator) app.getSystemService(Context.VIBRATOR_SERVICE);
            }
            if (vib == null || !vib.hasVibrator()) return;
            String k = kind == null ? "tick" : kind.trim().toLowerCase();
            if (Build.VERSION.SDK_INT >= 29) {
                if ("heavy".equals(k) || "pr".equals(k) || "success".equals(k)) {
                    vib.vibrate(VibrationEffect.createPredefined(VibrationEffect.EFFECT_DOUBLE_CLICK));
                } else if ("click".equals(k) || "medium".equals(k) || "done".equals(k)) {
                    vib.vibrate(VibrationEffect.createPredefined(VibrationEffect.EFFECT_CLICK));
                } else {
                    vib.vibrate(VibrationEffect.createPredefined(VibrationEffect.EFFECT_TICK));
                }
            } else {
                if ("heavy".equals(k) || "pr".equals(k) || "success".equals(k)) {
                    vib.vibrate(VibrationEffect.createWaveform(new long[]{0, 22, 45, 36}, -1));
                } else if ("click".equals(k) || "medium".equals(k) || "done".equals(k)) {
                    vib.vibrate(VibrationEffect.createOneShot(20, VibrationEffect.DEFAULT_AMPLITUDE));
                } else {
                    vib.vibrate(VibrationEffect.createOneShot(10, 80));
                }
            }
        } catch (Exception ignored) {}
    }

    private static String clean(String s) {
        if (s == null) return "";
        s = s.trim();
        return s.length() > 60 ? s.substring(0, 60) : s;
    }
}
