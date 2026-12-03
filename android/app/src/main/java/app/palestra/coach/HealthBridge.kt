package app.palestra.coach

import android.content.Context
import androidx.health.connect.client.HealthConnectClient
import androidx.health.connect.client.permission.HealthPermission
import androidx.health.connect.client.records.ExerciseSessionRecord
import androidx.health.connect.client.records.HeartRateRecord
import androidx.health.connect.client.records.StepsRecord
import androidx.health.connect.client.records.WeightRecord
import androidx.health.connect.client.records.metadata.Metadata
import androidx.health.connect.client.request.AggregateRequest
import androidx.health.connect.client.request.ReadRecordsRequest
import androidx.health.connect.client.time.TimeRangeFilter
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import org.json.JSONObject
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.time.ZoneOffset

/**
 * Lettura di passi, peso e frequenza cardiaca e scrittura della sessione.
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
    val READ_HEART: String = HealthPermission.getReadPermission(HeartRateRecord::class)

    @JvmField
    val WRITE_EXERCISE: String = HealthPermission.getWritePermission(ExerciseSessionRecord::class)

    @Volatile
    private var grants: Set<String>? = null

    @Volatile
    private var grantsAt: Long = 0

    @JvmStatic
    fun permissions(): Set<String> = setOf(READ_STEPS, READ_WEIGHT, READ_HEART, WRITE_EXERCISE)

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
        o.put("heart", g?.contains(READ_HEART) == true)
        o.put("exercise", g?.contains(WRITE_EXERCISE) == true)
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
    fun readJson(ctx: Context): String {
        if (!available(ctx)) return "{\"error\":\"missing\"}"
        return try {
            val app = ctx.applicationContext
            val client = HealthConnectClient.getOrCreate(app)
            val got = runBlocking { withTimeout(8000) { client.permissionController.getGrantedPermissions() } }
            grants = got
            grantsAt = System.currentTimeMillis()
            val out = JSONObject()
            val today = LocalDate.now(zone)
            val start = today.atStartOfDay(zone).toInstant()
            val end = today.plusDays(1).atStartOfDay(zone).toInstant()
            if (got.contains(READ_STEPS)) {
                val agg = runBlocking {
                    withTimeout(8000) {
                        client.aggregate(AggregateRequest(setOf(StepsRecord.COUNT_TOTAL), TimeRangeFilter.between(start, end)))
                    }
                }
                val steps = agg[StepsRecord.COUNT_TOTAL]
                if (steps != null) out.put("steps", steps.toLong())
            }
            if (got.contains(READ_WEIGHT)) {
                val page = runBlocking {
                    withTimeout(8000) {
                        client.readRecords(
                            ReadRecordsRequest(
                                WeightRecord::class,
                                TimeRangeFilter.before(Instant.now()),
                                emptySet(),
                                false,
                                1,
                                null
                            )
                        )
                    }
                }
                val rec = page.records.firstOrNull()
                if (rec != null) {
                    out.put("weightKg", Math.round(rec.weight.inKilograms * 10.0) / 10.0)
                    out.put("weightAt", rec.time.toEpochMilli())
                }
            }
            if (got.contains(READ_HEART)) {
                val page = runBlocking {
                    withTimeout(8000) {
                        client.readRecords(
                            ReadRecordsRequest(
                                HeartRateRecord::class,
                                TimeRangeFilter.before(Instant.now()),
                                emptySet(),
                                false,
                                1,
                                null
                            )
                        )
                    }
                }
                val rec = page.records.firstOrNull()
                val sample = rec?.samples?.lastOrNull()
                if (sample != null) {
                    out.put("hr", sample.beatsPerMinute)
                    out.put("hrAt", sample.time.toEpochMilli())
                }
            }
            out.toString()
        } catch (t: Throwable) {
            "{\"error\":\"read\"}"
        }
    }

    @JvmStatic
    fun writeExercise(ctx: Context, json: String?) {
        if (json.isNullOrEmpty() || !available(ctx)) return
        try {
            val o = JSONObject(json)
            val id = o.optString("id", "").take(80)
            val title = o.optString("title", "Palestra").take(80)
            val notes = o.optString("notes", "").take(200)
            var start = o.optLong("start", 0)
            var end = o.optLong("end", 0)
            if (id.isEmpty() || !id.matches(Regex("[A-Za-z0-9._:-]{6,80}"))) return
            val now = System.currentTimeMillis()
            if (end <= 0) end = now
            if (start <= 0 || start >= end) start = end - 60_000
            if (end - start > 6 * 60 * 60 * 1000) start = end - 6 * 60 * 60 * 1000
            val app = ctx.applicationContext
            val client = HealthConnectClient.getOrCreate(app)
            val got = runBlocking { withTimeout(8000) { client.permissionController.getGrantedPermissions() } }
            grants = got
            grantsAt = System.currentTimeMillis()
            if (!got.contains(WRITE_EXERCISE)) return
            val offset: ZoneOffset = zone.rules.getOffset(Instant.ofEpochMilli(end))
            val record = ExerciseSessionRecord(
                startTime = Instant.ofEpochMilli(start),
                startZoneOffset = offset,
                endTime = Instant.ofEpochMilli(end),
                endZoneOffset = offset,
                metadata = Metadata(
                    clientRecordId = id,
                    clientRecordVersion = end / 1000,
                    recordingMethod = Metadata.RECORDING_METHOD_MANUAL_ENTRY
                ),
                exerciseType = ExerciseSessionRecord.EXERCISE_TYPE_STRENGTH_TRAINING,
                title = title,
                notes = notes.ifEmpty { null }
            )
            try {
                runBlocking { withTimeout(12000) { client.insertRecords(listOf(record)) } }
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

    private fun mark(app: Context, ok: Boolean) {
        app.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
            .putLong("lastWrite", System.currentTimeMillis())
            .putBoolean("lastOk", ok)
            .apply()
    }
}
