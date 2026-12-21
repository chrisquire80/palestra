package app.palestra.coach;

/**
 * Testo della notifica «Serie fatta». Sta fuori dal conto alla rovescia: quella notifica
 * ha gia' i tre tasti del timer e, se ci mettiamo un quarto o una RemoteViews, Android 16
 * non la promuove piu' sul blocco schermo.
 */
public final class SetDoneCopy {
    private SetDoneCopy() {}

    /** Non chiede l'aggiornamento in tempo reale: il chip del cronometro resta al recupero. */
    public static boolean requestsPromotion() {
        return false;
    }

    public static boolean visible(String status) {
        return SetLogMachine.ARMED.equals(status) || SetLogMachine.SENDING.equals(status)
                || SetLogMachine.OK.equals(status) || SetLogMachine.ERROR.equals(status);
    }

    static boolean canPost(String status, boolean restRunning, long endAt, long now) {
        return restRunning && endAt > now && visible(status);
    }

    /** Same guard for posting and tapping. Never act on a yesterday/legacy/in-flight set. */
    static boolean canOfferReady(String status, boolean readyMode, String date, String today,
                                 boolean restRunning, long endAt, long now) {
        return readyMode && SetLogMachine.ARMED.equals(status) && today.equals(date)
                && !(restRunning && endAt > now);
    }

    /** Su «ok» il tasto non c'e': la serie e' gia' registrata. Un tocco durante l'invio non parte una seconda richiesta. */
    public static boolean tappable(String status) {
        return SetLogMachine.ARMED.equals(status) || SetLogMachine.SENDING.equals(status)
                || SetLogMachine.ERROR.equals(status);
    }

    public static boolean logged(String status) {
        return SetLogMachine.OK.equals(status);
    }

    /**
     * Riga della notifica. Se la serie non e' ancora registrata il testo inizia con l'invito al tocco:
     * il corpo della notifica, non solo il tasto nascosto nell'espansione, manda saveSession.
     */
    public static String text(String name, int serie, String status) {
        String who = who(name, serie);
        if (logged(status)) return who.isEmpty() ? "Serie registrata" : who;
        String hint = SetLogMachine.SENDING.equals(status) ? "Registro…"
                : SetLogMachine.ERROR.equals(status) ? "Tocca per riprovare"
                : "Tocca per registrare";
        return who.isEmpty() ? hint : hint + " · " + who;
    }

    static String who(String name, int serie) {
        String n = name == null ? "" : name.trim();
        if (n.length() > 40) n = n.substring(0, 40).trim();
        if (serie > 0 && !n.isEmpty()) return n + " · serie " + serie;
        if (!n.isEmpty()) return n;
        if (serie > 0) return "Serie " + serie;
        return "";
    }
}
