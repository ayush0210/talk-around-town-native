import React, {createContext, useState, useEffect} from 'react';
import {PermissionsAndroid, Platform} from 'react-native';
import Geolocation from '@react-native-community/geolocation';
import DLogger from '../diagnostics/DiagnosticsLogger';

interface Location {
  latitude: number;
  longitude: number;
  latitudeDelta: number;
  longitudeDelta: number;
}
interface LocationContextProps {
  cur_location: Location | null;
  loc_loading: boolean;
  setLocation: React.Dispatch<React.SetStateAction<Location | null>>;
}

export const LocationContext = createContext<LocationContextProps | undefined>(
  undefined,
);

export const LocationProvider: React.FC<{children: React.ReactNode}> = ({
  children,
}) => {
  const [cur_location, setLocation] = useState<Location | null>(null);
  const [loc_loading, setLoading] = useState(true);

  useEffect(() => {
    const fetchLocation = async () => {
      if (Platform.OS === 'android') {
        const granted = await PermissionsAndroid.check(
          PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION,
        );
        if (!granted) {
          DLogger.log('LOCATION_CONTEXT_SKIP_NO_FINE_PERMISSION');
          setLoading(false);
          return;
        }
      }

      Geolocation.getCurrentPosition(
        position => {
          const {latitude, longitude} = position.coords;
          setLocation({
            latitude,
            longitude,
            latitudeDelta: 0.015,
            longitudeDelta: 0.0121,
          });
          setLoading(false);
        },
        error => {
          console.log('err in location context fetch', error);
          DLogger.log('LOCATION_CONTEXT_FETCH_ERROR', {
            code: error?.code,
            message: error?.message,
          }, true);
          setLoading(false);
        },
        {enableHighAccuracy: false, timeout: 60000, maximumAge: 0},
      );
    };

    fetchLocation();
  }, []);

  return (
    <LocationContext.Provider value={{cur_location, loc_loading, setLocation}}>
      {children}
    </LocationContext.Provider>
  );
};
