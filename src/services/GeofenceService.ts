/**
 * GeofenceService — React Native bridge to the native geofence module.
 *
 * This is the ONLY file that should import NativeModules.NativeGeofenceModule.
 * All other JS code (AuthContext, LocationList, App) calls GeofenceService methods.
 *
 * The native module is available on both Android (NativeGeofenceModule.kt)
 * and iOS (NativeGeofenceModule.m). If the module is not linked (e.g. web or
 * a fresh install before native build), all methods degrade gracefully.
 */

import {NativeModules, PermissionsAndroid, Platform} from 'react-native';
import notifee from '@notifee/react-native';
import {BASE_URL} from '../config';
import DLogger from '../diagnostics/DiagnosticsLogger';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const Native: any = NativeModules.NativeGeofenceModule;
let hasSyncedThisProcess = false;
let syncInFlight: Promise<void> | null = null;

const isAvailable = (): boolean => {
  if (!Native) {
    console.warn('[GeofenceService] NativeGeofenceModule is not linked');
    return false;
  }
  return true;
};

export interface GeofenceLocation {
  id: number;
  name: string;
  type: string;
  lat: number;
  lng: number;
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
   * Persist the JWT access token to native storage (SharedPreferences / UserDefaults).
   * Call immediately after a successful login so that background tasks authenticate.
   */
  saveAuthToken(token: string): void {
    if (!isAvailable()) return;
    Native.saveAuthToken(token);
    DLogger.log('GEOFENCE_TOKEN_SAVED');
  },

  /**
   * Clear the token and unregister all geofences.
   * Call on logout or account deletion.
   */
  clearAuthToken(): void {
    if (!isAvailable()) return;
    Native.clearAuthToken();
    hasSyncedThisProcess = false;
    DLogger.log('GEOFENCE_TOKEN_CLEARED');
  },

  /**
   * Register geofences for all of the user's saved locations.
   * Replaces any previously registered set. Call after:
   *   1. Successful login
   *   2. Adding a location
   *   3. Deleting a location
   *   4. Location permission granted
   */
  async registerGeofences(locations: GeofenceLocation[]): Promise<void> {
    if (!isAvailable()) return;
    try {
      await Native.registerGeofences(locations);
      DLogger.log('GEOFENCES_REGISTERED_FROM_JS', {count: locations.length});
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
   * Fetch the user's saved locations from the backend and register geofences.
   * Convenience method: combines the GET /endpoint/geofence-sync request with registerGeofences.
   * Use this on startup / login to ensure native layer has the latest location set.
   */
  async syncAndRegister(accessToken: string): Promise<void> {
    if (Platform.OS === 'android') {
      const fineGranted = await PermissionsAndroid.check(
        PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION,
      );
      const backgroundGranted =
        Platform.Version < 29 ||
        (await PermissionsAndroid.check(
          PermissionsAndroid.PERMISSIONS.ACCESS_BACKGROUND_LOCATION,
        ));
      if (!fineGranted || !backgroundGranted) {
        DLogger.log('GEOFENCE_SYNC_SKIPPED_PERMISSION', {
          fineGranted,
          backgroundGranted,
        }, true);
        return;
      }
    }

    if (syncInFlight) {
      DLogger.log('GEOFENCE_SYNC_JOIN_IN_FLIGHT');
      return syncInFlight;
    }

    syncInFlight = (async () => {
      const response = await fetch(`${BASE_URL}/endpoint/geofence-sync`, {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
      });
      if (!response.ok) {
        DLogger.log('GEOFENCE_SYNC_HTTP_ERROR', {status: response.status}, true);
        return;
      }
      const data = await response.json();
      const locations: GeofenceLocation[] = (data.locations ?? []).map((l: any) => ({
        id: l.id,
        name: l.name,
        type: l.type,
        lat: parseFloat(l.lat),
        lng: parseFloat(l.lng),
      }));
      DLogger.log('GEOFENCE_SYNC_FETCHED', {count: locations.length});
      await GeofenceService.registerGeofences(locations);
      hasSyncedThisProcess = true;
    })();

    try {
      await syncInFlight;
    } catch (e: any) {
      DLogger.log('GEOFENCE_SYNC_ERROR', {error: String(e?.message ?? e)}, true);
    } finally {
      syncInFlight = null;
    }
  },

  /**
   * Lightweight foreground reconciliation. Android can lose background location
   * or notification permission in Settings while native geofences remain cached.
   * If location permission is gone, unregister stale native geofences. If it is
   * restored and we have a token, re-sync canonical backend locations.
   */
  async reconcilePermissions(accessToken?: string): Promise<void> {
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

      if (accessToken && (!hasSyncedThisProcess || registeredIds.length === 0)) {
        DLogger.log('GEOFENCE_PERMISSION_RECONCILE_SYNC_REQUIRED', {
          reason: registeredIds.length === 0 ? 'empty_cache' : 'first_process_reconcile',
          registeredCount: registeredIds.length,
        }, true);
        await GeofenceService.syncAndRegister(accessToken);
      } else if (accessToken) {
        DLogger.log('GEOFENCE_PERMISSION_RECONCILE_SYNC_SKIPPED_REGISTERED', {
          registeredCount: registeredIds.length,
        });
      }
    } catch (e: any) {
      DLogger.log('GEOFENCE_PERMISSION_RECONCILE_ERROR', {
        error: String(e?.message ?? e),
      }, true);
    }
  },
};

export default GeofenceService;
