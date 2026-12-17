package app.palestra.coach

import android.content.Context
import androidx.health.connect.client.HealthConnectClient
import androidx.health.connect.client.permission.HealthPermission
import androidx.health.connect.client.records.ActiveCaloriesBurnedRecord
import androidx.health.connect.client.records.BasalMetabolicRateRecord
import androidx.health.connect.client.records.DistanceRecord
import androidx.health.connect.client.records.ExerciseSessionRecord
import androidx.health.connect.client.records.HeartRateRecord
import androidx.health.connect.client.records.HeartRateVariabilityRmssdRecord
import androidx.health.connect.client.records.NutritionRecord
import androidx.health.connect.client.records.Record
import androidx.health.connect.client.records.RestingHeartRateRecord
import androidx.health.connect.client.records.SleepSessionRecord
import androidx.health.connect.client.records.StepsRecord
import androidx.health.connect.client.records.TotalCaloriesBurnedRecord
import androidx.health.connect.client.records.WeightRecord
import androidx.health.connect.client.records.metadata.Metadata
import androidx.health.connect.client.units.Energy
import androidx.health.connect.client.units.Mass
import androidx.health.connect.client.request.AggregateRequest
import androidx.health.connect.client.request.ReadRecordsRequest
import androidx.health.connect.client.time.TimeRangeFilter
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import org.json.JSONArray
import org.json.JSONObject
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.time.ZoneOffset

/**
 * Lettura di passi, peso, frequenza cardiaca, sonno, allenamenti e calorie gia' scritti in Health Connect
 * (per esempio da Zepp) e scrittura della sessione di Palestra.
 * Il bilancio calorie legge soltanto: calorie totali, calorie attive e metabolismo basale. Non le scrive.
 * Non c'e' un collegamento diretto con l'orologio: se Zepp non ha scritto nulla, la risposta e' vuota.
 * Il sonno mancante resta assente: non viene inventato.
 * Se Health Connect non c'e', ogni metodo risponde in modo vuoto e non lancia.
 */
object HealthBridge {
    private val zone: ZoneId = ZoneId.of("Europe/Rome")
    private const val PREFS = "health"

    @JvmField
    val READ_STEPS: String = HealthPermission.getReadPermission(StepsRecord::class)

    @JvmField
    val READ_WEIGHT: String = HealthPermission.getReadPermission(WeightRecord::class)

    @JvmField
    val WRITE_WEIGHT: String = HealthPermission.getWritePermission(WeightRecord::class)

    @JvmField
    val READ_HEART: String = HealthPermission.getReadPermission(HeartRateRecord::class)

    @JvmField
    val READ_EXERCISE: String = HealthPermission.getReadPermission(ExerciseSessionRecord::class)

    @JvmField
    val WRITE_EXERCISE: String = HealthPermission.getWritePermission(ExerciseSessionRecord::class)

    @JvmField
    val READ_CALORIES: String = HealthPermission.getReadPermission(TotalCaloriesBurnedRecord::class)

    @JvmField
    val WRITE_CALORIES: String = HealthPermission.getWritePermission(TotalCaloriesBurnedRecord::class)

    @JvmField
    val READ_ACTIVE: String = HealthPermission.getReadPermission(ActiveCaloriesBurnedRecord::class)

    @JvmField
    val READ_BASAL: String = HealthPermission.getReadPermission(BasalMetabolicRateRecord::class)

    @JvmField
    val READ_DISTANCE: String = HealthPermission.getReadPermission(DistanceRecord::class)

    @JvmField
    val WRITE_NUTRITION: String = HealthPermission.getWritePermission(NutritionRecord::class)

    @JvmField
    val READ_SLEEP: String = HealthPermission.getReadPermission(SleepSessionRecord::class)

    @JvmField
    val READ_RESTING: String = HealthPermission.getReadPermission(RestingHeartRateRecord::class)

    @JvmField
    val READ_HRV: String = HealthPermission.getReadPermission(HeartRateVariabilityRmssdRecord::class)

    @Volatile
    private var grants: Set<String>? = null

    @Volatile
    private var grantsAt: Long = 0

    @JvmStatic
    fun permissions(): Set<String> = setOf(
        READ_STEPS, READ_WEIGHT, WRITE_WEIGHT, READ_HEART,
        READ_EXERCISE, WRITE_EXERCISE, READ_CALORIES, WRITE_CALORIES, READ_ACTIVE, READ_BASAL,
        READ_DISTANCE, WRITE_NUTRITION, READ_SLEEP, READ_RESTING, READ_HRV
    )

    @JvmStatic
    fun permissionArray(): Array<String> = permissions().toTypedArray()

    @JvmStatic
    fun available(ctx: Context): Boolean = try {
        HealthConnectClient.getSdkStatus(ctx) == HealthConnectClient.SDK_AVAILABLE
    } catch (t: Throwable) {
        false
    }

    @JvmStatic
    fun remember(ctx: Context, granted: Set<String>?) {
        grants = granted ?: emptySet()
        grantsAt = System.currentTimeMillis()
        if (grants?.isNotEmpty() == true) setNotice(ctx, "")
    }

    @JvmStatic
    fun setNotice(ctx: Context, notice: String?) {
        ctx.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
            .putString("notice", notice ?: "")
            .apply()
    }

    @JvmStatic
    fun statusJson(ctx: Context): String {
        val o = JSONObject()
        val status = try {
            HealthConnectClient.getSdkStatus(ctx)
        } catch (t: Throwable) {
            HealthConnectClient.SDK_UNAVAILABLE
        }
        val ok = status == HealthConnectClient.SDK_AVAILABLE
        o.put("available", ok)
        o.put("reason", when (status) {
            HealthConnectClient.SDK_AVAILABLE -> "ok"
            HealthConnectClient.SDK_UNAVAILABLE_PROVIDER_UPDATE_REQUIRED -> "update"
            else -> "missing"
        })
        val g = grants
        o.put("steps", g?.contains(READ_STEPS) == true)
        o.put("weight", g?.contains(READ_WEIGHT) == true)
        o.put("writeWeight", g?.contains(WRITE_WEIGHT) == true)
        o.put("heart", g?.contains(READ_HEART) == true)
        o.put("workouts", g?.contains(READ_EXERCISE) == true)
        o.put("exercise", g?.contains(WRITE_EXERCISE) == true)
        o.put("calories", g?.contains(READ_CALORIES) == true)
        o.put("writeCalories", g?.contains(WRITE_CALORIES) == true)
        o.put("activeCalories", g?.contains(READ_ACTIVE) == true)
        o.put("basal", g?.contains(READ_BASAL) == true)
        o.put("distance", g?.contains(READ_DISTANCE) == true)
        o.put("writeNutrition", g?.contains(WRITE_NUTRITION) == true)
        o.put("sleep", g?.contains(READ_SLEEP) == true)
        o.put("resting", g?.contains(READ_RESTING) == true)
        o.put("hrv", g?.contains(READ_HRV) == true)
        val p = ctx.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        o.put("lastWrite", p.getLong("lastWrite", 0))
        o.put("lastOk", p.getBoolean("lastOk", false))
        val notice = p.getString("notice", "") ?: ""
        if (notice.isNotEmpty()) o.put("notice", notice)
        if (ok && System.currentTimeMillis() - grantsAt > 60_000) refreshGrants(ctx.applicationContext)
        return o.toString()
    }

    private fun refreshGrants(app: Context) {
        grantsAt = System.currentTimeMillis()
        Thread {
            try {
                val client = HealthConnectClient.getOrCreate(app)
                val got = runBlocking { withTimeout(2500) { client.permissionController.getGrantedPermissions() } }
                grants = got
                grantsAt = System.currentTimeMillis()
                MainActivity.notifyJs("palestraHealthStatus", null)
            } catch (t: Throwable) {
                grants = grants ?: emptySet()
            }
        }.start()
    }

    @JvmStatic
    fun readJson(ctx: Context): String = readJson(ctx, 0L)

    // Keep only the clock of completed, validated Palestra sessions on-device.
    private val clockLock = Any()
    private const val CLOCK_PREFS = "palestra_session_clocks"

    private fun rememberClock(app: Context, id: String, start: Long, end: Long) {
        val date = Instant.ofEpochMilli(start).atZone(zone).toLocalDate().toString()
        if (!id.startsWith("palestra-$date-")) return
        val row = JSONObject().put("id", id).put("date", date)
            .put("start", start).put("end", end).put("source", "palestra")
        synchronized(clockLock) {
            val prefs = app.getSharedPreferences(CLOCK_PREFS, Context.MODE_PRIVATE)
            val edit = prefs.edit().putString(id, row.toString())
            // Bound storage without persisting exercise or biometric details.
            val entries = prefs.all.entries.filter { it.key != id }.sortedBy { it.key }
            for (entry in entries.take((entries.size - 399).coerceAtLeast(0))) edit.remove(entry.key)
            edit.apply()
        }
    }

    private fun appendLocalClocks(app: Context, out: JSONObject) {
        try {
            val arr = JSONArray()
            synchronized(clockLock) {
                val prefs = app.getSharedPreferences(CLOCK_PREFS, Context.MODE_PRIVATE)
                for (value in prefs.all.values) {
                    if (value is String) {
                        try { arr.put(JSONObject(value)) } catch (_: Throwable) {}
                    }
                }
            }
            out.put("localSessionWindows", arr)
        } catch (_: Throwable) {}
    }

    private fun clockError(ctx: Context, error: String): String {
        val out = JSONObject().put("error", error)
        appendLocalClocks(ctx.applicationContext, out)
        return out.toString()
    }

    /**
     * @param openStart inizio della sessione appena chiusa, in millisecondi. 0 se non c'e'.
     * Se e' maggiore di zero, aggiunge la frequenza in quell'intervallo fino a ora,
     * anche prima che l'allenamento scritto da Palestra sia di nuovo leggibile.
     */
    @JvmStatic
    fun readJson(ctx: Context, openStart: Long): String {
        if (!available(ctx)) return clockError(ctx, "missing")
        return try {
            val app = ctx.applicationContext
            val client = HealthConnectClient.getOrCreate(app)
            val got = runBlocking { withTimeout(8000) { client.permissionController.getGrantedPermissions() } }
            grants = got
            grantsAt = System.currentTimeMillis()
            val out = JSONObject()
            appendLocalClocks(app, out)
            val today = LocalDate.now(zone)
            val start = today.atStartOfDay(zone).toInstant()
            val end = today.plusDays(1).atStartOfDay(zone).toInstant()
            if (got.contains(READ_STEPS)) {
                try {
                    val agg = runBlocking {
                        withTimeout(8000) {
                            client.aggregate(AggregateRequest(setOf(StepsRecord.COUNT_TOTAL), TimeRangeFilter.between(start, end)))
                        }
                    }
                    val steps = agg[StepsRecord.COUNT_TOTAL]
                    if (steps != null) out.put("steps", steps.toLong())
                } catch (t: Throwable) { /* i passi di oggi restano assenti */ }
            }
            if (got.contains(READ_CALORIES)) {
                try {
                    val agg = runBlocking {
                        withTimeout(8000) {
                            client.aggregate(AggregateRequest(setOf(TotalCaloriesBurnedRecord.ENERGY_TOTAL), TimeRangeFilter.between(start, end)))
                        }
                    }
                    val cal = agg[TotalCaloriesBurnedRecord.ENERGY_TOTAL]?.inKilocalories
                    if (cal != null && cal > 0.0) out.put("caloriesBurned", Math.round(cal))
                } catch (t: Throwable) { /* le calorie di oggi restano assenti */ }
            }
            if (got.contains(READ_DISTANCE)) {
                try {
                    val agg = runBlocking {
                        withTimeout(8000) {
                            client.aggregate(AggregateRequest(setOf(DistanceRecord.DISTANCE_TOTAL), TimeRangeFilter.between(start, end)))
                        }
                    }
                    val dist = agg[DistanceRecord.DISTANCE_TOTAL]?.inKilometers
                    if (dist != null && dist > 0.0) out.put("distanceKm", Math.round(dist * 100.0) / 100.0)
                } catch (t: Throwable) { /* la distanza di oggi resta assente */ }
            }
            if (got.contains(READ_WEIGHT)) {
                try {
                    val page = runBlocking {
                        withTimeout(8000) {
                            client.readRecords(
                                ReadRecordsRequest(WeightRecord::class, TimeRangeFilter.before(Instant.now()), emptySet(), false, 1, null)
                            )
                        }
                    }
                    val rec = page.records.firstOrNull()
                    if (rec != null) {
                        out.put("weightKg", Math.round(rec.weight.inKilograms * 10.0) / 10.0)
                        out.put("weightAt", rec.time.toEpochMilli())
                    }
                } catch (t: Throwable) { /* il peso resta assente */ }
            }
            if (got.contains(READ_HEART)) {
                try {
                    val page = runBlocking {
                        withTimeout(8000) {
                            client.readRecords(
                                ReadRecordsRequest(HeartRateRecord::class, TimeRangeFilter.before(Instant.now()), emptySet(), false, 1, null)
                            )
                        }
                    }
                    val sample = page.records.firstOrNull()?.samples?.lastOrNull()
                    if (sample != null) {
                        out.put("hr", sample.beatsPerMinute)
                        out.put("hrAt", sample.time.toEpochMilli())
                    }
                } catch (t: Throwable) { /* la frequenza piu' recente resta assente */ }
            }
            val windowStart = today.minusDays(20).atStartOfDay(zone).toInstant()
            val now = Instant.now()
            val samples = if (got.contains(READ_HEART)) readHeartSamples(client, windowStart, now) else emptyList()
            if (got.contains(READ_EXERCISE)) appendWorkouts(app, client, windowStart, now, samples, out)
            if (got.contains(READ_STEPS)) appendStepsByDay(client, windowStart, end, out)
            if (got.contains(READ_CALORIES) || got.contains(READ_ACTIVE) || got.contains(READ_BASAL)) {
                appendEnergy(client, got, today.minusDays(20), today, out)
            }
            if (got.contains(READ_SLEEP) || got.contains(READ_RESTING) || got.contains(READ_HRV)) {
                appendRecovery(app, client, got, today, out)
            }
            if (openStart > 0L && openStart < now.toEpochMilli()) {
                val stats = HealthMath.hrStats(samplesIn(samples, openStart, now.toEpochMilli()))
                if (stats != null) {
                    val hr = JSONObject()
                    hr.put("min", stats[0])
                    hr.put("max", stats[1])
                    hr.put("avg", stats[2])
                    hr.put("n", stats[3])
                    out.put("openHr", hr)
                }
            }
            out.toString()
        } catch (t: Throwable) {
            clockError(ctx, "read")
        }
    }

    private fun readHeartSamples(client: HealthConnectClient, start: Instant, end: Instant): List<Pair<Long, Long>> {
        val out = ArrayList<Pair<Long, Long>>()
        try {
            var token: String? = null
            var pages = 0
            while (pages < 4) {
                val pageToken = token
                val page = runBlocking {
                    withTimeout(6000) {
                        client.readRecords(
                            ReadRecordsRequest(HeartRateRecord::class, TimeRangeFilter.between(start, end), emptySet(), true, 1000, pageToken)
                        )
                    }
                }
                for (rec in page.records) {
                    for (sample in rec.samples) {
                        out.add(sample.time.toEpochMilli() to sample.beatsPerMinute.toLong())
                    }
                }
                token = page.pageToken
                pages++
                if (token.isNullOrEmpty()) break
            }
        } catch (t: Throwable) { /* senza campioni gli allenamenti restano senza cuore */ }
        return out
    }

    private fun samplesIn(samples: List<Pair<Long, Long>>, start: Long, end: Long): LongArray {
        val picked = ArrayList<Long>()
        for (s in samples) {
            if (s.first in start..end) picked.add(s.second)
        }
        return picked.toLongArray()
    }

    private fun appendWorkouts(
        app: Context,
        client: HealthConnectClient,
        start: Instant,
        end: Instant,
        samples: List<Pair<Long, Long>>,
        out: JSONObject
    ) {
        try {
            val arr = JSONArray()
            var token: String? = null
            var pages = 0
            do {
                val pageToken = token
                val page = runBlocking {
                    withTimeout(8000) {
                        client.readRecords(
                            ReadRecordsRequest(ExerciseSessionRecord::class, TimeRangeFilter.between(start, end), emptySet(), false, 100, pageToken)
                        )
                    }
                }
                for (rec in page.records) {
                val o = JSONObject()
                val clientId = rec.metadata.clientRecordId ?: ""
                val pkg = rec.metadata.dataOrigin.packageName
                val ours = pkg == "app.palestra.coach" || clientId.startsWith("palestra-")
                var label = ""
                if (!ours && pkg.isNotEmpty()) {
                    try {
                        val pm = app.packageManager
                        label = pm.getApplicationLabel(pm.getApplicationInfo(pkg, 0)).toString()
                    } catch (t: Throwable) { label = "" }
                }
                val zepp = !ours && (
                    pkg.contains("huami") || pkg.contains("zepp") ||
                        label.contains("Zepp", true) || label.contains("Amazfit", true)
                    )
                val source = when {
                    ours -> "palestra"
                    zepp -> "zepp"
                    else -> "other"
                }
                val sourceName = when {
                    ours -> "Palestra"
                    label.isNotBlank() -> label
                    zepp -> "Zepp"
                    else -> energySource(rec.metadata)
                }
                val typeLabel = exerciseLabel(rec.exerciseType)
                val title = rec.title?.trim().orEmpty().ifEmpty { typeLabel }
                val startMs = rec.startTime.toEpochMilli()
                val endMs = rec.endTime.toEpochMilli()
                o.put("id", clientId)
                o.put("title", title.take(80))
                o.put("type", typeLabel)
                o.put("start", startMs)
                o.put("end", endMs)
                o.put("date", rec.startTime.atZone(zone).toLocalDate().toString())
                o.put("min", ((endMs - startMs) / 60000L).toInt().coerceAtLeast(1))
                o.put("source", source)
                o.put("sourceName", sourceName.take(40))
                val stats = HealthMath.hrStats(samplesIn(samples, startMs, endMs))
                if (stats != null) {
                    o.put("hrMin", stats[0])
                    o.put("hrMax", stats[1])
                    o.put("hrAvg", stats[2])
                    o.put("hrN", stats[3])
                }
                arr.put(o)
                }
                token = page.pageToken
                pages++
            } while (!token.isNullOrEmpty() && pages < 4)
            out.put("workouts", arr)
        } catch (t: Throwable) { /* gli allenamenti restano assenti */ }
    }

    private fun appendStepsByDay(client: HealthConnectClient, start: Instant, end: Instant, out: JSONObject) {
        try {
            val counts = HashMap<String, Long>()
            var token: String? = null
            var pages = 0
            while (pages < 4) {
                val pageToken = token
                val page = runBlocking {
                    withTimeout(6000) {
                        client.readRecords(
                            ReadRecordsRequest(StepsRecord::class, TimeRangeFilter.between(start, end), emptySet(), true, 1000, pageToken)
                        )
                    }
                }
                for (rec in page.records) addSteps(counts, rec)
                token = page.pageToken
                pages++
                if (token.isNullOrEmpty()) break
            }
            val arr = JSONArray()
            val days = counts.keys.sorted()
            for (day in days) {
                val row = JSONObject()
                row.put("date", day)
                row.put("steps", counts[day] ?: 0L)
                arr.put(row)
            }
            out.put("stepsByDay", arr)
        } catch (t: Throwable) { /* i passi per giorno restano assenti */ }
    }

    private fun addSteps(counts: MutableMap<String, Long>, rec: StepsRecord) {
        val totalMs = rec.endTime.toEpochMilli() - rec.startTime.toEpochMilli()
        if (totalMs <= 0L) {
            val day = rec.startTime.atZone(zone).toLocalDate().toString()
            counts[day] = (counts[day] ?: 0L) + rec.count
            return
        }
        var cursor = rec.startTime
        var left = rec.count
        while (cursor.isBefore(rec.endTime)) {
            val dayEnd = cursor.atZone(zone).toLocalDate().plusDays(1).atStartOfDay(zone).toInstant()
            val sliceEnd = if (dayEnd.isBefore(rec.endTime)) dayEnd else rec.endTime
            val slice = sliceEnd.toEpochMilli() - cursor.toEpochMilli()
            val share = if (sliceEnd == rec.endTime) left else rec.count * slice / totalMs
            val day = cursor.atZone(zone).toLocalDate().toString()
            counts[day] = (counts[day] ?: 0L) + share
            left -= share
            cursor = sliceEnd
        }
    }

    private data class InstantValue(val at: Long, val value: Int)

    /**
     * Sonno della notte (sessioni che coprono il cuore della notte), frequenza a riposo e HRV.
     * Se un permesso c'e' ma i record no, il campo resta vuoto.
     */
    private fun appendRecovery(
        app: Context,
        client: HealthConnectClient,
        got: Set<String>,
        today: LocalDate,
        out: JSONObject
    ) {
        val now = Instant.now()
        val nowMs = now.toEpochMilli()
        val fromVitals = today.minusDays(16).atStartOfDay(zone).toInstant()
        val fromSleep = today.minusDays(63).atStartOfDay(zone).toInstant()
        val restingPoints = if (got.contains(READ_RESTING)) readResting(client, fromVitals, now) else emptyList()
        val hrvPoints = if (got.contains(READ_HRV)) readHrv(client, fromVitals, now) else emptyList()
        val rhr = advicePair(restingPoints, nowMs)
        val hrv = advicePair(hrvPoints, nowMs)
        val vitals = SleepAdvice.Vitals(rhr.first, rhr.second, hrv.first, hrv.second)
        if (got.contains(READ_SLEEP)) {
            val nights = SleepAdvice.nights(readSleepSpans(app, client, fromSleep, now), zone, today, 56)
            val todayKey = today.toString()
            var lastNight: SleepAdvice.Night? = null
            var olderNight: SleepAdvice.Night? = null
            for (n in nights) {
                val previous = olderNight
                if (n.date == todayKey) lastNight = n
                else if (n.date < todayKey && (previous == null || n.date > previous.date)) olderNight = n
            }
            val last = lastNight
            val older = olderNight
            val sleep = JSONObject()
            if (last != null) {
                val o = JSONObject()
                o.put("date", last.date)
                o.put("minutes", last.minutes)
                o.put("from", last.from)
                if (last.deepMin >= 0) {
                    o.put("stages", true)
                    o.put("deep", last.deepMin)
                    o.put("rem", last.remMin)
                    o.put("light", last.lightMin)
                    o.put("awake", last.awakeMin)
                } else {
                    o.put("stages", false)
                }
                sleep.put("last", o)
            } else {
                sleep.put("last", JSONObject.NULL)
            }
            if (last == null && older != null) {
                val o = JSONObject()
                o.put("date", older.date)
                o.put("minutes", older.minutes)
                sleep.put("older", o)
            }
            val advice = if (last != null) SleepAdvice.advise(nights, todayKey, vitals) else null
            if (advice != null) {
                sleep.put("advice", advice.text)
                sleep.put("tone", advice.tone)
                sleep.put("avgMinutes", advice.avgMinutes)
                sleep.put("compared", advice.compared)
            }
            val nightsJson = org.json.JSONArray()
            for (n in nights) {
                val row = JSONObject()
                row.put("date", n.date)
                row.put("minutes", n.minutes)
                nightsJson.put(row)
            }
            sleep.put("nights", nightsJson)
            sleep.put("count", nights.size)
            out.put("sleep", sleep)
        }
        if (got.contains(READ_RESTING)) out.put("restingHrHistory", dailyVitalsHistory(restingPoints, nowMs))
        if (got.contains(READ_HRV)) out.put("hrvHistory", dailyVitalsHistory(hrvPoints, nowMs))
        val showRhr = recentPoint(restingPoints, nowMs)
        if (showRhr != null) {
            out.put("restingHr", showRhr.value)
            out.put("restingHrAt", showRhr.at)
        }
        val showHrv = recentPoint(hrvPoints, nowMs)
        if (showHrv != null) {
            out.put("hrv", showHrv.value)
            out.put("hrvAt", showHrv.at)
        }
    }

    /** Ultimo record reale di ogni giorno locale; nessun punto sintetico. */
    private fun dailyVitalsHistory(points: List<InstantValue>, nowMs: Long): org.json.JSONArray {
        val byDay = sortedMapOf<String, InstantValue>()
        for (point in points) {
            if (point.at <= 0L || point.at > nowMs || point.value <= 0) continue
            val date = Instant.ofEpochMilli(point.at).atZone(zone).toLocalDate().toString()
            val old = byDay[date]
            if (old == null || point.at > old.at) byDay[date] = point
        }
        val result = org.json.JSONArray()
        for ((date, point) in byDay) {
            result.put(JSONObject().put("date", date).put("at", point.at).put("value", point.value))
        }
        return result
    }

    /** Coppia (ultimo, media delle precedenti) solo se l'ultimo valore ha meno di 36 ore. */
    private fun advicePair(points: List<InstantValue>, nowMs: Long): Pair<Int, Int> {
        if (points.isEmpty()) return 0 to 0
        val sorted = points.sortedByDescending { it.at }
        val latest = sorted[0]
        if (nowMs - latest.at > 36L * 60L * 60L * 1000L) return 0 to 0
        val values = IntArray(sorted.size) { sorted[it].value }
        return latest.value to SleepAdvice.baseline(values)
    }

    private fun recentPoint(points: List<InstantValue>, nowMs: Long): InstantValue? {
        val latest = points.maxByOrNull { it.at } ?: return null
        if (nowMs - latest.at > 7L * 24L * 60L * 60L * 1000L) return null
        return latest
    }

    private fun readSleepSpans(app: Context, client: HealthConnectClient, start: Instant, end: Instant): List<SleepAdvice.Span> {
        val out = ArrayList<SleepAdvice.Span>()
        try {
            var token: String? = null
            var pages = 0
            while (pages < 3) {
                val pageToken = token
                val page = runBlocking {
                    withTimeout(6000) {
                        client.readRecords(
                            ReadRecordsRequest(
                                SleepSessionRecord::class,
                                TimeRangeFilter.between(start, end),
                                emptySet(),
                                true,
                                200,
                                pageToken
                            )
                        )
                    }
                }
                for (rec in page.records) {
                    try {
                        val span = spanOf(app, rec)
                        if (span != null) out.add(span)
                    } catch (t: Throwable) { /* una sessione illeggibile non cancella le altre */ }
                }
                token = page.pageToken
                pages++
                if (token.isNullOrEmpty()) break
            }
        } catch (t: Throwable) { /* il sonno resta assente */ }
        return out
    }

    private fun spanOf(app: Context, rec: SleepSessionRecord): SleepAdvice.Span? {
        val start = rec.startTime.toEpochMilli()
        val end = rec.endTime.toEpochMilli()
        if (end <= start) return null
        var deep = 0
        var rem = 0
        var light = 0
        var awake = 0
        var breakdown = false
        for (stage in rec.stages ?: emptyList()) {
            val ms = stage.endTime.toEpochMilli() - stage.startTime.toEpochMilli()
            if (ms <= 0L) continue
            val min = Math.round(ms / 60000.0).toInt()
            when (stage.stage) {
                SleepSessionRecord.STAGE_TYPE_DEEP -> {
                    deep += min
                    breakdown = true
                }
                SleepSessionRecord.STAGE_TYPE_REM -> {
                    rem += min
                    breakdown = true
                }
                SleepSessionRecord.STAGE_TYPE_LIGHT -> {
                    light += min
                    breakdown = true
                }
                SleepSessionRecord.STAGE_TYPE_SLEEPING -> light += min
                SleepSessionRecord.STAGE_TYPE_AWAKE,
                SleepSessionRecord.STAGE_TYPE_AWAKE_IN_BED,
                SleepSessionRecord.STAGE_TYPE_OUT_OF_BED -> awake += min
                else -> {}
            }
        }
        val pkg = rec.metadata.dataOrigin.packageName
        var label = ""
        if (pkg.isNotEmpty()) {
            try {
                val pm = app.packageManager
                label = pm.getApplicationLabel(pm.getApplicationInfo(pkg, 0)).toString()
            } catch (t: Throwable) {
                label = ""
            }
        }
        val zepp = pkg.contains("huami") || pkg.contains("zepp") ||
            label.contains("Zepp", true) || label.contains("Amazfit", true)
        return if (breakdown) SleepAdvice.Span(start, end, deep, rem, light, awake, zepp)
        else SleepAdvice.Span(start, end, -1, -1, -1, -1, zepp)
    }

    private fun readResting(client: HealthConnectClient, start: Instant, end: Instant): List<InstantValue> {
        val out = ArrayList<InstantValue>()
        try {
            val page = runBlocking {
                withTimeout(6000) {
                    client.readRecords(
                        ReadRecordsRequest(
                            RestingHeartRateRecord::class,
                            TimeRangeFilter.between(start, end),
                            emptySet(),
                            false,
                            100,
                            null
                        )
                    )
                }
            }
            for (rec in page.records) {
                val bpm = rec.beatsPerMinute
                if (bpm in 35L..110L) out.add(InstantValue(rec.time.toEpochMilli(), bpm.toInt()))
            }
        } catch (t: Throwable) { /* la frequenza a riposo resta assente */ }
        return out
    }

    private fun readHrv(client: HealthConnectClient, start: Instant, end: Instant): List<InstantValue> {
        val out = ArrayList<InstantValue>()
        try {
            val page = runBlocking {
                withTimeout(6000) {
                    client.readRecords(
                        ReadRecordsRequest(
                            HeartRateVariabilityRmssdRecord::class,
                            TimeRangeFilter.between(start, end),
                            emptySet(),
                            false,
                            100,
                            null
                        )
                    )
                }
            }
            for (rec in page.records) {
                val ms = rec.heartRateVariabilityMillis
                if (ms in 5.0..200.0) out.add(InstantValue(rec.time.toEpochMilli(), Math.round(ms).toInt()))
            }
        } catch (t: Throwable) { /* la variabilita' resta assente */ }
        return out
    }

    /**
     * Calorie degli ultimi 21 giorni, giorno per giorno. Le kcal scritte da Palestra
     * restano in totalOurs e non entrano negli intervalli: il bilancio non le somma due volte.
     */
    private fun appendEnergy(
        client: HealthConnectClient,
        got: Set<String>,
        from: LocalDate,
        to: LocalDate,
        out: JSONObject
    ) {
        try {
            val start = from.atStartOfDay(zone).toInstant()
            val end = to.plusDays(1).atStartOfDay(zone).toInstant()
            val totals = ArrayList<EnergyDays.Slice>()
            val actives = ArrayList<EnergyDays.Slice>()
            val basals = ArrayList<EnergyDays.Basal>()
            if (got.contains(READ_CALORIES)) {
                try { readTotalSlices(client, start, end, totals) } catch (t: Throwable) { /* il totale di quel giorno resta assente */ }
            }
            if (got.contains(READ_ACTIVE)) {
                try { readActiveSlices(client, start, end, actives) } catch (t: Throwable) { /* le calorie attive restano assenti */ }
            }
            if (got.contains(READ_BASAL)) {
                try { readBasalSamples(client, start.minusSeconds(14L * 86400L), end, basals) } catch (t: Throwable) { /* il metabolismo basale resta assente */ }
            }
            val days = EnergyDays.bucket(totals, actives, basals, zone, from, to)
            val arr = JSONArray()
            for (day in days) {
                val row = JSONObject()
                row.put("date", day.date)
                if (day.totalWatch > 0.0) row.put("totalWatch", Math.round(day.totalWatch))
                if (day.totalCoverageMin > 0) row.put("totalCoverageMin", day.totalCoverageMin)
                if (day.totalOurs > 0.0) row.put("totalOurs", Math.round(day.totalOurs))
                if (day.activeWatch > 0.0) row.put("activeWatch", Math.round(day.activeWatch))
                if (day.basal > 0.0) {
                    row.put("basal", Math.round(day.basal))
                    row.put("basalAt", day.basalAt)
                    row.put("basalSource", day.basalSource)
                }
                if (day.activeSources.isNotEmpty()) row.put("activeSources", JSONArray(day.activeSources))
                if (day.totalSources.isNotEmpty()) row.put("totalSources", JSONArray(day.totalSources))
                if (day.active.isNotEmpty()) {
                    val iv = JSONArray()
                    for (slice in day.active) {
                        val one = JSONObject()
                        one.put("s", slice.startMs)
                        one.put("e", slice.endMs)
                        one.put("k", slice.kcal)
                        iv.put(one)
                    }
                    row.put("active", iv)
                }
                arr.put(row)
            }
            out.put("energyDays", arr)
        } catch (t: Throwable) { /* senza questo campo il bilancio usa la stima degli allenamenti */ }
    }

    private fun ours(meta: Metadata): Boolean {
        val id = meta.clientRecordId ?: ""
        val pkg = meta.dataOrigin.packageName
        return pkg == "app.palestra.coach" || id.startsWith("palestra-")
    }

    private fun energySource(meta: Metadata): String {
        val pkg = meta.dataOrigin.packageName
        return when {
            pkg.contains("huami", ignoreCase = true) || pkg.contains("zepp", ignoreCase = true) -> "Zepp"
            pkg == "com.google.android.apps.fitness" -> "Google Fit"
            pkg.startsWith("com.android.healthconnect.phone") -> "Telefono (Health Connect)"
            pkg == "com.fitbit.FitbitMobile" -> "Fitbit"
            else -> pkg.take(120)
        }
    }

    private fun readTotalSlices(client: HealthConnectClient, start: Instant, end: Instant, into: MutableList<EnergyDays.Slice>) {
        var token: String? = null
        var pages = 0
        while (pages < 4) {
            val pageToken = token
            val page = runBlocking {
                withTimeout(6000) {
                    client.readRecords(
                        ReadRecordsRequest(TotalCaloriesBurnedRecord::class, TimeRangeFilter.between(start, end), emptySet(), true, 1000, pageToken)
                    )
                }
            }
            for (rec in page.records) {
                val kcal = rec.energy.inKilocalories
                if (kcal > 0.0 && !kcal.isNaN()) {
                    into.add(EnergyDays.Slice(rec.startTime.toEpochMilli(), rec.endTime.toEpochMilli(), kcal, ours(rec.metadata), energySource(rec.metadata)))
                }
            }
            token = page.pageToken
            pages++
            if (token.isNullOrEmpty()) break
        }
    }

    private fun readActiveSlices(client: HealthConnectClient, start: Instant, end: Instant, into: MutableList<EnergyDays.Slice>) {
        var token: String? = null
        var pages = 0
        while (pages < 4) {
            val pageToken = token
            val page = runBlocking {
                withTimeout(6000) {
                    client.readRecords(
                        ReadRecordsRequest(ActiveCaloriesBurnedRecord::class, TimeRangeFilter.between(start, end), emptySet(), true, 1000, pageToken)
                    )
                }
            }
            for (rec in page.records) {
                val kcal = rec.energy.inKilocalories
                if (kcal > 0.0 && !kcal.isNaN()) {
                    into.add(EnergyDays.Slice(rec.startTime.toEpochMilli(), rec.endTime.toEpochMilli(), kcal, ours(rec.metadata), energySource(rec.metadata)))
                }
            }
            token = page.pageToken
            pages++
            if (token.isNullOrEmpty()) break
        }
    }

    private fun readBasalSamples(client: HealthConnectClient, start: Instant, end: Instant, into: MutableList<EnergyDays.Basal>) {
        val page = runBlocking {
            withTimeout(6000) {
                client.readRecords(
                    ReadRecordsRequest(BasalMetabolicRateRecord::class, TimeRangeFilter.between(start, end), emptySet(), false, 200, null)
                )
            }
        }
        for (rec in page.records) {
            val rate = rec.basalMetabolicRate.inKilocaloriesPerDay
            if (rate > 0.0 && !rate.isNaN()) into.add(EnergyDays.Basal(rec.time.toEpochMilli(), rate, energySource(rec.metadata)))
        }
    }

    private fun exerciseLabel(type: Int): String = when (type) {
        ExerciseSessionRecord.EXERCISE_TYPE_RUNNING -> "Corsa"
        ExerciseSessionRecord.EXERCISE_TYPE_RUNNING_TREADMILL -> "Tapis roulant"
        ExerciseSessionRecord.EXERCISE_TYPE_WALKING -> "Camminata"
        ExerciseSessionRecord.EXERCISE_TYPE_BIKING -> "Bici"
        ExerciseSessionRecord.EXERCISE_TYPE_BIKING_STATIONARY -> "Cyclette"
        ExerciseSessionRecord.EXERCISE_TYPE_STRENGTH_TRAINING -> "Forza"
        ExerciseSessionRecord.EXERCISE_TYPE_WEIGHTLIFTING -> "Pesi"
        ExerciseSessionRecord.EXERCISE_TYPE_HIGH_INTENSITY_INTERVAL_TRAINING -> "HIIT"
        ExerciseSessionRecord.EXERCISE_TYPE_ELLIPTICAL -> "Ellittica"
        ExerciseSessionRecord.EXERCISE_TYPE_ROWING_MACHINE -> "Vogatore"
        ExerciseSessionRecord.EXERCISE_TYPE_ROWING -> "Canottaggio"
        ExerciseSessionRecord.EXERCISE_TYPE_SWIMMING_POOL, ExerciseSessionRecord.EXERCISE_TYPE_SWIMMING_OPEN_WATER -> "Nuoto"
        ExerciseSessionRecord.EXERCISE_TYPE_HIKING -> "Escursione"
        ExerciseSessionRecord.EXERCISE_TYPE_YOGA -> "Yoga"
        ExerciseSessionRecord.EXERCISE_TYPE_STAIR_CLIMBING, ExerciseSessionRecord.EXERCISE_TYPE_STAIR_CLIMBING_MACHINE -> "Scale"
        else -> "Allenamento"
    }

    @JvmStatic
    fun writeExercise(ctx: Context, json: String?) {
        if (json.isNullOrEmpty()) return
        try {
            val o = JSONObject(json)
            val id = o.optString("id", "").take(80)
            val title = o.optString("title", "Palestra").take(80)
            val notes = o.optString("notes", "").take(200)
            var start = o.optLong("start", 0)
            var end = o.optLong("end", 0)
            if (id.isEmpty() || !id.matches(Regex("[A-Za-z0-9._:-]{6,80}"))) return
            val now = System.currentTimeMillis()
            val loggedSets = o.optInt("sets", 0)
            // Reject save-time placeholders, including offline replays with no set count.
            // The web model still reconstructs a duration from the completed log.
            val minimumMs = maxOf(120_000L, loggedSets.toLong() * 36_000L)
            if (loggedSets <= 0 || start <= 0 || end <= 0 || end > now + 60_000L || end - start < minimumMs || end - start > 6 * 60 * 60 * 1000L) return
            val app = ctx.applicationContext
            rememberClock(app, id, start, end)
            if (!available(ctx)) return
            val client = HealthConnectClient.getOrCreate(app)
            val got = runBlocking { withTimeout(8000) { client.permissionController.getGrantedPermissions() } }
            grants = got
            grantsAt = System.currentTimeMillis()
            if (!got.contains(WRITE_EXERCISE)) return
            val sets = o.optInt("sets", 0)
            val tonnage = o.optDouble("tonnage", 0.0)
            val bodyWeightKg = o.optDouble("bodyWeightKg", 0.0)
            val offset: ZoneOffset = zone.rules.getOffset(Instant.ofEpochMilli(end))
            val record = ExerciseSessionRecord(
                startTime = Instant.ofEpochMilli(start),
                startZoneOffset = offset,
                endTime = Instant.ofEpochMilli(end),
                endZoneOffset = offset,
                metadata = Metadata.manualEntry(
                    clientRecordId = id,
                    clientRecordVersion = end / 1000
                ),
                exerciseType = ExerciseSessionRecord.EXERCISE_TYPE_STRENGTH_TRAINING,
                title = title,
                notes = notes.ifEmpty { null }
            )
            val records = mutableListOf<Record>(record)
            if (got.contains(WRITE_CALORIES)) {
                val durationMin = (end - start) / 60_000.0
                val kcal = HealthMath.estimateWorkoutKcal(durationMin, bodyWeightKg, sets, tonnage)
                if (kcal > 0) {
                    records.add(
                        TotalCaloriesBurnedRecord(
                            startTime = Instant.ofEpochMilli(start),
                            startZoneOffset = offset,
                            endTime = Instant.ofEpochMilli(end),
                            endZoneOffset = offset,
                            energy = Energy.kilocalories(kcal.toDouble()),
                            metadata = Metadata.manualEntry(
                                clientRecordId = "$id:kcal",
                                clientRecordVersion = end / 1000
                            )
                        )
                    )
                }
            }
            try {
                runBlocking { withTimeout(12000) { client.insertRecords(records) } }
                mark(app, true)
            } catch (t: Throwable) {
                val name = (t::class.java.simpleName + " " + (t.message ?: "")).lowercase()
                if (name.contains("duplicate") || name.contains("already") || name.contains("clientrecord")) {
                    mark(app, true)
                } else {
                    mark(app, false)
                }
            }
        } catch (t: Throwable) {
            mark(ctx.applicationContext, false)
        }
    }

    @JvmStatic
    fun writeWeight(ctx: Context, kg: Double, timeMs: Long) {
        if (kg < 25.0 || kg > 250.0 || kg.isNaN() || !available(ctx)) return
        try {
            val app = ctx.applicationContext
            val client = HealthConnectClient.getOrCreate(app)
            val got = runBlocking { withTimeout(8000) { client.permissionController.getGrantedPermissions() } }
            grants = got
            grantsAt = System.currentTimeMillis()
            if (!got.contains(WRITE_WEIGHT)) return
            val at = if (timeMs > 0L) timeMs else System.currentTimeMillis()
            val instant = Instant.ofEpochMilli(at)
            val offset: ZoneOffset = zone.rules.getOffset(instant)
            val dayStr = instant.atZone(zone).toLocalDate().toString()
            val rec = WeightRecord(
                time = instant,
                zoneOffset = offset,
                weight = Mass.kilograms(kg),
                metadata = Metadata.manualEntry(
                    clientRecordId = "palestra-weight-$dayStr",
                    clientRecordVersion = at / 1000
                )
            )
            runBlocking { withTimeout(10000) { client.insertRecords(listOf(rec)) } }
        } catch (t: Throwable) {
            /* scrittura peso opzionale */
        }
    }

    @JvmStatic
    fun writeNutrition(ctx: Context, json: String?) {
        if (json.isNullOrEmpty() || !available(ctx)) return
        try {
            val o = JSONObject(json)
            val id = o.optString("id", "").take(80)
            if (id.isEmpty() || !id.matches(Regex("[A-Za-z0-9._:-]{6,80}"))) return
            val kcal = o.optDouble("kcal", 0.0)
            val prot = o.optDouble("prot", 0.0)
            val carb = o.optDouble("carb", 0.0)
            val fat = o.optDouble("fat", 0.0)
            if (kcal <= 0.0 && prot <= 0.0 && carb <= 0.0 && fat <= 0.0) return
            val app = ctx.applicationContext
            val client = HealthConnectClient.getOrCreate(app)
            val got = runBlocking { withTimeout(8000) { client.permissionController.getGrantedPermissions() } }
            grants = got
            grantsAt = System.currentTimeMillis()
            if (!got.contains(WRITE_NUTRITION)) return
            val now = System.currentTimeMillis()
            var end = o.optLong("end", 0L)
            if (end <= 0L) end = now
            var start = o.optLong("start", 0L)
            if (start <= 0L || start >= end) start = end - 15 * 60_000L
            val offset: ZoneOffset = zone.rules.getOffset(Instant.ofEpochMilli(end))
            val mealName = o.optString("name", "").take(60).ifEmpty { null }
            val rec = NutritionRecord(
                startTime = Instant.ofEpochMilli(start),
                startZoneOffset = offset,
                endTime = Instant.ofEpochMilli(end),
                endZoneOffset = offset,
                energy = if (kcal > 0.0) Energy.kilocalories(kcal) else null,
                protein = if (prot > 0.0) Mass.grams(prot) else null,
                totalCarbohydrate = if (carb > 0.0) Mass.grams(carb) else null,
                totalFat = if (fat > 0.0) Mass.grams(fat) else null,
                name = mealName,
                metadata = Metadata.manualEntry(
                    clientRecordId = id,
                    clientRecordVersion = end / 1000
                )
            )
            runBlocking { withTimeout(10000) { client.insertRecords(listOf(rec)) } }
        } catch (t: Throwable) {
            /* scrittura nutrizione opzionale */
        }
    }

    @JvmStatic
    fun deleteNutrition(ctx: Context, clientRecordId: String?) {
        val id = (clientRecordId ?: "").trim().take(80)
        if (id.isEmpty() || !id.matches(Regex("[A-Za-z0-9._:-]{6,80}")) || !available(ctx)) return
        try {
            val app = ctx.applicationContext
            val client = HealthConnectClient.getOrCreate(app)
            val got = runBlocking { withTimeout(8000) { client.permissionController.getGrantedPermissions() } }
            grants = got
            grantsAt = System.currentTimeMillis()
            if (!got.contains(WRITE_NUTRITION)) return
            runBlocking {
                withTimeout(10000) {
                    client.deleteRecords(NutritionRecord::class, emptyList(), listOf(id))
                }
            }
        } catch (t: Throwable) {
            /* rimozione nutrizione opzionale */
        }
    }

    private fun mark(app: Context, ok: Boolean) {
        app.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
            .putLong("lastWrite", System.currentTimeMillis())
            .putBoolean("lastOk", ok)
            .apply()
    }
}
