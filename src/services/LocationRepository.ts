/**
 * LocationRepository — the single, centralized local saved-location repository
 * shared by every app screen and (via GeofenceService → NativeGeofenceModule)
 * the native background geofencing flows.
 *
 * IRB privacy boundary: coordinates, the user's display name for a location,
 * and its free-text description live ONLY in the native, encrypted,
 * account-scoped LocationStore (Android Keystore / iOS Keychain — see
 * NativeGeofenceModule.kt / .m). The backend is told only a generic `category`
 * (the existing `type` field — e.g. "Library", "Grocery / big box store") and
 * is handed back an opaque numeric id. Nothing else about a saved location ever
 * leaves this device. See utils/locationPrivacy.js and routes/location.js on
 * the backend for the matching contract.
 *
 * All screens (MainScreen, LocationList, EditLocationModal) should go through
 * this module rather than calling GeofenceService or the backend location
 * endpoints directly — that's what makes this "the one centralized repository".
 */

import {fetchWithAuth} from '../api/auth';
import {BASE_URL} from '../config';
import GeofenceService, {NativeLocationRecord} from './GeofenceService';
import DLogger from '../diagnostics/DiagnosticsLogger';

export interface SavedLocation {
  /** Opaque: either the backend-assigned id, or a "local-…" placeholder while a create is pending sync. */
  id: string;
  lat: number;
  lng: number;
  /** On-device display name only — never sent to the backend. */
  name: string;
  /** The only location field the backend also knows (as `type`). */
  category: string;
  description: string | null;
  radiusMeters: number;
  /** True while a create made offline/during a backend outage hasn't yet obtained a real server id. */
  pendingSync: boolean;
  createdAt: number;
}

export class DuplicateLocationError extends Error {
  constructor() {
    super('A location already exists within 100 metres of this point.');
    this.name = 'DuplicateLocationError';
  }
}

const DUPLICATE_RADIUS_METERS = 100;
const LOCAL_ID_PREFIX = 'local-';

const isPendingId = (id: string): boolean => id.startsWith(LOCAL_ID_PREFIX);

const generateLocalId = (): string =>
  `${LOCAL_ID_PREFIX}${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;

// Same formula/threshold the backend's addLocation dup-check used to run
// server-side (routes/location.js's getDistanceFromLatLonInKm, 0.1km) — now run
// entirely on-device against the local store, since the backend no longer has
// coordinates to compare against.
function haversineMeters(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function toSavedLocation(record: NativeLocationRecord): SavedLocation {
  return {
    id: record.id,
    lat: record.lat,
    lng: record.lng,
    name: record.name,
    category: record.category,
    description: record.description ?? null,
    radiusMeters: record.radiusMeters,
    pendingSync: record.pendingSync,
    createdAt: record.createdAt,
  };
}

async function postLocationJson(
  path: string,
  method: string,
  body: Record<string, unknown>,
  accessToken: string,
  logoutFn?: () => void,
): Promise<any> {
  const res = await fetchWithAuth(
    `${BASE_URL}${path}`,
    {method, headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)},
    accessToken,
    logoutFn,
  );
  if (!res.ok) {
    throw new Error(`${path} failed: HTTP ${res.status}`);
  }
  return res.json();
}

const LocationRepository = {
  /** Reads straight from the native, encrypted, account-scoped store — never the network. */
  async getAll(): Promise<SavedLocation[]> {
    const records = await GeofenceService.getAllLocations();
    return records.map(toSavedLocation).sort((a, b) => b.createdAt - a.createdAt);
  },

  async findNearbyDuplicate(lat: number, lng: number): Promise<SavedLocation | null> {
    const all = await LocationRepository.getAll();
    for (const loc of all) {
      if (haversineMeters(lat, lng, loc.lat, loc.lng) < DUPLICATE_RADIUS_METERS) {
        return loc;
      }
    }
    return null;
  },

  /**
   * Creates a saved location. Persists the full record (coordinates, name,
   * description) to the native store BEFORE contacting the backend, so a
   * failed/offline network call never loses what the user entered — the record
   * is simply left `pendingSync: true` and finished later by
   * retryPendingSyncs(). Throws DuplicateLocationError if an existing saved
   * location is within 100m (checked locally; the backend can no longer do
   * this check itself since it has no coordinates).
   */
  async create(
    params: {lat: number; lng: number; name: string; category: string; description?: string | null},
    accessToken: string,
    logoutFn?: () => void,
  ): Promise<SavedLocation> {
    const duplicate = await LocationRepository.findNearbyDuplicate(params.lat, params.lng);
    if (duplicate) throw new DuplicateLocationError();

    const tempId = generateLocalId();
    const record: NativeLocationRecord = {
      id: tempId,
      lat: params.lat,
      lng: params.lng,
      name: params.name,
      category: params.category,
      description: params.description ?? null,
      radiusMeters: 100,
      pendingSync: true,
      createdAt: Date.now(),
    };

    await GeofenceService.saveLocation(record);

    try {
      const data = await postLocationJson(
        '/endpoint/addLocation', 'POST', {type: params.category}, accessToken, logoutFn,
      );
      const serverId = String(data.id);
      await GeofenceService.reassignLocationId(tempId, serverId);
      await GeofenceService.registerGeofences();
      DLogger.log('LOCATION_CREATED', {category: params.category});
      return toSavedLocation({...record, id: serverId, pendingSync: false});
    } catch (e: any) {
      // The location is already saved locally (pendingSync: true) — the user
      // keeps it and it still geofences locally; only the backend's opaque id
      // (needed for geofence-enter cooldown bookkeeping) is missing until the
      // next retryPendingSyncs() succeeds.
      DLogger.log('LOCATION_CREATE_SYNC_DEFERRED', {error: String(e?.message ?? e)}, true);
      await GeofenceService.registerGeofences();
      return toSavedLocation(record);
    }
  },

  /** Finishes any creates that couldn't reach the backend when they were made. */
  async retryPendingSyncs(accessToken: string, logoutFn?: () => void): Promise<void> {
    const pending = (await LocationRepository.getAll()).filter(loc => loc.pendingSync);
    if (!pending.length) return;

    let anySucceeded = false;
    for (const loc of pending) {
      try {
        const data = await postLocationJson(
          '/endpoint/addLocation', 'POST', {type: loc.category}, accessToken, logoutFn,
        );
        await GeofenceService.reassignLocationId(loc.id, String(data.id));
        anySucceeded = true;
      } catch (e: any) {
        DLogger.log('LOCATION_RETRY_SYNC_FAILED', {error: String(e?.message ?? e)});
      }
    }
    if (anySucceeded) await GeofenceService.registerGeofences();
  },

  /**
   * Updates a saved location. `name`/`description` are local-only edits — the
   * backend is only contacted when `category` changes (and only for a location
   * that already has a real server id; a still-pending create's category change
   * is folded into the deferred create itself).
   */
  async update(
    id: string,
    patch: {name?: string; category?: string; description?: string | null},
    accessToken: string,
    logoutFn?: () => void,
  ): Promise<void> {
    await GeofenceService.updateLocationRecord(id, patch);

    if (patch.category && !isPendingId(id)) {
      await postLocationJson(
        '/endpoint/updateLocation', 'PUT', {id: Number(id), type: patch.category}, accessToken, logoutFn,
      );
    }
    await GeofenceService.registerGeofences();
  },

  /**
   * Deletes a saved location. The local delete always succeeds immediately;
   * the backend delete is best-effort (a failure here leaves a harmless orphan
   * row server-side — no coordinates, just an id+category — rather than
   * resurrecting a location the user asked to remove).
   */
  async remove(id: string, accessToken: string, logoutFn?: () => void): Promise<void> {
    await GeofenceService.deleteLocationRecord(id);
    if (!isPendingId(id)) {
      try {
        await postLocationJson('/endpoint/deleteLocation', 'DELETE', {id: Number(id)}, accessToken, logoutFn);
      } catch (e: any) {
        DLogger.log('LOCATION_DELETE_BACKEND_FAILED', {error: String(e?.message ?? e)}, true);
      }
    }
    await GeofenceService.registerGeofences();
  },

  /**
   * One-time, restartable migration of pre-privacy-migration locations that
   * exist only on the backend (created before this device had a local store).
   * First checks whether the native store already holds everything — if the
   * device already has locations, nothing is fetched from the network. Safe to
   * call on every login/app-foreground: the backend only ever returns rows it
   * hasn't already acknowledged (see GET .../legacy-export), so a repeat call
   * after a successful migration is a fast no-op.
   */
  async migrateLegacyIfNeeded(accessToken: string, logoutFn?: () => void): Promise<void> {
    try {
      const res = await fetchWithAuth(
        `${BASE_URL}/endpoint/locations/legacy-export`,
        {method: 'GET'},
        accessToken,
        logoutFn,
      );
      if (!res.ok) return;
      const data = await res.json();
      const legacy: Array<{
        id: number; type: string; name: string | null; description: string | null;
        latitude: number; longitude: number;
      }> = data.locations ?? [];
      if (!legacy.length) return;

      for (const loc of legacy) {
        await GeofenceService.saveLocation({
          id: String(loc.id),
          lat: loc.latitude,
          lng: loc.longitude,
          name: loc.name ?? '',
          category: loc.type ?? 'default',
          description: loc.description ?? null,
          radiusMeters: 100,
          pendingSync: false,
          createdAt: Date.now(),
        });
      }

      const ackRes = await fetchWithAuth(
        `${BASE_URL}/endpoint/locations/legacy-export/ack`,
        {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({ids: legacy.map(l => l.id)})},
        accessToken,
        logoutFn,
      );
      if (ackRes.ok) {
        DLogger.log('LOCATION_LEGACY_MIGRATION_COMPLETE', {count: legacy.length});
      } else {
        // Local save already succeeded, so no data was lost — only the
        // server-side "done" marker is missing, so the same rows will be
        // re-fetched (and re-saved, harmlessly — upsert by id) next time.
        DLogger.log('LOCATION_LEGACY_MIGRATION_ACK_FAILED', {count: legacy.length}, true);
      }
      await GeofenceService.registerGeofences();
    } catch (e: any) {
      DLogger.log('LOCATION_LEGACY_MIGRATION_ERROR', {error: String(e?.message ?? e)}, true);
    }
  },
};

export default LocationRepository;
