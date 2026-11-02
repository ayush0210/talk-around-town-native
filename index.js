// AppRegistry.registerComponent(appName, () => App);
/**
 * @format
 */
import {AppRegistry} from 'react-native';
import App from './App';
import {name as appName} from './app.json';
import 'react-native-get-random-values';
import PushNotification from 'react-native-push-notification';
import {navigationRef} from './src/ref/NavigationRef';
import {Platform} from 'react-native';
import messaging from '@react-native-firebase/messaging';
import notifee, {AndroidImportance} from '@notifee/react-native';
import DLogger from './src/diagnostics/DiagnosticsLogger';
import GeofenceService from './src/services/GeofenceService';
import {shouldShowNotificationEvent} from './src/services/NotificationDeduper';

// ─── Diagnostic: app startup ────────────────────────────────────────────────
DLogger.log('APP_STARTUP', {
  platform: Platform.OS,
  platformVersion: String(Platform.Version),
  deviceInfo: DLogger.deviceInfo,
  timestamp: new Date().toISOString(),
});

// Improved navigation function with retry mechanism
const navigateToNotification = (title, message, data) => {
  DLogger.log('NAV_ATTEMPT', {
    title,
    locationType: data?.locationType,
    locationName: data?.locationName,
    dataKeys: Object.keys(data || {}),
  });

  console.log('⭐ NAVIGATION ATTEMPT with data:', {
    title,
    message,
    locationType: data?.locationType,
    locationName: data?.locationName,
    dataKeys: Object.keys(data || {}),
  });

  const maxAttempts = 5;
  let attempts = 0;

  const attemptNavigation = () => {
    attempts++;
    DLogger.log('NAV_TRY', {attempt: attempts, maxAttempts, hasRef: !!navigationRef.current});
    console.log(`Navigation attempt ${attempts}/${maxAttempts}`);

    if (!navigationRef.current) {
      console.log('Navigation ref not available');
      return false;
    }

    try {
      const currentRoute = navigationRef.current.getCurrentRoute();
      console.log('Current route:', currentRoute?.name);

      // Tips is in the RootStack — navigate directly from any screen.
      navigationRef.current.navigate('Tips', {
        notificationData: {title, message, ...data},
      });
      DLogger.log('NAV_SUCCESS', {attempt: attempts, route: 'Tips', title}, true);
      console.log('Navigation to Tips completed');
      return true;
    } catch (error) {
      DLogger.log('NAV_ERROR', {attempt: attempts, error: String(error?.message ?? error)}, true);
      console.error('Navigation error:', error);
      return false;
    }
  };

  if (attemptNavigation()) {
    return;
  }

  const retryInterval = setInterval(() => {
    if (attempts >= maxAttempts || attemptNavigation()) {
      clearInterval(retryInterval);
      if (attempts >= maxAttempts) {
        DLogger.log('NAV_EXHAUSTED', {maxAttempts, title}, true);
        console.error('Failed to navigate after maximum attempts');
      }
    }
  }, 800);
};

// Same retry-for-cold-start shape as navigateToNotification above, but for
// the local "Weekly Reflection" reminder (scheduled in
// ReminderSettingsScreen.tsx with userInfo: {type: 'weekly_reflection'}).
// Local notifications (unlike the FCM ones above) all arrive through
// PushNotification.configure's single onNotification callback below — both
// on tap while running and, via popInitialNotification, on cold launch —
// so navigationRef.current may not be mounted yet the first time this runs.
const navigateToWeeklyReflection = () => {
  const maxAttempts = 5;
  let attempts = 0;

  const attemptNavigation = () => {
    attempts++;
    DLogger.log('WEEKLY_REFLECTION_NAV_TRY', {attempt: attempts, maxAttempts, hasRef: !!navigationRef.current});

    if (!navigationRef.current) {
      return false;
    }

    try {
      navigationRef.current.navigate('WeeklyReflection');
      DLogger.log('WEEKLY_REFLECTION_NAV_SUCCESS', {attempt: attempts}, true);
      return true;
    } catch (error) {
      DLogger.log('WEEKLY_REFLECTION_NAV_ERROR', {attempt: attempts, error: String(error?.message ?? error)}, true);
      return false;
    }
  };

  if (attemptNavigation()) {
    return;
  }

  const retryInterval = setInterval(() => {
    if (attempts >= maxAttempts || attemptNavigation()) {
      clearInterval(retryInterval);
      if (attempts >= maxAttempts) {
        DLogger.log('WEEKLY_REFLECTION_NAV_EXHAUSTED', {maxAttempts}, true);
      }
    }
  }, 800);
};

// Enable comprehensive notification logging
const enableNotificationLogging = () => {
  messaging().onTokenRefresh(token => {
    DLogger.log('FCM_TOKEN_REFRESH', {tokenPrefix: token?.substring(0, 16)});
    console.log('FCM token refreshed:', token);
  });

  // Handle app opened by tapping a background notification
  messaging().onNotificationOpenedApp(message => {
    const {data, notification} = message;
    const title = data?.title || notification?.title || 'New Notification';
    const body = data?.message || data?.body || notification?.body || '';
    DLogger.log('FCM_APP_OPENED_FROM_NOTIFICATION', {title, hasData: !!data, hasNotif: !!notification}, true);
    DLogger.updateState({lastNotificationTapped: {timestamp: new Date().toISOString(), title}});
    console.log('App opened via notification:', message);
    GeofenceService.clearPendingNotification();
    navigateToNotification(title, body, {
      ...data,
      tipDetail: body,
      tipCategory: data?.locationType || 'Tip',
    });
  });

  // Handle app launched from killed state by tapping a notification
  messaging()
    .getInitialNotification()
    .then(message => {
      if (message) {
        const {data, notification} = message;
        const title = data?.title || notification?.title || 'New Notification';
        const body = data?.message || data?.body || notification?.body || '';
        DLogger.log('FCM_INITIAL_NOTIFICATION', {title, hasData: !!data, hasNotif: !!notification}, true);
        DLogger.updateState({lastNotificationTapped: {timestamp: new Date().toISOString(), title}});
        console.log('App launched via notification:', message);
        GeofenceService.clearPendingNotification();
        setTimeout(() => {
          navigateToNotification(title, body, {
            ...data,
            tipDetail: body,
            tipCategory: data?.locationType || 'Tip',
          });
        }, 1000);
      } else {
        DLogger.log('FCM_INITIAL_NOTIFICATION_NONE', {});
      }
    });
};

enableNotificationLogging();

console.log('🔔 Registering FCM message handlers...');
DLogger.log('FCM_HANDLER_REGISTRATION_START', {platform: Platform.OS});

// Register notifee background event handler
notifee.onBackgroundEvent(async ({type, detail}) => {
  DLogger.log('NOTIFEE_BG_EVENT', {
    type,
    notifId: detail.notification?.id,
    title: detail.notification?.title,
    dataType: detail.notification?.data?.type,
  }, true);
  console.log('📲 Notifee background event:', type, detail.notification?.id);

  if (type === 3 /* EventType.PRESS */ && detail.notification?.data) {
    const d = detail.notification.data;
    if (d.type === 'recording') {return;}
    const title = d.title || 'New Notification';
    const body = d.message || d.body || '';
    DLogger.log('NOTIFEE_BG_TAP', {title, body: body.substring(0, 60)}, true);
    DLogger.updateState({lastNotificationTapped: {timestamp: new Date().toISOString(), title}});
    console.log('📲 Notifee background press:', {title, body});
    GeofenceService.clearPendingNotification();
    navigateToNotification(title, body, {
      ...d,
      tipDetail: body,
      tipCategory: d.locationType || 'Tip',
    });
  }
});

// Handle foreground notifee notification taps
notifee.onForegroundEvent(({type, detail}) => {
  DLogger.log('NOTIFEE_FG_EVENT', {
    type,
    notifId: detail.notification?.id,
    title: detail.notification?.title,
    dataType: detail.notification?.data?.type,
  }, true);

  if (type === 3 /* EventType.PRESS */ && detail.notification?.data) {
    const d = detail.notification.data;
    if (d.type === 'recording') {return;}
    const title = d.title || 'New Notification';
    const body = d.message || d.body || '';
    DLogger.log('NOTIFEE_FG_TAP', {title, body: body.substring(0, 60)}, true);
    DLogger.updateState({lastNotificationTapped: {timestamp: new Date().toISOString(), title}});
    console.log('📲 Notifee foreground press:', {title, body});
    GeofenceService.clearPendingNotification();
    navigateToNotification(title, body, {
      ...d,
      tipDetail: body,
      tipCategory: d.locationType || 'Tip',
    });
  }
});

// Enhanced background message handler
messaging().setBackgroundMessageHandler(async remoteMessage => {
  // iOS: the backend sends a proper notification+apns payload so APNs already
  // displayed the banner. Calling notifee.displayNotification here would
  // produce a duplicate. Tap navigation is handled by onNotificationOpenedApp
  // and getInitialNotification. Return early and let APNs own display.
  if (Platform.OS === 'ios') {
    DLogger.log('FCM_BG_MESSAGE_IOS_SKIP', {
      title: remoteMessage.data?.title,
      hasNotification: !!remoteMessage.notification,
    }, true);
    return;
  }

  const title =
    remoteMessage.data?.title ||
    remoteMessage.notification?.title ||
    'New notification';
  const message =
    remoteMessage.data?.message ||
    remoteMessage.data?.body ||
    remoteMessage.notification?.body ||
    'You have a new notification';

  DLogger.log('FCM_BG_MESSAGE_RECEIVED', {
    title,
    hasNotificationField: !!remoteMessage.notification,
    hasDataField: !!remoteMessage.data,
    dataKeys: Object.keys(remoteMessage.data || {}),
    hasTips: !!remoteMessage.data?.tips,
  }, true);
  DLogger.updateState({
    lastNotificationReceived: {timestamp: new Date().toISOString(), title, source: 'fcm_background'},
  });

  console.log('📩 Background message received:', remoteMessage);

  if (remoteMessage.notification) {
    DLogger.log('FCM_BG_ANDROID_SKIP_OS_NOTIFICATION', {
      title,
      messageId: remoteMessage.messageId,
      source: 'fcm_background',
      reason: 'Android system displays notification payloads while app is backgrounded',
    }, true);
    return;
  }

  const enhancedData = {
    ...remoteMessage.data,
    title,
    message,
    _receivedAt: new Date().toISOString(),
    _isBackground: 'true',
  };

  let channelId;
  try {
    channelId = await notifee.createChannel({
      id: 'location-tips',
      name: 'Location Tips',
      importance: AndroidImportance.HIGH,
    });
    DLogger.log('NOTIFEE_CHANNEL_CREATED', {channelId});
  } catch (chanErr) {
    DLogger.log('NOTIFEE_CHANNEL_ERROR', {error: String(chanErr?.message)}, true);
    channelId = 'location-tips';
  }

  DLogger.log('NOTIFEE_DISPLAY_ATTEMPT', {title, channelId, appState: 'background'}, true);
  try {
    const shouldDisplay = await shouldShowNotificationEvent({
      source: 'fcm_background',
      title,
      body: message,
      messageId: remoteMessage.messageId,
      eventId: remoteMessage.data?.eventId,
      idempotencyKey: remoteMessage.data?.idempotencyKey,
      locationId: remoteMessage.data?.locationId,
      locationType: remoteMessage.data?.locationType,
      locationName: remoteMessage.data?.locationName,
    });
    if (!shouldDisplay) {
      DLogger.log('NOTIFEE_DISPLAY_SUPPRESSED_DUPLICATE', {
        title,
        source: 'fcm_background',
        locationId: remoteMessage.data?.locationId,
        eventId: remoteMessage.data?.eventId,
        idempotencyKey: remoteMessage.data?.idempotencyKey,
      }, true);
      return;
    }
    await notifee.displayNotification({
      title,
      body: message,
      data: enhancedData,
      android: {
        channelId,
        importance: AndroidImportance.HIGH,
        pressAction: {id: 'default'},
      },
    });
    DLogger.log('NOTIFEE_DISPLAY_SUCCESS', {title, channelId}, true);
    DLogger.updateState({
      lastNotificationDisplayed: {timestamp: new Date().toISOString(), title},
    });
  } catch (displayErr) {
    DLogger.log('NOTIFEE_DISPLAY_ERROR', {title, error: String(displayErr?.message), channelId}, true);
    console.error('📩 notifee.displayNotification failed:', displayErr);
  }
});

// Foreground notification handling
console.log('🔔 Registering foreground message handler...');
messaging().onMessage(async remoteMessage => {
  const title =
    remoteMessage.data?.title ||
    remoteMessage.notification?.title ||
    'New notification';
  const message =
    remoteMessage.data?.message ||
    remoteMessage.data?.body ||
    remoteMessage.notification?.body ||
    'You have a new notification';

  DLogger.log('FCM_FG_MESSAGE_RECEIVED', {
    title,
    hasNotificationField: !!remoteMessage.notification,
    hasDataField: !!remoteMessage.data,
    hasTips: !!remoteMessage.data?.tips,
  }, true);
  DLogger.updateState({
    lastNotificationReceived: {timestamp: new Date().toISOString(), title, source: 'fcm_foreground'},
  });

  console.log('📩 Foreground message received:', remoteMessage);

  const enhancedData = {
    ...remoteMessage.data,
    title,
    message,
    _receivedAt: new Date().toISOString(),
    _isForeground: 'true',
  };

  let channelId;
  try {
    channelId = await notifee.createChannel({
      id: 'location-tips',
      name: 'Location Tips',
      importance: AndroidImportance.HIGH,
    });
  } catch (_) {
    channelId = 'location-tips';
  }

  DLogger.log('NOTIFEE_FG_DISPLAY_ATTEMPT', {title, channelId}, true);
  try {
    const shouldDisplay = await shouldShowNotificationEvent({
      source: 'fcm_foreground',
      title,
      body: message,
      messageId: remoteMessage.messageId,
      eventId: remoteMessage.data?.eventId,
      idempotencyKey: remoteMessage.data?.idempotencyKey,
      locationId: remoteMessage.data?.locationId,
      locationType: remoteMessage.data?.locationType,
      locationName: remoteMessage.data?.locationName,
    });
    if (!shouldDisplay) {
      DLogger.log('NOTIFEE_FG_DISPLAY_SUPPRESSED_DUPLICATE', {
        title,
        source: 'fcm_foreground',
        locationId: remoteMessage.data?.locationId,
        eventId: remoteMessage.data?.eventId,
        idempotencyKey: remoteMessage.data?.idempotencyKey,
      }, true);
      return;
    }
    await notifee.displayNotification({
      title,
      body: message,
      data: enhancedData,
      android: {
        channelId,
        importance: AndroidImportance.HIGH,
        pressAction: {id: 'default'},
      },
      ios: {
        sound: 'default',
        foregroundPresentationOptions: {
          alert: true,
          badge: true,
          sound: true,
        },
      },
    });
    DLogger.log('NOTIFEE_FG_DISPLAY_SUCCESS', {title}, true);
    DLogger.updateState({
      lastNotificationDisplayed: {timestamp: new Date().toISOString(), title},
    });
  } catch (displayErr) {
    DLogger.log('NOTIFEE_FG_DISPLAY_ERROR', {title, error: String(displayErr?.message)}, true);
    console.error('📩 notifee fg displayNotification failed:', displayErr);
  }
});

// Request permissions explicitly for iOS
if (Platform.OS === 'ios') {
  messaging()
    .requestPermission()
    .then(authStatus => {
      DLogger.log('IOS_FCM_PERMISSION', {authStatus});
      console.log('iOS notification permission status:', authStatus);
    });
}

// Create notification channels
console.log('📱 Setting up notification channels...');

PushNotification.channelExists('location-tips', exists => {
  if (!exists) {
    PushNotification.createChannel(
      {
        channelId: 'location-tips',
        channelName: 'Location Tips',
        channelDescription: 'Notifications for location updates',
        importance: 4,
        vibrate: true,
      },
      created => {
        DLogger.log('PN_CHANNEL_CREATED', {channelId: 'location-tips', created});
        console.log(`Main channel created: ${created}`);
      },
    );
  } else {
    DLogger.log('PN_CHANNEL_EXISTS', {channelId: 'location-tips'});
    console.log('Main channel already exists');
  }
});

PushNotification.channelExists('app-reminders', exists => {
  if (!exists) {
    PushNotification.createChannel(
      {
        channelId: 'app-reminders',
        channelName: 'App Reminders',
        channelDescription: 'Reminders to open the app',
        importance: 4,
        vibrate: true,
      },
      created => console.log(`Reminders channel created: ${created}`),
    );
  } else {
    console.log('Reminders channel already exists');
  }
});

PushNotification.configure({
  onRegister: function (token) {
    DLogger.log('PN_REGISTER', {tokenType: token.os, tokenPrefix: token.token?.substring(0, 16)});
    console.log('PushNotification TOKEN:', token);
  },

  onNotification: function (notification) {
    // Local notifications (scheduled via PushNotification.localNotificationSchedule,
    // e.g. ReminderSettingsScreen's reminders) all arrive here — both on tap
    // and, via popInitialNotification below, on cold launch. FCM remote
    // notifications are handled separately by messaging().onNotificationOpenedApp()
    // and messaging().getInitialNotification() above, to avoid double navigation.
    if (notification?.userInfo?.type === 'weekly_reflection') {
      DLogger.log('WEEKLY_REFLECTION_NOTIFICATION_TAPPED', {}, true);
      navigateToWeeklyReflection();
    }
    notification.finish && notification.finish();
  },

  permissions: {
    alert: true,
    badge: true,
    sound: true,
  },

  popInitialNotification: true,
  requestPermissions: true,
});

// Required by notifee to display foreground service notifications on Android.
notifee.registerForegroundService(() => new Promise(() => {}));

AppRegistry.registerComponent(appName, () => App);
