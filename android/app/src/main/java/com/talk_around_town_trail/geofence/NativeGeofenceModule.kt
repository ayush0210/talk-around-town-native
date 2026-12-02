package com.talk_around_town_trail.geofence

import android.Manifest
import android.app.PendingIntent
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import androidx.core.content.ContextCompat
import com.facebook.react.bridge.*
import com.google.android.gms.location.Geofence
import com.google.android.gms.location.GeofencingRequest
import com.google.android.gms.location.LocationServices
import androidx.work.Data
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.WorkManager

/**
 * React Native bridge module for geofence management and the on-device saved-
 * location repository.
 *
 * JS calls initialize() once at app startup to persist the BASE_URL, setActiveAccount()
 * on login/account-switch, and saveAuthToken() on login. Saved-location CRUD
 * (saveLocation/updateLocationRecord/deleteLocationRecord/getAllLocations) writes
 * straight into the encrypted, account-scoped LocationStore — the single local
 * source of truth also read by GeofenceWorker and GeofenceBootReceiver, so none of
 * this depends on the JS runtime being alive. registerGeofences() takes no
 * arguments: it reads the active account's current records from LocationStore and
 * registers them with GeofencingClient, which is what "register geofences from
 * local records" (not from a network response) means in practice.
 */
class NativeGeofenceModule(private val reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext) {

    companion object {
        const val ACTION_GEOFENCE_TRANSITION =
            "com.talk_around_town_trail.geofence.ACTION_GEOFENCE_TRANSITION"
        // Max circular geofences GeofencingClient allows registered at once per app.
        private const val MAX_OS_GEOFENCES = 100
    }

    private val geofencingClient by lazy {
        LocationServices.getGeofencingClient(reactContext)
    }
    private val prefs
        get() = SecureStorage.get(reactContext, GeofenceWorker.PREFS_AUTH)

    override fun getName() = "NativeGeofenceModule"

    private fun activeAccountId(): String? = prefs.getString(GeofenceWorker.KEY_ACTIVE_ACCOUNT, null)

    /** Write BASE_URL to native storage. Must be called before registerGeofences(). */
    @ReactMethod
    fun initialize(baseUrl: String) {
        prefs.edit().putString(GeofenceWorker.KEY_BASE_URL, baseUrl).apply()
        GeofenceDiagStore.log(reactContext, "MODULE_INITIALIZE")
    }

    /** Persist the JWT access token for use by WorkManager background tasks. */
    @ReactMethod
    fun saveAuthToken(token: String) {
        prefs.edit().putString(GeofenceWorker.KEY_AUTH_TOKEN, token).apply()
        GeofenceDiagStore.log(reactContext, "MODULE_TOKEN_SAVED")
    }

    /**
     * Marks which account's LocationStore file subsequent CRUD/registration calls
     * operate on. Must be called (with the new account's id) before any location
     * CRUD on login, and BEFORE clearAuthToken() has finished switching away from
     * the previous account — see AuthContext.tsx's login()/logout() ordering. This
     * is what makes locations account-isolated: a stale `accountId` here would make
     * one user's background work read or register another user's geofences.
     */
    @ReactMethod
    fun setActiveAccount(accountId: String) {
        prefs.edit().putString(GeofenceWorker.KEY_ACTIVE_ACCOUNT, accountId).apply()
        GeofenceDiagStore.log(reactContext, "MODULE_ACCOUNT_SET")
    }

    /**
     * Unregisters all OS geofences and clears the auth token. Does NOT delete the
     * account's LocationStore data (the user's saved locations survive logout on
     * the same device, same as before this migration) — only clearAccountData()
     * (called from account deletion) does that.
     */
    @ReactMethod
    fun clearAuthToken() {
        prefs.edit().remove(GeofenceWorker.KEY_AUTH_TOKEN).remove(GeofenceWorker.KEY_ACTIVE_ACCOUNT).apply()
        geofencingClient.removeGeofences(buildPendingIntent())
        prefs.edit().remove("pending_notification").apply()
        GeofenceDiagStore.log(reactContext, "MODULE_TOKEN_CLEARED")
    }

    /**
     * Permanently deletes this account's saved-location data (account deletion).
     * Also unregisters any currently-active OS geofences and clears the auth token,
     * so no queued background work can fire for this account afterward.
     */
    @ReactMethod
    fun clearAccountData(accountId: String, promise: Promise) {
        geofencingClient.removeGeofences(buildPendingIntent())
        LocationStore.clearAccount(reactContext, accountId)
        prefs.edit().remove(GeofenceWorker.KEY_AUTH_TOKEN).remove(GeofenceWorker.KEY_ACTIVE_ACCOUNT)
            .remove("pending_notification").apply()
        GeofenceDiagStore.log(reactContext, "MODULE_ACCOUNT_DATA_CLEARED")
        promise.resolve(null)
    }

    // ---- Saved-location CRUD (LocationStore) ----

    @ReactMethod
    fun saveLocation(location: ReadableMap, promise: Promise) {
        val accountId = activeAccountId()
        if (accountId == null) {
            promise.reject("NO_ACTIVE_ACCOUNT", "setActiveAccount() must be called before saveLocation()")
            return
        }
        try {
            val record = LocationRecord(
                id = location.getString("id") ?: throw IllegalArgumentException("id is required"),
                lat = location.getDouble("lat"),
                lng = location.getDouble("lng"),
                name = location.getString("name") ?: "",
                category = location.getString("category") ?: "",
                description = if (location.hasKey("description")) location.getString("description") else null,
                radiusMeters = if (location.hasKey("radiusMeters")) location.getDouble("radiusMeters").toFloat() else 100f,
                pendingSync = location.hasKey("pendingSync") && location.getBoolean("pendingSync"),
            )
            LocationStore.upsert(reactContext, accountId, record)
            promise.resolve(null)
        } catch (e: Exception) {
            promise.reject("LOCATION_STORE_ERROR", e.message ?: "Failed to save location", e)
        }
    }

    @ReactMethod
    fun reassignLocationId(oldId: String, newId: String, promise: Promise) {
        val accountId = activeAccountId()
        if (accountId == null) {
            promise.reject("NO_ACTIVE_ACCOUNT", "setActiveAccount() must be called first")
            return
        }
        LocationStore.reassignId(reactContext, accountId, oldId, newId)
        promise.resolve(null)
    }

    @ReactMethod
    fun updateLocationRecord(id: String, patch: ReadableMap, promise: Promise) {
        val accountId = activeAccountId()
        if (accountId == null) {
            promise.reject("NO_ACTIVE_ACCOUNT", "setActiveAccount() must be called first")
            return
        }
        LocationStore.updateFields(
            reactContext, accountId, id,
            name = if (patch.hasKey("name")) patch.getString("name") else null,
            category = if (patch.hasKey("category")) patch.getString("category") else null,
            description = if (patch.hasKey("description")) patch.getString("description") else null,
        )
        promise.resolve(null)
    }

    @ReactMethod
    fun deleteLocationRecord(id: String, promise: Promise) {
        val accountId = activeAccountId()
        if (accountId == null) {
            promise.reject("NO_ACTIVE_ACCOUNT", "setActiveAccount() must be called first")
            return
        }
        LocationStore.delete(reactContext, accountId, id)
        promise.resolve(null)
    }

    @ReactMethod
    fun getAllLocations(promise: Promise) {
        val accountId = activeAccountId()
        if (accountId == null) {
            promise.resolve(Arguments.createArray())
            return
        }
        val result = Arguments.createArray()
        LocationStore.getAll(reactContext, accountId).forEach { record ->
            result.pushMap(Arguments.createMap().apply {
                putString("id", record.id)
                putDouble("lat", record.lat)
                putDouble("lng", record.lng)
                putString("name", record.name)
                putString("category", record.category)
                record.description?.let { putString("description", it) } ?: putNull("description")
                putDouble("radiusMeters", record.radiusMeters.toDouble())
                putBoolean("pendingSync", record.pendingSync)
                putDouble("createdAt", record.createdAt.toDouble())
            })
        }
        promise.resolve(result)
    }

    // ---- OS geofence registration (reads from LocationStore, not from JS args) ----

    /**
     * Registers OS geofences for the active account's current LocationStore
     * records, replacing any previously registered set. Call after any saved-
     * location create/update/delete, and once on login/app-startup.
     *
     * Requires: ACCESS_FINE_LOCATION + ACCESS_BACKGROUND_LOCATION permissions granted.
     * On Android 10+ (API 29+) background location must be "Allow all the time".
     */
    @ReactMethod
    fun registerGeofences(promise: Promise) {
        if (!hasRequiredLocationPermissions()) {
            val hasFine = hasPermission(Manifest.permission.ACCESS_FINE_LOCATION)
            val hasBackground = Build.VERSION.SDK_INT < 29 ||
                hasPermission(Manifest.permission.ACCESS_BACKGROUND_LOCATION)
            GeofenceDiagStore.log(reactContext, "GEOFENCES_REGISTER_BLOCKED_PERMISSION",
                mapOf("fine" to hasFine, "background" to hasBackground))
            promise.reject(
                "GEOFENCE_PERMISSION_ERROR",
                "Fine and background location permissions are required for Android geofences",
            )
            return
        }

        val accountId = activeAccountId()
        val records = if (accountId != null) LocationStore.getAll(reactContext, accountId) else emptyList()

        if (records.isEmpty()) {
            geofencingClient.removeGeofences(buildPendingIntent())
            GeofenceDiagStore.log(reactContext, "GEOFENCES_CLEARED_EMPTY_LIST")
            promise.resolve(null)
            return
        }

        // GeofencingClient enforces a per-app cap (MAX_OS_GEOFENCES); registering more
        // than that fails the whole batch. Prioritize the most recently added
        // locations so a long-time user doesn't silently lose geofencing for every
        // saved location just because they're over the cap.
        val toRegister = records.sortedByDescending { it.createdAt }.take(MAX_OS_GEOFENCES)
        if (toRegister.size < records.size) {
            GeofenceDiagStore.log(reactContext, "GEOFENCES_OS_LIMIT_TRUNCATED",
                mapOf("total" to records.size, "registered" to toRegister.size))
        }

        val geofenceList = toRegister.map { record ->
            Geofence.Builder()
                .setRequestId(record.id)
                .setCircularRegion(record.lat, record.lng, record.radiusMeters)
                .setExpirationDuration(Geofence.NEVER_EXPIRE)
                .setTransitionTypes(Geofence.GEOFENCE_TRANSITION_ENTER)
                // Linger delay 0: fire immediately on enter, not after dwelling
                .setLoiteringDelay(0)
                .build()
        }

        GeofenceDiagStore.log(reactContext, "GEOFENCES_REGISTER_ATTEMPT", mapOf(
            "count" to geofenceList.size,
            "ids" to geofenceList.joinToString(",") { it.requestId },
        ))

        val request = GeofencingRequest.Builder()
            .setInitialTrigger(GeofencingRequest.INITIAL_TRIGGER_ENTER)
            .addGeofences(geofenceList)
            .build()

        try {
            geofencingClient.addGeofences(request, buildPendingIntent())
                .addOnSuccessListener {
                    GeofenceDiagStore.log(reactContext, "GEOFENCES_REGISTERED",
                        mapOf("count" to geofenceList.size))
                    promise.resolve(null)
                }
                .addOnFailureListener { e ->
                    GeofenceDiagStore.log(reactContext, "GEOFENCES_REGISTER_FAILED",
                        mapOf(
                            "error" to (e.message ?: "unknown"),
                            "type" to e.javaClass.simpleName,
                        ))
                    promise.reject("GEOFENCE_ERROR", e.message ?: "Registration failed", e)
                }
        } catch (e: SecurityException) {
            GeofenceDiagStore.log(reactContext, "GEOFENCES_REGISTER_SECURITY_EXCEPTION",
                mapOf("error" to (e.message ?: "missing permission")))
            promise.reject("GEOFENCE_PERMISSION_ERROR", e.message ?: "Missing location permission", e)
        }
    }

    @ReactMethod
    fun unregisterAllGeofences(promise: Promise) {
        geofencingClient.removeGeofences(buildPendingIntent())
            .addOnSuccessListener {
                GeofenceDiagStore.log(reactContext, "GEOFENCES_UNREGISTERED")
                promise.resolve(null)
            }
            .addOnFailureListener { e ->
                promise.reject("GEOFENCE_ERROR", e.message, e)
            }
    }

    @ReactMethod
    fun getRegisteredGeofenceIds(promise: Promise) {
        val accountId = activeAccountId()
        val result = Arguments.createArray()
        if (accountId != null) {
            LocationStore.getAll(reactContext, accountId).forEach { result.pushString(it.id) }
        }
        promise.resolve(result)
    }

    /**
     * Returns tip data stored by GeofenceWorker while JS was not running.
     * Call on app foreground/startup; clear after consuming via clearPendingNotification().
     */
    @ReactMethod
    fun getPendingNotification(promise: Promise) {
        val raw = prefs.getString("pending_notification", null) ?: run {
            promise.resolve(null)
            return
        }
        try {
            val json = org.json.JSONObject(raw)
            val map = Arguments.createMap().apply {
                putString("title", json.optString("title"))
                putString("body", json.optString("body"))
                putString("notificationType", json.optString("notificationType"))
                putString("locationId", json.optString("locationId"))
                putString("locationType", json.optString("locationType"))
                putString("locationName", json.optString("locationName"))
                putString("tips", json.optString("tips")) // JSON string, JS parses
                putString("generatedTipMetadata", json.optString("generatedTipMetadata"))
            }
            promise.resolve(map)
        } catch (_: Exception) {
            promise.resolve(null)
        }
    }

    @ReactMethod
    fun clearPendingNotification() {
        prefs.edit().remove("pending_notification").apply()
    }

    /** Returns the native diagnostic event ring buffer as a JSON string. */
    @ReactMethod
    fun getNativeDiagEvents(promise: Promise) {
        promise.resolve(GeofenceDiagStore.getEventsJson(reactContext))
    }

    /**
     * Diagnostics-only hook: enqueue the same worker used by real Android geofence
     * transitions, without going through the legacy JS polling/FCM endpoint.
     */
    @ReactMethod
    fun triggerTestGeofence(locationId: String, promise: Promise) {
        try {
            val idempotencyKey = "diag-$locationId-${System.currentTimeMillis()}"
            val data = Data.Builder()
                .putString(GeofenceWorker.KEY_LOCATION_ID, locationId)
                .putString(GeofenceWorker.KEY_IDEMPOTENCY, idempotencyKey)
                .build()
            val request = OneTimeWorkRequestBuilder<GeofenceWorker>()
                .setInputData(data)
                .build()

            WorkManager.getInstance(reactContext).enqueue(request)
            GeofenceDiagStore.log(reactContext, "DIAG_TEST_WORKER_ENQUEUED",
                mapOf("locationId" to locationId))
            promise.resolve(idempotencyKey)
        } catch (e: Exception) {
            GeofenceDiagStore.log(reactContext, "DIAG_TEST_WORKER_ENQUEUE_FAILED",
                mapOf("error" to (e.message ?: "unknown")))
            promise.reject("GEOFENCE_TEST_ERROR", e.message ?: "Failed to enqueue test worker", e)
        }
    }

    // PendingIntent used for both registration and removal — must be the same instance
    // (same request code and action) for GeofencingClient to find previously added geofences.
    private fun buildPendingIntent(): PendingIntent {
        val intent = Intent(reactContext, GeofenceBroadcastReceiver::class.java).apply {
            action = ACTION_GEOFENCE_TRANSITION
        }
        val flags = if (Build.VERSION.SDK_INT >= 23)
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_MUTABLE
        else PendingIntent.FLAG_UPDATE_CURRENT
        return PendingIntent.getBroadcast(reactContext, 0, intent, flags)
    }

    private fun hasRequiredLocationPermissions(): Boolean =
        hasPermission(Manifest.permission.ACCESS_FINE_LOCATION) &&
            (Build.VERSION.SDK_INT < 29 ||
                hasPermission(Manifest.permission.ACCESS_BACKGROUND_LOCATION))

    private fun hasPermission(permission: String): Boolean =
        ContextCompat.checkSelfPermission(reactContext, permission) == PackageManager.PERMISSION_GRANTED
}
