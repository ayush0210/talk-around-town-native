import React from 'react';
import {StyleSheet, Text, TouchableOpacity, View} from 'react-native';
import MaterialIcons from 'react-native-vector-icons/MaterialIcons';
import {ChildPersonalization} from '../../types/personalization';

interface SavedPreferencesSummaryProps {
  childName: string;
  personalization: ChildPersonalization | null;
  onEdit: () => void;
}

const formatAnswer = (selected: string[], other: string): string => {
  const parts = [...selected];
  if (other.trim()) {
    parts.push(other.trim());
  }
  return parts.length > 0 ? parts.join(', ') : 'No answer yet';
};

const formatReviewedDate = (iso: string | null): string => {
  if (!iso) {return 'Never reviewed';}
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {return 'Never reviewed';}
  return date.toLocaleDateString(undefined, {year: 'numeric', month: 'long', day: 'numeric'});
};

const SavedPreferencesSummary: React.FC<SavedPreferencesSummaryProps> = ({
  childName,
  personalization,
  onEdit,
}) => {
  if (!personalization || !personalization.completed) {
    return (
      <View style={styles.emptyCard}>
        <MaterialIcons name="tune" size={26} color="#9AA0A6" />
        <Text style={styles.emptyTitle}>No preferences saved for {childName} yet</Text>
        <Text style={styles.emptyBody}>
          Answer a few quick, optional questions so tips can be tailored to {childName}.
        </Text>
        <TouchableOpacity
          style={styles.primaryButton}
          onPress={onEdit}
          accessibilityRole="button"
          accessibilityLabel={`Personalize ${childName}'s tips`}>
          <Text style={styles.primaryButtonText}>Personalize tips</Text>
        </TouchableOpacity>
      </View>
    );
  }

  const {answers, lastReviewedAt} = personalization;

  return (
    <View style={styles.card}>
      <View style={styles.headerRow}>
        <Text style={styles.cardTitle}>Saved preferences</Text>
        <Text style={styles.reviewedText}>Last reviewed: {formatReviewedDate(lastReviewedAt)}</Text>
      </View>

      <View style={styles.row}>
        <Text style={styles.rowLabel}>Favorites</Text>
        <Text style={styles.rowValue}>{formatAnswer(answers.favorites, answers.favoritesOther)}</Text>
      </View>
      <View style={styles.row}>
        <Text style={styles.rowLabel}>Skills in progress</Text>
        <Text style={styles.rowValue}>{formatAnswer(answers.skills, answers.skillsOther)}</Text>
      </View>
      <View style={styles.row}>
        <Text style={styles.rowLabel}>Support needs</Text>
        <Text style={styles.rowValue}>
          {formatAnswer(answers.supportNeeds, answers.supportNeedsOther)}
        </Text>
      </View>

      <TouchableOpacity
        style={styles.editButton}
        onPress={onEdit}
        accessibilityRole="button"
        accessibilityLabel={`Edit ${childName}'s preferences`}>
        <MaterialIcons name="edit" size={16} color="#2563EB" />
        <Text style={styles.editButtonText}>Edit preferences</Text>
      </TouchableOpacity>
    </View>
  );
};

export default SavedPreferencesSummary;

const styles = StyleSheet.create({
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#D8DEE4',
    padding: 16,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
    flexWrap: 'wrap',
    gap: 4,
  },
  cardTitle: {fontSize: 16, fontWeight: '700', color: '#1F2328'},
  reviewedText: {fontSize: 12, color: '#9AA0A6'},
  row: {borderTopWidth: 1, borderTopColor: '#EAEEF2', paddingVertical: 10},
  rowLabel: {fontSize: 12, fontWeight: '700', color: '#2563EB', marginBottom: 3},
  rowValue: {fontSize: 14, color: '#24292F', lineHeight: 19},
  editButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    height: 44,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#D0D7DE',
    marginTop: 14,
  },
  editButtonText: {fontSize: 14, fontWeight: '700', color: '#2563EB'},

  emptyCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#D8DEE4',
    borderStyle: 'dashed',
    padding: 24,
    alignItems: 'center',
  },
  emptyTitle: {fontSize: 15, fontWeight: '700', color: '#1F2328', marginTop: 10, textAlign: 'center'},
  emptyBody: {fontSize: 13, color: '#57606A', marginTop: 6, textAlign: 'center', lineHeight: 18},
  primaryButton: {
    marginTop: 16,
    height: 44,
    paddingHorizontal: 20,
    borderRadius: 10,
    backgroundColor: '#2563EB',
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryButtonText: {fontSize: 14, fontWeight: '700', color: '#FFFFFF'},
});
