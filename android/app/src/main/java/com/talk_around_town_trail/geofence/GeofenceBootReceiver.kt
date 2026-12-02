package com.talk_around_town_trail.geofence

import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.Build
import com.google.android.gms.location.Geofence
import com.google.android.gms.location.GeofencingRequest
import com.google.android.gms.location.LocationServices

/**
 * Re-registers geofences after device reboot.
 *
 * Android clears all registered geofences on reboot. This receiver fires on
 * ACTION_BOOT_COMPLETED and restores them from the encrypted, account-scoped
 * LocationStore (the same local source of truth NativeGeofenceModule's CRUD
 * methods and registerGeofences() use) — never from a network call.
 *
 * This receiver is not direct-boot-aware, so Android defers its
 * ACTION_BOOT_COMPLETED delivery until after the device's first unlock post-
 * reboot — by the time this runs, the Keystore-backed encrypted store is already
 * readable (see SecureStorage's key-accessibility comment). If the store is
 * stale or empty the next JS app startup will call registerGeofences() again.
 */
class GeofenceBootReceiver : BroadcastReceiver() {

    companion object {
        private const val MAX_OS_GEOFENCES = 100
    }

    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action != Intent.ACTION_BOOT_COMPLETED &&
            intent.action != "android.intent.action.QUICKBOOT_POWERON") return

        GeofenceDiagStore.log(context, "BOOT_RECEIVER_FIRED")

        val prefs = SecureStorage.get(context, GeofenceWorker.PREFS_AUTH)
        val token = prefs.getString(GeofenceWorker.KEY_AUTH_TOKEN, null)
        val accountId = prefs.getString(GeofenceWorker.KEY_ACTIVE_ACCOUNT, null)
        if (token == null || accountId == null) {
            GeofenceDiagStore.log(context, "BOOT_NO_TOKEN_SKIP")
            return
        }

        try {
            val records = LocationStore.getAll(context, accountId)
            if (records.isEmpty()) {
                GeofenceDiagStore.log(context, "BOOT_NO_CACHED_LOCATIONS")
                return
            }

            val toRestore = records.sortedByDescending { it.createdAt }.take(MAX_OS_GEOFENCES)
            val geofences = toRestore.map { record ->
                Geofence.Builder()
                    .setRequestId(record.id)
                    .setCircularRegion(record.lat, record.lng, record.radiusMeters)
                    .setExpirationDuration(Geofence.NEVER_EXPIRE)
                    .setTransitionTypes(Geofence.GEOFENCE_TRANSITION_ENTER)
                    .build()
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
                mapOf("error" to (e.javaClass.simpleName)))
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
