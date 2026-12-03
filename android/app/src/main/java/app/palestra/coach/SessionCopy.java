package app.palestra.coach;

/** Testo della notifica di sessione, e quando puo' stare accanto al conto alla rovescia (mai: il recupero basta). */
public final class SessionCopy {
    /** Dopo questo silenzio la notifica si chiude da sola, anche se la pagina non ha fatto in tempo a dirlo. */
    public static final long FRESH_MS = 6L * 60L * 60L * 1000L;

    private SessionCopy() {}

    public static String line(String exercise, int set, int of, boolean save) {
        String name = exercise == null ? "" : exercise.trim();
        if (name.length() > 40) name = name.substring(0, 40).trim();
        if (save) {
            if (name.isEmpty()) return "Tocca per salvare la sessione";
            return name + ", serie fatte · tocca per salvare";
        }
        if (set > 0 && of > 0) {
            String series = "serie " + set + " di " + of;
            return name.isEmpty() ? cap(series) : name + ", " + series;
        }
        if (set > 0) {
            String series = "serie " + set;
            return name.isEmpty() ? cap(series) : name + ", " + series;
        }
        return name.isEmpty() ? "Allenamento in corso" : name;
    }

    /** true solo se la sessione e' aperta, il recupero non sta gia' occupando la notifica, e non e' scaduta. */
    public static boolean ownNotification(boolean active, boolean restRunning, long updatedAt, long now) {
        if (!active || restRunning) return false;
        if (updatedAt <= 0) return false;
        return now - updatedAt <= FRESH_MS;
    }

    private static String cap(String s) {
        if (s.isEmpty()) return s;
        return Character.toUpperCase(s.charAt(0)) + s.substring(1);
    }
}
