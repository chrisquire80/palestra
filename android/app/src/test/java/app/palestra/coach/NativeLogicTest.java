package app.palestra.coach;

import org.junit.Test;

import java.time.Instant;
import java.time.ZoneId;
import java.time.ZonedDateTime;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

public class NativeLogicTest {
    @Test
    public void secondTapDoesNotSend() {
        SetLogMachine m = new SetLogMachine();
        m.status = SetLogMachine.ARMED;
        m.requestId = "req-1";
        assertTrue(m.onTap(1_000));
        assertEquals(SetLogMachine.SENDING, m.status);
        assertFalse(m.onTap(1_500));
        assertEquals("req-1", m.requestId);
        m.onSuccess();
        assertFalse(m.onTap(2_000));
        assertEquals(SetLogMachine.OK, m.status);
    }

    @Test
    public void errorRetriesWithSameRequestId() {
        SetLogMachine m = new SetLogMachine();
        m.status = SetLogMachine.ARMED;
        m.requestId = "req-9";
        assertTrue(m.onTap(0));
        m.onFailure();
        assertEquals(SetLogMachine.ERROR, m.status);
        assertTrue(m.onTap(30_000));
        assertEquals("req-9", m.requestId);
        assertEquals(SetLogMachine.SENDING, m.status);
    }

    @Test
    public void staleSendingCanRetry() {
        SetLogMachine m = new SetLogMachine();
        m.status = SetLogMachine.SENDING;
        m.requestId = "req-3";
        m.sendingAt = 0;
        assertFalse(m.onTap(10_000));
        assertTrue(m.onTap(SetLogMachine.SENDING_STALE_MS + 5));
    }

    @Test
    public void emptyIsNotAWrite() {
        SetLogMachine m = new SetLogMachine();
        assertFalse(m.onTap(0));
    }

    @Test
    public void saveBodyMatchesSheetPathAndOmitsDryRun() {
        String body = GasBodies.saveSession("tok-test", "req-1", "2026-12-03", "A",
                "Panca \"piana\"", "s00000001", 2, "8", "60", "2", "", 3, false);
        assertTrue(body.contains("\"action\":\"saveSession\""));
        assertTrue(body.contains("\"token\":\"tok-test\""));
        assertTrue(body.contains("\"requestId\":\"req-1\""));
        assertTrue(body.contains("\"partial\":true"));
        assertTrue(body.contains("\"complete\":false"));
        assertTrue(body.contains("\"clientId\":\"s00000001\""));
        assertTrue(body.contains("\"serie\":2"));
        assertTrue(body.contains("\"weeklyGoal\":3"));
        assertTrue(body.contains("Panca \\\"piana\\\""));
        assertFalse(body.contains("dryRun"));
    }

    @Test
    public void dryRunIsExplicitAndSameRequestTwiceIsIdentical() {
        String a = GasBodies.saveSession("tok-test", "req-1", "2026-12-03", "B",
                "Squat", "s00000002", 1, "5", "100", "", "ok", 0, true);
        String b = GasBodies.saveSession("tok-test", "req-1", "2026-12-03", "B",
                "Squat", "s00000002", 1, "5", "100", "", "ok", 0, true);
        assertEquals(a, b);
        assertTrue(a.contains("\"dryRun\":true"));
        assertFalse(a.contains("weeklyGoal"));
    }

    @Test
    public void errorExtractDoesNotReturnTheWholeBody() {
        String msg = GasClient.extractError("{\"ok\":false,\"error\":\"Non autorizzato\",\"token\":\"segreto\"}");
        assertEquals("Non autorizzato", msg);
        assertFalse(msg.contains("segreto"));
    }

    @Test
    public void reminderSameDayAndNextWeek() {
        ZoneId rome = ReminderTimes.ROME;
        ZonedDateTime mondayMorning = ZonedDateTime.of(2026, 12, 7, 10, 0, 0, 0, rome);
        long next = ReminderTimes.next(new int[]{1, 3, 5}, 18, 30, mondayMorning.toInstant().toEpochMilli());
        ZonedDateTime at = Instant.ofEpochMilli(next).atZone(rome);
        assertEquals(7, at.getDayOfMonth());
        assertEquals(18, at.getHour());
        assertEquals(30, at.getMinute());

        ZonedDateTime mondayEvening = ZonedDateTime.of(2026, 12, 7, 19, 0, 0, 0, rome);
        long later = ReminderTimes.next(new int[]{1}, 18, 30, mondayEvening.toInstant().toEpochMilli());
        ZonedDateTime at2 = Instant.ofEpochMilli(later).atZone(rome);
        assertEquals(14, at2.getDayOfMonth());
        assertEquals(18, at2.getHour());
    }

    @Test
    public void reminderEmptyDaysDoesNotSchedule() {
        assertEquals(0, ReminderTimes.next(new int[]{}, 18, 30, 0));
        assertEquals(0, ReminderTimes.next(null, 18, 30, 0));
    }

    @Test
    public void healthPermissionOnAndroid14UsesPlatformRequestNotTheUnstartableIntent() {
        assertEquals(HealthPermRoute.PLATFORM, HealthPermRoute.choose(34, true));
        assertEquals(HealthPermRoute.PLATFORM, HealthPermRoute.choose(36, false));
        assertEquals("androidx.activity.result.contract.action.REQUEST_PERMISSIONS", HealthPermRoute.UNSTARTABLE_ACTION);
    }

    @Test
    public void healthPermissionBelowAndroid14UsesTheHealthConnectAppOrSettings() {
        assertEquals(HealthPermRoute.APP, HealthPermRoute.choose(33, true));
        assertEquals(HealthPermRoute.APP, HealthPermRoute.choose(26, true));
        assertEquals(HealthPermRoute.SETTINGS, HealthPermRoute.choose(33, false));
        assertEquals(HealthPermRoute.SETTINGS, HealthPermRoute.choose(28, false));
    }

    @Test
    public void instantPermissionResultMeansTheScreenDidNotOpen() {
        assertTrue(HealthPermRoute.screenNeverShown(40, false));
        assertFalse(HealthPermRoute.screenNeverShown(40, true));
        assertFalse(HealthPermRoute.screenNeverShown(2000, false));
    }

    @Test
    public void heartRateDropsZerosAndImplausibleSamples() {
        int[] s = HealthMath.hrStats(new long[]{0, 10, 80, 100, 120, 400});
        assertEquals(80, s[0]);
        assertEquals(120, s[1]);
        assertEquals(100, s[2]);
        assertEquals(3, s[3]);
        assertEquals(null, HealthMath.hrStats(new long[]{0, 10, 250}));
        assertEquals(null, HealthMath.hrStats(null));
    }

    @Test
    public void exportNameStripsPathsAndKeepsTheExtension() {
        assertEquals("palestra-storico-2026-12-03.csv", ExportNames.safeName("palestra-storico-2026-12-03.csv"));
        assertEquals("palestra-storico.csv", ExportNames.safeName("../palestra/storico.csv"));
        assertEquals("palestra-storico.csv", ExportNames.safeName(""));
        assertEquals("palestra-storico.csv", ExportNames.safeName(".htaccess"));
        assertEquals("text/csv", ExportNames.safeMime("text/csv"));
        assertEquals("application/pdf", ExportNames.safeMime("application/pdf"));
        assertEquals("application/octet-stream", ExportNames.safeMime("text/html"));
    }
}
