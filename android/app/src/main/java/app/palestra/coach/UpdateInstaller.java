package app.palestra.coach;

import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;

import androidx.core.content.FileProvider;

import org.json.JSONObject;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.Arrays;
import java.util.HashSet;

/**
 * Scarica l'APK della GitHub Release nella cache interna (cache/updates/) e avvia direttamente
 * l'installer di sistema Android tramite FileProvider, con avanzamento live verso la PWA.
 */
final class UpdateInstaller {
    private static final String AUTHORITY = "app.palestra.coach.files";
    private static final String DIR_NAME = "updates";
    private static final String APK_NAME = "palestra-update.apk";
    private static final int MAX_REDIRECTS = 5;
    private static final long MAX_APK_BYTES = 100L * 1024L * 1024L;
    private static final long MIN_APK_BYTES = 100L * 1024L;
    private static final AtomicBoolean RUNNING = new AtomicBoolean(false);

    private UpdateInstaller() {}

    static boolean isAllowedUrl(String url) {
        if (url == null) return false;
        String u = url.trim();
        return u.startsWith("https://github.com/chrisquire80/palestra/")
                || u.startsWith("https://objects.githubusercontent.com/")
                || u.startsWith("https://release-assets.githubusercontent.com/");
    }

    /** Elimina eventuali APK scaricati in precedenza all'avvio successivo. */
    static void cleanupOld(Context ctx) {
        try {
            File dir = new File(ctx.getCacheDir(), DIR_NAME);
            File apk = new File(dir, APK_NAME);
            File part = new File(dir, APK_NAME + ".part");
            if (apk.exists()) apk.delete();
            if (part.exists()) part.delete();
        } catch (Exception ignored) {}
    }

    static void downloadAndInstall(final Context ctx, final String url) {
        if (!isAllowedUrl(url)) {
            emit("error", 0, "URL di download non valido.");
            return;
        }
        final Context app = ctx.getApplicationContext();
        // Su Android 8+ verifica prima il permesso "Installa app sconosciute" per Palestra.
        if (Build.VERSION.SDK_INT >= 26 && !app.getPackageManager().canRequestPackageInstalls()) {
            emit("permission", 0, "Consenti 'Installa app sconosciute' per Palestra e poi tocca di nuovo Aggiorna.");
            try {
                Intent perm = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                        Uri.parse("package:" + app.getPackageName()))
                        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                app.startActivity(perm);
            } catch (Exception ignored) {}
            return;
        }
        if (!RUNNING.compareAndSet(false, true)) return;

        new Thread(new Runnable() {
            @Override public void run() {
                try {
                    emit("downloading", 0, "");
                    File dir = new File(app.getCacheDir(), DIR_NAME);
                    if (!dir.exists()) dir.mkdirs();
                    File part = new File(dir, APK_NAME + ".part");
                    File dest = new File(dir, APK_NAME);
                    if (part.exists()) part.delete();

                    HttpURLConnection conn = openFollowingRedirects(url.trim());
                    try {
                        int code = conn.getResponseCode();
                        if (code != 200) {
                            emit("error", 0, "Download fallito (HTTP " + code + ").");
                            return;
                        }
                        long total = conn.getContentLengthLong();
                        if (total > MAX_APK_BYTES) throw new IllegalStateException("APK troppo grande");
                        long done = 0;
                        int lastPct = -1;
                        byte[] buf = new byte[16384];
                        try (InputStream in = conn.getInputStream();
                             FileOutputStream out = new FileOutputStream(part)) {
                            int n;
                            while ((n = in.read(buf)) != -1) {
                                out.write(buf, 0, n);
                                done += n;
                                if (done > MAX_APK_BYTES) throw new IllegalStateException("APK troppo grande");
                                if (total > 0) {
                                    int pct = (int) Math.min(99, (done * 100L) / total);
                                    if (pct >= lastPct + 5 || pct == 99) {
                                        lastPct = pct;
                                        emit("downloading", pct, "");
                                    }
                                }
                            }
                            out.flush();
                        }
                    } finally {
                        conn.disconnect();
                    }

                    if (!isValidApkFile(part)) {
                        part.delete();
                        emit("error", 0, "File APK scaricato non valido.");
                        return;
                    }
                    if (dest.exists()) dest.delete();
                    if (!part.renameTo(dest)) {
                        part.delete();
                        emit("error", 0, "Impossibile preparare il file APK.");
                        return;
                    }

                    if (!isExpectedUpdate(app, dest)) {
                        dest.delete();
                        emit("error", 0, "APK non compatibile: pacchetto, versione o firma non corrispondono.");
                        return;
                    }
                    emit("installing", 100, "");
                    Uri contentUri = FileProvider.getUriForFile(app, AUTHORITY, dest);
                    Intent install = new Intent(Intent.ACTION_VIEW)
                            .setDataAndType(contentUri, "application/vnd.android.package-archive")
                            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_GRANT_READ_URI_PERMISSION);
                    app.startActivity(install);
                } catch (Exception e) {
                    emit("error", 0, "Errore durante il download: controlla la connessione e riprova.");
                } finally {
                    RUNNING.set(false);
                }
            }
        }, "apk-installer").start();
    }

    private static HttpURLConnection openFollowingRedirects(String initialUrl) throws Exception {
        String current = initialUrl;
        for (int hop = 0; hop <= MAX_REDIRECTS; hop++) {
            HttpURLConnection conn = (HttpURLConnection) new URL(current).openConnection();
            conn.setInstanceFollowRedirects(false);
            conn.setConnectTimeout(10000);
            conn.setReadTimeout(20000);
            conn.setRequestProperty("User-Agent", "PalestraAndroid/" + BuildConfig.VERSION_NAME);
            int code = conn.getResponseCode();
            if (code == 301 || code == 302 || code == 303 || code == 307 || code == 308) {
                String loc = conn.getHeaderField("Location");
                conn.disconnect();
                if (loc == null || !isAllowedUrl(loc)) {
                    throw new SecurityException("Redirect fuori dai domini di rilascio bloccato");
                }
                current = loc;
                continue;
            }
            return conn;
        }
        throw new IllegalStateException("Troppi redirect");
    }

    /** Android must verify the archive before installation; reject unexpected packages,
     * downgrades and APKs not signed with the same current release certificate. */
    @SuppressWarnings("deprecation")
    private static boolean isExpectedUpdate(Context ctx, File apk) {
        try {
            PackageManager pm = ctx.getPackageManager();
            int flags = Build.VERSION.SDK_INT >= 28 ? PackageManager.GET_SIGNING_CERTIFICATES : PackageManager.GET_SIGNATURES;
            PackageInfo incoming = pm.getPackageArchiveInfo(apk.getAbsolutePath(), flags);
            PackageInfo current = pm.getPackageInfo(ctx.getPackageName(), flags);
            if (incoming == null || !ctx.getPackageName().equals(incoming.packageName)) return false;
            long nextCode = Build.VERSION.SDK_INT >= 28 ? incoming.getLongVersionCode() : incoming.versionCode;
            long oldCode = Build.VERSION.SDK_INT >= 28 ? current.getLongVersionCode() : current.versionCode;
            if (nextCode <= oldCode) return false;
            Signature[] expected = Build.VERSION.SDK_INT >= 28 ?
                    (current.signingInfo == null ? null : current.signingInfo.getApkContentsSigners()) : current.signatures;
            Signature[] actual = Build.VERSION.SDK_INT >= 28 ?
                    (incoming.signingInfo == null ? null : incoming.signingInfo.getApkContentsSigners()) : incoming.signatures;
            return expected != null && actual != null && expected.length > 0 &&
                    new HashSet<>(Arrays.asList(expected)).equals(new HashSet<>(Arrays.asList(actual)));
        } catch (Exception e) {
            return false;
        }
    }

    private static boolean isValidApkFile(File f) {
        if (f == null || !f.isFile() || f.length() < MIN_APK_BYTES) return false;
        byte[] magic = new byte[4];
        try (FileInputStream fis = new FileInputStream(f)) {
            if (fis.read(magic) != 4) return false;
            return magic[0] == 0x50 && magic[1] == 0x4B && magic[2] == 0x03 && magic[3] == 0x04;
        } catch (Exception e) {
            return false;
        }
    }

    private static void emit(String stage, int pct, String message) {
        try {
            JSONObject o = new JSONObject();
            o.put("stage", stage);
            o.put("pct", pct);
            if (message != null && !message.isEmpty()) o.put("message", message);
            MainActivity.notifyJs("palestraUpdateProgress", o.toString());
        } catch (Exception ignored) {}
    }
}
