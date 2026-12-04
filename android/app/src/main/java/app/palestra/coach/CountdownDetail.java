package app.palestra.coach;

import java.util.Locale;

/** Seconda riga del conto alla rovescia: ora di fine, e carico della serie se c'e'. Una riga sola. */
public final class CountdownDetail {
    private CountdownDetail() {}

    public static String line(String hhmm, String reps, String kg, String rir) {
        String when = hhmm == null ? "" : hhmm.trim();
        String base = when.isEmpty() ? "Fine alle" : "Fine alle " + when;
        String extra = load(reps, kg, rir);
        if (extra.isEmpty()) return base;
        String joined = base + " · " + extra;
        if (joined.length() > 72) joined = joined.substring(0, 72).trim();
        return joined;
    }

    static String load(String reps, String kg, String rir) {
        String r = num(reps);
        String k = num(kg);
        String ir = num(rir);
        if (!k.isEmpty() && !k.toLowerCase(Locale.ITALY).endsWith("kg")) k = k + " kg";
        if (!ir.isEmpty() && !ir.toLowerCase(Locale.ITALY).startsWith("rir")) ir = "RIR " + ir;
        StringBuilder sb = new StringBuilder();
        if (!k.isEmpty() && !r.isEmpty()) sb.append(k).append(" × ").append(r);
        else if (!k.isEmpty()) sb.append(k);
        else if (!r.isEmpty()) sb.append(r).append(" rip");
        if (!ir.isEmpty()) {
            if (sb.length() > 0) sb.append(" · ");
            sb.append(ir);
        }
        return sb.toString();
    }

    private static String num(String s) {
        if (s == null) return "";
        s = s.trim();
        if (s.matches("\\d+\\.\\d+")) s = s.replace('.', ',');
        if (s.length() > 16) s = s.substring(0, 16).trim();
        return s;
    }
}
