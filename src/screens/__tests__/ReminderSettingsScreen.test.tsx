/**
 * @format
 */
import 'react-native';
import React from 'react';
import renderer, {act} from 'react-test-renderer';
import {TouchableOpacity, Text} from 'react-native';
import PushNotification from 'react-native-push-notification';
import {SafeAreaProvider} from 'react-native-safe-area-context';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {describe, it, expect, jest, beforeEach, afterEach} from '@jest/globals';
import ReminderSettingsScreen from '../ReminderSettingsScreen';
import {AuthContext, AuthContextType} from '../../context/AuthContext';

const TEST_SAFE_AREA_METRICS = {
  insets: {top: 0, left: 0, right: 0, bottom: 0},
  frame: {x: 0, y: 0, width: 390, height: 844},
};

const flushMicrotasks = () => act(async () => {
  await Promise.resolve();
  await Promise.resolve();
});

const renderScreen = () => {
  const authValue = {userInfo: {access_token: 'test-token'}} as AuthContextType;
  return renderer.create(
    <SafeAreaProvider initialMetrics={TEST_SAFE_AREA_METRICS}>
      <AuthContext.Provider value={authValue}>
        <ReminderSettingsScreen navigation={{goBack: () => {}} as any} />
      </AuthContext.Provider>
    </SafeAreaProvider>,
  );
};

const pressByIconName = async (
  tree: renderer.ReactTestRenderer,
  iconName: string,
) => {
  // react-native-vector-icons is mocked (see jest.config.js iconMock) to a plain
  // component that still receives its real `name` prop, so we can locate any
  // icon-only button this way without needing text content.
  const icons = tree.root.findAll(
    n => n.props && n.props.name === iconName && typeof n.type !== 'string',
  );
  const icon = icons[0];
  let node: renderer.ReactTestInstance | null = icon;
  while (node && node.type !== TouchableOpacity) {
    node = node.parent;
  }
  await act(async () => {
    (node as renderer.ReactTestInstance).props.onPress();
  });
};

const pressByText = async (
  tree: renderer.ReactTestRenderer,
  matcher: (text: string) => boolean,
) => {
  const textNode = tree.root
    .findAllByType(Text)
    .find(n => typeof n.props.children === 'string' && matcher(n.props.children));
  let node: renderer.ReactTestInstance | null = textNode ?? null;
  while (node && node.type !== TouchableOpacity) {
    node = node.parent;
  }
  await act(async () => {
    (node as renderer.ReactTestInstance).props.onPress();
  });
};

describe('ReminderSettingsScreen — activity-grounded reminder tips', () => {
  const originalFetch = global.fetch;

  beforeEach(async () => {
    // The async-storage jest mock persists across test cases in this file —
    // clear it so each test starts from a clean "no reminders saved" state.
    await AsyncStorage.clear();
  });

  afterEach(() => {
    global.fetch = originalFetch;
    jest.restoreAllMocks();
    jest.clearAllMocks();
  });

  it('adding a reminder with no activities schedules the original generic notification text', async () => {
    let tree: renderer.ReactTestRenderer | undefined;
    await act(async () => {
      tree = renderScreen();
    });
    await flushMicrotasks();

    await pressByIconName(tree!, 'add');
    await flushMicrotasks();

    const calls = (PushNotification.localNotificationSchedule as jest.Mock).mock.calls;
    const specificCall: any = calls.find(
      ([opts]: any[]) => opts.userInfo?.type === 'specific_reminder',
    );
    expect(specificCall).toBeDefined();
    expect(specificCall[0].title).toBe('Scheduled ENACT Reminder');
    expect(specificCall[0].message).toContain("It's time to open ENACT");
  });

  it('selecting activities fetches a grounded tip and bakes it into the scheduled notification', async () => {
    global.fetch = jest.fn(async (url: string) => {
      if (String(url).includes('/api/activities/supported')) {
        return {
          ok: true,
          json: async () => ({activities: ['Bath time']}),
        } as Response;
      }
      if (String(url).includes('/api/activities/tips')) {
        return {
          ok: true,
          json: async () => ({
            tips: [{title: 'Splash and count', body: 'Count bubbles together.'}],
            title: 'Time for your ENACT activities!',
            body: '1. Splash and count: Count bubbles together.',
          }),
        } as Response;
      }
      throw new Error(`Unexpected fetch to ${url}`);
    }) as unknown as typeof fetch;

    let tree: renderer.ReactTestRenderer | undefined;
    await act(async () => {
      tree = renderScreen();
    });
    await flushMicrotasks();

    await pressByIconName(tree!, 'add');
    await flushMicrotasks();

    // Open the activities picker for the reminder just created.
    await pressByText(tree!, t => t.includes('Add activities for a relevant tip'));
    await flushMicrotasks();

    // Expand "Personal care" (contains "Bath time") and select it.
    await pressByText(tree!, t => t.startsWith('Personal care'));
    await pressByIconName(tree!, 'check-box-outline-blank');

    // Confirm via the picker's "Done" button.
    await pressByText(tree!, t => t === 'Done');
    await flushMicrotasks();

    expect(global.fetch).toHaveBeenCalledWith(
      expect.stringContaining('/api/activities/tips'),
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({activities: ['Bath time']}),
      }),
    );

    const calls = (PushNotification.localNotificationSchedule as jest.Mock).mock.calls;
    const specificCall: any = calls
      .reverse()
      .find(([opts]: any[]) => opts.userInfo?.type === 'specific_reminder');
    expect(specificCall).toBeDefined();
    expect(specificCall[0].title).toBe('Time for your ENACT activities!');
    expect(specificCall[0].message).toBe(
      '1. Splash and count: Count bubbles together.',
    );
  });

  it('a failed tip fetch leaves the generic notification text in place', async () => {
    global.fetch = jest.fn(async (url: string) => {
      if (String(url).includes('/api/activities/supported')) {
        return {
          ok: true,
          json: async () => ({activities: ['Bath time']}),
        } as Response;
      }
      throw new Error('network down');
    }) as unknown as typeof fetch;
    const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});

    let tree: renderer.ReactTestRenderer | undefined;
    await act(async () => {
      tree = renderScreen();
    });
    await flushMicrotasks();

    await pressByIconName(tree!, 'add');
    await flushMicrotasks();

    await pressByText(tree!, t => t.includes('Add activities for a relevant tip'));
    await flushMicrotasks();
    await pressByText(tree!, t => t.startsWith('Personal care'));
    await pressByIconName(tree!, 'check-box-outline-blank');
    await pressByText(tree!, t => t === 'Done');
    await flushMicrotasks();

    const calls = (PushNotification.localNotificationSchedule as jest.Mock).mock.calls;
    const specificCall: any = calls
      .reverse()
      .find(([opts]: any[]) => opts.userInfo?.type === 'specific_reminder');
    expect(specificCall).toBeDefined();
    // No cached tip content was fetched successfully, so the original generic
    // text must still be what gets scheduled — a failure here must never break
    // the reminder itself.
    expect(specificCall[0].title).toBe('Scheduled ENACT Reminder');
    expect(specificCall[0].message).toContain("It's time to open ENACT");
    errorSpy.mockRestore();
  });
});
