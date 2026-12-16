package app.palestra.coach;

import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.ZonedDateTime;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.TreeSet;

/**
 * Raggruppa le calorie di Health Connect per giorno locale, senza sommare due volte
 * lo stesso intervallo e tenendo separate le kcal scritte da Palestra.
 * Nessun accesso a Health Connect: i test passano fette gia' lette.
 */
public final class EnergyDays {
    private static final long MERGE_GAP_MS = 10L * 60L * 1000L;
    private static final int MAX_INTERVALS = 48;

    private EnergyDays() {}

    public static final class Slice {
        public final long startMs;
        public final long endMs;
        public final double kcal;
        public final boolean ours;
        public final String source;

        public Slice(long startMs, long endMs, double kcal, boolean ours) {
            this(startMs, endMs, kcal, ours, "");
        }

        public Slice(long startMs, long endMs, double kcal, boolean ours, String source) {
            this.startMs = startMs;
            this.endMs = endMs;
            this.kcal = kcal;
            this.ours = ours;
            this.source = source == null ? "" : source;
        }
    }

    public static final class Basal {
        public final long atMs;
        public final double kcalPerDay;
        public final String source;

        public Basal(long atMs, double kcalPerDay) {
            this(atMs, kcalPerDay, "");
        }

        public Basal(long atMs, double kcalPerDay, String source) {
            this.atMs = atMs;
            this.kcalPerDay = kcalPerDay;
            this.source = source == null ? "" : source;
        }
    }

    public static final class Interval {
        public final long startMs;
        public final long endMs;
        public final int kcal;

        public Interval(long startMs, long endMs, int kcal) {
            this.startMs = startMs;
            this.endMs = endMs;
            this.kcal = kcal;
        }
    }

    public static final class Day {
        public final String date;
        public double totalWatch;
        public double totalOurs;
        public long totalCoverageMin;
        public double activeWatch;
        public double activeOurs;
        public double basal;
        public long basalAt;
        public String basalSource = "";
        public final TreeSet<String> activeSources = new TreeSet<>();
        public final TreeSet<String> totalSources = new TreeSet<>();
        public final List<Interval> active = new ArrayList<Interval>();

        public Day(String date) {
            this.date = date;
        }
    }

    private static final class Acc {
        final List<Slice> totals = new ArrayList<Slice>();
        final List<Slice> actives = new ArrayList<Slice>();
    }

    private static final class Range {
        long start;
        long end;
        double kcal;

        Range(long start, long end, double kcal) {
            this.start = start;
            this.end = end;
            this.kcal = kcal;
        }
    }

    /**
     * Un giorno per ogni data da {@code from} a {@code to} compresi, anche se è vuoto,
     * così chi legge sa che quel giorno è stato interrogato.
     */
    public static List<Day> bucket(List<Slice> totals, List<Slice> actives, List<Basal> basals,
                                    ZoneId zone, LocalDate from, LocalDate to) {
        Map<String, Acc> map = new HashMap<String, Acc>();
        if (totals != null) {
            for (int i = 0; i < totals.size(); i++) distribute(map, totals.get(i), false, zone);
        }
        if (actives != null) {
            for (int i = 0; i < actives.size(); i++) distribute(map, actives.get(i), true, zone);
        }
        List<Day> out = new ArrayList<Day>();
        if (from == null || to == null || zone == null || to.isBefore(from)) return out;
        for (LocalDate cursor = from; !cursor.isAfter(to); cursor = cursor.plusDays(1)) {
            String key = cursor.toString();
            Acc acc = map.get(key);
            Day day = new Day(key);
            long dayEnd = cursor.plusDays(1).atStartOfDay(zone).toInstant().toEpochMilli() - 1L;
            Basal sample = basalSampleOn(basals, dayEnd);
            if (sample != null) {
                day.basal = sample.kcalPerDay;
                day.basalAt = sample.atMs;
                day.basalSource = sample.source;
            }
            if (acc != null) {
                for (Slice slice : filter(acc.totals, false)) if (!slice.source.isEmpty()) day.totalSources.add(slice.source);
                for (Slice slice : filter(acc.actives, false)) if (!slice.source.isEmpty()) day.activeSources.add(slice.source);
                List<Slice> watchTotals = nonOverlapping(filter(acc.totals, false));
                day.totalWatch = sumKcal(watchTotals);
                long coverageMs = 0;
                for (Slice t : watchTotals) coverageMs += Math.max(0, t.endMs - t.startMs);
                day.totalCoverageMin = Math.round(coverageMs / 60000.0);
                day.totalOurs = deduped(filter(acc.totals, true));
                List<Slice> watchActive = nonOverlapping(filter(acc.actives, false));
                day.activeWatch = sumKcal(watchActive);
                day.activeOurs = deduped(filter(acc.actives, true));
                day.active.addAll(coalesce(watchActive, zone));
            }
            out.add(day);
        }
        return out;
    }

    /** Ultimo metabolismo basale plausibile entro 14 giorni prima della fine del giorno. */
    public static double basalOn(List<Basal> samples, long dayEndMs) {
        Basal sample = basalSampleOn(samples, dayEndMs);
        return sample == null ? 0 : sample.kcalPerDay;
    }

    private static Basal basalSampleOn(List<Basal> samples, long dayEndMs) {
        if (samples == null || samples.isEmpty()) return null;
        Basal best = null;
        for (int i = 0; i < samples.size(); i++) {
            Basal b = samples.get(i);
            if (b == null || b.atMs > dayEndMs) continue;
            if (dayEndMs - b.atMs > 14L * 24L * 60L * 60L * 1000L) continue;
            if (b.kcalPerDay < 800 || b.kcalPerDay > 4000 || Double.isNaN(b.kcalPerDay)) continue;
            if (best == null || b.atMs > best.atMs) best = b;
        }
        return best;
    }

    private static void distribute(Map<String, Acc> map, Slice slice, boolean active, ZoneId zone) {
        if (slice == null || zone == null || !(slice.kcal > 0) || Double.isNaN(slice.kcal)) return;
        long start = slice.startMs;
        long end = slice.endMs;
        if (end < start) {
            long tmp = start;
            start = end;
            end = tmp;
        }
        if (end <= start) {
            add(map, Instant.ofEpochMilli(start).atZone(zone).toLocalDate().toString(),
                    new Slice(start, end, slice.kcal, slice.ours, slice.source), active);
            return;
        }
        long total = end - start;
        long cursor = start;
        double left = slice.kcal;
        while (cursor < end) {
            ZonedDateTime z = Instant.ofEpochMilli(cursor).atZone(zone);
            long dayEnd = z.toLocalDate().plusDays(1).atStartOfDay(zone).toInstant().toEpochMilli();
            long sliceEnd = Math.min(dayEnd, end);
            long part = sliceEnd - cursor;
            double share = sliceEnd == end ? left : slice.kcal * part / (double) total;
            add(map, z.toLocalDate().toString(), new Slice(cursor, sliceEnd, share, slice.ours, slice.source), active);
            left -= share;
            cursor = sliceEnd;
        }
    }

    private static void add(Map<String, Acc> map, String day, Slice slice, boolean active) {
        Acc acc = map.get(day);
        if (acc == null) {
            acc = new Acc();
            map.put(day, acc);
        }
        if (active) acc.actives.add(slice);
        else acc.totals.add(slice);
    }

    private static List<Slice> filter(List<Slice> slices, boolean ours) {
        List<Slice> out = new ArrayList<Slice>();
        for (int i = 0; i < slices.size(); i++) {
            Slice s = slices.get(i);
            if (s != null && s.ours == ours) out.add(s);
        }
        return out;
    }

    /** Integrate the maximum energy density on each elementary interval.
     * Overlaps never sum; the non-overlapping portions of both records remain.
     * Health Connect does not guarantee that raw records are deduplicated.
     */
    static List<Slice> nonOverlapping(List<Slice> slices) {
        List<Slice> valid = new ArrayList<>();
        TreeSet<Long> points = new TreeSet<>();
        Map<Long, Double> instants = new HashMap<>();
        if (slices == null) return valid;
        for (Slice s : slices) {
            if (s == null || !(s.kcal > 0) || !Double.isFinite(s.kcal)) continue;
            long a = Math.min(s.startMs, s.endMs);
            long b = Math.max(s.startMs, s.endMs);
            if (a == b) {
                instants.merge(a, s.kcal, Math::max);
                continue;
            }
            valid.add(new Slice(a, b, s.kcal, s.ours));
            points.add(a);
            points.add(b);
        }
        List<Slice> result = new ArrayList<>();
        Long last = null;
        for (Long next : points) {
            if (last != null && next > last) {
                double rate = 0;
                for (Slice s : valid) {
                    if (s.startMs < next && s.endMs > last) rate = Math.max(rate, s.kcal / (s.endMs - s.startMs));
                }
                if (rate > 0) result.add(new Slice(last, next, rate * (next-last), false));
            }
            last = next;
        }
        for (Map.Entry<Long,Double> point : instants.entrySet()) {
            boolean covered = false;
            for (Slice s : valid) if (s.startMs <= point.getKey() && s.endMs >= point.getKey()) { covered = true; break; }
            if (!covered) result.add(new Slice(point.getKey(),point.getKey(),point.getValue(),false));
        }
        return result;
    }

    private static double sumKcal(List<Slice> slices) {
        double sum = 0;
        for (Slice slice : slices) sum += slice.kcal;
        return sum;
    }

    static double deduped(List<Slice> slices) { return sumKcal(nonOverlapping(slices)); }

    private static List<Interval> coalesce(List<Slice> slices, ZoneId zone) {
        List<Slice> sorted = new ArrayList<Slice>();
        for (int i = 0; i < slices.size(); i++) {
            Slice s = slices.get(i);
            if (s != null && s.kcal > 0 && !Double.isNaN(s.kcal)) sorted.add(s);
        }
        sorted.sort(Comparator.comparingLong(s -> s.startMs));
        if (sorted.size() > MAX_INTERVALS) return byHour(sorted, zone);
        List<Range> acc = new ArrayList<Range>();
        for (int i = 0; i < sorted.size(); i++) {
            Slice s = sorted.get(i);
            long a = Math.min(s.startMs, s.endMs);
            long b = Math.max(s.startMs, s.endMs);
            if (!acc.isEmpty()) {
                Range last = acc.get(acc.size() - 1);
                if (a - last.end <= MERGE_GAP_MS) {
                    last.end = Math.max(last.end, b);
                    last.kcal += s.kcal;
                    continue;
                }
            }
            acc.add(new Range(a, b, s.kcal));
        }
        if (acc.size() > MAX_INTERVALS) return byHour(sorted, zone);
        List<Interval> out = new ArrayList<Interval>();
        for (int i = 0; i < acc.size(); i++) {
            Range r = acc.get(i);
            int kcal = (int) Math.round(r.kcal);
            if (kcal > 0) out.add(new Interval(r.start, r.end, kcal));
        }
        return out;
    }

    private static List<Interval> byHour(List<Slice> slices, ZoneId zone) {
        double[] hours = new double[24];
        long[] starts = new long[24];
        long[] ends = new long[24];
        boolean[] seen = new boolean[24];
        for (int i = 0; i < slices.size(); i++) {
            Slice s = slices.get(i);
            long len = Math.max(0, s.endMs - s.startMs);
            long mid = s.startMs + len / 2;
            ZonedDateTime z = Instant.ofEpochMilli(mid).atZone(zone);
            int hour = z.getHour();
            hours[hour] += s.kcal;
            if (!seen[hour]) {
                seen[hour] = true;
                ZonedDateTime start = z.toLocalDate().atTime(hour, 0).atZone(zone);
                starts[hour] = start.toInstant().toEpochMilli();
                ends[hour] = start.plusHours(1).toInstant().toEpochMilli();
            }
        }
        List<Interval> out = new ArrayList<Interval>();
        for (int hour = 0; hour < 24; hour++) {
            int kcal = (int) Math.round(hours[hour]);
            if (kcal > 0) out.add(new Interval(starts[hour], ends[hour], kcal));
        }
        return out;
    }
}
