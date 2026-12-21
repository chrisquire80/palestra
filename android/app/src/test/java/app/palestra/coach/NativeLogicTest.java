package app.palestra.coach;

import org.junit.Test;

import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.ZonedDateTime;
import java.util.Arrays;
import java.util.Collections;
import java.util.List;

import static org.junit.Assert.assertArrayEquals;
import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

public class NativeLogicTest {
    @Test public void notificationActionCannotWriteAnotherArmedSet() {
        SetLogMachine m = new SetLogMachine();
        m.status = SetLogMachine.ARMED;
        m.requestId = "current-request";
        assertFalse(m.onNotificationTap("previous-request", 1000));
        assertFalse(m.onNotificationTap(null, 1000));
        assertEquals(SetLogMachine.ARMED, m.status);
        assertTrue(m.onNotificationTap("current-request", 1000));
        assertFalse(m.onNotificationTap("current-request", 1001));
        m.onSuccess();
        assertFalse(m.onNotificationTap("current-request", 25000));
    }

    @Test public void onlyPendingSetsCanBeOfferedDuringAValidRest() {
        assertTrue(SetDoneCopy.canPost(SetLogMachine.ARMED, true, 2_000, 1_000));
        assertFalse(SetDoneCopy.canPost(SetLogMachine.NONE, true, 2_000, 1_000));
        assertFalse(SetDoneCopy.canPost(SetLogMachine.ARMED, false, 2_000, 1_000));
        assertFalse(SetDoneCopy.canPost(SetLogMachine.ARMED, true, 2_000, 2_000));
    }

    @Test public void readyActionRequiresAnUnconfirmedCurrentDaySetOutsideRecovery() {
        String today = "2026-12-22";
        assertTrue(SetDoneCopy.canOfferReady(SetLogMachine.ARMED, true, today, today, false, 0, 1000));
        assertFalse(SetDoneCopy.canOfferReady(SetLogMachine.ARMED, false, today, today, false, 0, 1000));
        assertFalse(SetDoneCopy.canOfferReady(SetLogMachine.ARMED, true, "2026-12-21", today, false, 0, 1000));
        assertFalse(SetDoneCopy.canOfferReady(SetLogMachine.ARMED, true, today, today, true, 2000, 1000));
        assertTrue(SetDoneCopy.canOfferReady(SetLogMachine.ARMED, true, today, today, true, 2000, 2000));
        for (String status : new String[]{SetLogMachine.NONE, SetLogMachine.SENDING, SetLogMachine.ERROR, SetLogMachine.OK}) {
            assertFalse(SetDoneCopy.canOfferReady(status, true, today, today, false, 0, 1000));
        }
    }

    @Test public void releaseDoesNotEraseANativeWriteInFlight() {
        SetLogMachine m = new SetLogMachine();
        m.requestId = "pending-request";
        m.status = SetLogMachine.ARMED;
        assertTrue(m.canRelease(1_000));
        assertTrue(m.onNotificationTap("pending-request", 1_000));
        assertFalse(m.canRelease(1_001));
        assertTrue(m.canRelease(1_000 + SetLogMachine.SENDING_STALE_MS));
        m.onSuccess();
        assertTrue(m.canRelease(1_001));
    }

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
    public void workoutKcalEstimateIsPlausibleAndScalesWithIntensity() {
        assertEquals(0, HealthMath.estimateWorkoutKcal(0, 80, 12, 5000));
        assertEquals(0, HealthMath.estimateWorkoutKcal(-10, 80, 12, 5000));
        int light = HealthMath.estimateWorkoutKcal(60, 80, 10, 2000);
        int hard = HealthMath.estimateWorkoutKcal(60, 80, 30, 14000);
        assertTrue("Light 60m@80kg should be around 400 kcal, got " + light, light >= 380 && light <= 450);
        assertTrue("Hard 60m@80kg should exceed light, got " + hard, hard > light && hard <= 560);
        int defaultWeight = HealthMath.estimateWorkoutKcal(45, 0, 15, 0);
        assertTrue("Default 75kg fallback should be plausible, got " + defaultWeight, defaultWeight >= 250 && defaultWeight <= 400);
    }

    @Test
    public void watchOnlySilencesPhoneAndUsesWatchChannel() {
        assertEquals(RestNotifier.CH_DONE_WATCH, WatchCopy.doneChannel(true));
        assertEquals(RestNotifier.CH_DONE, WatchCopy.doneChannel(false));
        assertFalse(WatchCopy.shouldPlayPhoneSound("tapping", true));
        assertFalse(WatchCopy.shouldPlayPhoneSound("beep", true));
        assertFalse(WatchCopy.shouldPlayPhoneSound("off", false));
        assertTrue(WatchCopy.shouldPlayPhoneSound("tapping", false));
        assertTrue(WatchCopy.shouldPlayPhoneSound("beep", false));
    }

    @Test
    public void telegramDirectValidatesAndExtractsChatId() {
        assertTrue(TelegramDirect.isValidToken("123456789:AAHdqTcvCH1vGWJxfSeofSAs0K5PALDsaw"));
        assertFalse(TelegramDirect.isValidToken("bad-token"));
        assertTrue(TelegramDirect.isValidChatId("987654321"));
        assertTrue(TelegramDirect.isValidChatId("-1001234567890"));
        assertFalse(TelegramDirect.isValidChatId("abc"));

        String updates = "{\"ok\":true,\"result\":[{\"update_id\":1,\"message\":{\"chat\":{\"id\":111222333}}},{\"update_id\":2,\"message\":{\"chat\":{\"id\":444555666}}}]}";
        assertEquals("444555666", TelegramDirect.extractChatIdFromUpdates(updates));
        assertNull(TelegramDirect.extractChatIdFromUpdates("{\"ok\":true,\"result\":[]}"));

        String payload = TelegramDirect.buildPayloadJson("444555666", "Ciao \"mondo\"\nLinea 2");
        assertTrue(payload.contains("\"chat_id\":\"444555666\""));
        assertTrue(payload.contains("\"parse_mode\":\"HTML\""));
        assertTrue(payload.contains("Ciao \\\"mondo\\\"\\nLinea 2"));
    }

    @Test
    public void exportNameStripsPathsAndKeepsTheExtension() {
        assertEquals("palestra-storico-2026-12-03.csv", ExportNames.safeName("palestra-storico-2026-12-03.csv"));
        assertEquals("palestra-storico.csv", ExportNames.safeName("../palestra/storico.csv"));
        assertEquals("palestra-storico.csv", ExportNames.safeName(""));
        assertEquals("palestra-storico.csv", ExportNames.safeName(".htaccess"));
        assertEquals("text/csv", ExportNames.safeMime("text/csv"));
        assertEquals("application/pdf", ExportNames.safeMime("application/pdf"));
        assertEquals("image/png", ExportNames.safeMime("image/png"));
        assertEquals("application/octet-stream", ExportNames.safeMime("text/html"));
    }

    @Test
    public void lastNightIgnoresADaytimeNapAndDoesNotDoubleCountZepp() {
        ZoneId rome = ZoneId.of("Europe/Rome");
        LocalDate today = LocalDate.of(2026, 12, 3);
        long start = zoned(2026, 12, 2, 23, 0, rome);
        long end = zoned(2026, 12, 3, 7, 0, rome);
        SleepAdvice.Span zepp = new SleepAdvice.Span(start, end, 80, 90, 250, 20, true);
        SleepAdvice.Span copy = new SleepAdvice.Span(start, end, 10, 10, 10, 10, false);
        SleepAdvice.Span nap = new SleepAdvice.Span(zoned(2026, 12, 3, 16, 0, rome), zoned(2026, 12, 3, 16, 40, rome), -1, -1, -1, -1, true);
        SleepAdvice.Span morningNap = new SleepAdvice.Span(zoned(2026, 12, 3, 10, 0, rome), zoned(2026, 12, 3, 11, 0, rome), -1, -1, -1, -1, true);
        java.util.List<SleepAdvice.Night> nights = SleepAdvice.nights(Arrays.asList(zepp, copy, nap, morningNap), rome, today, 14);
        assertEquals(1, nights.size());
        assertEquals("2026-12-03", nights.get(0).date);
        assertEquals(8 * 60, nights.get(0).minutes);
        assertEquals("zepp", nights.get(0).from);
        assertEquals(80, nights.get(0).deepMin);
        assertEquals(90, nights.get(0).remMin);
    }

    @Test
    public void splitNightIsSummedWhenThePiecesDoNotOverlap() {
        ZoneId rome = ZoneId.of("Europe/Rome");
        LocalDate today = LocalDate.of(2026, 12, 3);
        SleepAdvice.Span first = new SleepAdvice.Span(zoned(2026, 12, 2, 23, 0, rome), zoned(2026, 12, 3, 3, 0, rome), -1, -1, -1, -1, true);
        SleepAdvice.Span second = new SleepAdvice.Span(zoned(2026, 12, 3, 3, 20, rome), zoned(2026, 12, 3, 7, 20, rome), -1, -1, -1, -1, true);
        java.util.List<SleepAdvice.Night> nights = SleepAdvice.nights(Arrays.asList(first, second), rome, today, 14);
        assertEquals(1, nights.size());
        assertEquals(8 * 60, nights.get(0).minutes);
    }

    @Test
    public void adviceComparesLastNightWithHisOwnAverage() {
        SleepAdvice.Result steady = SleepAdvice.advise(Arrays.asList(
                night("2026-11-30", 420), night("2026-12-01", 420), night("2026-12-02", 420), night("2026-12-03", 420)
        ), "2026-12-03", SleepAdvice.Vitals.NONE);
        assertEquals("steady", steady.tone);
        assertEquals("Stanotte hai dormito 7 ore, in linea con la tua media di 7 ore. Allenati come al solito.", steady.text);

        SleepAdvice.Result easy = SleepAdvice.advise(Arrays.asList(
                night("2026-11-30", 480), night("2026-12-01", 480), night("2026-12-02", 480), night("2026-12-03", 360)
        ), "2026-12-03", SleepAdvice.Vitals.NONE);
        assertEquals("easy", easy.tone);
        assertEquals("Stanotte hai dormito 6 ore, meno della tua media di 8 ore. Oggi sembra una giornata per andarci piano.", easy.text);

        SleepAdvice.Result push = SleepAdvice.advise(Arrays.asList(
                night("2026-11-30", 420), night("2026-12-01", 420), night("2026-12-02", 420), night("2026-12-03", 480)
        ), "2026-12-03", SleepAdvice.Vitals.NONE);
        assertEquals("push", push.tone);
        assertEquals("Stanotte hai dormito 8 ore, più della tua media di 7 ore. Oggi può essere una giornata per spingere, se ti senti bene.", push.text);
    }

    @Test
    public void adviceWithoutEnoughNightsDoesNotInventAComparison() {
        SleepAdvice.Result few = SleepAdvice.advise(Arrays.asList(night("2026-12-02", 400), night("2026-12-03", 420)), "2026-12-03", SleepAdvice.Vitals.NONE);
        assertEquals("few", few.tone);
        assertEquals("Stanotte hai dormito 7 ore. Non ho ancora abbastanza notti tue per un confronto.", few.text);
        assertEquals(0, few.avgMinutes);
        assertNull(SleepAdvice.advise(Collections.singletonList(night("2026-12-02", 480)), "2026-12-03", SleepAdvice.Vitals.NONE));
    }

    @Test
    public void poorStagesOrHighRestingHeartRateSoftenAPush() {
        SleepAdvice.Night last = staged("2026-12-03", 420, 20, 20);
        SleepAdvice.Night a = staged("2026-12-02", 420, 90, 90);
        SleepAdvice.Night b = staged("2026-12-01", 420, 90, 90);
        SleepAdvice.Night c = staged("2026-11-30", 420, 90, 90);
        SleepAdvice.Result stages = SleepAdvice.advise(Arrays.asList(c, b, a, last), "2026-12-03", SleepAdvice.Vitals.NONE);
        assertEquals("easy", stages.tone);
        assertTrue(stages.text.contains("in linea con la tua media"));
        assertTrue(stages.text.contains("Sonno profondo e REM sotto il tuo solito."));
        assertTrue(stages.text.endsWith("Oggi sembra una giornata per andarci piano."));

        SleepAdvice.Result heart = SleepAdvice.advise(Arrays.asList(
                night("2026-11-30", 420), night("2026-12-01", 420), night("2026-12-02", 420), night("2026-12-03", 480)
        ), "2026-12-03", new SleepAdvice.Vitals(70, 55, 0, 0));
        assertEquals("steady", heart.tone);
        assertTrue(heart.text.contains("più della tua media"));
        assertTrue(heart.text.contains("Frequenza a riposo più alta del tuo solito."));
        assertTrue(heart.text.endsWith("Allenati come al solito."));
    }

    @Test
    public void shortNightIsNotCalledAPushDay() {
        SleepAdvice.Result r = SleepAdvice.advise(Arrays.asList(
                night("2026-11-30", 280), night("2026-12-01", 280), night("2026-12-02", 280), night("2026-12-03", 330)
        ), "2026-12-03", SleepAdvice.Vitals.NONE);
        assertEquals("steady", r.tone);
        assertTrue(r.text.contains("È comunque una notte corta."));
        assertTrue(r.text.endsWith("Allenati come al solito."));
    }

    @Test
    public void restingBaselineNeedsThreeEarlierSamples() {
        assertEquals(50, SleepAdvice.baseline(new int[]{70, 48, 50, 52}));
        assertEquals(0, SleepAdvice.baseline(new int[]{70, 48, 50}));
        assertEquals(0, SleepAdvice.baseline(null));
    }

    @Test
    public void armedSetDoesNotChangeThePromotableCountdownShape() {
        assertTrue(CountdownNote.shapeUsedForCountdown());
        assertEquals(Arrays.asList("−15s", "+15s", "Ferma"), CountdownNote.actions());
        assertEquals(CountdownNote.MAX_ACTIONS, CountdownNote.actions().size());
        assertFalse(CountdownNote.promotable(true, false, false, "DecoratedCustomViewStyle", false, false));
        assertFalse(CountdownNote.promotable(false, false, false, "DecoratedCustomViewStyle", false, false));
        assertFalse(CountdownNote.promotable(false, true, false, null, false, false));
        assertFalse(CountdownNote.promotable(false, false, true, null, false, false));
        assertFalse(CountdownNote.promotable(false, false, false, null, true, false));
        assertFalse(CountdownNote.promotable(false, false, false, null, false, true));
        assertTrue(CountdownNote.promotable(false, false, false, null, false, false));
        assertTrue(CountdownNote.promotable(false, false, false, "BigTextStyle", false, false));
    }

    @Test
    public void setDoneStaysOffThePromotedCountdown() {
        assertFalse(SetDoneCopy.requestsPromotion());
        assertFalse(SetDoneCopy.visible(SetLogMachine.NONE));
        assertFalse(SetDoneCopy.tappable(SetLogMachine.NONE));
        assertTrue(SetDoneCopy.visible(SetLogMachine.ARMED));
        assertTrue(SetDoneCopy.tappable(SetLogMachine.ARMED));
        assertTrue(SetDoneCopy.tappable(SetLogMachine.SENDING));
        assertTrue(SetDoneCopy.tappable(SetLogMachine.ERROR));
        assertTrue(SetDoneCopy.visible(SetLogMachine.OK));
        assertFalse(SetDoneCopy.tappable(SetLogMachine.OK));
        assertTrue(SetDoneCopy.logged(SetLogMachine.OK));
        assertEquals("Tocca per registrare · Panca piana · serie 2", SetDoneCopy.text("  Panca piana  ", 2, SetLogMachine.ARMED));
        assertEquals("Tocca per registrare", SetDoneCopy.text("  ", 0, SetLogMachine.ARMED));
        assertEquals("Tocca per riprovare · Panca piana · serie 2", SetDoneCopy.text("Panca piana", 2, SetLogMachine.ERROR));
        assertEquals("Registro… · Panca piana · serie 2", SetDoneCopy.text("Panca piana", 2, SetLogMachine.SENDING));
        assertEquals("Panca piana · serie 2", SetDoneCopy.text("Panca piana", 2, SetLogMachine.OK));
        assertFalse(SetDoneCopy.text("Panca piana", 2, SetLogMachine.OK).contains("Tocca"));
        String longName = "Esercizio con un nome davvero molto lungo oltre il limite";
        String shown = SetDoneCopy.text(longName, 1, SetLogMachine.ARMED);
        assertTrue(shown.startsWith("Tocca per registrare · Esercizio"));
        assertTrue(shown.endsWith(" · serie 1"));
        assertFalse(shown.contains(longName));
    }

    @Test
    public void balanceSoFarMatchesTheWebProration() {
        BalanceSoFar.Result noon = BalanceSoFar.compute(true, 2100, 0, 1760, 0, null, null, 12 * 60, "cut", -400);
        assertTrue(noon.hasBalance);
        assertEquals(1050, noon.intake);
        assertEquals(880, noon.burned);
        assertEquals(170, noon.balance);
        assertEquals("none", noon.tone);
        assertEquals("Bilancio oggi +170 kcal · 12:00", noon.label);

        int[] mins = new int[]{8 * 60, 13 * 60, 20 * 60};
        int[] kcal = new int[]{400, 700, 600};
        BalanceSoFar.Result at14 = BalanceSoFar.compute(true, 2100, 0, 1760, 200, mins, kcal, 14 * 60, "cut", -400);
        assertEquals(1100, at14.intake);
        assertEquals(1227, at14.burned);
        assertEquals(-127, at14.balance);
        assertEquals("none", at14.tone);
        assertEquals("Bilancio oggi -127 kcal · 14:00", at14.label);

        BalanceSoFar.Result cheat = BalanceSoFar.compute(true, 2100, 400, 1760, 0, null, null, 60, "cut", -400);
        assertEquals(488, cheat.intake);
        assertEquals(73, cheat.burned);
        assertEquals(415, cheat.balance);

        BalanceSoFar.Result skipped = BalanceSoFar.compute(true, 2100, -600, 1760, 0, null, null, 12 * 60, "keep", 0);
        assertEquals(450, skipped.intake);
        assertEquals("none", skipped.tone);

        BalanceSoFar.Result none = BalanceSoFar.compute(false, 0, 0, 1760, 0, null, null, 12 * 60, "cut", -400);
        assertFalse(none.hasBalance);
        assertEquals("", none.label);
        assertEquals("good", BalanceSoFar.tone(200, "bulk", 300));
        assertEquals("Bilancio oggi -1.320 kcal · 18:40", BalanceSoFar.label(-1320, 18 * 60 + 40));
        assertFalse(WidgetFit.showProgress(110));
        assertFalse(WidgetFit.showMeta(110));
        assertFalse(WidgetFit.showProgress(140));
        assertTrue(WidgetFit.showProgress(156));
        assertFalse(WidgetFit.showMeta(180));
        assertTrue(WidgetFit.showProgress(196));
        assertTrue(WidgetFit.showMeta(196));
    }

    @Test
    public void restTimerKeepsTheLevelAndDropsRowsThatWouldClip() {
        // Fermo: le soglie di prima, anche passando timing = false.
        assertFalse(WidgetFit.showProgress(140, false));
        assertTrue(WidgetFit.showProgress(156, false));
        assertFalse(WidgetFit.showMeta(180, false));
        assertTrue(WidgetFit.showMeta(196, false));

        // 2 celle sul Pixel, circa 188dp, con il cronometro acceso.
        // La barra entra ancora; streak/XP no, finché il launcher non allunga il widget.
        assertFalse(WidgetFit.showProgress(183, true));
        assertTrue(WidgetFit.showProgress(184, true));
        assertTrue(WidgetFit.showProgress(188, true));
        assertFalse(WidgetFit.showMeta(188, true));
        assertFalse(WidgetFit.showMeta(223, true));
        assertTrue(WidgetFit.showMeta(224, true));
    }

    @Test
    public void widgetChronometerUsesElapsedTimeNotTheWallClock() {
        long elapsed = 80_000_000L;
        long now = 1_764_800_000_000L;
        long end = now + 112_000L;
        long base = WidgetChrono.countdownBase(elapsed, now, end);
        assertEquals(112_000L, base - elapsed);
        assertTrue(Math.abs(end - base) > 3_600_000L);
        long hour = now + 3_700_000L;
        assertEquals(3_700_000L, WidgetChrono.countdownBase(elapsed, now, hour) - elapsed);
    }

    @Test
    public void widgetLeavesTheCountdownWhenRestEnds() {
        long now = 1_000_000L;
        assertTrue(WidgetChrono.showCountdown(true, now + 5_000, now));
        assertFalse(WidgetChrono.showCountdown(false, now + 5_000, now));
        assertFalse(WidgetChrono.showCountdown(true, now, now));
        assertFalse(WidgetChrono.showCountdown(true, now - 1, now));
    }

    @Test
    public void countdownTitleKeepsTheSetAndDropsRecupero() {
        assertEquals("Recupero", CountdownTitle.of(null));
        assertEquals("Recupero", CountdownTitle.of("  "));
        assertEquals("Recupero", CountdownTitle.of("Recupero"));
        assertEquals("Prova", CountdownTitle.of("Prova"));
        assertEquals("Prova", CountdownTitle.of("Recupero · Prova"));
        assertEquals("Lat pulldown · 3/4", CountdownTitle.of("Lat pulldown · serie 3 di 4"));
        assertEquals("Lat pulldown · 3/4", CountdownTitle.of("Recupero · Lat pulldown · serie 3 di 4"));
        assertEquals("Lat pulldown · 3/4", CountdownTitle.of("Lat pulldown · 3/4"));
        assertEquals("Lat pulldown · 3", CountdownTitle.of("Lat pulldown · serie 3"));
        assertEquals("Lat pulldown · 3", CountdownTitle.of("Lat pulldown · 3"));
        assertEquals("Panca piana · 3/4", CountdownTitle.of("Panca piana, serie 3 di 4"));
        assertEquals("3/4", CountdownTitle.of("serie 3 di 4"));
        assertEquals(CountdownTitle.STATE, "Recupero");
        String shown = CountdownTitle.of("Recupero · Rematore con manubrio su panca inclinata presa larga · serie 2 di 5");
        assertTrue(shown.endsWith(" · 2/5"));
        assertTrue(shown.contains("…"));
        assertTrue(shown.length() <= CountdownTitle.MAX);
        assertFalse(shown.contains("serie"));
        assertFalse(shown.startsWith("Recupero"));
        String plainLong = CountdownTitle.of("Rematore con manubrio su panca inclinata presa larga · 2");
        assertTrue(plainLong.endsWith(" · 2"));
        assertTrue(plainLong.length() <= CountdownTitle.MAX);
        String pill = CountdownTitle.of("Lat pulldown · serie 3 di 4", 18);
        assertEquals("Lat pulldown · 3/4", pill);
        assertTrue(pill.length() <= 18);
        assertEquals(18, CountdownTitle.MAX);
        assertTrue(CountdownTitle.MAX >= 16 && CountdownTitle.MAX <= 18);
        String french = CountdownTitle.of("French press (a 2 mani) · serie 3 di 4");
        assertEquals("French press · 3/4", french);
        assertTrue(french.endsWith("3/4"));
        assertFalse(french.contains("("));
        assertTrue(french.length() <= CountdownTitle.MAX);
        assertEquals("French press · 3/4", CountdownTitle.of("Recupero · French press (a 2 mani) · serie 3 di 4"));
        assertEquals("French press (a 2 mani) · 3/4",
                CountdownTitle.of("French press (a 2 mani) · serie 3 di 4", 40));
        String wide = CountdownTitle.of("French press (a 2 mani) · serie 12 di 12");
        assertTrue(wide.endsWith("12/12"));
        assertTrue(wide.length() <= CountdownTitle.MAX);
        assertFalse(wide.contains("serie"));
    }

    @Test
    public void restBarIsElapsedOfTotalAndTurnsInTheLastSeconds() {
        long now = 1_000_000L;
        assertEquals(70, RestProgress.remainingSec(now + 70_000L, now));
        assertEquals(0, RestProgress.remainingSec(now, now));
        assertEquals(20, RestProgress.elapsed(90, now + 70_000L, now));
        assertArrayEquals(new int[]{80, 10}, RestProgress.segments(90));
        assertArrayEquals(new int[]{10, 10}, RestProgress.segments(20));
        assertArrayEquals(new int[]{0, 8}, RestProgress.segments(8));
        assertArrayEquals(new int[]{0, 0}, RestProgress.segments(0));
        int[] full = RestProgress.segments(90);
        assertEquals(90, full[0] + full[1]);
        int late = RestProgress.elapsed(90, now + 8_000L, now);
        assertTrue(late >= full[0] && late <= 90);
        int early = RestProgress.elapsed(90, now + 30_000L, now);
        assertTrue(early < full[0]);
        assertEquals(RestProgress.WARN, 0xFFFF9C94);
        assertEquals(RestProgress.CHALK, 0xFFD4F05A);
        assertEquals(10, RestProgress.WARN_SEC);
        assertFalse(RestProgress.useBar(35, 90));
        assertTrue(RestProgress.useBar(36, 90));
        assertFalse(RestProgress.useBar(36, 0));
        // +15s oltre il totale: la barra si allunga e l'elapsed riparte da zero finché il totale non è aggiornato.
        assertEquals(70, RestProgress.barTotal(60, now + 70_000L, now));
        assertEquals(0, RestProgress.elapsed(60, now + 70_000L, now));
        int grown = Math.max(90, RestProgress.remainingSec(now + 25_000L, now));
        assertEquals(90, grown);
        assertEquals(65, RestProgress.elapsed(grown, now + 25_000L, now));
        // -15s: il totale resta, l'elapsed cresce.
        assertEquals(50, RestProgress.elapsed(90, now + 40_000L, now));
        assertEquals(65, RestProgress.elapsed(90, now + 25_000L, now));
        assertEquals(90, RestProgress.barTotal(90, now + 25_000L, now));
    }

    @Test
    public void ticksDoNotRepostAfterStopOrAfterTheEnd() {
        CountdownTicks gate = new CountdownTicks();
        int token = gate.arm();
        assertTrue(gate.mayPost(token, true, 5_000L, 1_000L));
        int stopped = gate.disarm();
        assertFalse(gate.isLive());
        assertFalse(gate.mayPost(token, true, 5_000L, 1_000L));
        assertTrue(stopped != token);
        int again = gate.arm();
        assertFalse(gate.mayPost(token, true, 5_000L, 1_000L));
        assertTrue(gate.mayPost(again, true, 5_000L, 1_000L));
        assertFalse(gate.mayPost(again, false, 5_000L, 1_000L));
        assertFalse(gate.mayPost(again, true, 1_000L, 1_000L));
        assertFalse(gate.mayPost(again, true, 999L, 1_000L));
    }

    @Test
    public void progressStyleStaysPromotableAndColorizedDoesNot() {
        assertTrue(CountdownNote.liveUpdate(true, true, true, false, null, false, false));
        assertTrue(CountdownNote.liveUpdate(true, true, true, false, "ProgressStyle", false, false));
        assertTrue(CountdownNote.liveUpdate(true, true, true, false, "BigTextStyle", false, false));
        assertTrue(CountdownNote.liveUpdate(true, true, true, false, "CallStyle", false, false));
        assertTrue(CountdownNote.liveUpdate(true, true, true, false, "MetricStyle", false, false));
        assertFalse(CountdownNote.liveUpdate(true, true, true, false, "ProgressStyle", false, true));
        assertFalse(CountdownNote.liveUpdate(false, true, true, false, "ProgressStyle", false, false));
        assertFalse(CountdownNote.liveUpdate(true, false, true, false, "ProgressStyle", false, false));
        assertFalse(CountdownNote.liveUpdate(true, true, false, false, "ProgressStyle", false, false));
        assertFalse(CountdownNote.liveUpdate(true, true, true, true, "ProgressStyle", false, false));
        assertFalse(CountdownNote.liveUpdate(true, true, true, false, "ProgressStyle", true, false));
        assertFalse(CountdownNote.liveUpdate(true, true, true, false, "DecoratedCustomViewStyle", false, false));
        assertTrue(CountdownNote.shapeUsedForCountdown());
    }

    @Test
    public void countdownLineAddsLoadWhenTheSetHasIt() {
        assertEquals("Fine alle 22:28", CountdownDetail.line("22:28", "", "", ""));
        assertEquals("Fine alle 22:28", CountdownDetail.line("22:28", "  ", null, ""));
        assertEquals("Fine alle 22:28 · 60 kg × 8", CountdownDetail.line("22:28", "8", "60", ""));
        assertEquals("Fine alle 22:28 · 62,5 kg × 8 · RIR 2", CountdownDetail.line("22:28", "8", "62.5", "2"));
        assertEquals("Fine alle 22:28 · 8 rip", CountdownDetail.line("22:28", "8", "", ""));
        assertEquals("Fine alle 22:28 · 60 kg", CountdownDetail.line("22:28", "", "60", ""));
        assertEquals("Fine alle 22:28 · RIR 2", CountdownDetail.line("22:28", "", "", "2"));
    }

    @Test
    public void sessionLineNamesTheSetAndStaysOffDuringRest() {
        assertEquals("Panca piana, serie 3 di 4", SessionCopy.line("Panca piana", 3, 4, false));
        assertEquals("Panca piana, serie fatte · tocca per salvare", SessionCopy.line("  Panca piana  ", 4, 4, true));
        assertEquals("Tocca per salvare la sessione", SessionCopy.line("", 0, 0, true));
        String longName = "Esercizio con un nome davvero molto lungo oltre il limite";
        String line = SessionCopy.line(longName, 1, 3, false);
        assertTrue(line.endsWith(", serie 1 di 3"));
        assertTrue(line.length() < longName.length());
        long now = 1_700_000_000_000L;
        assertTrue(SessionCopy.ownNotification(true, false, now, now));
        assertFalse(SessionCopy.ownNotification(true, true, now, now));
        assertFalse(SessionCopy.ownNotification(false, false, now, now));
        assertFalse(SessionCopy.ownNotification(true, false, now - SessionCopy.FRESH_MS - 1, now));
    }

    @Test
    public void updateCheckerComparesSemver() {
        assertTrue(UpdateChecker.isNewer("android-v1.0.13", "1.0.12"));
        assertTrue(UpdateChecker.isNewer("1.1.0", "1.0.12"));
        assertTrue(UpdateChecker.isNewer("2.0.0", "1.9.9"));
        assertFalse(UpdateChecker.isNewer("android-v1.0.12", "1.0.12"));
        assertFalse(UpdateChecker.isNewer("1.0.11", "1.0.12"));
        assertFalse(UpdateChecker.isNewer("invalid", "1.0.12"));
        assertEquals("1.0.13", UpdateChecker.normalizeVersion("android-v1.0.13"));
        assertTrue(UpdateInstaller.isAllowedUrl("https://github.com/chrisquire80/palestra/releases/download/android-v1.0.15/palestra-1.0.15.apk"));
        assertTrue(UpdateInstaller.isAllowedUrl("https://objects.githubusercontent.com/github-production-release-asset/test.apk"));
        assertFalse(UpdateInstaller.isAllowedUrl("http://github.com/chrisquire80/palestra/test.apk"));
        assertFalse(UpdateInstaller.isAllowedUrl("https://evil.example.com/palestra.apk"));
        assertEquals("Vai! · Fine recupero", WatchCopy.doneTitle());
        assertEquals("Panca piana · 60 kg × 8", WatchCopy.doneBody("Panca piana", "60 kg × 8"));
        assertEquals("Prossima serie", WatchCopy.doneBody("", ""));
        assertTrue(WatchCopy.doneBody("Esercizio con nome estremamente lungo per test orologio", "100 kg × 10").length() <= 46);
        assertEquals("01:30", IslandOverlay.formatMmSs(90));
        assertEquals("00:05", IslandOverlay.formatMmSs(5));
        assertEquals("00:00", IslandOverlay.formatMmSs(-3));
    }

    @Test
    public void energyDaysSplitsMidnightKeepsOursOutAndDoesNotSumOverlaps() {
        ZoneId rome = ZoneId.of("Europe/Rome");
        long late = zoned(2026, 12, 14, 23, 30, rome);
        long early = zoned(2026, 12, 15, 0, 30, rome);
        EnergyDays.Slice cross = new EnergyDays.Slice(late, early, 100, false);
        long a = zoned(2026, 12, 14, 10, 0, rome);
        long b = zoned(2026, 12, 14, 11, 0, rome);
        EnergyDays.Slice low = new EnergyDays.Slice(a, b, 200, false);
        EnergyDays.Slice high = new EnergyDays.Slice(a, b, 300, false);
        EnergyDays.Slice ours = new EnergyDays.Slice(a, b, 400, true);
        long activeA = zoned(2026, 12, 14, 10, 0, rome);
        long activeB = zoned(2026, 12, 14, 10, 20, rome);
        long activeC = zoned(2026, 12, 14, 10, 25, rome);
        long activeD = zoned(2026, 12, 14, 10, 40, rome);
        long laterA = zoned(2026, 12, 14, 16, 0, rome);
        long laterB = zoned(2026, 12, 14, 16, 20, rome);
        List<EnergyDays.Day> days = EnergyDays.bucket(
                Arrays.asList(cross, low, high, ours),
                Arrays.asList(
                        new EnergyDays.Slice(activeA, activeB, 40, false),
                        new EnergyDays.Slice(activeC, activeD, 30, false),
                        new EnergyDays.Slice(laterA, laterB, 25, false)
                ),
                Collections.singletonList(new EnergyDays.Basal(zoned(2026, 12, 14, 8, 0, rome), 1700)),
                rome,
                LocalDate.of(2026, 12, 14),
                LocalDate.of(2026, 12, 15)
        );
        assertEquals(2, days.size());
        EnergyDays.Day first = days.get(0);
        assertEquals("2026-12-14", first.date);
        assertEquals(350.0, first.totalWatch, 0.6);
        assertEquals(400.0, first.totalOurs, 0.6);
        assertEquals(1700.0, first.basal, 0.1);
        assertEquals(2, first.active.size());
        assertEquals(70, first.active.get(0).kcal);
        assertEquals(25, first.active.get(1).kcal);
        EnergyDays.Day second = days.get(1);
        assertEquals("2026-12-15", second.date);
        assertEquals(50.0, second.totalWatch, 0.6);
        assertEquals(0.0, second.totalOurs, 0.1);
        assertTrue(second.active.isEmpty());
    }

    @Test
    public void energyIntervalsNeverDoubleCountSameMinute() {
        ZoneId zone=ZoneId.of("Europe/Rome");
        long a=zoned(2026,12,14,9,0,zone), b=a+3600000;
        EnergyDays.Day d=EnergyDays.bucket(
            Arrays.asList(new EnergyDays.Slice(a,b,120,false),new EnergyDays.Slice(a+1800000,b+1800000,120,false)),
            Arrays.asList(new EnergyDays.Slice(a,b,100,false),new EnergyDays.Slice(a,b,100,false)),
            Collections.emptyList(),zone,LocalDate.of(2026,12,14),LocalDate.of(2026,12,14)).get(0);
        assertEquals(180.0,d.totalWatch,0.01);
        assertEquals(90L,d.totalCoverageMin);
        assertEquals(100.0,d.activeWatch,0.01);
        assertEquals(100,d.active.stream().mapToInt(iv->iv.kcal).sum());
    }

    private static long zoned(int y, int m, int d, int h, int min, ZoneId zone) {
        return ZonedDateTime.of(y, m, d, h, min, 0, 0, zone).toInstant().toEpochMilli();
    }

    private static SleepAdvice.Night night(String date, int minutes) {
        return new SleepAdvice.Night(date, minutes, -1, -1, -1, -1, "zepp");
    }

    private static SleepAdvice.Night staged(String date, int minutes, int deep, int rem) {
        return new SleepAdvice.Night(date, minutes, deep, rem, Math.max(0, minutes - deep - rem), 0, "zepp");
    }
}
