package app.palestra.coach;

import android.content.Context;
import android.content.SharedPreferences;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;

/**
 * Controllo silenzioso dell'ultima GitHub Release (android-v*) per avvisare in-app quando c'e' un nuovo APK.
 * Usa solo l'API pubblica GitHub, nessun token, cache 6 ore in SharedPreferences.
 */
final class UpdateChecker {
    private static final String LATEST_API = "https://api.github.com/repos/chrisquire80/palestra/releases/latest";
    private static final String PREFS = "update_check";
    private static final long CACHE_TTL_MS = 6L * 60L * 60L * 1000L;

    private UpdateChecker() {}

    static void checkAsync(final Context ctx, final boolean force) {
        final Context app = ctx.getApplicationContext();
        new Thread(new Runnable() {
            @Override public void run() {
                String json = check(app, force);
                if (json != null) MainActivity.notifyJs("palestraUpdateResult", json);
            }
        }, "apk-update-check").start();
    }

    private static String check(Context app, boolean force) {
        SharedPreferences p = app.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        long now = System.currentTimeMillis();
        if (!force) {
            long lastAt = p.getLong("at", 0L);
            String cached = p.getString("json", "");
            String cachedVer = p.getString("ver", "");
            if (lastAt > 0 && (now - lastAt) < CACHE_TTL_MS && !cached.isEmpty()
                    && BuildConfig.VERSION_NAME.equals(cachedVer)) {
                return cached;
            }
        }
        HttpURLConnection conn = null;
        try {
            conn = (HttpURLConnection) new URL(LATEST_API).openConnection();
            conn.setRequestMethod("GET");
            conn.setConnectTimeout(6000);
            conn.setReadTimeout(6000);
            conn.setRequestProperty("Accept", "application/vnd.github+json");
            conn.setRequestProperty("User-Agent", "PalestraAndroid/" + BuildConfig.VERSION_NAME);
            int code = conn.getResponseCode();
            if (code != 200) return force ? "{\"error\":\"network\"}" : null;
            StringBuilder sb = new StringBuilder();
            try (BufferedReader br = new BufferedReader(new InputStreamReader(conn.getInputStream(), StandardCharsets.UTF_8))) {
                String line;
                while ((line = br.readLine()) != null) sb.append(line);
            }
            String result = parseReleaseJson(sb.toString(), BuildConfig.VERSION_NAME);
            if (result != null) {
                p.edit().putLong("at", now).putString("json", result).putString("ver", BuildConfig.VERSION_NAME).apply();
            }
            return result != null ? result : (force ? "{\"error\":\"network\"}" : null);
        } catch (Exception ignored) {
            return force ? "{\"error\":\"network\"}" : null;
        } finally {
            if (conn != null) conn.disconnect();
        }
    }

    static String parseReleaseJson(String rawJson, String currentVersion) {
        try {
            JSONObject rel = new JSONObject(rawJson);
            String tag = rel.optString("tag_name", "");
            String latest = normalizeVersion(tag);
            if (latest.isEmpty()) return null;
            String apkUrl = "";
            JSONArray assets = rel.optJSONArray("assets");
            if (assets != null) {
                for (int i = 0; i < assets.length(); i++) {
                    JSONObject a = assets.optJSONObject(i);
                    if (a == null) continue;
                    String name = a.optString("name", "");
                    if (name.endsWith(".apk")) {
                        apkUrl = a.optString("browser_download_url", "");
                        break;
                    }
                }
            }
            if (apkUrl.isEmpty()) apkUrl = rel.optString("html_url", "");
            boolean newer = isNewer(latest, currentVersion);
            JSONObject out = new JSONObject();
            out.put("current", normalizeVersion(currentVersion));
            out.put("latest", latest);
            out.put("update", newer && !apkUrl.isEmpty());
            out.put("url", apkUrl);
            out.put("title", rel.optString("name", "Palestra " + latest));
            return out.toString();
        } catch (Exception e) {
            return null;
        }
    }

    static String normalizeVersion(String v) {
        if (v == null) return "";
        String s = v.trim();
        if (s.startsWith("android-v")) s = s.substring("android-v".length());
        else if (s.startsWith("v") || s.startsWith("V")) s = s.substring(1);
        return s.trim();
    }

    static boolean isNewer(String remote, String current) {
        int[] r = parseParts(normalizeVersion(remote));
        int[] c = parseParts(normalizeVersion(current));
        if (r == null || c == null) return false;
        int len = Math.max(r.length, c.length);
        for (int i = 0; i < len; i++) {
            int rv = i < r.length ? r[i] : 0;
            int cv = i < c.length ? c[i] : 0;
            if (rv != cv) return rv > cv;
        }
        return false;
    }

    private static int[] parseParts(String v) {
        if (v == null || v.isEmpty()) return null;
        String[] parts = v.split("\\.");
        int[] out = new int[parts.length];
        for (int i = 0; i < parts.length; i++) {
            String digits = parts[i].replaceAll("[^0-9].*$", "");
            if (digits.isEmpty()) return null;
            out[i] = Integer.parseInt(digits);
        }
        return out;
    }
}
