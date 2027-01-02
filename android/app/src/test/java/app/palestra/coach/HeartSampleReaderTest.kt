package app.palestra.coach

import kotlinx.coroutines.delay
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.CancellationException
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test
import java.io.IOException

class HeartSampleReaderTest {
    private val first = listOf(10L to 100L, 20L to 120L)
    private fun page(token: String? = null, samples: List<Pair<Long, Long>> = first) =
        HeartSampleReader.Page(samples, token)

    @Test fun exhaustedPagesPublishNormalStatistics() = runBlocking {
        val result = HeartSampleReader.read { token ->
            if (token == null) page("next") else page(samples = listOf(30L to 140L))
        }
        assertEquals("complete", result.status)
        val out = JSONObject()
        result.appendOpen(out, 0, 40)
        assertEquals(120, out.getJSONObject("openHr").getInt("avg"))
        assertFalse(out.has("partialOpenHr"))
        val workout = JSONObject()
        result.appendWorkout(workout, 0, 40)
        assertEquals(3, workout.getInt("hrN"))
    }

    @Test fun continuationAfterCapNeverPublishesNormalStatistics() = runBlocking {
        var calls = 0
        val result = HeartSampleReader.read(maxPages = 2) { page("page-${++calls}") }
        assertEquals(2, calls)
        assertEquals("partial", result.status)
        val out = JSONObject()
        result.appendOpen(out, 0, 40)
        assertFalse(out.has("openHr"))
        assertEquals(4, out.getJSONObject("partialOpenHr").getInt("n"))
        val workout = JSONObject()
        result.appendWorkout(workout, 0, 40)
        assertFalse(workout.has("hrAvg"))
        assertEquals(110, workout.getJSONObject("partialHr").getInt("avg"))
    }

    @Test fun laterPageErrorRetainsOnlyVerifiedPartialSamples() = runBlocking {
        val result = HeartSampleReader.read { token ->
            if (token == null) page("next") else throw IOException("synthetic")
        }
        assertEquals("partial", result.status)
        assertEquals(first, result.samples)
        val out = JSONObject()
        result.appendOpen(out, 100, 200)
        assertFalse(out.has("openHr"))
        assertFalse(out.has("partialOpenHr"))
    }

    @Test fun firstErrorIsUnavailableAndEmptyExhaustedIsComplete() = runBlocking {
        val unavailable = HeartSampleReader.read { throw IOException("synthetic") }
        val empty = HeartSampleReader.read { page(samples = emptyList()) }
        assertEquals("unavailable", unavailable.status)
        assertEquals("complete", empty.status)
        for (r in listOf(unavailable, empty)) {
            val out = JSONObject()
            r.appendOpen(out, 0, 40)
            assertFalse(out.has("openHr"))
            assertFalse(out.has("partialOpenHr"))
        }
    }

    @Test fun timeoutAndRepeatedTokenArePartial() = runBlocking {
        val timeout = HeartSampleReader.read(pageTimeoutMs = 100) { token ->
            if (token == null) page("next") else { delay(10000); page() }
        }
        assertEquals("partial", timeout.status)
        assertEquals(first, timeout.samples)
        var calls = 0
        val repeat = HeartSampleReader.read { calls++; page("same") }
        assertEquals("partial", repeat.status)
        assertEquals(2, calls)
        assertEquals(2, repeat.samples.size)
    }

    @Test fun parentCancellationPropagates() = runBlocking {
        try {
            HeartSampleReader.read { throw CancellationException("synthetic") }
            fail("Cancellation must propagate")
        } catch (_: CancellationException) {}
    }
}
