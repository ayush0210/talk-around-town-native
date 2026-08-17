package com.talk_around_town_trail.geofence

import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.Build
import com.google.android.gms.location.Geofence
import com.google.android.gms.location.GeofencingRequest
import com.google.android.gms.location.LocationServices
import org.json.JSONArray

/**
 * Re-registers geofences after device reboot.
 *
 * Android clears all registered geofences on reboot. This receiver fires on
 * ACTION_BOOT_COMPLETED and restores them from the SharedPreferences cache that
 * NativeGeofenceModule writes whenever registerGeofences() is called from JS.
 *
 * No network call is needed here — we reconstruct purely from the local cache.
 * If the cache is stale the next JS app startup will call registerGeofences() again.
 */
class GeofenceBootReceiver : BroadcastReceiver() {

    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action != Intent.ACTION_BOOT_COMPLETED &&
            intent.action != "android.intent.action.QUICKBOOT_POWERON") return

        GeofenceDiagStore.log(context, "BOOT_RECEIVER_FIRED")

        val prefs = context.getSharedPreferences(GeofenceWorker.PREFS_AUTH, Context.MODE_PRIVATE)
        val token = prefs.getString(GeofenceWorker.KEY_AUTH_TOKEN, null)
        if (token == null) {
            GeofenceDiagStore.log(context, "BOOT_NO_TOKEN_SKIP")
            return
        }

        val cached = prefs.getString("geofence_locations", null) ?: run {
            GeofenceDiagStore.log(context, "BOOT_NO_CACHED_LOCATIONS")
            return
        }

        try {
            val arr = JSONArray(cached)
            if (arr.length() == 0) return

            val geofences = buildList {
                for (i in 0 until arr.length()) {
                    val loc = arr.getJSONObject(i)
                    add(
                        Geofence.Builder()
                            .setRequestId(loc.getString("id"))
                            .setCircularRegion(loc.getDouble("lat"), loc.getDouble("lng"), 100f)
                            .setExpirationDuration(Geofence.NEVER_EXPIRE)
                            .setTransitionTypes(Geofence.GEOFENCE_TRANSITION_ENTER)
                            .build()
                    )
                }
            }

            val request = GeofencingRequest.Builder()
                .setInitialTrigger(GeofencingRequest.INITIAL_TRIGGER_ENTER)
                .addGeofences(geofences)
                .build()

            LocationServices.getGeofencingClient(context)
                .addGeofences(request, buildPendingIntent(context))
                .addOnSuccessListener {
                    GeofenceDiagStore.log(context, "BOOT_GEOFENCES_RESTORED",
                        mapOf("count" to geofences.size))
                }
                .addOnFailureListener { e ->
                    GeofenceDiagStore.log(context, "BOOT_GEOFENCES_FAILED",
                        mapOf("error" to (e.message ?: "unknown")))
                }
        } catch (e: Exception) {
            GeofenceDiagStore.log(context, "BOOT_EXCEPTION",
                mapOf("error" to (e.message ?: "unknown")))
        }
    }

    private fun buildPendingIntent(context: Context): PendingIntent {
        val intent = Intent(context, GeofenceBroadcastReceiver::class.java).apply {
            action = NativeGeofenceModule.ACTION_GEOFENCE_TRANSITION
        }
        val flags = if (Build.VERSION.SDK_INT >= 23)
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_MUTABLE
        else PendingIntent.FLAG_UPDATE_CURRENT
        return PendingIntent.getBroadcast(context, 0, intent, flags)
    }
}
