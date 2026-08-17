import {Alert, Linking, PermissionsAndroid, Platform} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Geolocation from '@react-native-community/geolocation';
import DLogger from '../diagnostics/DiagnosticsLogger';

const PROMPTED_KEY = 'saved_location_permission_explained_at';
const ONE_DAY_MS = 24 * 60 * 60 * 1000;

const EXPLANATION =
  'ENACT uses saved locations to send activity suggestions when you arrive at places like home, school, or a park. To make this work reliably, please choose "Allow all the time" / "Always Allow" for location access. If you choose "Only while using the app," ENACT may not be able to send reminders when the app is closed.';

export type SavedLocationPermissionState =
  | 'not_asked'
  | 'while_in_use'
  | 'always'
  | 'denied'
  | 'permanently_denied'
  | 'unavailable';

const shouldThrottleExplanation = async () => {
  const last = Number(await AsyncStorage.getItem(PROMPTED_KEY));
  return Number.isFinite(last) && Date.now() - last < ONE_DAY_MS;
};

const markExplained = () =>
  AsyncStorage.setItem(PROMPTED_KEY, String(Date.now())).catch(() => {});

const showExplanation = () =>
  new Promise<boolean>(resolve => {
    Alert.alert('Enable Saved-Location Reminders', EXPLANATION, [
      {text: 'Not Now', style: 'cancel', onPress: () => resolve(false)},
      {text: 'Continue', onPress: () => resolve(true)},
    ]);
  });

const showSettingsPrompt = (message: string) =>
  new Promise<boolean>(resolve => {
    Alert.alert('Update Location Access', message, [
      {text: 'Not Now', style: 'cancel', onPress: () => resolve(false)},
      {
        text: 'Open Settings',
        onPress: () => {
          Linking.openSettings();
          resolve(true);
        },
      },
    ]);
  });

export const checkSavedLocationPermissionState =
  async (): Promise<SavedLocationPermissionState> => {
    if (Platform.OS === 'android') {
      const fine = await PermissionsAndroid.check(
        PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION,
      );
      if (!fine) {
        return 'not_asked';
      }
      if (Platform.Version < 29) {
        return 'always';
      }
      const background = await PermissionsAndroid.check(
        PermissionsAndroid.PERMISSIONS.ACCESS_BACKGROUND_LOCATION,
      );
      return background ? 'always' : 'while_in_use';
    }

    if (Platform.OS === 'ios') {
      return 'unavailable';
    }

    return 'unavailable';
  };

export const requestSavedLocationPermissions = async (
  options: {forceExplanation?: boolean; source?: string} = {},
): Promise<boolean> => {
  const source = options.source ?? 'unknown';
  DLogger.log('LOCATION_PERMISSION_FLOW_START', {source, platform: Platform.OS}, true);

  if (!options.forceExplanation && (await shouldThrottleExplanation())) {
    DLogger.log('LOCATION_PERMISSION_EXPLANATION_THROTTLED', {source});
    return false;
  }

  await markExplained();
  const proceed = await showExplanation();
  if (!proceed) {
    DLogger.log('LOCATION_PERMISSION_EXPLANATION_CANCELLED', {source});
    return false;
  }

  if (Platform.OS === 'android') {
    const fine = await PermissionsAndroid.request(
      PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION,
      {
        title: 'Location Access',
        message:
          'ENACT uses location to recognize when you arrive at saved places and send relevant activity suggestions.',
        buttonNegative: 'Not Now',
        buttonPositive: 'Continue',
      },
    );

    if (fine === PermissionsAndroid.RESULTS.NEVER_ASK_AGAIN) {
      await showSettingsPrompt(
        'Location access is turned off for ENACT. Open Settings, choose Location, and enable "Allow all the time" to receive saved-location reminders.',
      );
      return false;
    }
    if (fine !== PermissionsAndroid.RESULTS.GRANTED) {
      DLogger.log('LOCATION_PERMISSION_FINE_DENIED', {source, fine}, true);
      return false;
    }

    if (Platform.Version < 29) {
      return true;
    }

    if (Platform.Version >= 31) {
      const background = await PermissionsAndroid.check(
        PermissionsAndroid.PERMISSIONS.ACCESS_BACKGROUND_LOCATION,
      );
      if (background) {
        return true;
      }
      await showSettingsPrompt(
        'Android requires this change in Settings. Choose Permissions, then Location, then "Allow all the time" so ENACT can send reminders when the app is closed.',
      );
      return false;
    }

    const background = await PermissionsAndroid.request(
      PermissionsAndroid.PERMISSIONS.ACCESS_BACKGROUND_LOCATION,
      {
        title: 'Background Location',
        message:
          'Choose "Allow all the time" so ENACT can send saved-location reminders when the app is closed.',
        buttonNegative: 'Not Now',
        buttonPositive: 'Continue',
      },
    );

    DLogger.log('LOCATION_PERMISSION_BACKGROUND_RESULT', {
      source,
      background,
    }, true);
    return background === PermissionsAndroid.RESULTS.GRANTED;
  }

  if (Platform.OS === 'ios') {
    return new Promise(resolve => {
      Geolocation.requestAuthorization(
        () => resolve(true),
        async () => {
          await showSettingsPrompt(
            'If iOS only offered "While Using the App," open Settings and set ENACT location access to "Always" to receive saved-location reminders in the background.',
          );
          resolve(false);
        },
      );
    });
  }

  return false;
};
