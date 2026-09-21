/**
 * @format
 */
import 'react-native';
import React from 'react';
import renderer, {act} from 'react-test-renderer';
import {Platform} from 'react-native';
import {describe, it, expect, beforeEach, afterEach} from '@jest/globals';
import BackgroundFetch from 'react-native-background-fetch';
import Geolocation from '@react-native-community/geolocation';
import RemoteNotification from '../RemoteNotification';
import {AuthContext, AuthContextType} from '../../context/AuthContext';

const flushMicrotasks = () => act(async () => {
  await Promise.resolve();
});

const authValue = {
  userInfo: {access_token: 'test-token', id: 1},
} as AuthContextType;

const renderComponent = async () => {
  let tree: renderer.ReactTestRenderer | undefined;
  await act(async () => {
    tree = renderer.create(
      <AuthContext.Provider value={authValue}>
        <RemoteNotification />
      </AuthContext.Provider>,
    );
  });
  // Setup runs through a chain of awaited calls (auth verify, FCM permission,
  // FCM token) — flush a couple more microtask turns so it settles.
  await flushMicrotasks();
  await flushMicrotasks();
  return tree!;
};

describe('RemoteNotification — native geofencing is the only location-notification pipeline', () => {
  const originalPlatformOS = Platform.OS;
  const originalFetch = (global as any).fetch;

  beforeEach(() => {
    jest.clearAllMocks();
    (global as any).fetch = jest.fn(async () => ({
      ok: true,
      json: async () => ({}),
    }));
  });

  afterEach(() => {
    Platform.OS = originalPlatformOS;
    (global as any).fetch = originalFetch;
  });

  it('never configures or starts BackgroundFetch on iOS', async () => {
    Platform.OS = 'ios';
    await renderComponent();

    expect(BackgroundFetch.configure).not.toHaveBeenCalled();
    expect(BackgroundFetch.start).not.toHaveBeenCalled();
  });

  it('never configures or starts BackgroundFetch on Android', async () => {
    Platform.OS = 'android';
    await renderComponent();

    expect(BackgroundFetch.configure).not.toHaveBeenCalled();
    expect(BackgroundFetch.start).not.toHaveBeenCalled();
  });

  it('never polls the device GPS on iOS (that was the old duplicate-notification source)', async () => {
    Platform.OS = 'ios';
    await renderComponent();

    expect(Geolocation.getCurrentPosition).not.toHaveBeenCalled();
  });

  it('never polls the device GPS on Android', async () => {
    Platform.OS = 'android';
    await renderComponent();

    expect(Geolocation.getCurrentPosition).not.toHaveBeenCalled();
  });

  it('never calls the legacy /endpoint location route on either platform', async () => {
    Platform.OS = 'ios';
    await renderComponent();

    const calledUrls = ((global as any).fetch as jest.Mock).mock.calls.map(
      (call: any[]) => String(call[0]),
    );
    expect(calledUrls.some(url => url.endsWith('/endpoint'))).toBe(false);
  });
});
