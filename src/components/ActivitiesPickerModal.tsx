import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {
  ActivityIndicator,
  Modal,
  StyleSheet,
  Text,
  TouchableOpacity,
  ScrollView,
  View,
} from 'react-native';
import Icon from 'react-native-vector-icons/MaterialIcons';
import {BASE_URL} from '../config';
import {ACTIVITY_CATEGORIES} from '../data/activities';
import ActivitySuggestionModal from './ActivitySuggestionModal';

interface Props {
  visible: boolean;
  initialSelected: string[];
  token: string | null;
  onClose: () => void;
  onSave: (selected: string[]) => void;
}

interface ActivityGroup {
  label: string;
  activities: string[];
}

const normalizeKey = (value: string) => value.trim().toLowerCase();

// Groups the backend's flat approved-activities list into the same categories
// shown elsewhere in the app (ACTIVITY_CATEGORIES), purely for display — the
// backend list stays the sole source of truth for which activities exist and
// are selectable. Anything approved but not present in a category (an
// admin-approved custom activity, for instance) still shows up, under "Other".
function groupApprovedActivities(approved: string[]): ActivityGroup[] {
  const byKey = new Map(approved.map(a => [normalizeKey(a), a]));
  const used = new Set<string>();
  const groups: ActivityGroup[] = [];

  for (const category of ACTIVITY_CATEGORIES) {
    const matched: string[] = [];
    for (const candidate of category.activities) {
      const key = normalizeKey(candidate);
      const canonical = byKey.get(key);
      if (canonical && !used.has(key)) {
        used.add(key);
        matched.push(canonical);
      }
    }
    if (matched.length > 0) {
      groups.push({label: category.label, activities: matched});
    }
  }

  const leftover = approved.filter(a => !used.has(normalizeKey(a)));
  if (leftover.length > 0) {
    groups.push({label: 'Other', activities: leftover});
  }

  return groups;
}

// Full-screen picker used by the reminder feature: tap the "Activities" summary
// button on a reminder to open this, pick from the backend's approved list
// (grouped into collapsible sections), and hit "Done" to apply the selection
// back to that reminder. Selections here are only a local draft until "Done" is
// pressed — closing without saving discards changes.
const ActivitiesPickerModal: React.FC<Props> = ({
  visible,
  initialSelected,
  token,
  onClose,
  onSave,
}) => {
  const [activities, setActivities] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [draftSelected, setDraftSelected] = useState<string[]>(initialSelected);
  const [showSuggestModal, setShowSuggestModal] = useState(false);
  const [expandedGroups, setExpandedGroups] = useState<Set<string>>(new Set());
  const didAutoExpand = useRef(false);

  // Reset the draft to whatever the reminder currently has selected each time
  // the picker is (re)opened, so a cancelled edit never leaks into the reminder.
  useEffect(() => {
    if (visible) {
      setDraftSelected(initialSelected);
      didAutoExpand.current = false;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  const loadActivities = useCallback(async () => {
    setLoading(true);
    setLoadError(false);
    try {
      const res = await fetch(`${BASE_URL}/api/activities/supported`);
      if (!res.ok) {
        throw new Error(`Unexpected status ${res.status}`);
      }
      const data = await res.json();
      setActivities(Array.isArray(data.activities) ? data.activities : []);
    } catch (e) {
      console.error('Failed to load supported activities:', e);
      setLoadError(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (visible) {
      loadActivities();
    }
  }, [visible, loadActivities]);

  const groups = useMemo(() => groupApprovedActivities(activities), [activities]);

  useEffect(() => {
    if (didAutoExpand.current || groups.length === 0) {return;}
    didAutoExpand.current = true;
    const selectedSet = new Set(draftSelected.map(normalizeKey));
    const toExpand = new Set<string>();
    for (const group of groups) {
      if (group.activities.some(a => selectedSet.has(normalizeKey(a)))) {
        toExpand.add(group.label);
      }
    }
    setExpandedGroups(toExpand);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [groups]);

  const toggle = useCallback((activity: string) => {
    setDraftSelected(prev =>
      prev.includes(activity) ? prev.filter(a => a !== activity) : [...prev, activity],
    );
  }, []);

  const toggleGroup = useCallback((label: string) => {
    setExpandedGroups(prev => {
      const next = new Set(prev);
      if (next.has(label)) {
        next.delete(label);
      } else {
        next.add(label);
      }
      return next;
    });
  }, []);

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={onClose}>
      <View style={styles.flex}>
        <View style={styles.header}>
          <TouchableOpacity onPress={onClose}>
            <Icon name="close" size={24} color="#1F2937" />
          </TouchableOpacity>
          <Text style={styles.headerTitle}>Activities</Text>
          <TouchableOpacity onPress={() => onSave(draftSelected)}>
            <Text style={styles.doneText}>Done</Text>
          </TouchableOpacity>
        </View>

        <ScrollView contentContainerStyle={styles.content}>
          <Text style={styles.subtitle}>
            Select activities you usually do around this reminder to receive a
            tip that's actually relevant, instead of a generic notification.
          </Text>

          {loading ? (
            <ActivityIndicator style={styles.loadingIndicator} color="#4A90E2" />
          ) : loadError ? (
            <View style={styles.errorRow}>
              <Text style={styles.errorText}>
                Couldn't load activities. You can still save this reminder
                without selecting any.
              </Text>
              <TouchableOpacity onPress={loadActivities}>
                <Text style={styles.retryLink}>Retry</Text>
              </TouchableOpacity>
            </View>
          ) : groups.length === 0 ? (
            <Text style={styles.errorText}>No activities available right now.</Text>
          ) : (
            groups.map(group => {
              const isExpanded = expandedGroups.has(group.label);
              const selectedCount = group.activities.filter(a =>
                draftSelected.includes(a),
              ).length;
              return (
                <View key={group.label} style={styles.group}>
                  <TouchableOpacity
                    style={styles.groupHeader}
                    onPress={() => toggleGroup(group.label)}
                    accessibilityRole="button"
                    accessibilityState={{expanded: isExpanded}}>
                    <Icon
                      name={isExpanded ? 'expand-more' : 'chevron-right'}
                      size={20}
                      color="#4A90E2"
                    />
                    <Text style={styles.groupLabel}>
                      {selectedCount > 0
                        ? `${group.label} (${selectedCount} selected)`
                        : group.label}
                    </Text>
                  </TouchableOpacity>

                  {isExpanded && (
                    <View style={styles.chipWrap}>
                      {group.activities.map(activity => {
                        const isSelected = draftSelected.includes(activity);
                        return (
                          <TouchableOpacity
                            key={activity}
                            style={[styles.chip, isSelected && styles.chipSelected]}
                            onPress={() => toggle(activity)}
                            accessibilityRole="checkbox"
                            accessibilityState={{checked: isSelected}}
                            accessibilityLabel={activity}>
                            <Icon
                              name={isSelected ? 'check-box' : 'check-box-outline-blank'}
                              size={16}
                              color={isSelected ? '#FFFFFF' : '#4A90E2'}
                              style={styles.chipIcon}
                            />
                            <Text
                              style={[
                                styles.chipText,
                                isSelected && styles.chipTextSelected,
                              ]}>
                              {activity}
                            </Text>
                          </TouchableOpacity>
                        );
                      })}
                    </View>
                  )}
                </View>
              );
            })
          )}

          <TouchableOpacity
            style={styles.suggestLink}
            onPress={() => setShowSuggestModal(true)}>
            <Text style={styles.suggestLinkText}>+ Suggest another activity</Text>
          </TouchableOpacity>
        </ScrollView>

        <ActivitySuggestionModal
          visible={showSuggestModal}
          onClose={() => setShowSuggestModal(false)}
          token={token}
        />
      </View>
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
  doneText: {
    fontSize: 16,
    fontWeight: '600',
    color: '#4A90E2',
  },
  content: {
    padding: 16,
  },
  subtitle: {
    fontSize: 13,
    color: '#666',
    marginBottom: 16,
    lineHeight: 18,
  },
  loadingIndicator: {
    marginVertical: 8,
  },
  errorRow: {
    marginBottom: 8,
  },
  errorText: {
    fontSize: 12,
    color: '#999',
  },
  retryLink: {
    fontSize: 12,
    color: '#4A90E2',
    fontWeight: '600',
    marginTop: 4,
  },
  group: {
    marginBottom: 4,
  },
  groupHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 8,
  },
  groupLabel: {
    fontSize: 14,
    fontWeight: '600',
    color: '#1F2937',
    marginLeft: 2,
  },
  chipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    paddingLeft: 22,
    paddingBottom: 8,
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#4A90E2',
    borderRadius: 16,
    paddingVertical: 6,
    paddingHorizontal: 12,
    marginRight: 8,
    marginBottom: 8,
    backgroundColor: '#FFFFFF',
  },
  chipSelected: {
    backgroundColor: '#4A90E2',
  },
  chipIcon: {
    marginRight: 4,
  },
  chipText: {
    fontSize: 12,
    color: '#4A90E2',
    fontWeight: '500',
  },
  chipTextSelected: {
    color: '#FFFFFF',
  },
  suggestLink: {
    marginTop: 8,
  },
  suggestLinkText: {
    fontSize: 13,
    color: '#4A90E2',
    fontWeight: '600',
  },
});

export default ActivitiesPickerModal;
