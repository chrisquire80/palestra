package app.palestra.coach;

/**
 * Barra del recupero: secondi già passati sul totale, gesso e ultimi secondi in rosso.
 * Il sistema non fa avanzare {@code Notification.ProgressStyle}: il valore lo riscrive l'app.
 */
public final class RestProgress {
    /** Prima API in cui esiste Notification.ProgressStyle. */
    public static final int SDK = 36;
    /** Ultimi secondi del segmento rosso (#FF9C94), come l'isola ma con un po' più di preavviso. */
    public static final int WARN_SEC = 10;
    public static final int TICK_MS = 1000;
    /** Gesso, allineato a R.color.notif_chalk. */
    public static final int CHALK = 0xFFD4F05A;
    /** Rosso dell'isola, allineato a R.color.notif_warn. */
    public static final int WARN = 0xFFFF9C94;

    private RestProgress() {}

    public static boolean useBar(int sdk, int totalSec) {
        return sdk >= SDK && totalSec > 0;
    }

    public static int remainingSec(long endAt, long now) {
        if (endAt <= now) return 0;
        return (int) Math.ceil((endAt - now) / 1000.0);
    }

    /** Lunghezza della barra: il totale salvato, o il tempo che resta se è più lungo (prima che +15s lo aggiorni). */
    public static int barTotal(int totalSec, long endAt, long now) {
        return Math.max(0, Math.max(totalSec, remainingSec(endAt, now)));
    }

    /** Secondi già passati, tra 0 e la lunghezza della barra. */
    public static int elapsed(int totalSec, long endAt, long now) {
        int total = barTotal(totalSec, endAt, now);
        if (total <= 0) return 0;
        int rem = Math.min(total, remainingSec(endAt, now));
        return total - rem;
    }

    /**
     * Due lunghezze: segmento gesso e segmento degli ultimi {@link #WARN_SEC} secondi.
     * Se il recupero è più corto della finestra, c'è solo il segmento rosso.
     * Una lunghezza 0 non va passata a {@code Segment}: il costruttore vuole un valore positivo.
     */
    public static int[] segments(int total) {
        if (total <= 0) return new int[]{0, 0};
        if (total <= WARN_SEC) return new int[]{0, total};
        return new int[]{total - WARN_SEC, WARN_SEC};
    }
}
