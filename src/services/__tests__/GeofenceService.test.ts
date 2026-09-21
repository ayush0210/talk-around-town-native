/**
 * @format
 */
import {describe, it, expect, beforeEach} from '@jest/globals';

jest.mock('react-native', () => {
  const RN = jest.requireActual('react-native');
  RN.NativeModules.NativeGeofenceModule = {
    initialize: jest.fn(),
    saveAuthToken: jest.fn(),
    clearAuthToken: jest.fn(),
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

  it('forwards the auth token to native storage on login', () => {
    GeofenceService.saveAuthToken('abc123');
    expect(NativeMock.saveAuthToken).toHaveBeenCalledWith('abc123');
  });

  it('clears the native token on logout', () => {
    GeofenceService.clearAuthToken();
    expect(NativeMock.clearAuthToken).toHaveBeenCalled();
  });

  it('registers geofences for every saved location, unmodified', async () => {
    const locations = [
      {id: 1, name: 'Library', type: 'Library', lat: 1.1, lng: 2.2},
      {id: 2, name: 'Park', type: 'Park', lat: 3.3, lng: 4.4},
    ];
    await GeofenceService.registerGeofences(locations);
    expect(NativeMock.registerGeofences).toHaveBeenCalledWith(locations);
  });

  it('does not throw when the native registration call rejects', async () => {
    NativeMock.registerGeofences.mockRejectedValueOnce(new Error('native error'));
    await expect(GeofenceService.registerGeofences([])).resolves.toBeUndefined();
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
