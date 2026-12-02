import React, {useState, useContext, useCallback} from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  SafeAreaView,
  TouchableOpacity,
  Dimensions,
  Alert,
  Platform,
} from 'react-native';
import Icon from 'react-native-vector-icons/MaterialIcons';
import MapView, {Marker, PROVIDER_GOOGLE} from 'react-native-maps';
import {NativeStackNavigationProp} from '@react-navigation/native-stack';
import {useFocusEffect} from '@react-navigation/native';
import {SavedLocation} from '../types';
import {AuthContext} from '../context/AuthContext';
import Spinner from 'react-native-loading-spinner-overlay';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import LinearGradient from 'react-native-linear-gradient';
import GeofenceService from '../services/GeofenceService';
import LocationRepository from '../services/LocationRepository';
import EditLocationModal from '../components/EditLocationModal';

type LocationListScreenProps = {
  navigation: NativeStackNavigationProp<any>;
};

// "My Saved Locations" — view/edit/delete. All data comes from
// LocationRepository (the native, encrypted, account-scoped local store);
// nothing here is fetched from the backend, which never holds coordinates for
// a location created after the privacy migration.
const LocationListScreen: React.FC<LocationListScreenProps> = ({
  navigation,
}) => {
  const {userInfo} = useContext(AuthContext);
  const [selectedLocation, setSelectedLocation] = useState<number | null>(null);
  const [savedLocations, setSavedLocations] = useState<SavedLocation[]>([]);
  const [loading, setLoading] = useState(false);
  const [editingLocation, setEditingLocation] = useState<SavedLocation | null>(null);
  const [showEditModal, setShowEditModal] = useState(false);

  const fetchLocations = useCallback(async () => {
    try {
      setLoading(true);
      const locations = await LocationRepository.getAll();
      setSavedLocations(
        locations.map(loc => ({
          id: loc.id,
          name: loc.name,
          type: loc.category,
          description: loc.description,
          latitude: loc.lat,
          longitude: loc.lng,
        })),
      );
      // Re-register native geofences to match the current saved-location set
      // (registerGeofences reads straight from the native store itself).
      await GeofenceService.registerGeofences();
    } catch (error) {
      console.error('Failed to load saved locations:', error);
    } finally {
      setLoading(false);
    }
  }, []);

  // Refresh locations when screen comes into focus
  useFocusEffect(
    useCallback(() => {
      fetchLocations();
      return () => {};
    }, [fetchLocations]),
  );

  const initialRegion =
    savedLocations.length > 0
      ? {
          latitude: savedLocations[0].latitude,
          longitude: savedLocations[0].longitude,
          latitudeDelta: 0.0922,
          longitudeDelta: 0.0421,
        }
      : null;

  const handleLocationPress = (index: number) => {
    setSelectedLocation(index);
    const target = savedLocations[index];
    if (mapRef.current && target) {
      mapRef.current.animateToRegion(
        {
          latitude: target.latitude,
          longitude: target.longitude,
          latitudeDelta: 0.01,
          longitudeDelta: 0.01,
        },
        1000,
      );
    }
  };

  const deleteLocation = async (index: number) => {
    const target = savedLocations[index];
    if (!target) {
      Alert.alert('Error', 'Cannot delete: Missing location ID');
      return;
    }
    if (!userInfo.access_token) {
      Alert.alert('Error', 'You must be logged in to delete a location.');
      return;
    }

    try {
      setLoading(true);
      await LocationRepository.remove(target.id, userInfo.access_token);

      const remaining = [...savedLocations];
      remaining.splice(index, 1);
      setSavedLocations(remaining);

      if (selectedLocation === index) {
        setSelectedLocation(null);
      } else if (selectedLocation !== null && selectedLocation > index) {
        setSelectedLocation(selectedLocation - 1);
      }

      Alert.alert('Success', 'Location deleted successfully');
    } catch (error) {
      const errorMessage =
        error instanceof Error ? error.message : 'An unknown error occurred';
      Alert.alert('Error', `Failed to delete location: ${errorMessage}`);
    } finally {
      setLoading(false);
    }
  };

  const mapRef = React.useRef<MapView>(null);

  const openEditModal = (index: number) => {
    const item = savedLocations[index];
    if (!item) {return;}
    setEditingLocation(item);
    setShowEditModal(true);
  };

  const renderItem = ({item, index}: {item: SavedLocation; index: number}) => (
    <TouchableOpacity
      style={[
        styles.locationItem,
        selectedLocation === index && styles.selectedLocation,
      ]}
      onPress={() => handleLocationPress(index)}>
      <View style={styles.locationHeader}>
        <Icon
          name="location-on"
          size={24}
          color={selectedLocation === index ? '#fff' : '#007AFF'}
        />
        <Text
          style={[
            styles.locationTitle,
            selectedLocation === index && styles.selectedText,
          ]}>
          {item.name || `Location ${index + 1}`}
        </Text>
        <View style={styles.spacer} />
        <TouchableOpacity
          style={styles.editButton}
          onPress={() => openEditModal(index)}>
          <Icon
            name="edit"
            size={20}
            color={selectedLocation === index ? '#fff' : '#007AFF'}
          />
        </TouchableOpacity>
        <TouchableOpacity
          style={styles.deleteButton}
          onPress={() => {
            Alert.alert(
              'Delete Location',
              'Are you sure you want to delete this location?',
              [
                {
                  text: 'Cancel',
                  style: 'cancel',
                },
                {
                  text: 'Delete',
                  onPress: () => deleteLocation(index),
                  style: 'destructive',
                },
              ],
              {cancelable: true},
            );
          }}>
          <Icon
            name="delete"
            size={22}
            color={selectedLocation === index ? '#fff' : '#FF3B30'}
          />
        </TouchableOpacity>
      </View>
      <Text
        style={[
          styles.locationDescription,
          selectedLocation === index && styles.selectedText,
        ]}>
        {item.description || 'No description available'}
      </Text>
    </TouchableOpacity>
  );

  const renderEmptyList = () => (
    <View style={styles.emptyContainer}>
      <Icon name="location-off" size={50} color="#ccc" />
      <Text style={styles.emptyText}>No locations found</Text>
      <TouchableOpacity
        style={styles.addButton}
        onPress={() => navigation.goBack()}>
        <Text style={styles.addButtonText}>Add New Location</Text>
      </TouchableOpacity>
    </View>
  );

  const insets = useSafeAreaInsets();

  return (
    <LinearGradient
      colors={['#EFF6FF', '#FFFFFF', '#F5F3FF']}
      start={{x: 0, y: 0}}
      end={{x: 1, y: 1}}
      style={styles.container}>
      <View
        style={{
          flex: 1,
          paddingTop: Platform.OS === 'ios' ? insets.top - 10 : insets.top,
        }}>
        <Spinner visible={loading} />
        <View style={styles.header}>
          <TouchableOpacity
            style={styles.backButton}
            onPress={() => navigation.goBack()}>
            <Icon name="arrow-back" size={20} color="#1F2937" />
          </TouchableOpacity>

          <Text style={styles.headerTitle}>
            Saved Locations ({savedLocations.length})
          </Text>
        </View>

        {initialRegion && savedLocations.length > 0 ? (
          <View style={styles.mapContainer}>
            <MapView
              ref={mapRef}
              provider={PROVIDER_GOOGLE}
              style={styles.map}
              initialRegion={initialRegion}>
              {savedLocations.map((location, index) => (
                <Marker
                  key={location.id}
                  coordinate={{
                    latitude: location.latitude,
                    longitude: location.longitude,
                  }}
                  title={location.name || `Location ${index + 1}`}
                  description={location.description ?? undefined}
                  pinColor={selectedLocation === index ? '#007AFF' : '#FF3B30'}
                  onPress={() => setSelectedLocation(index)}
                />
              ))}
            </MapView>
          </View>
        ) : null}

        <FlatList
          data={savedLocations}
          renderItem={renderItem}
          keyExtractor={item => item.id}
          contentContainerStyle={styles.listContainer}
          style={styles.list}
          ListEmptyComponent={renderEmptyList}
        />
      </View>

      <EditLocationModal
        visible={showEditModal}
        location={editingLocation}
        token={userInfo?.access_token ?? null}
        onClose={() => setShowEditModal(false)}
        onSaved={fetchLocations}
      />
    </LinearGradient>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#f0f2f5',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-start',
    padding: 16,
    position: 'relative',
  },
  backButton: {
    zIndex: 1, // ensures it’s clickable above the centered title
  },

  headerTitle: {
    position: 'absolute',
    left: 0,
    right: 0,
    textAlign: 'center',
    fontSize: 18,
    fontWeight: '600',
    color: '#1F2937',
  },
  mapContainer: {
    height: Dimensions.get('window').height * 0.4,
    backgroundColor: 'white',
    marginHorizontal: 16,
    borderRadius: 12,
    overflow: 'hidden',
    shadowColor: '#000',
    shadowOffset: {width: 0, height: 2},
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 3,
  },
  map: {
    flex: 1,
  },
  list: {
    flex: 1,
  },
  listContainer: {
    padding: 16,
    flexGrow: 1,
  },
  locationItem: {
    backgroundColor: 'white',
    borderRadius: 12,
    padding: 16,
    marginBottom: 12,
    shadowColor: '#000',
    shadowOffset: {width: 0, height: 2},
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 3,
  },
  selectedLocation: {
    backgroundColor: '#007AFF',
  },
  selectedText: {
    color: 'white',
  },
  locationHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 8,
  },
  locationTitle: {
    fontSize: 18,
    fontWeight: '600',
    color: '#1a1a1a',
    marginLeft: 8,
    flex: 1,
  },
  spacer: {
    flex: 1,
  },
  editButton: {
    padding: 5,
    marginRight: 4,
  },
  deleteButton: {
    padding: 5,
  },
  locationDescription: {
    fontSize: 14,
    color: '#666',
    marginBottom: 8,
  },
  coordinates: {
    fontSize: 12,
    color: '#999',
    fontFamily: 'monospace',
  },
  emptyContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  emptyText: {
    fontSize: 16,
    color: '#666',
    marginTop: 10,
    marginBottom: 20,
  },
  addButton: {
    backgroundColor: '#007AFF',
    paddingVertical: 12,
    paddingHorizontal: 24,
    borderRadius: 8,
  },
  addButtonText: {
    color: 'white',
    fontSize: 16,
    fontWeight: '600',
  },
});

export default LocationListScreen;
