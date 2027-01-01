package app.palestra.coach

import kotlinx.coroutines.delay
import kotlinx.coroutines.runBlocking
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test
import java.io.IOException
import java.time.Duration
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.util.TimeZone

class DailyStepReaderTest {
    private val rome = ZoneId.of("Europe/Rome")

    @Test fun oneAuthoritativeAggregatePerDayIncludingToday() = runBlocking {
        val today = LocalDate.of(2027, 1, 1)
        val called = mutableListOf<LocalDate>()
        val snapshot = DailyStepReader.read(today, rome) { from, to ->
            val day = from.atZone(rome).toLocalDate()
            called.add(day)
            assertEquals(day.plusDays(1).atStartOfDay(rome).toInstant(), to)
            // Simulated provider result: overlap already resolved by platform;
            // our reader must never add raw records or query today's total twice.
            when (day) {
                today -> 0L
                today.minusDays(1) -> 4200L
                today.minusDays(2) -> 1700L
                else -> null
            }
        }
        assertEquals(21, called.size)
        assertEquals(21, called.toSet().size)
        assertEquals(today, called.first())
        assertEquals(today.minusDays(20), called.last())
        val json = JSONObject().also { snapshot.appendTo(it) }
        assertEquals(0L, json.getLong("steps"))
        val rows = json.getJSONArray("stepsByDay")
        assertEquals(3, rows.length())
        assertEquals("2026-12-30", rows.getJSONObject(0).getString("date"))
        assertEquals(1700L, rows.getJSONObject(0).getLong("steps"))
        assertEquals(4200L, rows.getJSONObject(1).getLong("steps"))
        assertEquals("2027-01-01", rows.getJSONObject(2).getString("date"))
        assertEquals(json.getLong("steps"), rows.getJSONObject(2).getLong("steps"))
        assertEquals("complete", json.getString("stepsHistoryStatus"))
        assertEquals(0, json.getJSONArray("stepsUnavailableDates").length())
    }

    @Test fun missingZeroAndReadFailureAreDifferent() = runBlocking {
        val today = LocalDate.of(2027, 1, 1)
        val snapshot = DailyStepReader.read(today, rome) { from, _ ->
            when (from.atZone(rome).toLocalDate()) {
                today -> throw IOException("synthetic read failure")
                today.minusDays(1) -> 0L
                else -> null
            }
        }
        val json = JSONObject().also { snapshot.appendTo(it) }
        assertFalse(json.has("steps"))
        assertEquals(1, json.getJSONArray("stepsByDay").length())
        assertEquals(0L, json.getJSONArray("stepsByDay").getJSONObject(0).getLong("steps"))
        assertEquals("partial", json.getString("stepsHistoryStatus"))
        assertEquals("2027-01-01", json.getJSONArray("stepsUnavailableDates").getString(0))
    }

    @Test fun romeMidnightWindowsIgnorePhoneZoneAndHandleDst() = runBlocking {
        val old = TimeZone.getDefault()
        try {
            TimeZone.setDefault(TimeZone.getTimeZone("America/Los_Angeles"))
            for ((day, hours) in listOf(LocalDate.of(2026, 3, 29) to 23L, LocalDate.of(2026, 10, 25) to 25L)) {
                val calls = mutableListOf<Pair<Instant, Instant>>()
                DailyStepReader.read(day, rome) { from, to -> calls.add(from to to); null }
                assertEquals(day.atStartOfDay(rome).toInstant(), calls.first().first)
                assertEquals(hours, Duration.between(calls.first().first, calls.first().second).toHours())
                for (i in 1 until calls.size) assertEquals(calls[i-1].first, calls[i].second)
            }
        } finally { TimeZone.setDefault(old) }
    }

    @Test fun historyDeadlineKeepsVerifiedRowsAndMarksUnattemptedDates() = runBlocking {
        val today = LocalDate.of(2027, 1, 1)
        val snapshot = DailyStepReader.read(today, rome, todayTimeoutMs=1000, perDayTimeoutMs=1000, historyTimeoutMs=500) { from, _ ->
            when (from.atZone(rome).toLocalDate()) {
                today -> 20L
                today.minusDays(1) -> 10L
                else -> { delay(10_000); 999L }
            }
        }
        val json = JSONObject().also { snapshot.appendTo(it) }
        assertEquals(20L, json.getLong("steps"))
        assertEquals(2, json.getJSONArray("stepsByDay").length())
        assertEquals(19, json.getJSONArray("stepsUnavailableDates").length())
        assertEquals("partial", json.getString("stepsHistoryStatus"))
    }

    @Test fun providerPriorityResultsArePassedThroughWithoutSourceFiltering() = runBlocking {
        val today = LocalDate.of(2027, 1, 1)
        // The fake models Health Connect's chosen priority: two overlapping
        // origins, plus a non-overlapping phone interval. No actual HC data.
        val phoneOverlap = 1000L
        val watchOverlap = 900L
        val phoneOnly = 300L
        for (watchFirst in listOf(true, false)) {
            val aggregate = (if (watchFirst) watchOverlap else phoneOverlap) + phoneOnly
            val snapshot = DailyStepReader.read(today, rome) { from, _ ->
                if (from.atZone(rome).toLocalDate() == today) aggregate else null
            }
            val json = JSONObject().also { snapshot.appendTo(it) }
            assertEquals(aggregate, json.getLong("steps"))
            assertNotEquals(phoneOverlap + watchOverlap + phoneOnly, json.getLong("steps"))
            assertEquals(aggregate, json.getJSONArray("stepsByDay").getJSONObject(0).getLong("steps"))
        }
    }

    @Test fun perDayTimeoutDoesNotEraseOtherDays() = runBlocking {
        val today = LocalDate.of(2027, 1, 1)
        val snapshot = DailyStepReader.read(today, rome, todayTimeoutMs=1000, perDayTimeoutMs=250, historyTimeoutMs=5000) { from, _ ->
            when (from.atZone(rome).toLocalDate()) {
                today -> 20L
                today.minusDays(1) -> { delay(10_000); 999L }
                today.minusDays(2) -> 50L
                else -> null
            }
        }
        val json = JSONObject().also { snapshot.appendTo(it) }
        assertEquals(20L, json.getLong("steps"))
        assertEquals(2, json.getJSONArray("stepsByDay").length())
        assertEquals(50L, json.getJSONArray("stepsByDay").getJSONObject(0).getLong("steps"))
        assertEquals("2026-12-31", json.getJSONArray("stepsUnavailableDates").getString(0))
        assertEquals(1, json.getJSONArray("stepsUnavailableDates").length())
    }

    @Test fun allFailedDoesNotPublishFabricatedZeros() = runBlocking {
        val snapshot = DailyStepReader.read(LocalDate.of(2027, 1, 1), rome) { _, _ -> throw IOException("offline") }
        val json = JSONObject().also { snapshot.appendTo(it) }
        assertFalse(json.has("steps"))
        assertEquals(0, json.getJSONArray("stepsByDay").length())
        assertEquals(21, json.getJSONArray("stepsUnavailableDates").length())
        assertEquals("unavailable", json.getString("stepsHistoryStatus"))
    }
}
