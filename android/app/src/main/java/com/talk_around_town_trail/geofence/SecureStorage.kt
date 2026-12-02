package com.talk_around_town_trail.geofence

import android.content.Context
import android.content.SharedPreferences
import androidx.security.crypto.EncryptedSharedPreferences
import androidx.security.crypto.MasterKey

/**
 * Shared factory for Keystore-backed [EncryptedSharedPreferences] files.
 *
 * IRB privacy requirement: a saved location's coordinates/name/category must be
 * stored encrypted at rest with the key protected by Android Keystore, and must
 * remain readable by native background work (WorkManager, BroadcastReceiver,
 * boot restoration) without the React Native JS runtime. Used by [LocationStore]
 * for the per-account location records, and by [GeofenceWorker] /
 * [GeofenceBootReceiver] / [NativeGeofenceModule] for the auth-token/base-URL file
 * that used to be a plain `SharedPreferences` ("geofence_auth") — same file name
 * and keys, now encrypted, so no caller besides this object needs to change how
 * it reads/writes those keys.
 *
 * Key-accessibility policy: [MasterKey.Builder] here does NOT set
 * `setUserAuthenticationRequired` or `setUnlockedDeviceRequired`, so the Keystore
 * key is usable without the user unlocking the device at the moment of access —
 * required for a BroadcastReceiver/WorkManager callback that can run any time.
 * This does not, by itself, make data available before the FIRST unlock after a
 * reboot: the files live in Credential-Encrypted (CE) storage, which the platform
 * keeps inaccessible until first unlock regardless of key policy. In practice this
 * is a non-issue for us: GeofenceBootReceiver is not a direct-boot-aware receiver,
 * so Android defers its `ACTION_BOOT_COMPLETED` broadcast until after the device's
 * first unlock anyway — by the time it fires, CE storage (and this key) is already
 * available. We rely on that platform behavior rather than opting into Direct Boot
 * (device-protected storage), which would need its own, less-protected store and
 * isn't needed for geofences we don't want active before first unlock regardless.
 */
object SecureStorage {
    private val cache = mutableMapOf<String, SharedPreferences>()

    @Synchronized
    fun get(context: Context, fileName: String): SharedPreferences {
        return cache.getOrPut(fileName) { create(context, fileName) }
    }

    private fun create(context: Context, fileName: String): SharedPreferences {
        val appContext = context.applicationContext
        val masterKey = MasterKey.Builder(appContext)
            .setKeyScheme(MasterKey.KeyScheme.AES256_GCM)
            .build()
        return EncryptedSharedPreferences.create(
            appContext,
            fileName,
            masterKey,
            EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
            EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM,
        )
    }

    /**
     * Drops the cached handle and deletes the underlying file outright. Used when a
     * file is corrupted beyond recovery (e.g. the Keystore key was invalidated by a
     * lock-screen/biometric change) or when an account's data must be destroyed —
     * deleting the file destroys the ciphertext itself, independent of whether the
     * key that encrypted it can still be used.
     */
    @Synchronized
    fun delete(context: Context, fileName: String) {
        cache.remove(fileName)
        context.applicationContext.deleteSharedPreferences(fileName)
    }
}
