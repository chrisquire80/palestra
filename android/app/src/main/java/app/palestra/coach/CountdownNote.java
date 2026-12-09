package app.palestra.coach;

import java.util.Arrays;
import java.util.List;

/**
 * Forma della notifica di recupero che Android puo' promuovere
 * (blocco schermo in evidenza e chip con il cronometro).
 *
 * Notification.hasPromotableCharacteristics su Android 16 col flag uiRichOngoing
 * (il percorso del Pixel: la 1.0.30, senza setColorized, è promossa) chiede insieme:
 * richiesta di promozione, ongoing, titolo, stile standard oppure BigTextStyle, CallStyle,
 * ProgressStyle o MetricStyle, niente group summary, niente RemoteViews, niente setColorized.
 * Il ramo vecchio del flag, invece, promuoveva solo le colorizzate (o CallStyle ongoing):
 * non è quello del telefono, e setColorized lì farebbe fallire il ramo nuovo.
 * DecoratedCustomViewStyle non è fra gli stili. Le azioni contestuali non aggiungono un quarto tasto.
 */
public final class CountdownNote {
    public static final String MINUS = "−15s";
    public static final String PLUS = "+15s";
    public static final String STOP = "Ferma";
    /** Notification.MAX_ACTION_BUTTONS. */
    public static final int MAX_ACTIONS = 3;

    private CountdownNote() {}

    public static List<String> actions() {
        return Arrays.asList(MINUS, PLUS, STOP);
    }

    public static boolean promotable(boolean customContent, boolean customBig, boolean customHeadsUp,
                                     String style, boolean groupSummary, boolean colorized) {
        if (customContent || customBig || customHeadsUp || groupSummary || colorized) return false;
        return style == null
                || "BigTextStyle".equals(style)
                || "CallStyle".equals(style)
                || "ProgressStyle".equals(style)
                || "MetricStyle".equals(style);
    }

    /**
     * Regole del ramo uiRichOngoing. {@code style} null è lo stile standard (sotto API 36);
     * «ProgressStyle» è la barra su API 36. Entrambi sono promuovibili, colorized no.
     */
    public static boolean liveUpdate(boolean requested, boolean ongoing, boolean hasTitle,
                                     boolean customViews, String style, boolean groupSummary,
                                     boolean colorized) {
        if (!requested || !ongoing || !hasTitle || customViews || groupSummary || colorized) return false;
        return style == null
                || "BigTextStyle".equals(style)
                || "CallStyle".equals(style)
                || "ProgressStyle".equals(style)
                || "MetricStyle".equals(style);
    }

    /**
     * Forma di RestNotifier.buildCountdown, con o senza serie armata.
     * Sotto API 36 lo stile è standard; da API 36 è ProgressStyle. Mai colorized, mai RemoteViews.
     */
    public static boolean shapeUsedForCountdown() {
        return liveUpdate(true, true, true, false, null, false, false)
                && liveUpdate(true, true, true, false, "ProgressStyle", false, false)
                && !liveUpdate(true, true, true, false, "ProgressStyle", false, true)
                && actions().size() == MAX_ACTIONS
                && !actions().contains("Serie fatta");
    }
}
