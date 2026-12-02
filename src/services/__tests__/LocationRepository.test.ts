/**
 * @format
 */
import {describe, it, expect, beforeEach} from '@jest/globals';

jest.mock('../GeofenceService', () => ({
  __esModule: true,
  default: {
    getAllLocations: jest.fn(async () => []),
    saveLocation: jest.fn(async () => undefined),
    reassignLocationId: jest.fn(async () => undefined),
    updateLocationRecord: jest.fn(async () => undefined),
    deleteLocationRecord: jest.fn(async () => undefined),
    registerGeofences: jest.fn(async () => undefined),
  },
}));

jest.mock('../../api/auth', () => ({
  fetchWithAuth: jest.fn(),
}));

jest.mock('../../diagnostics/DiagnosticsLogger', () => ({
  __esModule: true,
  default: {log: jest.fn()},
}));

import GeofenceService from '../GeofenceService';
import {fetchWithAuth} from '../../api/auth';
import LocationRepository, {DuplicateLocationError} from '../LocationRepository';

const NativeMock = GeofenceService as unknown as Record<string, jest.Mock>;
const fetchMock = fetchWithAuth as jest.Mock;

const jsonResponse = (body: unknown, ok = true, status = 200) => ({
  ok,
  status,
  json: async () => body,
});

const LIBRARY = {
  id: '7', lat: 29.6, lng: -82.3, name: 'Marston Library', category: 'Library',
  description: null, radiusMeters: 100, pendingSync: false, createdAt: 1000,
};

describe('LocationRepository — privacy-safe saved-location CRUD', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    NativeMock.getAllLocations.mockResolvedValue([]);
  });

  describe('getAll', () => {
    it('reads from the native store, never the network, and never calls fetch', async () => {
      NativeMock.getAllLocations.mockResolvedValueOnce([LIBRARY]);
      const result = await LocationRepository.getAll();
      expect(result).toEqual([
        {id: '7', lat: 29.6, lng: -82.3, name: 'Marston Library', category: 'Library',
         description: null, radiusMeters: 100, pendingSync: false, createdAt: 1000},
      ]);
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('sorts newest first', async () => {
      NativeMock.getAllLocations.mockResolvedValueOnce([
        {...LIBRARY, id: 'a', createdAt: 1},
        {...LIBRARY, id: 'b', createdAt: 99},
      ]);
      const result = await LocationRepository.getAll();
      expect(result.map(l => l.id)).toEqual(['b', 'a']);
    });
  });

  describe('findNearbyDuplicate / create — the 100m duplicate check moved on-device', () => {
    it('throws DuplicateLocationError for a point within 100m of an existing saved location, without calling the backend', async () => {
      NativeMock.getAllLocations.mockResolvedValue([LIBRARY]);
      await expect(
        LocationRepository.create(
          {lat: 29.60001, lng: -82.30001, name: 'Dup', category: 'Library'},
          'token',
        ),
      ).rejects.toBeInstanceOf(DuplicateLocationError);
      expect(fetchMock).not.toHaveBeenCalled();
      expect(NativeMock.saveLocation).not.toHaveBeenCalled();
    });

    it('allows a point more than 100m away', async () => {
      NativeMock.getAllLocations.mockResolvedValue([LIBRARY]);
      fetchMock.mockResolvedValueOnce(jsonResponse({id: 42}));
      const result = await LocationRepository.create(
        {lat: 30.0, lng: -83.0, name: 'Far Away Park', category: 'Park / outside'},
        'token',
      );
      expect(result.id).toBe('42');
    });

    it('persists the full record locally BEFORE contacting the backend', async () => {
      let saveCalledBeforeFetch = false;
      NativeMock.saveLocation.mockImplementationOnce(async () => {
        saveCalledBeforeFetch = fetchMock.mock.calls.length === 0;
      });
      fetchMock.mockResolvedValueOnce(jsonResponse({id: 1}));
      await LocationRepository.create({lat: 1, lng: 2, name: 'X', category: 'Library'}, 'token');
      expect(saveCalledBeforeFetch).toBe(true);
    });

    it('sends only {type: category} to addLocation — no coordinates, name, or description', async () => {
      fetchMock.mockResolvedValueOnce(jsonResponse({id: 1}));
      await LocationRepository.create(
        {lat: 1, lng: 2, name: 'Secret Place', category: 'Library', description: 'my friend lives here'},
        'token',
      );
      const [, options] = fetchMock.mock.calls[0];
      const sentBody = JSON.parse(options.body);
      expect(sentBody).toEqual({type: 'Library'});
    });

    it('a failed backend call does NOT destroy the local save — the location is kept with pendingSync: true', async () => {
      fetchMock.mockResolvedValueOnce(jsonResponse({error: 'offline'}, false, 500));
      const result = await LocationRepository.create(
        {lat: 1, lng: 2, name: 'Offline Save', category: 'Library'},
        'token',
      );
      expect(result.pendingSync).toBe(true);
      expect(NativeMock.saveLocation).toHaveBeenCalledWith(
        expect.objectContaining({name: 'Offline Save', pendingSync: true}),
      );
      // The local id is kept (not reassigned) since the backend never responded.
      expect(NativeMock.reassignLocationId).not.toHaveBeenCalled();
    });

    it('registers geofences after a successful create', async () => {
      fetchMock.mockResolvedValueOnce(jsonResponse({id: 1}));
      await LocationRepository.create({lat: 1, lng: 2, name: 'X', category: 'Library'}, 'token');
      expect(NativeMock.registerGeofences).toHaveBeenCalled();
    });

    it('still registers geofences (for the pending local record) even when the backend call fails', async () => {
      fetchMock.mockRejectedValueOnce(new Error('network down'));
      await LocationRepository.create({lat: 1, lng: 2, name: 'X', category: 'Library'}, 'token');
      expect(NativeMock.registerGeofences).toHaveBeenCalled();
    });
  });

  describe('retryPendingSyncs', () => {
    it('does nothing and makes no network call when there is nothing pending', async () => {
      NativeMock.getAllLocations.mockResolvedValue([LIBRARY]); // pendingSync: false
      await LocationRepository.retryPendingSyncs('token');
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('mints a real id for a pending record and reassigns it', async () => {
      NativeMock.getAllLocations.mockResolvedValue([{...LIBRARY, id: 'local-1-abc', pendingSync: true}]);
      fetchMock.mockResolvedValueOnce(jsonResponse({id: 99}));
      await LocationRepository.retryPendingSyncs('token');
      expect(NativeMock.reassignLocationId).toHaveBeenCalledWith('local-1-abc', '99');
      expect(NativeMock.registerGeofences).toHaveBeenCalled();
    });

    it('leaves a still-unreachable pending record alone rather than throwing', async () => {
      NativeMock.getAllLocations.mockResolvedValue([{...LIBRARY, id: 'local-1-abc', pendingSync: true}]);
      fetchMock.mockRejectedValueOnce(new Error('still offline'));
      await expect(LocationRepository.retryPendingSyncs('token')).resolves.toBeUndefined();
      expect(NativeMock.reassignLocationId).not.toHaveBeenCalled();
    });
  });

  describe('update', () => {
    it('a name-only edit never calls the backend', async () => {
      await LocationRepository.update('7', {name: 'New Name'}, 'token');
      expect(fetchMock).not.toHaveBeenCalled();
      expect(NativeMock.updateLocationRecord).toHaveBeenCalledWith('7', {name: 'New Name'});
    });

    it('a category edit calls updateLocation with {id, type} only', async () => {
      fetchMock.mockResolvedValueOnce(jsonResponse({}));
      await LocationRepository.update('7', {category: 'Park / outside'}, 'token');
      const [url, options] = fetchMock.mock.calls[0];
      expect(url).toContain('/endpoint/updateLocation');
      expect(JSON.parse(options.body)).toEqual({id: 7, type: 'Park / outside'});
    });

    it('a category edit on a still-pending (unsynced) location skips the backend call', async () => {
      await LocationRepository.update('local-1-abc', {category: 'Park / outside'}, 'token');
      expect(fetchMock).not.toHaveBeenCalled();
    });
  });

  describe('remove', () => {
    it('deletes locally and calls the backend for a synced location', async () => {
      fetchMock.mockResolvedValueOnce(jsonResponse({}));
      await LocationRepository.remove('7', 'token');
      expect(NativeMock.deleteLocationRecord).toHaveBeenCalledWith('7');
      expect(fetchMock).toHaveBeenCalledWith(
        expect.stringContaining('/endpoint/deleteLocation'),
        expect.objectContaining({method: 'DELETE'}),
        'token',
        undefined,
      );
    });

    it('a still-pending (never-synced) location is deleted locally without any backend call', async () => {
      await LocationRepository.remove('local-1-abc', 'token');
      expect(NativeMock.deleteLocationRecord).toHaveBeenCalledWith('local-1-abc');
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('a failed backend delete does not throw — the local delete already stands', async () => {
      fetchMock.mockRejectedValueOnce(new Error('network down'));
      await expect(LocationRepository.remove('7', 'token')).resolves.toBeUndefined();
      expect(NativeMock.deleteLocationRecord).toHaveBeenCalledWith('7');
    });
  });

  describe('migrateLegacyIfNeeded', () => {
    it('does nothing when the backend reports no un-migrated legacy rows', async () => {
      fetchMock.mockResolvedValueOnce(jsonResponse({locations: []}));
      await LocationRepository.migrateLegacyIfNeeded('token');
      expect(NativeMock.saveLocation).not.toHaveBeenCalled();
    });

    it('saves each legacy row locally (with its real coordinates/name) then acks the ids', async () => {
      fetchMock
        .mockResolvedValueOnce(jsonResponse({locations: [
          {id: 5, type: 'Library', name: 'Old Library', description: null, latitude: 1.1, longitude: 2.2},
        ]}))
        .mockResolvedValueOnce(jsonResponse({acknowledged: 1}));

      await LocationRepository.migrateLegacyIfNeeded('token');

      expect(NativeMock.saveLocation).toHaveBeenCalledWith(
        expect.objectContaining({id: '5', lat: 1.1, lng: 2.2, name: 'Old Library', category: 'Library', pendingSync: false}),
      );
      const [ackUrl, ackOptions] = fetchMock.mock.calls[1];
      expect(ackUrl).toContain('/endpoint/locations/legacy-export/ack');
      expect(JSON.parse(ackOptions.body)).toEqual({ids: [5]});
    });

    it('a failed ack does not throw — the local save already succeeded and the next run will retry the ack', async () => {
      fetchMock
        .mockResolvedValueOnce(jsonResponse({locations: [
          {id: 5, type: 'Library', name: 'Old Library', description: null, latitude: 1.1, longitude: 2.2},
        ]}))
        .mockResolvedValueOnce(jsonResponse({}, false, 500));

      await expect(LocationRepository.migrateLegacyIfNeeded('token')).resolves.toBeUndefined();
      expect(NativeMock.saveLocation).toHaveBeenCalled();
    });

    it('swallows a network error on the export fetch itself rather than throwing', async () => {
      fetchMock.mockRejectedValueOnce(new Error('offline'));
      await expect(LocationRepository.migrateLegacyIfNeeded('token')).resolves.toBeUndefined();
    });
  });
});
