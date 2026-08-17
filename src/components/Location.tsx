import React, {useContext} from 'react';
import {PermissionsAndroid, Platform, Alert} from 'react-native';

import Geolocation from '@react-native-community/geolocation';
// import {AuthContext} from '../context/AuthContext';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { BASE_URL } from '../config';
import DLogger from '../diagnostics/DiagnosticsLogger';

const fetchLocationAndSendData = async () => {
  try {
    const userInfo = await AsyncStorage.getItem('userInfo');
    if (!userInfo) {
      console.log('No user info found');
      return;
    }
    const access_token = JSON.parse(userInfo || '{}').access_token;
    if (Platform.OS === 'android') {
      const granted = await PermissionsAndroid.check(
        PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION,
      );
      if (!granted) {
        DLogger.log('FETCH_LOCATION_SKIP_NO_FINE_PERMISSION');
        return;
      }
    }
    Geolocation.getCurrentPosition(
      async position => {
        // console.log(position);
        const {latitude, longitude} = position.coords;
        console.log(latitude, longitude);
        try {
          const response = await fetch(`${BASE_URL}/endpoint`, {
            method: 'POST',
            headers: {
              Accept: 'application/json',
              'Content-Type': 'application/json',
              Authorization: `Bearer ${access_token}`,
            },
            body: JSON.stringify({
              latitude,
              longitude,
            }),
          });
          // const jsonResponse = await response.json();
          console.log('Data sent to server:', response.status);
        } catch (error) {
          console.error('Error sending location data:', error);
        }
      },
      error => {
        Alert.alert('Error', 'Unable to fetch location in Loc component');
        console.log(error);
      },
      {enableHighAccuracy: false, timeout: 60000, maximumAge: 0},
    );
  } catch (error) {
    console.error('Error fetching location:', error);
  }
};

export default fetchLocationAndSendData;
