import React, {useState} from 'react';
import {Pressable, StyleSheet, Text, TouchableOpacity, View} from 'react-native';
import LinearGradient from 'react-native-linear-gradient';
import MaterialIcons from 'react-native-vector-icons/MaterialIcons';
import PersonalizationInfoModal from './PersonalizationInfoModal';

interface PersonalizationFeedCardProps {
  childName: string;
  quickOptions: string[];
  onPersonalize: (quickPicks: string[]) => void;
  onNotNow: () => void;
  onDismiss: () => void;
}

// Reusable in-feed item — an occasional, dismissible nudge to personalize
// tips, inserted between regular tip cards. Visibility/frequency is decided
// by the caller (see PersonalizationDataSource's mock feed-card rule).
const PersonalizationFeedCard: React.FC<PersonalizationFeedCardProps> = ({
  childName,
  quickOptions,
  onPersonalize,
  onNotNow,
  onDismiss,
}) => {
  const [quickSelected, setQuickSelected] = useState<string[]>([]);

  const toggleQuickPick = (value: string) => {
    setQuickSelected(prev =>
      prev.includes(value) ? prev.filter(item => item !== value) : [...prev, value],
    );
  };

  return (
    <View style={styles.shadowWrap}>
      <LinearGradient colors={['#EEF2FF', '#F5F3FF']} style={styles.card}>
        <View style={styles.header}>
          <View style={styles.iconWrap}>
            <MaterialIcons name="auto-awesome" size={20} color="#7C3AED" />
          </View>
          <View style={styles.headerText}>
            <View style={styles.titleRow}>
              <Text style={styles.title}>Help us personalize {childName}'s tips</Text>
              <PersonalizationInfoModal />
            </View>
            <Text style={styles.subtitle}>
              A couple of quick picks can help us suggest more relevant activities. Totally
              optional.
            </Text>
          </View>
          <TouchableOpacity
            onPress={onDismiss}
            hitSlop={{top: 8, bottom: 8, left: 8, right: 8}}
            accessibilityRole="button"
            accessibilityLabel="Dismiss personalization card">
            <MaterialIcons name="close" size={18} color="#6E7781" />
          </TouchableOpacity>
        </View>

        <View style={styles.chipRow}>
          {quickOptions.map(option => {
            const isSelected = quickSelected.includes(option);
            return (
              <Pressable
                key={option}
                onPress={() => toggleQuickPick(option)}
                accessibilityRole="checkbox"
                accessibilityState={{checked: isSelected}}
                accessibilityLabel={option}
                style={[styles.chip, isSelected && styles.chipSelected]}>
                <Text style={[styles.chipText, isSelected && styles.chipTextSelected]}>
                  {option}
                </Text>
              </Pressable>
            );
          })}
        </View>

        <View style={styles.actions}>
          <TouchableOpacity onPress={onNotNow} accessibilityRole="button" accessibilityLabel="Not now">
            <Text style={styles.notNowText}>Not now</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.primaryButton}
            onPress={() => onPersonalize(quickSelected)}
            accessibilityRole="button"
            accessibilityLabel="Personalize tips">
            <Text style={styles.primaryButtonText}>Personalize tips</Text>
            <MaterialIcons name="arrow-forward" size={16} color="#FFFFFF" />
          </TouchableOpacity>
        </View>
      </LinearGradient>
    </View>
  );
};

export default PersonalizationFeedCard;

const styles = StyleSheet.create({
  shadowWrap: {
    borderRadius: 16,
    marginBottom: 16,
    shadowColor: '#7C3AED',
    shadowOffset: {width: 0, height: 3},
    shadowOpacity: 0.12,
    shadowRadius: 6,
    elevation: 3,
  },
  card: {
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: '#E4DEFB',
  },
  header: {flexDirection: 'row', alignItems: 'flex-start', gap: 10},
  iconWrap: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerText: {flex: 1},
  titleRow: {flexDirection: 'row', alignItems: 'center', gap: 4},
  title: {fontSize: 15, fontWeight: '700', color: '#312E81', flexShrink: 1},
  subtitle: {fontSize: 12, color: '#5B21B6', marginTop: 2, lineHeight: 17},

  chipRow: {flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 14},
  chip: {
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: '#D0D7DE',
    backgroundColor: '#FFFFFF',
    minHeight: 40,
    justifyContent: 'center',
  },
  chipSelected: {backgroundColor: '#7C3AED', borderColor: '#7C3AED'},
  chipText: {fontSize: 13, fontWeight: '600', color: '#24292F'},
  chipTextSelected: {color: '#FFFFFF'},

  actions: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 16,
    gap: 12,
  },
  notNowText: {fontSize: 13, fontWeight: '600', color: '#6E7781'},
  primaryButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: '#7C3AED',
    height: 42,
    paddingHorizontal: 14,
    borderRadius: 10,
  },
  primaryButtonText: {fontSize: 13, fontWeight: '700', color: '#FFFFFF'},
});
