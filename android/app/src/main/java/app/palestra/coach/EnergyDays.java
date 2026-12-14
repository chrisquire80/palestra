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

        public Slice(long startMs, long endMs, double kcal, boolean ours) {
            this.startMs = startMs;
            this.endMs = endMs;
            this.kcal = kcal;
            this.ours = ours;
        }
    }

    public static final class Basal {
        public final long atMs;
        public final double kcalPerDay;

        public Basal(long atMs, double kcalPerDay) {
            this.atMs = atMs;
            this.kcalPerDay = kcalPerDay;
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
        public double activeWatch;
        public double activeOurs;
        public double basal;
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
            day.basal = basalOn(basals, dayEnd);
            if (acc != null) {
                day.totalWatch = deduped(filter(acc.totals, false));
                day.totalOurs = deduped(filter(acc.totals, true));
                day.activeWatch = deduped(filter(acc.actives, false));
                day.activeOurs = deduped(filter(acc.actives, true));
                day.active.addAll(coalesce(filter(acc.actives, false), zone));
            }
            out.add(day);
        }
        return out;
    }

    /** Ultimo metabolismo basale plausibile entro 14 giorni prima della fine del giorno. */
    public static double basalOn(List<Basal> samples, long dayEndMs) {
        if (samples == null || samples.isEmpty()) return 0;
        Basal best = null;
        for (int i = 0; i < samples.size(); i++) {
            Basal b = samples.get(i);
            if (b == null || b.atMs > dayEndMs) continue;
            if (dayEndMs - b.atMs > 14L * 24L * 60L * 60L * 1000L) continue;
            if (b.kcalPerDay < 800 || b.kcalPerDay > 4000 || Double.isNaN(b.kcalPerDay)) continue;
            if (best == null || b.atMs > best.atMs) best = b;
        }
        return best == null ? 0 : best.kcalPerDay;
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
                    new Slice(start, end, slice.kcal, slice.ours), active);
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
            add(map, z.toLocalDate().toString(), new Slice(cursor, sliceEnd, share, slice.ours), active);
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

    /** Se due fette si sovrappongono per almeno metà della più corta, resta la più alta, non la somma. */
    static double deduped(List<Slice> slices) {
        if (slices == null || slices.isEmpty()) return 0;
        List<Slice> sorted = new ArrayList<Slice>(slices);
        sorted.sort(Comparator.comparingLong(s -> s.startMs));
        List<Range> acc = new ArrayList<Range>();
        for (int i = 0; i < sorted.size(); i++) {
            Slice s = sorted.get(i);
            if (s == null || !(s.kcal > 0) || Double.isNaN(s.kcal)) continue;
            long a = s.startMs;
            long b = s.endMs;
            if (b < a) {
                long tmp = a;
                a = b;
                b = tmp;
            }
            boolean merged = false;
            for (int r = 0; r < acc.size(); r++) {
                Range range = acc.get(r);
                long ov = Math.min(b, range.end) - Math.max(a, range.start);
                long shorter = Math.min(Math.max(0, b - a), Math.max(0, range.end - range.start));
                boolean samePoint = shorter == 0 && a == range.start;
                if (samePoint || (shorter > 0 && ov * 2 >= shorter)) {
                    range.start = Math.min(range.start, a);
                    range.end = Math.max(range.end, b);
                    range.kcal = Math.max(range.kcal, s.kcal);
                    merged = true;
                    break;
                }
            }
            if (!merged) acc.add(new Range(a, b, s.kcal));
        }
        double sum = 0;
        for (int i = 0; i < acc.size(); i++) sum += acc.get(i).kcal;
        return sum;
    }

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
