package app.palestra.coach;

/**
 * Quali righe del piè di pagina stanno intere nell'altezza che il launcher assegna (dp).
 * Fermo: intestazione, titolo, sottotitolo, bilancio, livello. La barra e poi streak/XP
 * solo se c'è spazio, così niente viene tagliato a metà.
 *
 * In recupero il cronometro (28sp) e i tasti stanno sulla stessa riga. Uno sotto l'altro
 * quella coppia è circa 70dp e, sulle 2 celle del Pixel, il livello finiva oltre il bordo
 * arrotondato. La riga unica costa {@link #COUNTDOWN_ROW_DP}: la barra e streak/XP
 * chiedono quell'altezza in più rispetto al widget fermo.
 */
final class WidgetFit {
    private WidgetFit() {}

    /** Altezza da cui, a riposo, entra la barra della settimana. Sotto resta il livello. */
    static final int PROGRESS_AT_DP = 156;
    /** Tre celle o un widget allungato: anche la riga streak / XP. */
    static final int META_AT_DP = 196;
    /**
     * Quanto la riga di recupero toglie al margine già contato in {@link #PROGRESS_AT_DP}.
     * Sul Pixel in home il widget è circa 188dp: con questo scarto la barra resta,
     * streak/XP no.
     */
    static final int COUNTDOWN_ROW_DP = 28;

    static boolean showProgress(int heightDp) {
        return showProgress(heightDp, false);
    }

    static boolean showMeta(int heightDp) {
        return showMeta(heightDp, false);
    }

    static boolean showProgress(int heightDp, boolean timing) {
        return heightDp >= PROGRESS_AT_DP + (timing ? COUNTDOWN_ROW_DP : 0);
    }

    static boolean showMeta(int heightDp, boolean timing) {
        return heightDp >= META_AT_DP + (timing ? COUNTDOWN_ROW_DP : 0);
    }
}
