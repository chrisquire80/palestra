package app.palestra.coach;

import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;

import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStream;

/** Nome sicuro e scrittura in Download (o in cache, se Download non c'e'). Nessun log del contenuto. */
final class ExportFiles {
    static final int MAX_BYTES = 4_000_000;

    private ExportFiles() {}

    static String safeName(String name) { return ExportNames.safeName(name); }

    static String safeMime(String mime) { return ExportNames.safeMime(mime); }

    static File writeCache(Context ctx, String name, byte[] data) throws Exception {
        File dir = new File(ctx.getCacheDir(), "export");
        if (!dir.isDirectory() && !dir.mkdirs()) throw new Exception("cache");
        File[] old = dir.listFiles();
        if (old != null) {
            for (File f : old) {
                if (!f.getName().equals(name)) f.delete();
            }
        }
        File out = new File(dir, name);
        FileOutputStream os = new FileOutputStream(out);
        try {
            os.write(data);
        } finally {
            os.close();
        }
        return out;
    }

    /** Su Android 10+ copia in Download e restituisce l'uri. Sotto, null: si usa la condivisione. */
    static Uri writeDownloads(Context ctx, String name, String mime, byte[] data) throws Exception {
        if (Build.VERSION.SDK_INT < 29) return null;
        ContentResolver resolver = ctx.getContentResolver();
        ContentValues values = new ContentValues();
        values.put(MediaStore.Downloads.DISPLAY_NAME, name);
        values.put(MediaStore.Downloads.MIME_TYPE, mime);
        values.put(MediaStore.Downloads.IS_PENDING, 1);
        values.put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS);
        Uri uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
        if (uri == null) throw new Exception("insert");
        OutputStream os = resolver.openOutputStream(uri);
        if (os == null) throw new Exception("stream");
        try {
            os.write(data);
        } finally {
            os.close();
        }
        values.clear();
        values.put(MediaStore.Downloads.IS_PENDING, 0);
        resolver.update(uri, values, null, null);
        return uri;
    }
}
