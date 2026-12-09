package app.palestra.coach;

import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Titolo del conto alla rovescia.
 * Sul blocco schermo Android tronca in coda: «Recupero · Lat pulldown · serie 3 di 4»
 * diventava «Recupero · Lat pulldown · se…» e la serie spariva.
 * Il titolo resta «esercizio · 3/4». «Recupero» va in subText. Il nome si accorcia, il conteggio no.
 */
public final class CountdownTitle {
    /**
     * Caratteri del titolo prima che il blocco schermo (Pixel, Android 16) metta i puntini suoi.
     * Sotto questa soglia i puntini li mettiamo sul nome, e « · 3/4» resta intero.
     */
    public static final int MAX = 26;
    /** Stato, nell'intestazione della notifica (subText), non nel titolo. */
    public static final String STATE = "Recupero";

    private static final Pattern SERIE_DI = Pattern.compile("(?i)(?:\\s*[·,]\\s*)?serie\\s+(\\d+)\\s+di\\s+(\\d+)\\s*$");
    private static final Pattern SERIE = Pattern.compile("(?i)(?:\\s*[·,]\\s*)?serie\\s+(\\d+)\\s*$");
    private static final Pattern SLASH = Pattern.compile("\\s*·\\s*(\\d+)\\s*/\\s*(\\d+)\\s*$");
    /** «esercizio · 3» quando il totale delle serie non c'è. Solo 1–2 cifre, così non mangia un nome. */
    private static final Pattern PLAIN = Pattern.compile("\\s*·\\s*(\\d{1,2})\\s*$");

    private CountdownTitle() {}

    public static String of(String raw) {
        return of(raw, MAX);
    }

    public static String of(String raw, int max) {
        int limit = Math.max(8, max);
        String s = stripState(raw == null ? "" : raw.trim());
        Matcher di = SERIE_DI.matcher(s);
        String name;
        String count;
        if (di.find()) {
            count = di.group(1) + "/" + di.group(2);
            name = s.substring(0, di.start()).trim();
        } else {
            Matcher slash = SLASH.matcher(s);
            if (slash.find()) {
                count = slash.group(1) + "/" + slash.group(2);
                name = s.substring(0, slash.start()).trim();
            } else {
                Matcher serie = SERIE.matcher(s);
                if (serie.find()) {
                    count = serie.group(1);
                    name = s.substring(0, serie.start()).trim();
                } else {
                    Matcher plain = PLAIN.matcher(s);
                    if (plain.find()) {
                        count = plain.group(1);
                        name = s.substring(0, plain.start()).trim();
                    } else {
                        count = "";
                        name = s;
                    }
                }
            }
        }
        if (name.isEmpty() && count.isEmpty()) return STATE;
        if (count.isEmpty()) return clip(name, limit);
        if (name.isEmpty()) return count.length() <= limit ? count : count.substring(0, limit);
        String suffix = " · " + count;
        if (name.length() + suffix.length() <= limit) return name + suffix;
        int room = limit - suffix.length() - 1;
        if (room < 1) return count.length() <= limit ? count : count.substring(0, limit);
        String cut = name.substring(0, Math.min(name.length(), room)).trim();
        if (cut.isEmpty()) cut = name.substring(0, 1);
        String out = cut + "…" + suffix;
        while (out.length() > limit && cut.length() > 1) {
            cut = cut.substring(0, cut.length() - 1).trim();
            if (cut.isEmpty()) break;
            out = cut + "…" + suffix;
        }
        return out;
    }

    private static String stripState(String s) {
        if (s.equalsIgnoreCase(STATE)) return "";
        String prefix = STATE + " · ";
        if (s.regionMatches(true, 0, prefix, 0, prefix.length())) {
            return s.substring(prefix.length()).trim();
        }
        return s;
    }

    private static String clip(String name, int max) {
        if (name.length() <= max) return name;
        String cut = name.substring(0, Math.max(1, max - 1)).trim();
        if (cut.isEmpty()) cut = name.substring(0, 1);
        return cut + "…";
    }
}
