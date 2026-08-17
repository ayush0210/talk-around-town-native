import AsyncStorage from '@react-native-async-storage/async-storage';
import {AppState, Platform} from 'react-native';
import DLogger from '../diagnostics/DiagnosticsLogger';

const STORE_KEY = 'recent_notification_events_v1';
const COOLDOWN_MS = 10 * 60 * 1000;
const MAX_EVENTS = 80;

type NotificationPayload = {
  source: string;
  title?: string;
  body?: string;
  messageId?: string;
  eventId?: string;
  idempotencyKey?: string;
  locationId?: string;
  locationType?: string;
  locationName?: string;
};

const compactString = (value?: string) =>
  String(value ?? '').trim().toLowerCase().slice(0, 120);

const keyForPayload = (payload: NotificationPayload) => {
  const explicit =
    payload.idempotencyKey ||
    payload.eventId ||
    payload.messageId;
  if (explicit) {
    return String(explicit);
  }

  if (payload.locationId) {
    return [
      'location',
      payload.locationId,
      compactString(payload.title),
      compactString(payload.body),
    ].join(':');
  }

  return [
    payload.source,
    compactString(payload.title),
    compactString(payload.body),
  ].join(':');
};

export const shouldShowNotificationEvent = async (
  payload: NotificationPayload,
): Promise<boolean> => {
  const now = Date.now();
  const key = keyForPayload(payload);

  let recent: Record<string, number> = {};
  try {
    const raw = await AsyncStorage.getItem(STORE_KEY);
    if (raw) {
      recent = JSON.parse(raw);
    }
  } catch (_) {
    recent = {};
  }

  const previous = recent[key];
  const suppressed = typeof previous === 'number' && now - previous < COOLDOWN_MS;

  DLogger.log('NOTIFICATION_DEDUPE_DECISION', {
    source: payload.source,
    key,
    locationId: payload.locationId,
    idempotencyKey: payload.idempotencyKey,
    eventId: payload.eventId,
    messageId: payload.messageId,
    appState: AppState.currentState,
    platform: Platform.OS,
    suppressed,
  }, true);

  if (suppressed) {
    return false;
  }

  recent[key] = now;
  const entries = Object.entries(recent)
    .filter(([, ts]) => now - ts < COOLDOWN_MS * 3)
    .sort((a, b) => b[1] - a[1])
    .slice(0, MAX_EVENTS);

  try {
    await AsyncStorage.setItem(STORE_KEY, JSON.stringify(Object.fromEntries(entries)));
  } catch (_) {}

  return true;
};
