/**
 * @format
 */
import {describe, it, expect, beforeEach} from '@jest/globals';

jest.mock('react-native', () => {
  const RN = jest.requireActual('react-native');
  RN.NativeModules.NativeGeofenceModule = {
    initialize: jest.fn(),
    setActiveAccount: jest.fn(),
    saveAuthToken: jest.fn(),
    clearAuthToken: jest.fn(),
    clearAccountData: jest.fn(async () => undefined),
    saveLocation: jest.fn(async () => undefined),
    reassignLocationId: jest.fn(async () => undefined),
    updateLocationRecord: jest.fn(async () => undefined),
    deleteLocationRecord: jest.fn(async () => undefined),
    getAllLocations: jest.fn(async () => []),
    registerGeofences: jest.fn(async () => undefined),
    unregisterAllGeofences: jest.fn(async () => undefined),
    getRegisteredGeofenceIds: jest.fn(async () => []),
    getPendingNotification: jest.fn(async () => null),
    clearPendingNotification: jest.fn(),
    getNativeDiagEvents: jest.fn(async () => '[]'),
    triggerTestGeofence: jest.fn(async () => null),
  };
  return RN;
});

import {NativeModules} from 'react-native';
import {BASE_URL} from '../../config';
import GeofenceService from '../GeofenceService';

const NativeMock = NativeModules.NativeGeofenceModule as Record<string, jest.Mock>;

describe('GeofenceService — JS bridge to native geofencing', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('initializes the native module with the app BASE_URL so it can call the backend without JS alive', () => {
    GeofenceService.initialize();
    expect(NativeMock.initialize).toHaveBeenCalledWith(BASE_URL);
  });

  it('scopes native CRUD/registration to the active account on login', () => {
    GeofenceService.setActiveAccount('42');
    expect(NativeMock.setActiveAccount).toHaveBeenCalledWith('42');
  });

  it('forwards the auth token to native storage on login', () => {
    GeofenceService.saveAuthToken('abc123');
    expect(NativeMock.saveAuthToken).toHaveBeenCalledWith('abc123');
  });

  it('clears the native token on logout', () => {
    GeofenceService.clearAuthToken();
    expect(NativeMock.clearAuthToken).toHaveBeenCalled();
  });

  it('permanently deletes the account LocationStore on account deletion', async () => {
    await GeofenceService.clearAccountData('42');
    expect(NativeMock.clearAccountData).toHaveBeenCalledWith('42');
  });

  it('does not throw when clearAccountData rejects', async () => {
    NativeMock.clearAccountData.mockRejectedValueOnce(new Error('native error'));
    await expect(GeofenceService.clearAccountData('42')).resolves.toBeUndefined();
  });

  it('saveLocation/updateLocationRecord/deleteLocationRecord delegate straight to native with no coordinate transformation', async () => {
    const record = {
      id: '7', lat: 1.1, lng: 2.2, name: 'Library', category: 'Library',
      description: null, radiusMeters: 100, pendingSync: false, createdAt: 123,
    };
    await GeofenceService.saveLocation(record);
    expect(NativeMock.saveLocation).toHaveBeenCalledWith(record);

    await GeofenceService.updateLocationRecord('7', {name: 'New name'});
    expect(NativeMock.updateLocationRecord).toHaveBeenCalledWith('7', {name: 'New name'});

    await GeofenceService.deleteLocationRecord('7');
    expect(NativeMock.deleteLocationRecord).toHaveBeenCalledWith('7');
  });

  it('getAllLocations returns [] rather than throwing when native rejects', async () => {
    NativeMock.getAllLocations.mockRejectedValueOnce(new Error('native error'));
    await expect(GeofenceService.getAllLocations()).resolves.toEqual([]);
  });

  it('registerGeofences takes no arguments — the native layer reads its own local store', async () => {
    await GeofenceService.registerGeofences();
    expect(NativeMock.registerGeofences).toHaveBeenCalledWith();
  });

  it('does not throw when the native registration call rejects', async () => {
    NativeMock.registerGeofences.mockRejectedValueOnce(new Error('native error'));
    await expect(GeofenceService.registerGeofences()).resolves.toBeUndefined();
  });

  it('passes a pending notification straight through from native, tips left as a JSON string', async () => {
    // Same shape produced by the backend's buildLocationNotificationPayload after
    // the fix that matches it to the companion chat tip shape.
    const tips = JSON.stringify([
      {
        id: 'generated_1',
        title: 'Narrate the walk',
        body: 'Describe what you see out loud.',
        details: 'Say: "I see a red door."',
        audioUrl: null,
        categories: ['Language Development'],
        isGenerated: true,
      },
    ]);
    NativeMock.getPendingNotification.mockResolvedValueOnce({
      title: "You've arrived at Library",
      body: 'Tips for Library',
      notificationType: 'location_parenting_tips',
      locationId: '1',
      locationType: 'Library',
      locationName: 'Library',
      tips,
      generatedTipMetadata: '{"count":1,"hasGeneratedTips":true}',
    });

    const result = await GeofenceService.getPendingNotification();

    expect(result?.tips).toBe(tips);
    const parsedTips = JSON.parse(result!.tips);
    expect(parsedTips[0]).toEqual(
      expect.objectContaining({
        id: 'generated_1',
        title: 'Narrate the walk',
        body: 'Describe what you see out loud.',
        details: 'Say: "I see a red door."',
        audioUrl: null,
        categories: ['Language Development'],
        isGenerated: true,
      }),
    );
    // These fields must NOT be present — they belonged to the pre-fix shape
    // and are no longer part of the companion-matching tip payload.
    expect(parsedTips[0]).not.toHaveProperty('description');
    expect(parsedTips[0]).not.toHaveProperty('activity');
    expect(parsedTips[0]).not.toHaveProperty('reason');
  });

  it('returns null when there is no pending notification, without throwing', async () => {
    NativeMock.getPendingNotification.mockResolvedValueOnce(null);
    await expect(GeofenceService.getPendingNotification()).resolves.toBeNull();
  });
});
