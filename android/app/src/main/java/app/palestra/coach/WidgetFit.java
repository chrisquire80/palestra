package app.palestra.coach;

/**
 * Quali righe del widget stanno intere nell'altezza che il launcher assegna (dp).
 * Sotto, in ordine: intestazione, titolo, sottotitolo su una riga, bilancio, livello.
 * La barra e poi streak/XP compaiono solo se c'è spazio, così niente viene tagliato a metà.
 */
final class WidgetFit {
    private WidgetFit() {}

    /** Altezza tipica di 2 celle: entra tutto tranne streak e XP. */
    static final int PROGRESS_AT_DP = 156;
    /** Tre celle o un widget allungato: anche la riga streak / XP. */
    static final int META_AT_DP = 196;

    static boolean showProgress(int heightDp) {
        return heightDp >= PROGRESS_AT_DP;
    }

    static boolean showMeta(int heightDp) {
        return heightDp >= META_AT_DP;
    }
}
