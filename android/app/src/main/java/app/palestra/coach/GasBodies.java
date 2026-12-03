package app.palestra.coach;

/**
 * Corpo della richiesta saveSession, identico al percorso della PWA (action, token, payload con requestId).
 * dryRun solo quando chiesto: le scritture vere non lo includono, come fa l'app.
 * Il valore restituito contiene il token: non va mai scritto nei log.
 */
final class GasBodies {
    static final String API_URL = "https://script.google.com/macros/s/AKfycby5BbhGQxfGqEHD71yl8Z3csntO-mlf7LZrXSHkl1_fnCODC8oJUBCTf-2LIdjrZAE/exec";

    private GasBodies() {}

    static String saveSession(String token, String requestId, String date, String workout,
                              String name, String clientId, int serie, String reps, String kg,
                              String rir, String note, int weeklyGoal, boolean dryRun) {
        StringBuilder p = new StringBuilder(256);
        p.append("{\"requestId\":").append(q(requestId));
        p.append(",\"date\":").append(q(date));
        p.append(",\"workout\":").append(q(workout));
        p.append(",\"partial\":true,\"complete\":false,\"confirmDuplicate\":false");
        if (dryRun) p.append(",\"dryRun\":true");
        p.append(",\"exercises\":[{\"name\":").append(q(name));
        p.append(",\"skipped\":false,\"sets\":[{\"clientId\":").append(q(clientId));
        p.append(",\"serie\":").append(serie);
        p.append(",\"reps\":").append(q(reps));
        p.append(",\"kg\":").append(q(kg));
        p.append(",\"rir\":").append(q(rir));
        p.append(",\"note\":").append(q(note));
        p.append("}]}]");
        if (weeklyGoal > 0) p.append(",\"weeklyGoal\":").append(weeklyGoal);
        p.append("}");
        return "{\"action\":\"saveSession\",\"token\":" + q(token) + ",\"payload\":" + p + "}";
    }

    static String q(String s) {
        if (s == null) s = "";
        StringBuilder b = new StringBuilder(s.length() + 2);
        b.append('"');
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            switch (c) {
                case '"': b.append("\\\""); break;
                case '\\': b.append("\\\\"); break;
                case '\n': b.append("\\n"); break;
                case '\r': b.append("\\r"); break;
                case '\t': b.append("\\t"); break;
                default:
                    if (c < 0x20) b.append(String.format("\\u%04x", (int) c));
                    else b.append(c);
            }
        }
        b.append('"');
        return b.toString();
    }
}
