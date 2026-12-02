package app.palestra.coach;

import android.Manifest;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.view.ViewGroup;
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
    private static final int REQ_FILE = 41;
    private static final int REQ_NOTIF = 42;
    private static final Pattern URL_IN_TEXT = Pattern.compile("https://chrisquire80\\.github\\.io/palestra[^\\s\"'<>]*");
    private static final Pattern TOKEN_IN_URL = Pattern.compile("[#?&]t=[A-Za-z0-9_%.\\-]{16,512}");
    private static final Pattern BARE_TOKEN = Pattern.compile("[A-Za-z0-9_\\-]{32,256}");

    private WebView web;
    private ValueCallback<Uri[]> fileCallback;
    private SharedPreferences prefs;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        prefs = getSharedPreferences("ui", MODE_PRIVATE);
        applyTheme(prefs.getString("bg", "#0e0f0c"), prefs.getBoolean("dark", true));
        RestNotifier.ensureChannels(this);

        createWebView();

        ensureNotificationPermission();
        if (savedInstanceState != null) web.restoreState(savedInstanceState);
        else loadFromIntent(getIntent());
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

    void ensureNotificationPermission() {
        if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            runOnUiThread(new Runnable() {
                @Override public void run() { requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, REQ_NOTIF); }
            });
        }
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
        if (web != null) {
            web.onResume();
            // al rientro la PWA riallinea il recupero con lo stato nativo (azioni della notifica)
            web.evaluateJavascript("try{window.dispatchEvent(new Event('focus'))}catch(e){}", null);
        }
    }

    @Override
    protected void onPause() {
        if (web != null) web.onPause();
        super.onPause();
    }

    @Override
    protected void onDestroy() {
        if (web != null) {
            ((ViewGroup) web.getParent()).removeView(web);
            web.destroy();
        }
        super.onDestroy();
    }
}
