package app.palestra.coach;

/**
 * Cancello del ripubblico ogni secondo. Dopo Ferma o la fine, il token vecchio non pubblica più:
 * un tick già partito non può rimettere la notifica (niente zombie).
 */
public final class CountdownTicks {
    private int epoch;
    private boolean live;

    public synchronized int arm() {
        live = true;
        return ++epoch;
    }

    public synchronized int disarm() {
        live = false;
        return ++epoch;
    }

    public synchronized boolean isLive() {
        return live;
    }

    public synchronized int epoch() {
        return epoch;
    }

    public synchronized boolean epochMatches(int token) {
        return live && token == epoch;
    }

    /** Il token è quello armato adesso, il recupero è acceso e non è ancora scaduto. */
    public synchronized boolean mayPost(int token, boolean running, long endAt, long now) {
        return epochMatches(token) && running && endAt > now;
    }
}
