/**
 * GeofenceService — React Native bridge to the native geofence module.
 *
 * This is the ONLY file that should import NativeModules.NativeGeofenceModule.
 * All other JS code (AuthContext, LocationRepository, App) calls GeofenceService
 * methods — see LocationRepository.ts for the saved-location CRUD orchestration
 * that sits on top of this.
 *
 * Privacy migration note: registerGeofences() no longer takes a locations array.
 * The native layer (NativeGeofenceModule.kt / .m) now owns the encrypted,
 * account-scoped LocationStore and reads from it directly — coordinates are
 * never round-tripped through this file or fetched from the backend. The old
 * GET /endpoint/geofence-sync network call that used to seed registration with
 * server-held lat/lng has been removed from this service entirely.
 *
 * The native module is available on both Android (NativeGeofenceModule.kt)
 * and iOS (NativeGeofenceModule.m). If the module is not linked (e.g. web or
 * a fresh install before native build), all methods degrade gracefully.
 */

import {NativeModules, PermissionsAndroid, Platform} from 'react-native';
import notifee from '@notifee/react-native';
import DLogger from '../diagnostics/DiagnosticsLogger';
import {BASE_URL} from '../config';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const Native: any = NativeModules.NativeGeofenceModule;
let hasRegisteredThisProcess = false;

const isAvailable = (): boolean => {
  if (!Native) {
    console.warn('[GeofenceService] NativeGeofenceModule is not linked');
    return false;
  }
  return true;
};

/** A saved location exactly as held in the native, encrypted LocationStore. */
export interface NativeLocationRecord {
  id: string;
  lat: number;
  lng: number;
  name: string;
  category: string;
  description?: string | null;
  radiusMeters: number;
  pendingSync: boolean;
  createdAt: number;
}

export interface PendingNotificationData {
  title: string;
  body: string;
  notificationType?: string;
  locationId?: string;
  locationType: string;
  locationName: string;
  /** JSON string — parse with JSON.parse() to get the tip array */
  tips: string;
  generatedTipMetadata?: string;
}

const GeofenceService = {
  /**
   * Write BASE_URL to native storage so WorkManager / CLLocationManager can call the
   * backend without React Native being alive. Call once at app startup before login.
   */
  initialize(): void {
    if (!isAvailable()) return;
    Native.initialize(BASE_URL);
    DLogger.log('GEOFENCE_SERVICE_INITIALIZED', {baseUrl: BASE_URL});
  },

  /**
   * Scopes subsequent CRUD/registration calls to this account's LocationStore
   * file. Call on login (before any location CRUD) and on logout (with
   * undefined/empty to detach). See NativeGeofenceModule's account-isolation
   * contract — a stale accountId here would leak one user's geofences to another.
   */
  setActiveAccount(accountId: string): void {
    if (!isAvailable()) return;
    Native.setActiveAccount(accountId);
    hasRegisteredThisProcess = false;
    DLogger.log('GEOFENCE_ACTIVE_ACCOUNT_SET');
  },

  /**
   * Persist the JWT access token to native storage. Call immediately after a
   * successful login so that background tasks authenticate.
   */
  saveAuthToken(token: string): void {
    if (!isAvailable()) return;
    Native.saveAuthToken(token);
    DLogger.log('GEOFENCE_TOKEN_SAVED');
  },

  /**
   * Clear the token and unregister all geofences. Call on logout. Does NOT
   * delete the account's saved-location data — see clearAccountData() for
   * account deletion.
   */
  clearAuthToken(): void {
    if (!isAvailable()) return;
    Native.clearAuthToken();
    hasRegisteredThisProcess = false;
    DLogger.log('GEOFENCE_TOKEN_CLEARED');
  },

  /**
   * Permanently deletes this account's saved-location data (account deletion).
   */
  async clearAccountData(accountId: string): Promise<void> {
    if (!isAvailable()) return;
    try {
      await Native.clearAccountData(accountId);
      DLogger.log('GEOFENCE_ACCOUNT_DATA_CLEARED');
    } catch (e: any) {
      DLogger.log('GEOFENCE_ACCOUNT_DATA_CLEAR_ERROR', {error: String(e?.message ?? e)}, true);
    }
  },

  // ---- Saved-location CRUD (delegates straight to the native LocationStore) ----

  async saveLocation(record: NativeLocationRecord): Promise<void> {
    if (!isAvailable()) return;
    await Native.saveLocation(record);
  },

  async reassignLocationId(oldId: string, newId: string): Promise<void> {
    if (!isAvailable()) return;
    await Native.reassignLocationId(oldId, newId);
  },

  async updateLocationRecord(
    id: string,
    patch: Partial<Pick<NativeLocationRecord, 'name' | 'category' | 'description'>>,
  ): Promise<void> {
    if (!isAvailable()) return;
    await Native.updateLocationRecord(id, patch);
  },

  async deleteLocationRecord(id: string): Promise<void> {
    if (!isAvailable()) return;
    await Native.deleteLocationRecord(id);
  },

  async getAllLocations(): Promise<NativeLocationRecord[]> {
    if (!isAvailable()) return [];
    try {
      return (await Native.getAllLocations()) ?? [];
    } catch {
      return [];
    }
  },

  /**
   * Registers OS geofences from the active account's current LocationStore
   * records. Call after any saved-location create/update/delete, and once on
   * login/app-startup/permission-grant.
   */
  async registerGeofences(): Promise<void> {
    if (!isAvailable()) return;
    try {
      await Native.registerGeofences();
      hasRegisteredThisProcess = true;
      DLogger.log('GEOFENCES_REGISTERED_FROM_JS');
    } catch (e: any) {
      DLogger.log('GEOFENCES_REGISTER_ERROR', {error: String(e?.message ?? e)}, true);
    }
  },

  async unregisterAllGeofences(): Promise<void> {
    if (!isAvailable()) return;
    try {
      await Native.unregisterAllGeofences();
      DLogger.log('GEOFENCES_UNREGISTERED_FROM_JS');
    } catch (e: any) {
      DLogger.log('GEOFENCES_UNREGISTER_ERROR', {error: String(e?.message ?? e)});
    }
  },

  async getRegisteredGeofenceIds(): Promise<string[]> {
    if (!isAvailable()) return [];
    try {
      return (await Native.getRegisteredGeofenceIds()) ?? [];
    } catch {
      return [];
    }
  },

  /**
   * Check for tip data stored by native code while JS was suspended.
   * Call on app startup and on foreground transitions.
   * Returns null if there is no pending notification.
   */
  async getPendingNotification(): Promise<PendingNotificationData | null> {
    if (!isAvailable()) return null;
    try {
      return (await Native.getPendingNotification()) ?? null;
    } catch {
      return null;
    }
  },

  /** Clear the pending notification after it has been consumed. */
  clearPendingNotification(): void {
    if (!isAvailable()) return;
    Native.clearPendingNotification();
  },

  /** Returns native diagnostic events (JSON string) for DiagnosticsScreen. */
  async getNativeDiagEvents(): Promise<string> {
    if (!isAvailable()) return '[]';
    try {
      return (await Native.getNativeDiagEvents()) ?? '[]';
    } catch {
      return '[]';
    }
  },

  async triggerTestGeofence(locationId: string | number): Promise<string | null> {
    if (!isAvailable() || typeof Native.triggerTestGeofence !== 'function') return null;
    return Native.triggerTestGeofence(String(locationId));
  },

  /**
   * Lightweight foreground reconciliation. Android can lose background location
   * or notification permission in Settings while native geofences remain cached.
   * If location permission is gone, unregister stale native geofences. If it is
   * restored (or nothing has been registered yet this process), re-register from
   * the local store.
   */
  async reconcilePermissions(): Promise<void> {
    if (Platform.OS !== 'android') {
      DLogger.log('GEOFENCE_PERMISSION_RECONCILE_IOS_NATIVE');
      return;
    }

    try {
      const fineGranted = await PermissionsAndroid.check(
        PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION,
      );
      const backgroundGranted =
        Platform.Version < 29 ||
        (await PermissionsAndroid.check(
          PermissionsAndroid.PERMISSIONS.ACCESS_BACKGROUND_LOCATION,
        ));
      let notificationStatus: unknown = 'unknown';
      try {
        const settings = await notifee.getNotificationSettings();
        notificationStatus = settings.authorizationStatus;
      } catch (_) {}

      const registeredIds = await GeofenceService.getRegisteredGeofenceIds();
      DLogger.log('GEOFENCE_PERMISSION_RECONCILE_ANDROID', {
        fineGranted,
        backgroundGranted,
        notificationStatus,
        registeredCount: registeredIds.length,
      }, true);

      if (!fineGranted || !backgroundGranted) {
        await GeofenceService.unregisterAllGeofences();
        return;
      }

      if (!hasRegisteredThisProcess || registeredIds.length === 0) {
        DLogger.log('GEOFENCE_PERMISSION_RECONCILE_REGISTER_REQUIRED', {
          reason: registeredIds.length === 0 ? 'empty_cache' : 'first_process_reconcile',
          registeredCount: registeredIds.length,
        }, true);
        await GeofenceService.registerGeofences();
      }
    } catch (e: any) {
      DLogger.log('GEOFENCE_PERMISSION_RECONCILE_ERROR', {
        error: String(e?.message ?? e),
      }, true);
    }
  },
};

export default GeofenceService;
