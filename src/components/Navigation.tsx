import React, {useCallback, useContext, useEffect} from 'react';
import {AppState, Platform, StatusBar, View} from 'react-native';
import {
  NavigationContainer,
  NavigationContainerRef,
  LinkingOptions,
} from '@react-navigation/native';
import {createNativeStackNavigator} from '@react-navigation/native-stack';
import {createBottomTabNavigator} from '@react-navigation/bottom-tabs';
import Ionicons from 'react-native-vector-icons/Ionicons';
import {AuthContext, AuthContextType} from '../context/AuthContext';
import {navigationRef} from '../ref/NavigationRef';
import RemoteNotification from '../components/RemoteNotification';
import ResetPasswordScreen from '../screens/ResetPasswordScreen';
import DashboardScreen from '../screens/Assistant/DashboardScreen';
// Screens
import SplashScreen from '../screens/SplashScreen';
import LoginScreen from '../screens/LoginScreen';
import RegisterScreen from '../screens/RegisterScreen';
import HomeScreen from '../screens/HomeScreen';
import MainScreen from '../screens/MainScreen';
// import AssistantScreen from '../screens/Assistant/MainScreen';
import ForgotPasswordScreen from '../screens/ForgotPasswordScreen';
import LocationListScreen from '../screens/LocationList';
import SettingsScreen from '../screens/SettingsScreen'; // Import SettingsScreen
import {Location, LocationDetail} from '../types';
import AboutScreen from '../screens/AboutScreen';
import ChangePasswordScreen from '../screens/ChangePasswordScreen';
import ReminderSettingsScreen from '../screens/ReminderSettingsScreen';
import Tips from '../screens/TipsScreen';
import ContentSelectionScreen from '../ContentSelectionScreen';
import CustomTabBar from './CustomTabBar';
import {CopilotProvider, useCopilot} from 'react-native-copilot';
import DiagnosticsScreen from '../screens/DiagnosticsScreen';
import PersonalizationMockupScreen from '../screens/PersonalizationMockupScreen';
import GeofenceService from '../services/GeofenceService';

// Types
export type RootStackParamList = {
  Splash: undefined;
  About: undefined;
  Auth: undefined;
  Main: undefined;
  LocationList: {
    locations: Location[];
    details: LocationDetail[];
  };
  Settings: undefined;
  ChangePassword: undefined;
  Dashboard: undefined;
  ReminderSettings: undefined;
  ContentSelection: undefined;
  Tips: {
    notificationData?: {
      title: string;
      message: string;
      tipDetail?: string;
      tipCategory?: string;
      tipImage?: string;
    };
  };
  Diagnostics: undefined;
  PersonalizationMockup: undefined;
};

type AuthStackParamList = {
  Login: undefined;
  Register: undefined;
  ForgotPassword: undefined;
  ResetPassword: {token: string};
};

type MainTabParamList = {
  Home: undefined;
  Assistant: undefined;
  Settings: undefined;
};

// Linking configuration
const linking: LinkingOptions<RootStackParamList> = {
  prefixes: ['talkaroundtown://', 'https://talkaroundtown.com'],
  config: {
    screens: {
      Auth: {
        screens: {
          Login: 'login',
          ForgotPassword: 'forgot-password',
          Register: 'register',
          ResetPassword: 'reset-password/:token',
        },
      },
      Main: {
        screens: {
          Home: 'home',
          Assistant: 'assistant',
        },
      },
      LocationList: 'locations',
      Settings: 'settings',
      About: 'about',
      ChangePassword: 'change-password',
      Dashboard: 'dashboard',
      Tips: 'tips',
    },
  },
};

// Navigators
const RootStack = createNativeStackNavigator<RootStackParamList>();
const AuthStack = createNativeStackNavigator<AuthStackParamList>();
const MainTab = createBottomTabNavigator<MainTabParamList>();

const smoothStackOptions = {
  headerShown: false,
  animation: 'slide_from_right' as const,
  animationDuration: Platform.OS === 'android' ? 220 : undefined,
};

// Icon configuration
const getIconName = (routeName: string, focused: boolean): string => {
  switch (routeName) {
    case 'Home':
      return focused ? 'home' : 'home-outline';
    case 'Assistant':
      return focused ? 'chatbubbles' : 'chatbubbles-outline';
    case 'LocationList':
      return focused ? 'list' : 'list-outline';
    case 'Settings':
      return focused ? 'settings' : 'settings-outline'; // Add this for Settings
    default:
      return 'alert-circle';
  }
};

// Wrapper component
const ScreenWithNotification: React.FC<{children: React.ReactNode}> = ({
  children,
}) => (
  <View style={{flex: 1}}>
    {children}
    <RemoteNotification />
  </View>
);

// Tab Navigator
const TabNavigator = () => (
  <ScreenWithNotification>
    <MainTab.Navigator
      screenOptions={{headerShown: false}}
      // Completely hide the tab bar
      tabBar={() => null}>
      <MainTab.Screen name="Home" component={MainScreen} />
      <MainTab.Screen name="Settings" component={SettingsScreen} />
    </MainTab.Navigator>
  </ScreenWithNotification>
);

// Auth Navigator
const AuthNavigator = () => (
  <ScreenWithNotification>
    <AuthStack.Navigator screenOptions={smoothStackOptions}>
      <AuthStack.Screen name="Login" component={LoginScreen} />
      <AuthStack.Screen
        name="ForgotPassword"
        component={ForgotPasswordScreen}
      />
      <AuthStack.Screen name="ResetPassword" component={ResetPasswordScreen} />
      <AuthStack.Screen name="Register" component={RegisterScreen} />
    </AuthStack.Navigator>
  </ScreenWithNotification>
);

// Root Navigator - Split the rendering logic to avoid whitespace issues
const RootNavigator = () => {
  const {userInfo, splashLoading, isAdmin} =
    useContext<AuthContextType>(AuthContext);

  // Consume a tip notification stored by native code while JS was not running.
  // Runs after auth is confirmed so the authenticated stack (with Tips) is mounted.
  const consumePendingNotification = useCallback(async () => {
    if (splashLoading || !userInfo.access_token) return;
    try {
      const pending = await GeofenceService.getPendingNotification();
      if (!pending) return;
      GeofenceService.clearPendingNotification();
      let tips: any[] = [];
      try { tips = JSON.parse(pending.tips); } catch (_) {}
      (navigationRef.current as any)?.navigate('Tips', {
        notificationData: {
          title: pending.title,
          message: pending.body,
          notificationType: pending.notificationType,
          locationId: pending.locationId,
          tipDetail: pending.body,
          tipCategory: pending.locationType || 'Tip',
          locationName: pending.locationName,
          tips,
          generatedTipMetadata: pending.generatedTipMetadata,
        },
      });
    } catch (_) {}
  }, [splashLoading, userInfo.access_token]);

  // Fires once auth loading completes (handles killed → foreground via notification tap)
  useEffect(() => {
    consumePendingNotification();
    GeofenceService.reconcilePermissions(userInfo.access_token).catch(() => {});
  }, [consumePendingNotification]);

  // Fires on every foreground transition (handles background → foreground)
  useEffect(() => {
    const sub = AppState.addEventListener('change', state => {
      if (state === 'active') {
        consumePendingNotification();
        GeofenceService.reconcilePermissions(userInfo.access_token).catch(() => {});
      }
    });
    return () => sub.remove();
  }, [consumePendingNotification]);

  // Render different navigator configurations based on app state
  if (splashLoading) {
    return (
      <RootStack.Navigator screenOptions={smoothStackOptions}>
        <RootStack.Screen name="Splash" component={SplashScreen} />
      </RootStack.Navigator>
    );
  }

  if (userInfo.access_token) {
    return (
      <RootStack.Navigator screenOptions={smoothStackOptions}>
        <RootStack.Screen name="Main" component={TabNavigator} />
        <RootStack.Screen name="LocationList" component={LocationListScreen} />
        <RootStack.Screen name="Settings" component={SettingsScreen} />
        <RootStack.Screen name="About" component={AboutScreen} />
        <RootStack.Screen
          name="ChangePassword"
          component={ChangePasswordScreen}
        />
        <RootStack.Screen
          name="ContentSelection"
          component={ContentSelectionScreen}
        />
        <RootStack.Screen
          name="ReminderSettings"
          component={ReminderSettingsScreen}
          options={{headerShown: false}}
        />
        {/* Tips screen is now defined here as a stack screen, not a tab */}
        <RootStack.Screen
          name="Tips"
          component={Tips}
          options={{headerShown: false}}
        />
        {/* Only include Dashboard in routes if user is admin */}
        {isAdmin && (
          <RootStack.Screen name="Dashboard" component={DashboardScreen} />
        )}
        <RootStack.Screen
          name="Diagnostics"
          component={DiagnosticsScreen}
          options={{headerShown: false}}
        />
        <RootStack.Screen
          name="PersonalizationMockup"
          component={PersonalizationMockupScreen}
          options={{headerShown: false}}
        />
      </RootStack.Navigator>
    );
  }

  return (
    <RootStack.Navigator screenOptions={smoothStackOptions}>
      <RootStack.Screen name="Auth" component={AuthNavigator} />
    </RootStack.Navigator>
  );
};

// Main Navigation Component
const Navigation = () => {
  return (
    <NavigationContainer
      ref={
        navigationRef as React.RefObject<
          NavigationContainerRef<RootStackParamList>
        >
      }
      linking={linking}
      fallback={<SplashScreen />}>
      <RootNavigator />
    </NavigationContainer>
  );
};

export default Navigation;
