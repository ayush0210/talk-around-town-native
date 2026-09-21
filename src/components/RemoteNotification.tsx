import React, {useEffect, useContext, useRef} from 'react';
import messaging from '@react-native-firebase/messaging';
import notifee from '@notifee/react-native';
import {AuthContext, AuthContextType} from '../context/AuthContext';
import {Alert, Linking, Platform} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {BASE_URL} from '../config';
import DLogger from '../diagnostics/DiagnosticsLogger';

const RemoteNotification: React.FC = () => {
  const {userInfo} = useContext<AuthContextType>(AuthContext);
  const isAuthenticatedRef = useRef(false);
  const setupCompleted = useRef(false);

  // Keep DLogger's user context in sync with auth state
  useEffect(() => {
    if (userInfo?.access_token) {
      const userId = userInfo?.id ?? userInfo?.user?.id ?? null;
      DLogger.setUser(userId ? String(userId) : null, userInfo.access_token);
      DLogger.log('USER_CONTEXT_SET', {hasUserId: !!userId, hasToken: true});
    } else {
      DLogger.setUser(null, null);
    }
  }, [userInfo?.access_token, userInfo?.id, userInfo?.user?.id]);

  const verifyAuth = async (token: string) => {
    DLogger.log('AUTH_VERIFY_START', {tokenPrefix: token.substring(0, 16)});
    try {
      console.log('[RemoteNotification] Verifying auth token...');
      const response = await fetch(`${BASE_URL}/api/auth/verify`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
      });
      const ok = response.ok;
      DLogger.log(ok ? 'AUTH_VERIFY_SUCCESS' : 'AUTH_VERIFY_FAIL', {httpStatus: response.status});
      console.log('[RemoteNotification] Auth verification response:', ok);
      isAuthenticatedRef.current = ok;
      return ok;
    } catch (error: any) {
      DLogger.log('AUTH_VERIFY_ERROR', {error: String(error?.message)});
      console.error('[RemoteNotification] Auth verification error:', error);
      isAuthenticatedRef.current = false;
      return false;
    }
  };

  const setupFCM = async () => {
    DLogger.log('FCM_SETUP_START', {platform: Platform.OS});
    try {
      console.log('[RemoteNotification] Setting up FCM...');
      const token = await messaging().getToken();
      DLogger.log('FCM_TOKEN_OBTAINED', {
        tokenPrefix: token?.substring(0, 20),
        tokenLength: token?.length,
        platform: Platform.OS,
      }, true);
      console.log('[RemoteNotification] FCM token obtained:', token?.substring(0, 20) + '...');
      await DLogger.updateState({fcmToken: token});

      if (userInfo?.access_token && token) {
        DLogger.log('FCM_TOKEN_SENDING_TO_SERVER', {platform: Platform.OS});
        console.log('[RemoteNotification] Sending FCM token to server...');
        const response = await fetch(`${BASE_URL}/api/auth/token`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${userInfo.access_token}`,
          },
          body: JSON.stringify({token, platform: Platform.OS}),
        });
        const responseData = await response.json();
        DLogger.log(
          response.ok ? 'FCM_TOKEN_SERVER_SUCCESS' : 'FCM_TOKEN_SERVER_FAIL',
          {httpStatus: response.status, response: responseData},
          true,
        );
        console.log('[RemoteNotification] Server response:', response.ok, responseData);
        if (!response.ok) {throw new Error('Failed to update token on server');}
      } else {
        DLogger.log('FCM_TOKEN_SKIP_SERVER', {hasAccessToken: !!userInfo?.access_token, hasToken: !!token});
        console.log('[RemoteNotification] Missing access_token or FCM token, skipping server update');
      }
      return token;
    } catch (error: any) {
      DLogger.log('FCM_SETUP_ERROR', {error: String(error?.message)}, true);
      console.error('[RemoteNotification] Error setting up FCM:', error);
      return null;
    }
  };

  useEffect(() => {
    const setup = async () => {
      DLogger.log('SETUP_CHECK', {
        hasToken: !!userInfo?.access_token,
        setupCompleted: setupCompleted.current,
      });
      console.log('[RemoteNotification] Setup check - access_token:', !!userInfo?.access_token, 'setupCompleted:', setupCompleted.current);
      if (!userInfo?.access_token || setupCompleted.current) {
        DLogger.log('SETUP_SKIP', {
          reason: !userInfo?.access_token ? 'no_token' : 'already_completed',
        });
        console.log('[RemoteNotification] Skipping setup - no token or already completed');
        return;
      }

      setupCompleted.current = true;

      try {
        DLogger.log('SETUP_START', {platform: Platform.OS}, true);

        const isValid = await verifyAuth(userInfo.access_token);
        if (!isValid) {
          DLogger.log('SETUP_ABORT_AUTH_FAIL', {});
          console.log('[RemoteNotification] Auth verification failed, skipping setup');
          setupCompleted.current = false;
          return;
        }

        DLogger.log('FCM_PERMISSION_REQUEST_START', {platform: Platform.OS});
        const authStatus = await messaging().requestPermission();
        DLogger.log('FCM_PERMISSION_RESULT', {authStatus, platform: Platform.OS}, true);
        if (authStatus !== messaging.AuthorizationStatus.AUTHORIZED) {
          DLogger.log('SETUP_ABORT_NO_FCM_PERMISSION', {authStatus}, true);
          console.log('[RemoteNotification] FCM permission not granted');
          setupCompleted.current = false;
          return;
        }

        await setupFCM();

        // On Android, prompt once to disable battery optimization
        if (Platform.OS === 'android') {
          const prompted = await AsyncStorage.getItem('batteryOptimizationPrompted');
          DLogger.log('BATTERY_OPT_PROMPT_CHECK', {alreadyPrompted: !!prompted});
          if (!prompted) {
            await AsyncStorage.setItem('batteryOptimizationPrompted', 'true');
            DLogger.log('BATTERY_OPT_PROMPT_SHOWN', {});
            Alert.alert(
              'Enable Background Notifications',
              'To receive tips while ENACT is in the background, please set battery usage to "Unrestricted":\n\nSettings → Apps → ENACT → Battery → Unrestricted',
              [
                {text: 'Later', style: 'cancel'},
                {
                  text: 'Open Settings',
                  onPress: () => {
                    DLogger.log('BATTERY_OPT_SETTINGS_OPENED', {});
                    Linking.openSettings();
                  },
                },
              ],
            );
          }
        }

        // Native GeofencingClient (Android) / CLLocationManager (iOS) handles all
        // location-based notifications on both platforms — no JS polling or
        // BackgroundFetch needed here.
        DLogger.log('POLLING_SKIPPED_NATIVE_GEOFENCE', {platform: Platform.OS});
      } catch (error: any) {
        DLogger.log('SETUP_ERROR', {error: String(error?.message)}, true);
        console.error('[RemoteNotification] Setup error:', error);
        setupCompleted.current = false;
      }
    };

    if (userInfo?.access_token) {setup();}
  }, [userInfo?.access_token]);

  return null;
};

export default RemoteNotification;
