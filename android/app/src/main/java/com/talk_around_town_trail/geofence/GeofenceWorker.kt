package com.talk_around_town_trail.geofence

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.work.CoroutineWorker
import androidx.work.WorkerParameters
import com.talk_around_town_trail.MainActivity
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL

/**
 * WorkManager CoroutineWorker that calls POST /endpoint/geofence-enter.
 *
 * WorkManager persists work items through app restarts and device reboots, retries
 * on failure, and runs in its own thread pool — entirely independent of React Native.
 *
 * Notification is shown directly via NotificationManagerCompat so it works even when
 * the JS runtime (Notifee, Firebase background handler) is not running.
 */
class GeofenceWorker(appCtx: Context, params: WorkerParameters) :
    CoroutineWorker(appCtx, params) {

    companion object {
        const val KEY_LOCATION_ID = "locationId"
        const val KEY_IDEMPOTENCY = "idempotencyKey"
        const val PREFS_AUTH = "geofence_auth"
        const val KEY_AUTH_TOKEN = "auth_token"
        const val KEY_BASE_URL = "base_url"
        // Shared with NativeGeofenceModule.setActiveAccount() / GeofenceBootReceiver —
        // the single key name all three files use to scope LocationStore access.
        const val KEY_ACTIVE_ACCOUNT = "active_account_id"
        private const val CHANNEL_ID = "geofence-tips"
        private const val CHANNEL_NAME = "Location Tips"
        private const val MAX_RETRIES = 3
        private const val KEY_RECENT_EVENTS = "recent_geofence_notifications"
        private const val DUPLICATE_WINDOW_MS = 10 * 60 * 1000L
    }

    override suspend fun doWork(): Result = withContext(Dispatchers.IO) {
        val locationId = inputData.getString(KEY_LOCATION_ID)
            ?: return@withContext Result.failure()
        val idempotencyKey = inputData.getString(KEY_IDEMPOTENCY) ?: locationId

        val prefs = SecureStorage.get(applicationContext, PREFS_AUTH)
        val token = prefs.getString(KEY_AUTH_TOKEN, null)
        val baseUrl = prefs.getString(KEY_BASE_URL, null)

        if (token == null || baseUrl == null) {
            GeofenceDiagStore.log(applicationContext, "WORKER_NO_CREDENTIALS",
                mapOf("hasToken" to (token != null), "hasUrl" to (baseUrl != null)))
            return@withContext Result.failure()
        }

        GeofenceDiagStore.log(applicationContext, "WORKER_START",
            mapOf("locationId" to locationId, "attempt" to runAttemptCount))

        return@withContext try {
            val url = URL("$baseUrl/endpoint/geofence-enter")
            val conn = (url.openConnection() as HttpURLConnection).apply {
                requestMethod = "POST"
                setRequestProperty("Content-Type", "application/json")
                setRequestProperty("Authorization", "Bearer $token")
                doOutput = true
                connectTimeout = 15_000
                readTimeout = 30_000
            }

            val requestBody = JSONObject().apply {
                // locationId is stored as String (geofence request ID), backend expects Int
                put("locationId", locationId.toIntOrNull() ?: locationId)
                put("idempotencyKey", idempotencyKey)
                put("platform", "android")
            }.toString().toByteArray()

            conn.outputStream.use { it.write(requestBody) }
            val code = conn.responseCode
            val responseText = try {
                (if (code < 400) conn.inputStream else conn.errorStream)
                    ?.bufferedReader()?.readText() ?: ""
            } catch (_: IOException) { "" }
            conn.disconnect()

            GeofenceDiagStore.log(applicationContext, "WORKER_RESPONSE",
                mapOf("locationId" to locationId, "httpCode" to code))

            when (code) {
                200 -> handleSuccess(locationId, idempotencyKey, responseText)
                401, 403 -> {
                    // Auth failure — no point retrying
                    GeofenceDiagStore.log(applicationContext, "WORKER_AUTH_FAIL", mapOf("code" to code))
                    Result.failure()
                }
                404 -> Result.failure() // Location deleted from backend
                409 -> {
                    GeofenceDiagStore.log(applicationContext, "WORKER_CONFLICT_409")
                    Result.success()
                }
                in 500..599, 429 -> {
                    GeofenceDiagStore.log(applicationContext, "WORKER_SERVER_ERROR",
                        mapOf("code" to code, "attempt" to runAttemptCount))
                    if (runAttemptCount < MAX_RETRIES) Result.retry() else Result.failure()
                }
                else -> Result.failure()
            }
        } catch (e: Exception) {
            GeofenceDiagStore.log(applicationContext, "WORKER_EXCEPTION",
                mapOf("error" to (e.message ?: "unknown"), "attempt" to runAttemptCount))
            if (runAttemptCount < MAX_RETRIES) Result.retry() else Result.failure()
        }
    }

    private fun handleSuccess(locationId: String, idempotencyKey: String, responseText: String): Result {
        return try {
            val json = JSONObject(responseText)
            when (json.optString("status")) {
                "success" -> {
                    val notificationType = json.optString("notificationType", "location_parenting_tips")
                    val locationType = json.optString("locationType", "")
                    val generatedTipMetadata = json.optJSONObject("generatedTipMetadata")?.toString() ?: "{}"
                    val tipsJson = json.optJSONArray("tips")?.toString() ?: "[]"

                    // The backend only ever returns `locationName` for a pre-migration
                    // legacy row (see utils/locationNotificationPayload.js on the
                    // backend). For every location created after the privacy
                    // migration it's absent, so the real display name is substituted
                    // in here from this device's own LocationStore record — the
                    // backend never learns it.
                    val backendName = json.optString("locationName", "")
                    val accountId = SecureStorage.get(applicationContext, PREFS_AUTH)
                        .getString(KEY_ACTIVE_ACCOUNT, null)
                    val localName = accountId
                        ?.let { LocationStore.get(applicationContext, it, locationId)?.name }
                        ?.takeIf { it.isNotBlank() }
                    val locationName = backendName.takeIf { it.isNotBlank() } ?: localName ?: ""

                    val title = if (locationName.isNotBlank()) {
                        "You've arrived at $locationName"
                    } else {
                        json.optString("title", "You've arrived at your saved location")
                    }
                    val body = json.optString("body", "Tap for parenting tips")

                    storePendingNotification(
                        title, body, notificationType, locationId,
                        locationType, locationName, tipsJson, generatedTipMetadata
                    )
                    if (shouldSuppressDuplicate(idempotencyKey, locationId)) {
                        GeofenceDiagStore.log(applicationContext, "WORKER_NOTIFICATION_SUPPRESSED_DUPLICATE",
                            mapOf("locationId" to locationId, "idempotencyKey" to idempotencyKey))
                    } else if (showLocalNotification(title, body, locationId, idempotencyKey)) {
                        GeofenceDiagStore.log(applicationContext, "WORKER_NOTIFICATION_SHOWN",
                            mapOf(
                                "locationId" to locationId,
                                "idempotencyKey" to idempotencyKey,
                                "source" to "android_native_geofence"
                            ))
                    }
                    Result.success()
                }
                "cooldown" -> {
                    GeofenceDiagStore.log(applicationContext, "WORKER_COOLDOWN",
                        mapOf("locationId" to locationId))
                    Result.success()
                }
                "duplicate" -> {
                    GeofenceDiagStore.log(applicationContext, "WORKER_DUPLICATE")
                    Result.success()
                }
                else -> Result.success()
            }
        } catch (e: Exception) {
            GeofenceDiagStore.log(applicationContext, "WORKER_PARSE_ERROR",
                mapOf("error" to (e.message ?: "?")))
            Result.failure()
        }
    }

    /**
     * Persists notification data in SharedPreferences so the JS layer can read it via
     * NativeGeofenceModule.getPendingNotification() on the next app foreground and
     * navigate to the Tips screen.
     */
    private fun storePendingNotification(
        title: String, body: String,
        notificationType: String, locationId: String,
        locationType: String, locationName: String, tipsJson: String,
        generatedTipMetadata: String,
    ) {
        try {
            val payload = JSONObject().apply {
                put("title", title)
                put("body", body)
                put("notificationType", notificationType)
                put("locationId", locationId)
                put("locationType", locationType)
                put("locationName", locationName)
                put("tips", tipsJson)
                put("generatedTipMetadata", generatedTipMetadata)
                put("timestamp", System.currentTimeMillis())
            }
            applicationContext
                .getSharedPreferences(PREFS_AUTH, Context.MODE_PRIVATE)
                .edit().putString("pending_notification", payload.toString()).apply()
        } catch (_: Exception) {}
    }

    private fun shouldSuppressDuplicate(idempotencyKey: String, locationId: String): Boolean {
        val prefs = applicationContext.getSharedPreferences(PREFS_AUTH, Context.MODE_PRIVATE)
        val now = System.currentTimeMillis()
        val raw = prefs.getString(KEY_RECENT_EVENTS, "{}") ?: "{}"
        val recent = try { JSONObject(raw) } catch (_: Exception) { JSONObject() }
        val key = idempotencyKey.ifBlank { locationId }
        val previous = recent.optLong(key, 0L)
        val trimmed = JSONObject()
        recent.keys().forEach { eventKey ->
            val ts = recent.optLong(eventKey, 0L)
            if (now - ts < DUPLICATE_WINDOW_MS * 3) {
                trimmed.put(eventKey, ts)
            }
        }
        if (previous > 0L && now - previous < DUPLICATE_WINDOW_MS) {
            prefs.edit().putString(KEY_RECENT_EVENTS, trimmed.toString()).apply()
            return true
        }
        trimmed.put(key, now)
        prefs.edit().putString(KEY_RECENT_EVENTS, trimmed.toString()).apply()
        return false
    }

    private fun showLocalNotification(
        title: String,
        body: String,
        locationId: String,
        idempotencyKey: String
    ): Boolean {
        return try {
            ensureNotificationChannel()

            val tapIntent = Intent(applicationContext, MainActivity::class.java).apply {
                flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
                putExtra("from_geofence", true)
                putExtra("locationId", locationId)
                putExtra("idempotencyKey", idempotencyKey)
            }
            val piFlags = if (Build.VERSION.SDK_INT >= 23)
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            else PendingIntent.FLAG_UPDATE_CURRENT

            val pi = PendingIntent.getActivity(
                applicationContext, locationId.hashCode(), tapIntent, piFlags
            )

            val notification = NotificationCompat.Builder(applicationContext, CHANNEL_ID)
                .setSmallIcon(android.R.drawable.ic_dialog_info)
                .setContentTitle(title)
                .setContentText(body)
                .setStyle(NotificationCompat.BigTextStyle().bigText(body))
                .setPriority(NotificationCompat.PRIORITY_HIGH)
                .setAutoCancel(true)
                .setContentIntent(pi)
                .build()

            NotificationManagerCompat.from(applicationContext).notify(locationId.hashCode(), notification)
            true
        } catch (e: SecurityException) {
            GeofenceDiagStore.log(applicationContext, "WORKER_NOTIFICATION_PERMISSION_ERROR",
                mapOf("error" to (e.message ?: "missing POST_NOTIFICATIONS")))
            false
        } catch (e: Exception) {
            GeofenceDiagStore.log(applicationContext, "WORKER_NOTIFICATION_ERROR",
                mapOf("error" to (e.message ?: "unknown")))
            false
        }
    }

    private fun ensureNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val channel = NotificationChannel(CHANNEL_ID, CHANNEL_NAME, NotificationManager.IMPORTANCE_HIGH)
            (applicationContext.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager)
                .createNotificationChannel(channel)
        }
    }
}
