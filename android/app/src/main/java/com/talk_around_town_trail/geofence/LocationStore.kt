package com.talk_around_town_trail.geofence

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject

/**
 * One saved location, as held entirely on-device.
 *
 * `id` is the opaque server-assigned id once this location has been registered
 * with the backend (POST /endpoint/addLocation — category only), or a local
 * placeholder ("local-<timestamp>-<random>") while a create is still pending a
 * network round-trip (see reassignId). The backend only ever learns `id` and
 * `category` — `lat`/`lng`/`name`/`description` never leave this device.
 */
data class LocationRecord(
    val id: String,
    val lat: Double,
    val lng: Double,
    val name: String,
    val category: String,
    val description: String?,
    val radiusMeters: Float = 100f,
    val pendingSync: Boolean = false,
    val createdAt: Long = System.currentTimeMillis(),
) {
    fun toJson(): JSONObject = JSONObject().apply {
        put("id", id)
        put("lat", lat)
        put("lng", lng)
        put("name", name)
        put("category", category)
        put("description", description ?: JSONObject.NULL)
        put("radiusMeters", radiusMeters.toDouble())
        put("pendingSync", pendingSync)
        put("createdAt", createdAt)
    }

    companion object {
        // Returns null (never throws) for a single malformed entry so one corrupted
        // record can't take down the whole list — see LocationStore.getAll.
        fun fromJson(json: JSONObject): LocationRecord? = try {
            LocationRecord(
                id = json.getString("id"),
                lat = json.getDouble("lat"),
                lng = json.getDouble("lng"),
                name = json.getString("name"),
                category = json.getString("category"),
                description = if (json.isNull("description")) null else json.optString("description"),
                radiusMeters = json.optDouble("radiusMeters", 100.0).toFloat(),
                pendingSync = json.optBoolean("pendingSync", false),
                createdAt = json.optLong("createdAt", 0L),
            )
        } catch (_: Exception) {
            null
        }
    }
}

/**
 * Encrypted, account-scoped repository for saved-location records — the single
 * local source of truth shared by the RN JS layer (via NativeGeofenceModule) and
 * native background work (GeofenceWorker, GeofenceBootReceiver), so geofence
 * registration and restoration never depend on the JS runtime being alive or on
 * a network round-trip back to the backend.
 *
 * One encrypted file per account ("geofence_locations_secure_<accountId>"), so
 * logging in as a different user on the same device can never read or trigger
 * geofences for the previous account — see clearAccount(), called from
 * NativeGeofenceModule.clearAuthToken()/switchAccount().
 */
object LocationStore {
    private const val FILE_PREFIX = "geofence_locations_secure_"
    private const val KEY_RECORDS = "records"

    private fun fileName(accountId: String) = "$FILE_PREFIX$accountId"

    /**
     * Never throws: a missing file reads as "no locations"; a corrupted file (bad
     * JSON, or a Keystore key that can no longer decrypt it after e.g. the user
     * cleared their lock screen credentials) also reads as "no locations" rather
     * than crashing whatever background work called this — see the requirement to
     * handle missing/corrupted records safely. The corrupted case is logged (ids/
     * counts only, never the attempted ciphertext or any decrypted value) so it's
     * visible in diagnostics without being a crash.
     */
    fun getAll(context: Context, accountId: String): List<LocationRecord> {
        return try {
            val prefs = SecureStorage.get(context, fileName(accountId))
            val raw = prefs.getString(KEY_RECORDS, "[]") ?: "[]"
            val arr = JSONArray(raw)
            buildList {
                for (i in 0 until arr.length()) {
                    LocationRecord.fromJson(arr.getJSONObject(i))?.let { add(it) }
                }
            }
        } catch (e: Exception) {
            GeofenceDiagStore.log(
                context, "LOCATION_STORE_READ_CORRUPTED",
                mapOf("error" to (e.javaClass.simpleName)),
            )
            emptyList()
        }
    }

    fun get(context: Context, accountId: String, id: String): LocationRecord? =
        getAll(context, accountId).find { it.id == id }

    fun upsert(context: Context, accountId: String, record: LocationRecord) {
        val all = getAll(context, accountId).filterNot { it.id == record.id } + record
        saveAll(context, accountId, all)
    }

    /** Swaps a local placeholder id for the real server-assigned id once a pending create syncs. */
    fun reassignId(context: Context, accountId: String, oldId: String, newId: String) {
        val all = getAll(context, accountId).map {
            if (it.id == oldId) it.copy(id = newId, pendingSync = false) else it
        }
        saveAll(context, accountId, all)
    }

    fun updateFields(
        context: Context, accountId: String, id: String,
        name: String? = null, category: String? = null, description: String? = null,
    ) {
        val all = getAll(context, accountId).map {
            if (it.id != id) it else it.copy(
                name = name ?: it.name,
                category = category ?: it.category,
                description = description ?: it.description,
            )
        }
        saveAll(context, accountId, all)
    }

    fun delete(context: Context, accountId: String, id: String) {
        saveAll(context, accountId, getAll(context, accountId).filterNot { it.id == id })
    }

    private fun saveAll(context: Context, accountId: String, records: List<LocationRecord>) {
        val arr = JSONArray()
        records.forEach { arr.put(it.toJson()) }
        SecureStorage.get(context, fileName(accountId)).edit()
            .putString(KEY_RECORDS, arr.toString())
            .apply()
    }

    /**
     * Wipes this account's saved-location data outright — called on logout, account
     * switch (before the new account's data is ever touched), and account deletion.
     * Deletes the file rather than clearing keys so stale ciphertext can never
     * resurface even if the Keystore key itself were somehow still usable.
     */
    fun clearAccount(context: Context, accountId: String) {
        SecureStorage.delete(context, fileName(accountId))
    }
}
