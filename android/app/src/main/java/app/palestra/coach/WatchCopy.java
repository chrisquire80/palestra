package app.palestra.coach;

/**
 * Formattazione compatta delle notifiche per schermi tondi di smartwatch (es. Amazfit Balance 2 / Zepp):
 * titoli brevi non troncati e corpo sintetico con esercizio, serie e carico.
 */
final class WatchCopy {
    private static final int MAX_LINE = 46;

    private WatchCopy() {}

    static String doneTitle() {
        return "Vai! · Fine recupero";
    }

    static String doneBody(String label, String detail) {
        String l = label == null ? "" : label.trim();
        String d = detail == null ? "" : detail.trim();
        String combined;
        if (!l.isEmpty() && !d.isEmpty()) {
            combined = l + " · " + d;
        } else if (!l.isEmpty()) {
            combined = l;
        } else if (!d.isEmpty()) {
            combined = "Prossima serie · " + d;
        } else {
            combined = "Prossima serie";
        }
        return clip(combined, MAX_LINE);
    }

    static String doneChannel(boolean watchOnly) {
        return watchOnly ? RestNotifier.CH_DONE_WATCH : RestNotifier.CH_DONE;
    }

    static boolean shouldPlayPhoneSound(String mode, boolean watchOnly) {
        return !watchOnly && mode != null && !"off".equals(mode);
    }

    private static String clip(String s, int max) {
        if (s.length() <= max) return s;
        return s.substring(0, max - 1).trim() + "…";
    }
}
