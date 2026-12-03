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

    /** Su «ok» il tasto non c'e': la serie e' gia' registrata. Un tocco durante l'invio non parte una seconda richiesta. */
    public static boolean tappable(String status) {
        return SetLogMachine.ARMED.equals(status) || SetLogMachine.SENDING.equals(status)
                || SetLogMachine.ERROR.equals(status);
    }

    public static boolean logged(String status) {
        return SetLogMachine.OK.equals(status);
    }

    public static String text(String name, int serie) {
        String n = name == null ? "" : name.trim();
        if (n.length() > 40) n = n.substring(0, 40).trim();
        if (serie > 0 && !n.isEmpty()) return n + " · serie " + serie;
        if (!n.isEmpty()) return n;
        if (serie > 0) return "Serie " + serie;
        return "Registra la serie nel diario";
    }
}
