package com.talk_around_town_trail.geofence

import android.content.Context
import android.os.Build
import android.util.Log
import org.json.JSONArray
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.*

/**
 * Lightweight SharedPreferences ring buffer for native-side diagnostic events (max 50).
 * Written to the "geofence_diag" prefs file, readable from the JS layer via
 * NativeGeofenceModule.getNativeDiagEvents() for display in DiagnosticsScreen.
 */
object GeofenceDiagStore {
    private const val TAG = "ENACT_GEOFENCE"
    private const val PREFS_NAME = "geofence_diag"
    private const val KEY_EVENTS = "events"
    private const val MAX_EVENTS = 50

    private val isoFmt = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US).apply {
        timeZone = TimeZone.getTimeZone("UTC")
    }

    fun log(context: Context, eventName: String, metadata: Map<String, Any> = emptyMap()) {
        Log.i(TAG, "$eventName $metadata")
        try {
            val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            val arr = JSONArray(prefs.getString(KEY_EVENTS, "[]") ?: "[]")

            val meta = JSONObject().also { obj -> metadata.forEach { (k, v) -> obj.put(k, v) } }
            val event = JSONObject().apply {
                put("ts", isoFmt.format(Date()))
                put("event", eventName)
                put("sdk", Build.VERSION.SDK_INT)
                put("meta", meta)
            }
            arr.put(event)

            // Keep newest MAX_EVENTS entries
            val trimmed = if (arr.length() > MAX_EVENTS) {
                JSONArray().also { out ->
                    for (i in (arr.length() - MAX_EVENTS) until arr.length()) out.put(arr.get(i))
                }
            } else arr

            prefs.edit().putString(KEY_EVENTS, trimmed.toString()).apply()
        } catch (_: Exception) {}
    }

    fun getEventsJson(context: Context): String =
        try {
            context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
                .getString(KEY_EVENTS, "[]") ?: "[]"
        } catch (_: Exception) { "[]" }
}
