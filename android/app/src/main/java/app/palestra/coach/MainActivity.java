package app.palestra.coach;

import android.Manifest;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.net.Uri;
import android.print.PrintManager;
import android.provider.Settings;
import android.speech.RecognizerIntent;
import android.os.Build;
import android.os.Bundle;
import android.util.Base64;

import androidx.core.content.FileProvider;

import java.io.File;

import androidx.activity.result.contract.ActivityResultContract;
import androidx.health.connect.client.HealthConnectClient;
import androidx.health.connect.client.PermissionController;

import org.json.JSONObject;

import java.lang.ref.WeakReference;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.Set;
import android.view.KeyEvent;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowManager;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;

import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** Wrapper della PWA Palestra: WebView + ponte nativo per il countdown sul blocco schermo. */
public class MainActivity extends Activity {
    private static final String HOST = "chrisquire80.github.io";
    private static final String PATH = "/palestra";
    static final String ACTION_START_REST = "app.palestra.coach.START_REST";
    static final String EXTRA_OPEN_SESSION = "openSession";
    static final String EXTRA_OPEN_FOCUS = "openFocus";
    static final String EXTRA_OPEN_BALANCE = "openBalance";
    private static final int REQ_FILE = 41;
    private static final int REQ_NOTIF = 42;
    private static final int REQ_HEALTH = 43;
    private static final int REQ_VOICE = 44;
    private static WeakReference<MainActivity> live;
    private static final Pattern URL_IN_TEXT = Pattern.compile("https://chrisquire80\\.github\\.io/palestra[^\\s\"'<>]*");
    private static final Pattern TOKEN_IN_URL = Pattern.compile("[#?&]t=[A-Za-z0-9_%.\\-]{16,512}");
    private static final Pattern BARE_TOKEN = Pattern.compile("[A-Za-z0-9_\\-]{32,256}");

    private WebView web;
    private ValueCallback<Uri[]> fileCallback;
    private SharedPreferences prefs;
    private ActivityResultContract<Set<String>, Set<String>> healthContract;
    private long healthAskedAt;
    private volatile boolean focusModeActive;
    private boolean coldUpdateShown;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        live = new WeakReference<>(this);
        RestNotifier.cancelDone(this);
        IslandOverlay.setAppForeground(this, true);
        prefs = getSharedPreferences("ui", MODE_PRIVATE);
        applyTheme(prefs.getString("bg", "#0e0f0c"), prefs.getBoolean("dark", true));
        if (prefs.getBoolean("keep_screen_on", false)) {
            getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        }
        RestNotifier.ensureChannels(this);
        ReminderScheduler.reschedule(this);
        UpdateInstaller.cleanupOld(this);
        UpdateWorker.schedule(this);

        createWebView();

        boolean notificationPromptPending=notifCanAsk();
        ensureNotificationPermission();
        if (savedInstanceState != null) web.restoreState(savedInstanceState);
        else loadFromIntent(getIntent());
        handleStartRest(getIntent());
        maybeShowColdUpdate(savedInstanceState,notificationPromptPending);
    }

    /** At this point no screen interaction has occurred. Unknown session state,
     * restored Activities, shortcuts/deep links and recovery all fail closed.
     * A later network callback only notifies; it must never interrupt a workout. */
    private void maybeShowColdUpdate(Bundle saved,boolean notificationPromptPending){
        Intent i=getIntent();
        boolean launcher=i!=null&&Intent.ACTION_MAIN.equals(i.getAction())&&i.hasCategory(Intent.CATEGORY_LAUNCHER);
        boolean shortcut=i==null||i.getData()!=null||i.getBooleanExtra(EXTRA_OPEN_SESSION,false)
                ||i.getBooleanExtra(EXTRA_OPEN_FOCUS,false)||i.getBooleanExtra(EXTRA_OPEN_BALANCE,false);
        SharedPreferences session=getSharedPreferences("session",MODE_PRIVATE);
        boolean inactiveKnown=session.contains("active")&&!session.getBoolean("active",true);
        boolean safe=UpdatePromptPolicy.safeStartup(launcher,saved!=null,inactiveKnown,
                RestState.load(this).running,shortcut||focusModeActive||notificationPromptPending);
        UpdateChecker.State cached=UpdateChecker.cached(this);
        if(!UpdateInstaller.running()&&UpdateChecker.canOffer(this,cached,false,safe,coldUpdateShown)){
            coldUpdateShown=true;
            startActivity(new Intent(this,UpdateActivity.class).putExtra(UpdateActivity.AUTOMATIC,true));
        }
    }

    private void createWebView() {
        if (BuildConfig.DEBUG) WebView.setWebContentsDebuggingEnabled(true); // solo build debug (test su emulatore)
        web = new WebView(this);
        web.setLayoutParams(new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        setContentView(web);
        web.setBackgroundColor(safeColor(prefs.getString("bg", "#0e0f0c")));

        WebSettings st = web.getSettings();
        st.setJavaScriptEnabled(true);
        st.setDomStorageEnabled(true);
        st.setAllowFileAccess(false);
        st.setAllowContentAccess(false);
        st.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        st.setMediaPlaybackRequiresUserGesture(true);
        st.setUserAgentString(st.getUserAgentString() + " PalestraAndroid/" + BuildConfig.VERSION_NAME);
        if (Build.VERSION.SDK_INT >= 33) st.setAlgorithmicDarkeningAllowed(false);

        web.addJavascriptInterface(new NativeBridge(this), "PalestraNative");
        web.setWebViewClient(new WebViewClient() {
            /** Se il processo di rendering muore (poca memoria) l'app non deve chiudersi: ricrea la WebView. */
            @Override
            public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
                runOnUiThread(new Runnable() {
                    @Override public void run() {
                        if (web != null) {
                            ViewGroup parent = (ViewGroup) web.getParent();
                            if (parent != null) parent.removeView(web);
                            web.destroy();
                            web = null;
                        }
                        createWebView();
                        web.loadUrl(BuildConfig.START_URL);
                    }
                });
                return true;
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                if (url != null && url.contains("chrisquire80.github.io/palestra")) maybeOpenSession(getIntent());
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri u = request.getUrl();
                if (isAppUrl(u)) return false;
                openExternal(u);
                return true;
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> cb, FileChooserParams params) {
                if (fileCallback != null) fileCallback.onReceiveValue(null);
                fileCallback = cb;
                try {
                    startActivityForResult(params.createIntent(), REQ_FILE);
                } catch (ActivityNotFoundException e) {
                    fileCallback = null;
                    return false;
                }
                return true;
            }
        });

    }

    @Override
    protected void onSaveInstanceState(Bundle out) {
        super.onSaveInstanceState(out);
        if (web != null) web.saveState(out);
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        loadFromIntent(intent);
        handleStartRest(intent);
        if (web != null && web.getUrl() != null) maybeOpenSession(intent);
    }

    /** Tap sulla notifica di sessione o widget Focus: la PWA torna alla scheda aperta (o direttamente in Focus Mode). */
    private void maybeOpenSession(Intent intent) {
        if (intent == null || web == null) return;
        if (intent.getBooleanExtra(EXTRA_OPEN_BALANCE, false)) {
            intent.removeExtra(EXTRA_OPEN_BALANCE);
            web.evaluateJavascript("try{window.palestraOpenBalance&&window.palestraOpenBalance()}catch(e){}", null);
            return;
        }
        if (intent.getBooleanExtra(EXTRA_OPEN_FOCUS, false)) {
            intent.removeExtra(EXTRA_OPEN_FOCUS);
            intent.removeExtra(EXTRA_OPEN_SESSION);
            web.evaluateJavascript("try{window.palestraOpenFocus&&window.palestraOpenFocus()}catch(e){}", null);
            return;
        }
        if (!intent.getBooleanExtra(EXTRA_OPEN_SESSION, false)) return;
        intent.removeExtra(EXTRA_OPEN_SESSION);
        web.evaluateJavascript("try{window.palestraOpenSession&&window.palestraOpenSession()}catch(e){}", null);
    }

    /** VIEW (link dal foglio, con #t=...) o SEND (Condividi) -> carica nella WebView; altrimenti la home della PWA. */
    private void loadFromIntent(Intent intent) {
        String target = null;
        if (intent != null) {
            String action = intent.getAction();
            if (Intent.ACTION_VIEW.equals(action) && intent.getData() != null && isAppUrl(intent.getData())) {
                target = intent.getData().toString();
            } else if (Intent.ACTION_SEND.equals(action)) {
                CharSequence text = intent.getCharSequenceExtra(Intent.EXTRA_TEXT);
                String cfg = extractConfig(text);
                if (cfg != null) target = cfg.startsWith("http") ? cfg : BuildConfig.START_URL + "#t=" + cfg;
            }
        }
        if (target != null) {
            web.loadUrl(target);
        } else if (web.getUrl() == null) {
            web.loadUrl(BuildConfig.START_URL);
        }
    }

    /** Link di configurazione (con #t=...) o codice nudo dentro un testo condiviso/copiato; null se non c'e'. */
    static String extractConfig(CharSequence text) {
        if (text == null) return null;
        Matcher m = URL_IN_TEXT.matcher(text);
        while (m.find()) {
            if (TOKEN_IN_URL.matcher(m.group()).find()) return m.group();
        }
        String t = text.toString().trim();
        if (BARE_TOKEN.matcher(t).matches()) return t;
        return null;
    }

    private static boolean isAppUrl(Uri u) {
        if (u == null) return false;
        String p = u.getPath() == null ? "" : u.getPath();
        return "https".equals(u.getScheme()) && HOST.equalsIgnoreCase(u.getHost()) && (p.equals(PATH) || p.startsWith(PATH + "/"));
    }

    private void openExternal(Uri u) {
        try {
            startActivity(new Intent(Intent.ACTION_VIEW, u).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
        } catch (ActivityNotFoundException ignored) {}
    }

    void setKeepScreenOn(final boolean on) {
        prefs.edit().putBoolean("keep_screen_on", on).apply();
        runOnUiThread(new Runnable() {
            @Override public void run() {
                if (on) getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                else getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            }
        });
    }

    boolean isKeepScreenOn() {
        return prefs != null && prefs.getBoolean("keep_screen_on", false);
    }

    void setFocusMode(boolean on) {
        focusModeActive = on;
    }

    /**
     * In Focus Mode, mentre il recupero e' attivo, i tasti Volume Su/Giu' regolano +15s / -15s
     * senza dover toccare lo schermo (e senza bloccare il volume Spotify quando il timer e' fermo).
     */
    @Override
    public boolean dispatchKeyEvent(KeyEvent event) {
        int code = event.getKeyCode();
        if (focusModeActive && (code == KeyEvent.KEYCODE_VOLUME_UP || code == KeyEvent.KEYCODE_VOLUME_DOWN)) {
            RestState s = RestState.load(this);
            if (s.running && s.endAt > System.currentTimeMillis() + 500L) {
                if (event.getAction() == KeyEvent.ACTION_DOWN && event.getRepeatCount() == 0) {
                    int delta = (code == KeyEvent.KEYCODE_VOLUME_UP) ? RestNotifier.STEP_SEC : -RestNotifier.STEP_SEC;
                    RestNotifier.adjust(this, delta);
                    if (web != null) {
                        runOnUiThread(new Runnable() {
                            @Override public void run() {
                                if (web != null) {
                                    web.evaluateJavascript("try{window.dispatchEvent(new Event('focus'))}catch(e){}", null);
                                }
                            }
                        });
                    }
                }
                return true;
            }
        }
        return super.dispatchKeyEvent(event);
    }

    void startVoiceInput(final String prompt) {
        runOnUiThread(new Runnable() {
            @Override public void run() {
                try {
                    Intent i = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
                    i.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
                    i.putExtra(RecognizerIntent.EXTRA_LANGUAGE, "it-IT");
                    i.putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1);
                    if (prompt != null && !prompt.trim().isEmpty()) {
                        i.putExtra(RecognizerIntent.EXTRA_PROMPT, prompt.trim());
                    }
                    startActivityForResult(i, REQ_VOICE);
                } catch (Exception e) {
                    notifyJs("palestraVoiceResult", "{\"error\":\"unavailable\"}");
                }
            }
        });
    }

    private boolean notifGranted() {
        return Build.VERSION.SDK_INT < 33 || checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED;
    }

    /** Android 13+: il dialogo si puo' mostrare solo se mai chiesto o dopo un solo rifiuto; poi serve passare dalle impostazioni. */
    private boolean notifCanAsk() {
        return Build.VERSION.SDK_INT >= 33 && !notifGranted()
                && (!prefs.getBoolean("notifAsked", false) || shouldShowRequestPermissionRationale(Manifest.permission.POST_NOTIFICATIONS));
    }

    void ensureNotificationPermission() {
        if (notifCanAsk()) {
            runOnUiThread(new Runnable() {
                @Override public void run() {
                    prefs.edit().putBoolean("notifAsked", true).apply();
                    requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, REQ_NOTIF);
                }
            });
        }
    }

    @Override
    public void onRequestPermissionsResult(int req, String[] perms, int[] res) {
        super.onRequestPermissionsResult(req, perms, res);
        if (req == REQ_HEALTH) {
            Set<String> granted = new HashSet<>();
            boolean rationale = false;
            if (perms != null && res != null) {
                for (int i = 0; i < perms.length && i < res.length; i++) {
                    if (res[i] == PackageManager.PERMISSION_GRANTED) granted.add(perms[i]);
                    else if (shouldShowRequestPermissionRationale(perms[i])) rationale = true;
                }
            }
            boolean askedBefore = prefs.getBoolean("healthAsked", false);
            prefs.edit().putBoolean("healthAsked", true).apply();
            HealthBridge.remember(this, granted);
            if (!granted.isEmpty()) {
                HealthBridge.setNotice(this, "");
            } else if (HealthPermRoute.screenNeverShown(System.currentTimeMillis() - healthAskedAt, rationale)
                    || (!rationale && askedBefore)) {
                HealthBridge.setNotice(this, "Non riesco a mostrare i permessi. Li puoi concedere in Health Connect.");
                notifyJs("palestraHealthStatus", null);
                openHealthSettings();
                return;
            } else {
                HealthBridge.setNotice(this, "Permessi non concessi. Tocca di nuovo «Collega Health Connect» per riprovare.");
            }
            notifyJs("palestraHealthStatus", null);
            return;
        }
        if (req == REQ_NOTIF) {
            notifyPwaChanged();
            if (notifGranted() && prefs.getBoolean("startRestPending", false)) {
                prefs.edit().remove("startRestPending").apply();
                RestPrefs.startDefault(this);
            }
        }
    }

    /** Chiamabile anche senza Activity in primo piano: valuta JS se la WebView e' ancora viva. */
    static void notifyJs(final String fn, final String raw) {
        final MainActivity a = live == null ? null : live.get();
        if (a == null || fn == null) return;
        a.runOnUiThread(new Runnable() {
            @Override public void run() {
                if (a.web == null) return;
                String call = raw == null
                        ? "try{window." + fn + "&&window." + fn + "()}catch(e){}"
                        : "try{window." + fn + "&&window." + fn + "(" + JSONObject.quote(raw) + ")}catch(e){}";
                a.web.evaluateJavascript(call, null);
            }
        });
    }

    private void handleStartRest(Intent intent) {
        if (intent == null || !ACTION_START_REST.equals(intent.getAction())) return;
        if (notifGranted()) {
            RestPrefs.startDefault(this);
            return;
        }
        prefs.edit().putBoolean("startRestPending", true).apply();
        if (notifCanAsk()) ensureNotificationPermission();
        else fixNotifications();
    }

    void requestHealthPermissions() {
        runOnUiThread(new Runnable() {
            @Override public void run() {
                if (!HealthBridge.available(MainActivity.this)) {
                    HealthBridge.setNotice(MainActivity.this, "Health Connect non è disponibile su questo telefono.");
                    notifyJs("palestraHealthStatus", null);
                    return;
                }
                boolean appResolves = false;
                Intent appIntent = null;
                try {
                    if (healthContract == null) healthContract = PermissionController.createRequestPermissionResultContract();
                    appIntent = healthContract.createIntent(MainActivity.this, HealthBridge.permissions());
                    appResolves = appIntent.resolveActivity(getPackageManager()) != null;
                } catch (Exception ignored) {
                    appResolves = false;
                }
                int route = HealthPermRoute.choose(Build.VERSION.SDK_INT, appResolves);
                if (route == HealthPermRoute.PLATFORM) {
                    healthAskedAt = System.currentTimeMillis();
                    try {
                        requestPermissions(HealthBridge.permissionArray(), REQ_HEALTH);
                    } catch (Exception e) {
                        explainAndOpenHealthSettings();
                    }
                    return;
                }
                if (route == HealthPermRoute.APP && appIntent != null
                        && !HealthPermRoute.UNSTARTABLE_ACTION.equals(appIntent.getAction())) {
                    try {
                        startActivityForResult(appIntent, REQ_HEALTH);
                        return;
                    } catch (ActivityNotFoundException ignored) {
                        // sotto, impostazioni
                    }
                }
                explainAndOpenHealthSettings();
            }
        });
    }

    /** La schermata permessi non parte: lo diciamo nella scheda e apriamo Health Connect. */
    private void explainAndOpenHealthSettings() {
        HealthBridge.setNotice(this, "Non riesco ad aprire i permessi. Li puoi concedere in Health Connect.");
        notifyJs("palestraHealthStatus", null);
        openHealthSettings();
    }

    private void openHealthSettings() {
        try {
            startActivity(HealthConnectClient.getHealthConnectManageDataIntent(this));
            return;
        } catch (Exception ignored) {}
        try {
            Intent i = new Intent(HealthConnectClient.getHealthConnectSettingsAction());
            if (Build.VERSION.SDK_INT < 34) i.setPackage("com.google.android.apps.healthdata");
            startActivity(i);
        } catch (Exception ignored) {
            HealthBridge.setNotice(this, "Health Connect non si apre da Palestra. Aprilo dal telefono e consenti passi, peso, frequenza cardiaca, sonno, lettura degli allenamenti e scrittura della sessione.");
            notifyJs("palestraHealthStatus", null);
        }
    }

    void openBatterySettings() {
        runOnUiThread(new Runnable() {
            @Override public void run() {
                Intent i = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + getPackageName()));
                try { startActivity(i); } catch (ActivityNotFoundException ignored) {}
            }
        });
    }

    void openExactAlarmSettings() {
        runOnUiThread(new Runnable() {
            @Override public void run() {
                Intent i;
                if (Build.VERSION.SDK_INT >= 31) {
                    i = new Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM);
                    i.setData(Uri.parse("package:" + getPackageName()));
                } else {
                    i = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + getPackageName()));
                }
                try { startActivity(i); } catch (ActivityNotFoundException e) {
                    try { startActivity(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + getPackageName()))); } catch (ActivityNotFoundException ignored) {}
                }
            }
        });
    }

    private void notifyPwaChanged() {
        if (web != null) web.evaluateJavascript("try{window.palestraNativeChanged&&window.palestraNativeChanged()}catch(e){}", null);
    }

    String notifStatusJson() {
        NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
        boolean enabled = nm != null && nm.areNotificationsEnabled();
        String perm = notifGranted() ? "granted" : (notifCanAsk() ? "ask" : "denied");
        boolean channel = true;
        try {
            NotificationChannel c = nm.getNotificationChannel(RestNotifier.CH_COUNT);
            if (c != null && c.getImportance() == NotificationManager.IMPORTANCE_NONE) channel = false;
        } catch (Exception ignored) {}
        String lock = "unknown";
        try {
            int v = Settings.Secure.getInt(getContentResolver(), "lock_screen_show_notifications", -1);
            if (v == 0) lock = "off"; else if (v == 1) lock = "on";
        } catch (Exception ignored) {}
        String promo = "na"; // Android 16+: l'utente puo' spegnere gli "aggiornamenti in tempo reale" della singola app
        if (Build.VERSION.SDK_INT >= 36) {
            try { promo = (Boolean) NotificationManager.class.getMethod("canPostPromotedNotifications").invoke(nm) ? "on" : "off"; } catch (Exception ignored) {}
        }
        return "{\"enabled\":" + enabled + ",\"perm\":\"" + perm + "\",\"channel\":" + channel + ",\"lock\":\"" + lock + "\",\"promo\":\"" + promo + "\",\"sdk\":" + Build.VERSION.SDK_INT + "}";
    }

    void fixNotifications() {
        runOnUiThread(new Runnable() {
            @Override public void run() {
                if (notifCanAsk()) {
                    prefs.edit().putBoolean("notifAsked", true).apply();
                    requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, REQ_NOTIF);
                    return;
                }
                Intent i;
                NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
                boolean enabled = nm != null && nm.areNotificationsEnabled();
                boolean chanOk = true;
                try {
                    NotificationChannel c = nm.getNotificationChannel(RestNotifier.CH_COUNT);
                    chanOk = c == null || c.getImportance() != NotificationManager.IMPORTANCE_NONE;
                } catch (Exception ignored) {}
                if (enabled && !chanOk) {
                    i = new Intent(Settings.ACTION_CHANNEL_NOTIFICATION_SETTINGS)
                            .putExtra(Settings.EXTRA_APP_PACKAGE, getPackageName())
                            .putExtra(Settings.EXTRA_CHANNEL_ID, RestNotifier.CH_COUNT);
                } else if (enabled && Build.VERSION.SDK_INT >= 36 && notifStatusJson().contains("\"promo\":\"off\"")) {
                    i = new Intent("android.settings.MANAGE_APP_PROMOTED_NOTIFICATIONS").putExtra(Settings.EXTRA_APP_PACKAGE, getPackageName());
                } else if (enabled) {
                    i = new Intent(Settings.ACTION_SETTINGS); // "notifiche sul blocco schermo" e' una voce globale
                } else {
                    i = new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, getPackageName());
                }
                try {
                    startActivity(i);
                } catch (ActivityNotFoundException e) {
                    try { startActivity(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + getPackageName()))); } catch (ActivityNotFoundException ignored) {}
                }
            }
        });
    }

    private static int safeColor(String hex) {
        try { return Color.parseColor(hex); } catch (Exception e) { return Color.parseColor("#0e0f0c"); }
    }

    /** Colori barre di sistema coerenti con il tema della PWA (chiamato dal ponte). */
    void applyTheme(final String bgHex, final boolean dark) {
        runOnUiThread(new Runnable() {
            @Override public void run() {
                int c = safeColor(bgHex);
                getWindow().setStatusBarColor(c);
                getWindow().setNavigationBarColor(c);
                View decor = getWindow().getDecorView();
                int flags = decor.getSystemUiVisibility();
                if (dark) flags &= ~(View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR);
                else flags |= View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
                decor.setSystemUiVisibility(flags);
                if (web != null) web.setBackgroundColor(c);
                if (prefs != null) prefs.edit().putString("bg", bgHex).putBoolean("dark", dark).apply();
            }
        });
    }

    @Override
    protected void onActivityResult(int req, int res, Intent data) {
        if (req == REQ_HEALTH) {
            Set<String> granted = new HashSet<>();
            try {
                if (healthContract != null) {
                    Set<String> parsed = healthContract.parseResult(res, data);
                    if (parsed != null) granted.addAll(parsed);
                }
            } catch (Exception e) {
                HealthBridge.setNotice(this, "Non ho letto la risposta di Health Connect. Riprova.");
                notifyJs("palestraHealthStatus", null);
                return;
            }
            HealthBridge.remember(this, granted);
            if (granted.isEmpty()) {
                HealthBridge.setNotice(this, "Permessi non concessi. Tocca di nuovo «Collega Health Connect» oppure attivali in Health Connect.");
            } else {
                HealthBridge.setNotice(this, "");
            }
            notifyJs("palestraHealthStatus", null);
            return;
        }
        if (req == REQ_VOICE) {
            if (res == RESULT_OK && data != null) {
                ArrayList<String> list = data.getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS);
                String text = (list != null && !list.isEmpty()) ? list.get(0) : "";
                try {
                    JSONObject o = new JSONObject();
                    o.put("text", text == null ? "" : text.trim());
                    notifyJs("palestraVoiceResult", o.toString());
                } catch (Exception ignored) {}
            } else {
                notifyJs("palestraVoiceResult", "{\"error\":\"cancel\"}");
            }
            return;
        }
        if (req == REQ_FILE) {
            if (fileCallback != null) {
                Uri[] r = res == RESULT_OK ? WebChromeClient.FileChooserParams.parseResult(res, data) : null;
                fileCallback.onReceiveValue(r);
                fileCallback = null;
            }
            return;
        }
        super.onActivityResult(req, res, data);
    }

    /** Indietro: prima la navigazione interna della PWA (window.palestraBack), poi la cronologia, poi in background. */
    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        if (web == null) { moveTaskToBack(true); return; }
        web.evaluateJavascript("(function(){try{return !!(window.palestraBack&&window.palestraBack())}catch(e){return false}})()",
                new ValueCallback<String>() {
                    @Override public void onReceiveValue(String v) {
                        if ("true".equals(v)) return;
                        if (web.canGoBack()) web.goBack();
                        else moveTaskToBack(true);
                    }
                });
    }

    @Override
    protected void onResume() {
        super.onResume();
        UpdateChecker.checkAsync(this, false);
        live = new WeakReference<>(this);
        RestNotifier.cancelDone(this);
        RestNotifier.ensureTicking(this);
        IslandOverlay.setAppForeground(this, true);
        if (web != null) {
            web.onResume();
            // al rientro la PWA riallinea il recupero con lo stato nativo (azioni della notifica)
            web.evaluateJavascript("try{window.dispatchEvent(new Event('focus'))}catch(e){}", null);
        }
    }

    @Override
    protected void onPause() {
        if (web != null) web.onPause();
        IslandOverlay.setAppForeground(this, false);
        super.onPause();
    }

    /** Dialogo di stampa di Android sulla pagina aperta (il riepilogo). window.print() nella WebView non fa nulla. */
    void printPage() {
        runOnUiThread(new Runnable() {
            @Override public void run() {
                if (web == null) return;
                PrintManager pm = (PrintManager) getSystemService(PRINT_SERVICE);
                if (pm == null) return;
                String job = "Palestra";
                pm.print(job, web.createPrintDocumentAdapter(job), null);
            }
        });
    }

    /**
     * CSV o PDF gia' pronto. "save" lo mette in Download su Android 10+; "share" apre il menu di condivisione.
     * Sotto Android 10 il salvataggio passa dallo stesso menu. Il contenuto non finisce nei log.
     */
    void exportFile(final String name, final String mime, final String base64, final String mode) {
        final byte[] data;
        try {
            if (base64 == null || base64.length() > ExportFiles.MAX_BYTES * 2) {
                exportResult(false, "", false, "size");
                return;
            }
            data = Base64.decode(base64, Base64.DEFAULT);
        } catch (Exception e) {
            exportResult(false, "", false, "decode");
            return;
        }
        if (data.length == 0 || data.length > ExportFiles.MAX_BYTES) {
            exportResult(false, "", false, "size");
            return;
        }
        final String safe = ExportFiles.safeName(name);
        final String useMime = ExportFiles.safeMime(mime);
        final boolean share = "share".equals(mode);
        new Thread(new Runnable() {
            @Override public void run() {
                try {
                    final File cached = ExportFiles.writeCache(MainActivity.this, safe, data);
                    final Uri downloads = share ? null : ExportFiles.writeDownloads(MainActivity.this, safe, useMime, data);
                    runOnUiThread(new Runnable() {
                        @Override public void run() {
                            if (share || downloads == null) {
                                if (!shareCached(cached, useMime, safe)) return;
                                exportResult(true, safe, true, downloads == null && !share ? "legacy" : "");
                            } else {
                                exportResult(true, safe, false, "");
                            }
                        }
                    });
                } catch (Exception e) {
                    exportResult(false, safe, share, "write");
                }
            }
        }, "export").start();
    }

    private boolean shareCached(File file, String mime, String name) {
        try {
            Uri uri = FileProvider.getUriForFile(this, "app.palestra.coach.files", file);
            Intent send = new Intent(Intent.ACTION_SEND);
            send.setType(mime);
            send.putExtra(Intent.EXTRA_STREAM, uri);
            send.putExtra(Intent.EXTRA_SUBJECT, name);
            send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            send.setClipData(ClipData.newUri(getContentResolver(), name, uri));
            startActivity(Intent.createChooser(send, "Condividi lo storico"));
            return true;
        } catch (Exception e) {
            exportResult(false, name, true, "share");
            return false;
        }
    }

    void exportResult(boolean ok, String name, boolean shared, String error) {
        String json = "{\"ok\":" + ok
                + ",\"name\":" + JSONObject.quote(name == null ? "" : name)
                + ",\"shared\":" + shared
                + (error == null || error.isEmpty() ? "" : ",\"error\":" + JSONObject.quote(error))
                + "}";
        notifyJs("palestraExportResult", json);
    }

    @Override
    protected void onDestroy() {
        if (live != null && live.get() == this) live = null;
        if (web != null) {
            ((ViewGroup) web.getParent()).removeView(web);
            web.destroy();
        }
        super.onDestroy();
    }
}
