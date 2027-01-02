package app.palestra.coach

import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.withTimeoutOrNull
import org.json.JSONObject

/** Coverage describes the read, not the clinical completeness of the measurements. */
internal object HeartSampleReader {
    data class Page(val samples: List<Pair<Long, Long>>, val nextToken: String?)

    data class Snapshot(val samples: List<Pair<Long, Long>>, val status: String) {
        private fun stats(start: Long, end: Long): JSONObject? {
            val values = samples.asSequence().filter { it.first in start..end }
                .map { it.second }.toList().toLongArray()
            val s = HealthMath.hrStats(values) ?: return null
            return JSONObject().put("min", s[0]).put("max", s[1])
                .put("avg", s[2]).put("n", s[3])
        }

        // Older WebViews must not mistake partial statistics for normal ones.
        fun appendOpen(out: JSONObject, start: Long, end: Long) {
            val s = stats(start, end) ?: return
            if (status == "complete") out.put("openHr", s)
            else if (status == "partial") out.put("partialOpenHr", s)
        }

        fun appendWorkout(out: JSONObject, start: Long, end: Long) {
            val s = stats(start, end) ?: return
            if (status == "complete") {
                out.put("hrMin", s.getInt("min")).put("hrMax", s.getInt("max"))
                    .put("hrAvg", s.getInt("avg")).put("hrN", s.getInt("n"))
            } else if (status == "partial") out.put("partialHr", s)
        }
    }

    suspend fun read(
        maxPages: Int = 4,
        pageTimeoutMs: Long = 6000,
        fetch: suspend (String?) -> Page
    ): Snapshot {
        require(maxPages > 0 && pageTimeoutMs > 0)
        val out = ArrayList<Pair<Long, Long>>()
        val seen = HashSet<String>()
        var token: String? = null
        var pages = 0

        fun incomplete() = Snapshot(out.toList(), if (pages == 0) "unavailable" else "partial")

        repeat(maxPages) {
            val page = try {
                withTimeoutOrNull(pageTimeoutMs) { fetch(token) }
            } catch (cancelled: CancellationException) {
                throw cancelled
            } catch (_: Exception) {
                null
            } ?: return incomplete()
            val next = page.nextToken?.takeIf { it.isNotEmpty() }
            // A repeated continuation means pagination cannot be trusted; don't
            // accumulate the suspect page a second time.
            if (next != null && !seen.add(next)) return incomplete()
            out.addAll(page.samples)
            pages++
            if (next == null) return Snapshot(out.toList(), "complete")
            token = next
        }
        return incomplete()
    }
}
