package app.palestra.coach

import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.withTimeoutOrNull
import org.json.JSONArray
import org.json.JSONObject
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId

/**
 * One authoritative Health Connect aggregate per Rome calendar day.
 * No raw-record fallback: it would bypass Health Connect source priorities.
 * Null/missing data is distinct from a measured zero or a failed read.
 */
internal object DailyStepReader {
    private data class Reading(val count: Long?)
    data class Snapshot(
        val today: LocalDate,
        val counts: Map<LocalDate, Long>,
        val unavailable: Set<LocalDate>,
        val requested: Int
    ) {
        fun appendTo(out: JSONObject) {
            counts[today]?.let { out.put("steps", it) }
            val rows = JSONArray()
            for ((day, count) in counts.toSortedMap()) {
                rows.put(JSONObject().put("date", day.toString()).put("steps", count))
            }
            out.put("stepsByDay", rows)
            val failures = JSONArray()
            for (day in unavailable.sorted()) failures.put(day.toString())
            out.put("stepsUnavailableDates", failures)
            out.put("stepsHistoryStatus", when {
                unavailable.isEmpty() -> "complete"
                unavailable.size == requested -> "unavailable"
                else -> "partial"
            })
        }
    }

    suspend fun read(
        today: LocalDate,
        zone: ZoneId,
        todayTimeoutMs: Long = 8000,
        perDayTimeoutMs: Long = 2000,
        historyTimeoutMs: Long = 10000,
        aggregate: suspend (Instant, Instant) -> Long?
    ): Snapshot {
        val dates = (0L..20L).map { today.minusDays(it) }
        val counts = mutableMapOf<LocalDate, Long>()
        val unavailable = dates.toMutableSet()

        suspend fun readDay(day: LocalDate, timeoutMs: Long) {
            val result = try {
                withTimeoutOrNull(timeoutMs) {
                    // Instant bounds keep the app's chosen zone even when the
                    // device travels, including 23/25-hour DST days.
                    Reading(aggregate(day.atStartOfDay(zone).toInstant(),
                        day.plusDays(1).atStartOfDay(zone).toInstant()))
                }
            } catch (cancelled: CancellationException) {
                throw cancelled
            } catch (_: Exception) {
                null
            }
            // Only confirmed query results (even an empty bucket) count as read.
            if (result != null && (result.count == null || result.count >= 0)) {
                unavailable.remove(day)
                result.count?.let { counts[day] = it }
            }
        }

        // Preserve the existing daily query's timeout and prioritize today's
        // result. The history has a separate total budget; never wait 20x8s.
        readDay(today, todayTimeoutMs)
        withTimeoutOrNull(historyTimeoutMs) {
            for (day in dates.drop(1)) readDay(day, perDayTimeoutMs)
        }
        return Snapshot(today, counts.toMap(), unavailable.toSet(), dates.size)
    }
}
