package app.palestra.coach;

/**
 * Un solo invio per requestId. Il secondo tocco (o un tocco mentre la richiesta e' in corso) non parte.
 * Dopo un errore si puo' riprovare, sempre con lo stesso requestId, cosi' il foglio non crea doppioni.
 */
final class SetLogMachine {
    static final String NONE = "none";
    static final String ARMED = "armed";
    static final String SENDING = "sending";
    static final String OK = "ok";
    static final String ERROR = "error";
    /** Se il processo muore a meta', dopo questo intervallo il tocco puo' riprovare con lo stesso requestId. */
    static final long SENDING_STALE_MS = 20000L;

    String status = NONE;
    String requestId = "";
    long sendingAt;

    boolean onNotificationTap(String expectedRequest, long now) {
        if (expectedRequest == null || !expectedRequest.equals(requestId)) return false;
        return onTap(now);
    }

    boolean onTap(long now) {
        if (requestId == null || requestId.isEmpty() || NONE.equals(status)) return false;
        if (OK.equals(status)) return false;
        if (SENDING.equals(status) && now - sendingAt < SENDING_STALE_MS) return false;
        status = SENDING;
        sendingAt = now;
        return true;
    }

    boolean canRelease(long now) {
        return !SENDING.equals(status) || now - sendingAt >= SENDING_STALE_MS;
    }

    void onSuccess() { status = OK; }

    void onFailure() {
        if (!OK.equals(status)) status = ERROR;
    }
}
