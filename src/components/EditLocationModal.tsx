import React, {useCallback, useEffect, useState} from 'react';
import {
  Alert,
  Keyboard,
  KeyboardAvoidingView,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  TouchableWithoutFeedback,
  View,
} from 'react-native';
import {Dropdown} from 'react-native-element-dropdown';
import MaterialIcons from 'react-native-vector-icons/MaterialIcons';
import {fetchWithAuth} from '../api/auth';
import {BASE_URL} from '../config';
import {LOCATION_TYPES} from '../data/locationTypes';
import {SavedLocation} from '../types';
import {normalizeDescriptionInput} from '../utils/locationFormUtils';

interface Props {
  visible: boolean;
  location: SavedLocation | null;
  token: string | null;
  onClose: () => void;
  onSaved: () => void | Promise<void>;
}

// Edit action for an existing saved location. Coordinates are intentionally not
// editable here — there's no coordinate-editing affordance elsewhere in the app,
// and changing them would change the location's geofence identity.
const EditLocationModal: React.FC<Props> = ({
  visible,
  location,
  token,
  onClose,
  onSaved,
}) => {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [selectedOption, setSelectedOption] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Prepopulate whenever a different location is opened for editing.
  useEffect(() => {
    if (location) {
      setName(location.name);
      setDescription(location.description ?? '');
      setSelectedOption(location.type);
    }
  }, [location]);

  const handleSave = useCallback(async () => {
    if (!location) {return;}
    if (!name.trim() || !selectedOption) {
      Alert.alert('Missing Information', 'Please enter a name and select a location type.');
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await fetchWithAuth(`${BASE_URL}/endpoint/updateLocation`, {
        method: 'PUT',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          id: location.id,
          name: name.trim(),
          type: selectedOption,
          description: normalizeDescriptionInput(description),
        }),
      });

      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        Alert.alert('Error', body.message || body.error || 'Failed to update location. Please try again.');
        return;
      }

      await onSaved();
      Alert.alert('Success', 'Location updated successfully!');
      onClose();
    } catch (e) {
      console.error('updateLocation error:', e);
      Alert.alert('Error', 'Failed to update location. Please try again.');
    } finally {
      setIsSubmitting(false);
    }
  }, [location, name, description, selectedOption, token, onSaved, onClose]);

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={onClose}>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <TouchableWithoutFeedback onPress={Keyboard.dismiss}>
          <View style={styles.flex}>
            <View style={styles.header}>
              <TouchableOpacity onPress={onClose}>
                <MaterialIcons name="close" size={24} color="#1F2937" />
              </TouchableOpacity>
              <Text style={styles.headerTitle}>Edit Location</Text>
              <View style={{width: 24}} />
            </View>

            <ScrollView
              contentContainerStyle={styles.content}
              keyboardShouldPersistTaps="handled">
              <Dropdown
                style={styles.dropdown}
                placeholderStyle={styles.dropdownPlaceholder}
                selectedTextStyle={styles.dropdownSelected}
                itemTextStyle={{color: '#1F2937'}}
                data={LOCATION_TYPES}
                maxHeight={300}
                labelField="label"
                valueField="value"
                placeholder="Select location type"
                value={selectedOption}
                onChange={item => setSelectedOption(item.value)}
              />

              <TextInput
                placeholder="Location name"
                style={styles.input}
                value={name}
                onChangeText={setName}
                placeholderTextColor="#999"
              />

              <TextInput
                placeholder="Description (optional)"
                style={[styles.input, styles.textArea]}
                value={description}
                onChangeText={setDescription}
                placeholderTextColor="#999"
                multiline
                numberOfLines={3}
              />

              <TouchableOpacity
                style={[styles.saveButton, isSubmitting && styles.saveButtonDisabled]}
                onPress={handleSave}
                disabled={isSubmitting}>
                <Text style={styles.saveButtonText}>
                  {isSubmitting ? 'Saving...' : 'Save Changes'}
                </Text>
              </TouchableOpacity>
            </ScrollView>
          </View>
        </TouchableWithoutFeedback>
      </KeyboardAvoidingView>
    </Modal>
  );
};

const styles = StyleSheet.create({
  flex: {
    flex: 1,
    backgroundColor: '#FFFFFF',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#EEE',
  },
  headerTitle: {
    fontSize: 18,
    fontWeight: '600',
    color: '#1F2937',
  },
  content: {
    padding: 16,
  },
  dropdown: {
    height: 50,
    borderColor: '#E8E8E8',
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    marginBottom: 16,
    backgroundColor: '#FFFFFF',
  },
  dropdownPlaceholder: {
    fontSize: 16,
    color: '#666',
  },
  dropdownSelected: {
    fontSize: 16,
    color: '#333',
  },
  input: {
    height: 50,
    borderColor: '#E8E8E8',
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 16,
    fontSize: 16,
    color: '#333',
    backgroundColor: '#FFFFFF',
    marginBottom: 16,
  },
  textArea: {
    height: 90,
    textAlignVertical: 'top',
    paddingTop: 12,
  },
  saveButton: {
    backgroundColor: '#4A90E2',
    borderRadius: 12,
    height: 50,
    justifyContent: 'center',
    alignItems: 'center',
    marginTop: 8,
  },
  saveButtonDisabled: {
    backgroundColor: '#B0B0B0',
  },
  saveButtonText: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '600',
  },
});

export default EditLocationModal;
