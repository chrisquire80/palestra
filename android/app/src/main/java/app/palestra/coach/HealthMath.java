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

    /**
     * Stima le kcal bruciate in una sessione di forza (MET 5.0-6.5 in base a densita' di serie e tonnellaggio).
     * Restituisce 0 se la durata non e' positiva.
     */
    static int estimateWorkoutKcal(double durationMin, double bodyWeightKg, int sets, double tonnageKg) {
        if (durationMin <= 0.0 || Double.isNaN(durationMin)) return 0;
        double dur = Math.max(1.0, Math.min(360.0, durationMin));
        double weight = (bodyWeightKg >= 35.0 && bodyWeightKg <= 200.0 && !Double.isNaN(bodyWeightKg))
                ? bodyWeightKg : 75.0;
        double boost = 0.0;
        if (sets > 0) {
            double setsPerMin = sets / dur;
            boost += Math.min(1.0, Math.max(0.0, (setsPerMin - 0.25) * 2.0));
        }
        if (tonnageKg > 0.0 && !Double.isNaN(tonnageKg)) {
            double tonnagePerMin = tonnageKg / dur;
            boost += Math.min(0.5, Math.max(0.0, (tonnagePerMin - 80.0) / 240.0));
        }
        double met = 5.0 + boost;
        int kcal = (int) Math.round(met * weight * (dur / 60.0));
        return Math.max(15, Math.min(1800, kcal));
    }
}
