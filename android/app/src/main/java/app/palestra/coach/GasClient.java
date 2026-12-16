package app.palestra.coach;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;

/**
 * POST verso lo stesso deployment GAS della PWA. I redirect si rifanno in POST (GAS risponde 302
 * e HttpURLConnection trasformerebbe il seguito in GET, perdendo il corpo).
 * Non registra ne' il corpo ne' l'URL con query: il token sta solo nel corpo.
 */
final class GasClient {
    private GasClient() {}

    static final class Reply {
        boolean ok;
        boolean replayed;
        boolean needsConfirm;
        String error = "";
        int http;
    }

    static Reply post(String body) {
        Reply r = new Reply();
        try {
            String text = postFollow(GasBodies.API_URL, body);
            r.http = 200;
            r.ok = has(text, "\"ok\":true") || has(text, "\"ok\": true");
            r.replayed = has(text, "\"replayed\":true") || has(text, "\"replayed\": true");
            r.needsConfirm = has(text, "\"needsConfirm\":true") || has(text, "\"needsConfirm\": true");
            if (!r.ok) r.error = extractError(text);
            if (r.needsConfirm && r.error.isEmpty()) r.error = "Conferma nell’app";
        } catch (Exception e) {
            r.ok = false;
            r.error = "Connessione non riuscita";
        }
        return r;
    }

    private static boolean has(String text, String needle) {
        return text != null && text.contains(needle);
    }

    /** Solo il messaggio di errore, tagliato. Non il corpo intero (potrebbe riecheggiare il token). */
    static String extractError(String text) {
        if (text == null) return "";
        int k = text.indexOf("\"error\"");
        if (k < 0) return "";
        int q = text.indexOf('"', text.indexOf(':', k) + 1);
        if (q < 0) return "";
        int end = text.indexOf('"', q + 1);
        if (end < 0) return "";
        String msg = text.substring(q + 1, end);
        if (msg.length() > 140) msg = msg.substring(0, 140);
        return msg;
    }

    private static String postFollow(String url, String body) throws Exception {
        String current = url;
        byte[] bytes = body.getBytes(StandardCharsets.UTF_8);
        for (int hop = 0; hop < 5; hop++) {
            HttpURLConnection c = (HttpURLConnection) new URL(current).openConnection();
            c.setInstanceFollowRedirects(false);
            c.setConnectTimeout(12000);
            c.setReadTimeout(20000);
            c.setRequestMethod("POST");
            c.setRequestProperty("Content-Type", "text/plain; charset=UTF-8");
            c.setDoOutput(true);
            c.setFixedLengthStreamingMode(bytes.length);
            try (OutputStream os = c.getOutputStream()) { os.write(bytes); }
            int code = c.getResponseCode();
            if (code >= 300 && code < 400) {
                String loc = c.getHeaderField("Location");
                c.disconnect();
                if (loc == null || loc.isEmpty()) throw new Exception("redirect");
                URL next = new URL(new URL(current), loc);
                String host = next.getHost();
                if (!"https".equals(next.getProtocol()) ||
                        !("script.google.com".equalsIgnoreCase(host) || "script.googleusercontent.com".equalsIgnoreCase(host)))
                    throw new SecurityException("Redirect GAS non consentito");
                current = next.toString();
                continue;
            }
            InputStream in = code >= 400 ? c.getErrorStream() : c.getInputStream();
            String text = read(in);
            c.disconnect();
            if (code >= 400) throw new Exception("http");
            return text;
        }
        throw new Exception("redirect");
    }

    private static String read(InputStream in) throws Exception {
        if (in == null) return "";
        ByteArrayOutputStream buf = new ByteArrayOutputStream();
        byte[] tmp = new byte[4096];
        int n;
        int total = 0;
        while ((n = in.read(tmp)) >= 0) {
            total += n;
            if (total > 200000) break;
            buf.write(tmp, 0, n);
        }
        in.close();
        return buf.toString(StandardCharsets.UTF_8.name());
    }
}
