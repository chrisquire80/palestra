package app.palestra.coach;

import java.time.LocalDate;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;

/**
 * Sonno letto da Health Connect, confrontato con le notti recenti della stessa persona.
 * Non inventa minuti: se non c'e' una notte, il risultato e' nullo.
 * Il testo e' un'indicazione, non un consiglio medico: la frase medica sta nella PWA.
 */
public final class SleepAdvice {
    private SleepAdvice() {}

    /** Una sessione gia' letta. deepMin &lt; 0 se non ci sono fasi (profondo/leggero/REM). */
    public static final class Span {
        public final long startMs;
        public final long endMs;
        public final int deepMin;
        public final int remMin;
        public final int lightMin;
        public final int awakeMin;
        public final boolean zepp;

        public Span(long startMs, long endMs, int deepMin, int remMin, int lightMin, int awakeMin, boolean zepp) {
            this.startMs = startMs;
            this.endMs = endMs;
            this.deepMin = deepMin;
            this.remMin = remMin;
            this.lightMin = lightMin;
            this.awakeMin = awakeMin;
            this.zepp = zepp;
        }
    }

    /** Notte assegnata alla mattina in cui finisce (data locale). */
    public static final class Night {
        public final String date;
        public final int minutes;
        public final int deepMin;
        public final int remMin;
        public final int lightMin;
        public final int awakeMin;
        /** zepp, other o mixed. */
        public final String from;

        public Night(String date, int minutes, int deepMin, int remMin, int lightMin, int awakeMin, String from) {
            this.date = date;
            this.minutes = minutes;
            this.deepMin = deepMin;
            this.remMin = remMin;
            this.lightMin = lightMin;
            this.awakeMin = awakeMin;
            this.from = from == null ? "" : from;
        }
    }

    /** 0 = dato assente o non usato. La media e' delle misure precedenti, non dell'ultima. */
    public static final class Vitals {
        public static final Vitals NONE = new Vitals(0, 0, 0, 0);
        public final int restingBpm;
        public final int restingAvg;
        public final int hrvMs;
        public final int hrvAvg;

        public Vitals(int restingBpm, int restingAvg, int hrvMs, int hrvAvg) {
            this.restingBpm = restingBpm;
            this.restingAvg = restingAvg;
            this.hrvMs = hrvMs;
            this.hrvAvg = hrvAvg;
        }
    }

    public static final class Result {
        public final String tone;
        public final String text;
        public final int avgMinutes;
        public final int compared;

        Result(String tone, String text, int avgMinutes, int compared) {
            this.tone = tone;
            this.text = text;
            this.avgMinutes = avgMinutes;
            this.compared = compared;
        }
    }

    /**
     * Media delle misure dopo la prima (la piu' recente). 0 se sono meno di tre.
     * L'array e' dal piu' recente al piu' vecchio.
     */
    public static int baseline(int[] newestFirst) {
        if (newestFirst == null || newestFirst.length < 4) return 0;
        int n = 0;
        int sum = 0;
        int i;
        for (i = 1; i < newestFirst.length && n < 7; i++) {
            if (newestFirst[i] <= 0) continue;
            sum += newestFirst[i];
            n++;
        }
        if (n < 3) return 0;
        return (int) Math.round(sum / (double) n);
    }

    /**
     * Raggruppa le sessioni per mattina, in Europe/Rome se zone e' quello.
     * Una sessione entra nella notte solo se copre almeno un'ora fra le 21 e le 9:
     * un pisolino di giorno non diventa «stanotte». Sessioni sovrapposte (Zepp e un'altra app)
     * non si sommano: resta la piu' lunga, con preferenza per Zepp se la durata e' simile.
     */
    public static List<Night> nights(List<Span> spans, ZoneId zone, LocalDate today, int days) {
        List<Night> out = new ArrayList<>();
        if (spans == null || zone == null || today == null || days <= 0) return out;
        int back;
        for (back = days - 1; back >= 0; back--) {
            LocalDate morning = today.minusDays(back);
            long wideStart = morning.minusDays(1).atTime(18, 0).atZone(zone).toInstant().toEpochMilli();
            long wideEnd = morning.atTime(14, 0).atZone(zone).toInstant().toEpochMilli();
            long coreStart = morning.minusDays(1).atTime(21, 0).atZone(zone).toInstant().toEpochMilli();
            long coreEnd = morning.atTime(9, 0).atZone(zone).toInstant().toEpochMilli();
            List<Span> hit = new ArrayList<>();
            int i;
            for (i = 0; i < spans.size(); i++) {
                Span s = spans.get(i);
                if (s == null || s.endMs <= s.startMs) continue;
                if (overlap(s.startMs, s.endMs, coreStart, coreEnd) < 60L * 60000L) continue;
                if (overlap(s.startMs, s.endMs, wideStart, wideEnd) < 15L * 60000L) continue;
                hit.add(s);
            }
            hit = dedupe(hit);
            int minutes = 0;
            int deep = 0;
            int rem = 0;
            int light = 0;
            int awake = 0;
            boolean staged = !hit.isEmpty();
            int zepp = 0;
            int other = 0;
            for (i = 0; i < hit.size(); i++) {
                Span s = hit.get(i);
                long from = Math.max(s.startMs, wideStart);
                long to = Math.min(s.endMs, wideEnd);
                int part = (int) Math.round((to - from) / 60000.0);
                if (part < 15) continue;
                minutes += part;
                if (s.zepp) zepp++;
                else other++;
                if (s.deepMin < 0) staged = false;
            }
            if (minutes < 30) continue;
            if (staged) {
                for (i = 0; i < hit.size(); i++) {
                    Span s = hit.get(i);
                    long from = Math.max(s.startMs, wideStart);
                    long to = Math.min(s.endMs, wideEnd);
                    long total = s.endMs - s.startMs;
                    if (total <= 0 || to <= from) continue;
                    double scale = (double) (to - from) / (double) total;
                    deep += (int) Math.round(Math.max(0, s.deepMin) * scale);
                    rem += (int) Math.round(Math.max(0, s.remMin) * scale);
                    light += (int) Math.round(Math.max(0, s.lightMin) * scale);
                    awake += (int) Math.round(Math.max(0, s.awakeMin) * scale);
                }
            }
            String from = zepp > 0 && other > 0 ? "mixed" : (zepp > 0 ? "zepp" : "other");
            out.add(new Night(
                    morning.toString(),
                    minutes,
                    staged ? deep : -1,
                    staged ? rem : -1,
                    staged ? light : -1,
                    staged ? awake : -1,
                    from
            ));
        }
        return out;
    }

    /** null se manca la notte di today (yyyy-mm-dd). Non sostituisce la notte di ieri. */
    public static Result advise(List<Night> nights, String today, Vitals vitals) {
        if (nights == null || today == null || today.isEmpty()) return null;
        Night last = null;
        int i;
        for (i = 0; i < nights.size(); i++) {
            if (today.equals(nights.get(i).date)) last = nights.get(i);
        }
        if (last == null) return null;
        if (vitals == null) vitals = Vitals.NONE;
        List<Night> prior = new ArrayList<>();
        for (i = nights.size() - 1; i >= 0 && prior.size() < 7; i--) {
            Night n = nights.get(i);
            if (n.date != null && n.date.compareTo(today) < 0) prior.add(n);
        }
        int compared = prior.size();
        int avg = 0;
        String durationTone = "few";
        if (compared >= 3) {
            int sum = 0;
            for (i = 0; i < prior.size(); i++) sum += prior.get(i).minutes;
            avg = (int) Math.round(sum / (double) prior.size());
            int delta = last.minutes - avg;
            if (delta <= -45) durationTone = "easy";
            else if (delta >= 30) durationTone = "push";
            else durationTone = "steady";
        }
        int rank = rankOf(durationTone);
        boolean stagesNote = false;
        boolean rhrNote = false;
        boolean hrvNote = false;
        boolean shortNote = false;
        if (rank >= 0 && stagesMuchLower(last, prior)) {
            stagesNote = true;
            rank = Math.max(0, rank - 1);
        }
        if (rank >= 0 && vitals.restingBpm > 0 && vitals.restingAvg > 0 && vitals.restingBpm >= vitals.restingAvg + 8) {
            rhrNote = true;
            rank = Math.max(0, rank - 1);
        }
        if (rank >= 0 && vitals.hrvMs > 0 && vitals.hrvAvg > 0 && vitals.hrvMs * 5L <= vitals.hrvAvg * 4L) {
            hrvNote = true;
            rank = Math.max(0, rank - 1);
        }
        if (rank > 1 && last.minutes < 360) {
            rank = 1;
            shortNote = true;
        }
        String tone = rank < 0 ? "few" : toneOf(rank);
        StringBuilder sb = new StringBuilder();
        sb.append("Stanotte hai dormito ").append(durationIt(last.minutes));
        if (compared >= 3) {
            if ("easy".equals(durationTone)) sb.append(", meno della tua media di ");
            else if ("push".equals(durationTone)) sb.append(", più della tua media di ");
            else sb.append(", in linea con la tua media di ");
            sb.append(durationIt(avg)).append(".");
        } else {
            sb.append(". Non ho ancora abbastanza notti tue per un confronto.");
        }
        if (stagesNote) sb.append(" Sonno profondo e REM sotto il tuo solito.");
        if (rhrNote) sb.append(" Frequenza a riposo più alta del tuo solito.");
        if (hrvNote) sb.append(" Variabilità cardiaca sotto il tuo solito.");
        if (shortNote) sb.append(" È comunque una notte corta.");
        if ("easy".equals(tone)) sb.append(" Oggi sembra una giornata per andarci piano.");
        else if ("push".equals(tone)) sb.append(" Oggi può essere una giornata per spingere, se ti senti bene.");
        else if ("steady".equals(tone)) sb.append(" Allenati come al solito.");
        return new Result(tone, sb.toString(), compared >= 3 ? avg : 0, compared);
    }

    public static String durationIt(int minutes) {
        if (minutes < 0) minutes = 0;
        int h = minutes / 60;
        int m = minutes % 60;
        if (h == 0) return m == 1 ? "1 minuto" : (m + " minuti");
        String hs = h == 1 ? "1 ora" : (h + " ore");
        if (m == 0) return hs;
        String ms = m == 1 ? "1 minuto" : (m + " minuti");
        return hs + " e " + ms;
    }

    private static int rankOf(String tone) {
        if ("easy".equals(tone)) return 0;
        if ("steady".equals(tone)) return 1;
        if ("push".equals(tone)) return 2;
        return -1;
    }

    private static String toneOf(int rank) {
        if (rank <= 0) return "easy";
        if (rank == 1) return "steady";
        return "push";
    }

    private static boolean stagesMuchLower(Night last, List<Night> prior) {
        double lastR = restorative(last);
        if (lastR < 0) return false;
        int n = 0;
        double sum = 0;
        int i;
        for (i = 0; i < prior.size(); i++) {
            double r = restorative(prior.get(i));
            if (r < 0) continue;
            sum += r;
            n++;
        }
        if (n < 3) return false;
        return lastR + 0.15 < (sum / n);
    }

    private static double restorative(Night n) {
        if (n == null || n.deepMin < 0 || n.remMin < 0 || n.minutes <= 0) return -1;
        int rest = Math.min(n.minutes, Math.max(0, n.deepMin) + Math.max(0, n.remMin));
        return rest / (double) n.minutes;
    }

    private static long overlap(long a0, long a1, long b0, long b1) {
        return Math.max(0L, Math.min(a1, b1) - Math.max(a0, b0));
    }

    private static List<Span> dedupe(List<Span> spans) {
        List<Span> sorted = new ArrayList<>(spans);
        Collections.sort(sorted, (a, b) -> {
            long ad = (a.endMs - a.startMs) + (a.zepp ? 10L * 60000L : 0L);
            long bd = (b.endMs - b.startMs) + (b.zepp ? 10L * 60000L : 0L);
            return Long.compare(bd, ad);
        });
        List<Span> kept = new ArrayList<>();
        int i;
        for (i = 0; i < sorted.size(); i++) {
            Span s = sorted.get(i);
            boolean dup = false;
            int k;
            for (k = 0; k < kept.size(); k++) {
                Span prev = kept.get(k);
                long over = overlap(s.startMs, s.endMs, prev.startMs, prev.endMs);
                long shorter = Math.min(s.endMs - s.startMs, prev.endMs - prev.startMs);
                if (shorter > 0 && over * 2 >= shorter) {
                    dup = true;
                    break;
                }
            }
            if (!dup) kept.add(s);
        }
        return kept;
    }
}
