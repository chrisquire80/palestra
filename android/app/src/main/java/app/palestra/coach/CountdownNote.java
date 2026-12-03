package app.palestra.coach;

import java.util.Arrays;
import java.util.List;

/**
 * Forma della notifica di recupero che Android puo' promuovere
 * (blocco schermo in evidenza e chip con il cronometro).
 *
 * Allineata a Notification.hasPromotableCharacteristics: stile standard, BigTextStyle,
 * CallStyle, ProgressStyle o MetricStyle; niente RemoteViews (ne' content, ne' big, ne' heads-up);
 * niente group summary; niente setColorized. DecoratedCustomViewStyle non e' fra gli stili ammessi.
 * Le azioni contestuali non aggiungono un quarto tasto: su una notifica gia' promossa il sistema non le mostra.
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

    /** Forma di RestNotifier.buildCountdown, sia con una serie armata sia senza. */
    public static boolean shapeUsedForCountdown() {
        return promotable(false, false, false, null, false, false)
                && actions().size() == MAX_ACTIONS
                && !actions().contains("Serie fatta");
    }
}
