package com.talk_around_town_trail.geofence

import android.Manifest
import android.app.PendingIntent
import android.content.Context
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
import org.json.JSONArray
import org.json.JSONObject

/**
 * React Native bridge module for geofence management.
 *
 * JS calls initialize() once at app startup to persist the BASE_URL, then calls
 * saveAuthToken() on login and registerGeofences() after any location CRUD.
 * All data is stored in SharedPreferences so it is available to WorkManager and
 * GeofenceBootReceiver without the React Native runtime.
 */
class NativeGeofenceModule(private val reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext) {

    companion object {
        const val ACTION_GEOFENCE_TRANSITION =
            "com.talk_around_town_trail.geofence.ACTION_GEOFENCE_TRANSITION"
    }

    private val geofencingClient by lazy {
        LocationServices.getGeofencingClient(reactContext)
    }
    private val prefs
        get() = reactContext.getSharedPreferences(GeofenceWorker.PREFS_AUTH, Context.MODE_PRIVATE)

    override fun getName() = "NativeGeofenceModule"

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

    /** Clear token and remove all registered geofences on logout. */
    @ReactMethod
    fun clearAuthToken() {
        prefs.edit().remove(GeofenceWorker.KEY_AUTH_TOKEN).apply()
        geofencingClient.removeGeofences(buildPendingIntent())
        prefs.edit()
            .remove("geofence_locations")
            .remove("pending_notification")
            .apply()
        GeofenceDiagStore.log(reactContext, "MODULE_TOKEN_CLEARED")
    }

    /**
     * Register geofences for the given locations. Replaces any previously registered set.
     * Persists the location list to SharedPreferences for GeofenceBootReceiver restoration.
     *
     * Requires: ACCESS_FINE_LOCATION + ACCESS_BACKGROUND_LOCATION permissions granted.
     * On Android 10+ (API 29+) background location must be "Allow all the time".
     */
    @ReactMethod
    fun registerGeofences(locations: ReadableArray, promise: Promise) {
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

        if (locations.size() == 0) {
            geofencingClient.removeGeofences(buildPendingIntent())
            prefs.edit().remove("geofence_locations").apply()
            GeofenceDiagStore.log(reactContext, "GEOFENCES_CLEARED_EMPTY_LIST")
            promise.resolve(null)
            return
        }

        val geofenceList = mutableListOf<Geofence>()
        val cacheArray = JSONArray()

        for (i in 0 until locations.size()) {
            val loc = locations.getMap(i)
            val id = loc.getInt("id").toString()
            val lat = loc.getDouble("lat")
            val lng = loc.getDouble("lng")
            val name = loc.getString("name") ?: id
            val type = loc.getString("type") ?: ""

            geofenceList.add(
                Geofence.Builder()
                    .setRequestId(id)
                    .setCircularRegion(lat, lng, 100f) // 100-metre entry radius
                    .setExpirationDuration(Geofence.NEVER_EXPIRE)
                    .setTransitionTypes(Geofence.GEOFENCE_TRANSITION_ENTER)
                    // Linger delay 0: fire immediately on enter, not after dwelling
                    .setLoiteringDelay(0)
                    .build()
            )

            cacheArray.put(JSONObject().apply {
                put("id", id)
                put("lat", lat)
                put("lng", lng)
                put("name", name)
                put("type", type)
            })
        }

        GeofenceDiagStore.log(reactContext, "GEOFENCES_REGISTER_ATTEMPT", mapOf(
            "count" to geofenceList.size,
            "ids" to geofenceList.joinToString(",") { it.requestId },
        ))

        // Persist for boot restoration before the async addGeofences call in case the app
        // is killed before the success callback fires
        prefs.edit().putString("geofence_locations", cacheArray.toString()).apply()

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
                prefs.edit().remove("geofence_locations").apply()
                GeofenceDiagStore.log(reactContext, "GEOFENCES_UNREGISTERED")
                promise.resolve(null)
            }
            .addOnFailureListener { e ->
                promise.reject("GEOFENCE_ERROR", e.message, e)
            }
    }

    @ReactMethod
    fun getRegisteredGeofenceIds(promise: Promise) {
        val cached = prefs.getString("geofence_locations", "[]") ?: "[]"
        val result = Arguments.createArray()
        try {
            val arr = JSONArray(cached)
            for (i in 0 until arr.length()) result.pushString(arr.getJSONObject(i).getString("id"))
        } catch (_: Exception) {}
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
            val json = JSONObject(raw)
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
