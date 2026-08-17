package com.talk_around_town_trail.geofence

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import androidx.work.*
import com.google.android.gms.location.Geofence
import com.google.android.gms.location.GeofencingEvent
import java.util.concurrent.TimeUnit

/**
 * Android geofence transition receiver.
 *
 * Registered via PendingIntent in NativeGeofenceModule. Android delivers geofence events
 * here even when the app is killed — the OS wakes the receiver process. This is the critical
 * difference from JS-based polling: this code runs without any React Native runtime.
 *
 * BroadcastReceiver.onReceive() must complete in ~10 seconds. All network work is
 * delegated to GeofenceWorker (WorkManager) immediately so we return fast.
 */
class GeofenceBroadcastReceiver : BroadcastReceiver() {

    override fun onReceive(context: Context, intent: Intent) {
        val event = GeofencingEvent.fromIntent(intent)
        if (event == null) {
            GeofenceDiagStore.log(context, "RECEIVER_NULL_EVENT")
            return
        }
        if (event.hasError()) {
            GeofenceDiagStore.log(context, "RECEIVER_ERROR", mapOf("code" to event.errorCode))
            return
        }

        // Only process ENTER transitions; exit events are not used
        if (event.geofenceTransition != Geofence.GEOFENCE_TRANSITION_ENTER) return

        val triggered = event.triggeringGeofences ?: return
        GeofenceDiagStore.log(context, "GEOFENCE_ENTER_RECEIVED", mapOf(
            "count" to triggered.size,
            "ids" to triggered.joinToString(",") { it.requestId }
        ))

        for (geofence in triggered) {
            val locationId = geofence.requestId
            // Idempotency key: locationId + minute-bucket prevents duplicate work for
            // the same transition delivered more than once by the OS within one minute.
            val bucket = System.currentTimeMillis() / 60_000
            val idempotencyKey = "$locationId-$bucket"

            val inputData = workDataOf(
                GeofenceWorker.KEY_LOCATION_ID to locationId,
                GeofenceWorker.KEY_IDEMPOTENCY to idempotencyKey,
            )

            val request = OneTimeWorkRequestBuilder<GeofenceWorker>()
                .setInputData(inputData)
                .setConstraints(
                    Constraints.Builder()
                        .setRequiredNetworkType(NetworkType.CONNECTED)
                        .build()
                )
                // Exponential backoff: first retry at 30s, then 60s, then 120s
                .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 30L, TimeUnit.SECONDS)
                .build()

            // KEEP policy: if a worker for this location is already queued/running, do not
            // re-enqueue. This further prevents duplicates on multi-event bursts.
            WorkManager.getInstance(context).enqueueUniqueWork(
                "geofence-$locationId",
                ExistingWorkPolicy.KEEP,
                request
            )

            GeofenceDiagStore.log(context, "WORKER_ENQUEUED", mapOf("locationId" to locationId))
        }
    }
}
