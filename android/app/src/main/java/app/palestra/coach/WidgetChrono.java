package app.palestra.coach;

/**
 * Base del Chronometer nel widget. RemoteViews.setChronometer vuole
 * SystemClock.elapsedRealtime(), non l'orologio di parete. endAt del recupero e' epoch.
 * Il conto alla rovescia mostrato e' base - elapsedRealtime, e il sistema lo fa scendere da solo.
 */
public final class WidgetChrono {
    private WidgetChrono() {}

    public static long countdownBase(long elapsedRealtime, long nowWall, long endAtWall) {
        return elapsedRealtime + (endAtWall - nowWall);
    }

    /** Il widget torna alla scheda di oggi quando il recupero non e' piu' in corso. */
    public static boolean showCountdown(boolean running, long endAt, long now) {
        return running && endAt > now;
    }
}
