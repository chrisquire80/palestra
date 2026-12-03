package app.palestra.coach;

/**
 * Come chiedere i permessi di Health Connect.
 *
 * Dal SDK 34 il contratto della libreria (connect-client 1.1.0-alpha07) delega a
 * ActivityResultContracts.RequestMultiplePermissions. L'intent che produce ha l'azione
 * {@link #UNSTARTABLE_ACTION}: nessuna activity la gestisce, la gestisce solo
 * registerForActivityResult. Avviarlo con startActivityForResult lancia ActivityNotFoundException.
 * Su Android 14+ si usa Activity.requestPermissions. Sotto, l'app Health Connect ha una activity vera.
 */
final class HealthPermRoute {
    static final int PLATFORM = 1;
    static final int APP = 2;
    static final int SETTINGS = 3;

    /** Azione che non va mai passata a startActivity. */
    static final String UNSTARTABLE_ACTION = "androidx.activity.result.contract.action.REQUEST_PERMISSIONS";

    private HealthPermRoute() {}

    static int choose(int sdkInt, boolean appIntentResolves) {
        if (sdkInt >= 34) return PLATFORM;
        if (appIntentResolves) return APP;
        return SETTINGS;
    }

    /** true se la schermata non e' comparsa (ritorno immediato, senza «non chiedere piu'»). */
    static boolean screenNeverShown(long elapsedMs, boolean anyRationale) {
        return elapsedMs >= 0 && elapsedMs < 700 && !anyRationale;
    }
}
