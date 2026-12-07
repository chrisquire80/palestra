package app.palestra.coach;

/** Nome file dell'export: niente percorsi, niente caratteri strani. Senza API Android. */
final class ExportNames {
    private ExportNames() {}

    static String safeName(String name) {
        String s = name == null ? "" : name.replaceAll("[^A-Za-z0-9._-]", "");
        if (s.length() > 80) s = s.substring(0, 80);
        if (s.isEmpty() || s.charAt(0) == '.') return "palestra-storico.csv";
        return s;
    }

    static String safeMime(String mime) {
        if ("text/csv".equals(mime) || "application/pdf".equals(mime) || "image/png".equals(mime)) return mime;
        return "application/octet-stream";
    }
}
