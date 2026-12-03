package app.palestra.coach;

import java.time.Instant;
import java.time.ZoneId;
import java.time.ZonedDateTime;

/** Prossimo istante (Europe/Rome) in cui un promemoria con giorni ISO 1=lun … 7=dom deve suonare. */
final class ReminderTimes {
    static final ZoneId ROME = ZoneId.of("Europe/Rome");

    private ReminderTimes() {}

    static long next(int[] isoDays, int hour, int minute, long nowMillis) {
        if (isoDays == null || isoDays.length == 0) return 0;
        if (hour < 0 || hour > 23 || minute < 0 || minute > 59) return 0;
        ZonedDateTime now = Instant.ofEpochMilli(nowMillis).atZone(ROME);
        for (int add = 0; add < 8; add++) {
            ZonedDateTime day = now.toLocalDate().plusDays(add).atStartOfDay(ROME);
            int iso = day.getDayOfWeek().getValue();
            boolean match = false;
            for (int d : isoDays) if (d == iso) { match = true; break; }
            if (!match) continue;
            long ms = day.withHour(hour).withMinute(minute).withSecond(0).withNano(0).toInstant().toEpochMilli();
            if (ms > nowMillis + 20000L) return ms;
        }
        return 0;
    }
}
