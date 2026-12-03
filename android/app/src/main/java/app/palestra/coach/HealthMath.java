package app.palestra.coach;

/**
 * Conti sulla frequenza cardiaca, senza Health Connect: cosi' si possono verificare
 * i numeri che poi mostriamo (media, minimo, massimo) scartando gli zeri del watch.
 */
final class HealthMath {
    private HealthMath() {}

    /** @return {min, max, avg, n} oppure null se nessun battito e' fra 30 e 230. */
    static int[] hrStats(long[] bpm) {
        if (bpm == null || bpm.length == 0) return null;
        long min = Long.MAX_VALUE;
        long max = 0;
        long sum = 0;
        int n = 0;
        int i;
        for (i = 0; i < bpm.length; i++) {
            long v = bpm[i];
            if (v < 30 || v > 230) continue;
            if (v < min) min = v;
            if (v > max) max = v;
            sum += v;
            n++;
        }
        if (n == 0) return null;
        return new int[]{(int) min, (int) max, (int) Math.round(sum / (double) n), n};
    }
}
