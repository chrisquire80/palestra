package app.palestra.coach;

import android.content.Context;
import android.content.SharedPreferences;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Invio diretto dall'app Android alle Telegram Bot API (senza Google Drive / Apps Script).
 * Il Bot Token resta solo in SharedPreferences private sul telefono e non viene mai restituito a JS ne' scritto nei log.
 */
final class TelegramDirect {
    private static final String PREFS = "tg_direct";
    private static final String KEY_TOKEN = "bot_token";
    private static final String KEY_CHAT = "chat_id";
    private static final String KEY_AUTO = "auto_post_save";
    private static final int TIMEOUT_MS = 10000;
    private static final int MAX_TEXT = 3900;
    private static final Pattern TOKEN_RE = Pattern.compile("^\\d{6,15}:[A-Za-z0-9_-]{20,80}$");
    private static final Pattern CHAT_ID_RE = Pattern.compile("^-?\\d{5,20}$");
    private static final Pattern UPDATE_CHAT_RE = Pattern.compile("\"chat\"\\s*:\\s*\\{[^\\}]*?\"id\"\\s*:\\s*(-?\\d{5,20})");
    private static final Pattern DESC_RE = Pattern.compile("\"description\"\\s*:\\s*\"((?:\\\\.|[^\"\\\\])*)\"");

    private TelegramDirect() {}

    static boolean isValidToken(String token) {
        return token != null && TOKEN_RE.matcher(token.trim()).matches();
    }

    static boolean isValidChatId(String chatId) {
        return chatId != null && CHAT_ID_RE.matcher(chatId.trim()).matches();
    }

    static boolean isConfigured(Context ctx) {
        SharedPreferences p = ctx.getApplicationContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        return isValidToken(p.getString(KEY_TOKEN, "")) && isValidChatId(p.getString(KEY_CHAT, ""));
    }

    static void sendWatchPingAsync(final Context ctx, final String text, final Runnable onDone) {
        final Context app = ctx.getApplicationContext();
        new Thread(new Runnable() {
            @Override public void run() {
                try {
                    sendSync(app, text, "watch-ping");
                } catch (Exception ignored) {
                } finally {
                    if (onDone != null) onDone.run();
                }
            }
        }, "tg-watch-ping").start();
    }

    static String statusJson(Context ctx) {
        SharedPreferences p = ctx.getApplicationContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        String tok = p.getString(KEY_TOKEN, "");
        String chat = p.getString(KEY_CHAT, "");
        boolean auto = p.getBoolean(KEY_AUTO, true);
        boolean configured = isValidToken(tok) && isValidChatId(chat);
        boolean hasToken = isValidToken(tok);
        return "{\"configured\":" + configured
                + ",\"hasToken\":" + hasToken
                + ",\"autoPostSave\":" + auto
                + ",\"chatId\":\"" + escapeJson(chat) + "\"}";
    }

    static String saveConfig(Context ctx, String token, String chatId, boolean autoPostSave) {
        SharedPreferences p = ctx.getApplicationContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        String existingTok = p.getString(KEY_TOKEN, "");
        String tok = token == null ? "" : token.trim();
        if (tok.isEmpty()) tok = existingTok;
        String chat = chatId == null ? "" : chatId.trim();
        if (!tok.isEmpty() && !isValidToken(tok)) {
            return "{\"ok\":false,\"error\":\"Formato Bot Token non valido.\"}";
        }
        if (!chat.isEmpty() && !isValidChatId(chat)) {
            return "{\"ok\":false,\"error\":\"Chat ID non valido (deve essere numerico).\"}";
        }
        p.edit()
                .putString(KEY_TOKEN, tok)
                .putString(KEY_CHAT, chat)
                .putBoolean(KEY_AUTO, autoPostSave)
                .apply();
        return "{\"ok\":true,\"status\":" + statusJson(ctx) + "}";
    }

    static void clearConfig(Context ctx) {
        ctx.getApplicationContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().clear().apply();
    }

    static void detectChatIdAsync(final Context ctx, final String maybeToken) {
        final Context app = ctx.getApplicationContext();
        new Thread(new Runnable() {
            @Override public void run() {
                String res = detectChatIdSync(app, maybeToken);
                MainActivity.notifyJs("palestraTelegramDirectResult", res);
            }
        }, "tg-detect").start();
    }

    private static String detectChatIdSync(Context app, String maybeToken) {
        SharedPreferences p = app.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        String tok = maybeToken == null ? "" : maybeToken.trim();
        if (tok.isEmpty()) tok = p.getString(KEY_TOKEN, "");
        if (!isValidToken(tok)) {
            return "{\"ok\":false,\"action\":\"detect\",\"error\":\"Inserisci prima il Bot Token di @BotFather.\"}";
        }
        HttpURLConnection conn = null;
        try {
            URL url = new URL("https://api.telegram.org/bot" + tok + "/getUpdates?limit=10");
            conn = (HttpURLConnection) url.openConnection();
            conn.setRequestMethod("GET");
            conn.setConnectTimeout(TIMEOUT_MS);
            conn.setReadTimeout(TIMEOUT_MS);
            int code = conn.getResponseCode();
            String body = readStream(code >= 200 && code < 300 ? conn.getInputStream() : conn.getErrorStream());
            if (code < 200 || code >= 300) {
                String desc = extractDescription(body);
                return "{\"ok\":false,\"action\":\"detect\",\"error\":\"" + escapeJson(desc.isEmpty() ? "Errore Telegram (" + code + ")" : desc) + "\"}";
            }
            String chatId = extractChatIdFromUpdates(body);
            if (chatId == null) {
                return "{\"ok\":false,\"action\":\"detect\",\"error\":\"Nessun messaggio recente trovato. Apri il bot su Telegram, invia /start (o un messaggio) e riprova.\"}";
            }
            p.edit().putString(KEY_TOKEN, tok).putString(KEY_CHAT, chatId).apply();
            return "{\"ok\":true,\"action\":\"detect\",\"chatId\":\"" + escapeJson(chatId) + "\",\"status\":" + statusJson(app) + "}";
        } catch (Exception e) {
            return "{\"ok\":false,\"action\":\"detect\",\"error\":\"Connessione a Telegram non riuscita.\"}";
        } finally {
            if (conn != null) conn.disconnect();
        }
    }

    static void sendAsync(final Context ctx, final String text, final String kind) {
        final Context app = ctx.getApplicationContext();
        new Thread(new Runnable() {
            @Override public void run() {
                String res = sendSync(app, text, kind);
                MainActivity.notifyJs("palestraTelegramDirectResult", res);
            }
        }, "tg-send").start();
    }

    private static String sendSync(Context app, String text, String kind) {
        String safeKind = kind == null ? "send" : kind;
        SharedPreferences p = app.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        String tok = p.getString(KEY_TOKEN, "");
        String chat = p.getString(KEY_CHAT, "");
        if (!isValidToken(tok) || !isValidChatId(chat)) {
            return "{\"ok\":false,\"action\":\"" + escapeJson(safeKind) + "\",\"error\":\"Configura Bot Token e Chat ID in Impostazioni.\"}";
        }
        if (text == null || text.trim().isEmpty()) {
            return "{\"ok\":false,\"action\":\"" + escapeJson(safeKind) + "\",\"error\":\"Messaggio vuoto.\"}";
        }
        HttpURLConnection conn = null;
        try {
            URL url = new URL("https://api.telegram.org/bot" + tok + "/sendMessage");
            conn = (HttpURLConnection) url.openConnection();
            conn.setRequestMethod("POST");
            conn.setConnectTimeout(TIMEOUT_MS);
            conn.setReadTimeout(TIMEOUT_MS);
            conn.setDoOutput(true);
            conn.setRequestProperty("Content-Type", "application/json; charset=UTF-8");
            byte[] payload = buildPayloadJson(chat, text).getBytes(StandardCharsets.UTF_8);
            try (OutputStream os = conn.getOutputStream()) {
                os.write(payload);
            }
            int code = conn.getResponseCode();
            String body = readStream(code >= 200 && code < 300 ? conn.getInputStream() : conn.getErrorStream());
            if (code >= 200 && code < 300) {
                return "{\"ok\":true,\"action\":\"" + escapeJson(safeKind) + "\"}";
            }
            String desc = extractDescription(body);
            return "{\"ok\":false,\"action\":\"" + escapeJson(safeKind) + "\",\"error\":\""
                    + escapeJson(desc.isEmpty() ? "Errore Telegram (" + code + ")" : desc) + "\"}";
        } catch (Exception e) {
            return "{\"ok\":false,\"action\":\"" + escapeJson(safeKind) + "\",\"error\":\"Invio a Telegram non riuscito (controlla la connessione).\"}";
        } finally {
            if (conn != null) conn.disconnect();
        }
    }

    static String buildPayloadJson(String chatId, String text) {
        String t = text == null ? "" : text.trim();
        if (t.length() > MAX_TEXT) t = t.substring(0, MAX_TEXT - 1) + "…";
        return "{\"chat_id\":\"" + escapeJson(chatId == null ? "" : chatId.trim())
                + "\",\"text\":\"" + escapeJson(t)
                + "\",\"parse_mode\":\"HTML\",\"disable_web_page_preview\":true}";
    }

    static String extractChatIdFromUpdates(String updatesJson) {
        if (updatesJson == null || updatesJson.isEmpty()) return null;
        Matcher m = UPDATE_CHAT_RE.matcher(updatesJson);
        String last = null;
        while (m.find()) {
            last = m.group(1);
        }
        return last;
    }

    static String extractDescription(String json) {
        if (json == null || json.isEmpty()) return "";
        Matcher m = DESC_RE.matcher(json);
        if (!m.find()) return "";
        return m.group(1).replace("\\\"", "\"").replace("\\\\", "\\");
    }

    private static String readStream(InputStream is) {
        if (is == null) return "";
        try {
            ByteArrayOutputStream bos = new ByteArrayOutputStream();
            byte[] buf = new byte[2048];
            int n;
            int total = 0;
            while ((n = is.read(buf)) > 0 && total < 65536) {
                bos.write(buf, 0, n);
                total += n;
            }
            return new String(bos.toByteArray(), StandardCharsets.UTF_8);
        } catch (Exception e) {
            return "";
        } finally {
            try { is.close(); } catch (Exception ignored) {}
        }
    }

    private static String escapeJson(String s) {
        if (s == null) return "";
        StringBuilder sb = new StringBuilder(s.length() + 16);
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            switch (c) {
                case '\\': sb.append("\\\\"); break;
                case '"': sb.append("\\\""); break;
                case '\n': sb.append("\\n"); break;
                case '\r': sb.append("\\r"); break;
                case '\t': sb.append("\\t"); break;
                default:
                    if (c < 0x20) sb.append(String.format("\\u%04x", (int) c));
                    else sb.append(c);
            }
        }
        return sb.toString();
    }
}
