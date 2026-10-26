import React from 'react';
import {ScrollView, StyleSheet, Text, TouchableOpacity, View} from 'react-native';
import MaterialIcons from 'react-native-vector-icons/MaterialIcons';
import {Child} from '../../services/ChildrenInfoService';
import {getChildAgeLabel, getChildDisplayName} from '../../utils/childAge';

interface ChildSelectorProps {
  children: Child[];
  selectedChildId: number | null;
  onSelect: (childId: number) => void;
  onAddChild?: () => void;
}

const ChildSelector: React.FC<ChildSelectorProps> = ({
  children,
  selectedChildId,
  onSelect,
  onAddChild,
}) => {
  if (children.length === 0) {
    return (
      <View style={styles.emptyState} accessibilityRole="text">
        <MaterialIcons name="child-care" size={28} color="#9AA0A6" />
        <Text style={styles.emptyTitle}>No children on this account yet</Text>
        <Text style={styles.emptyBody}>
          Add a child to start personalizing their tips.
        </Text>
        {!!onAddChild && (
          <TouchableOpacity
            style={styles.addButton}
            onPress={onAddChild}
            accessibilityRole="button"
            accessibilityLabel="Add a child">
            <MaterialIcons name="add" size={18} color="#FFFFFF" />
            <Text style={styles.addButtonText}>Add a child</Text>
          </TouchableOpacity>
        )}
      </View>
    );
  }

  if (children.length === 1) {
    const child = children[0];
    return (
      <View style={styles.singleChildRow} accessibilityRole="text">
        <View style={styles.singleChildAvatar}>
          <MaterialIcons name="face" size={20} color="#2563EB" />
        </View>
        <View>
          <Text style={styles.singleChildName}>{getChildDisplayName(child)}</Text>
          <Text style={styles.singleChildAge}>{getChildAgeLabel(child)}</Text>
        </View>
      </View>
    );
  }

  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={styles.chipRow}
      accessibilityRole="tablist">
      {children.map(child => {
        const isSelected = child.id === selectedChildId;
        return (
          <TouchableOpacity
            key={child.id}
            onPress={() => onSelect(child.id)}
            hitSlop={{top: 6, bottom: 6, left: 4, right: 4}}
            accessibilityRole="tab"
            accessibilityState={{selected: isSelected}}
            accessibilityLabel={`${getChildDisplayName(child)}, ${getChildAgeLabel(child)}`}
            style={[styles.childChip, isSelected && styles.childChipSelected]}>
            <Text style={[styles.childChipName, isSelected && styles.childChipNameSelected]}>
              {getChildDisplayName(child)}
            </Text>
            <Text style={[styles.childChipAge, isSelected && styles.childChipAgeSelected]}>
              {getChildAgeLabel(child)}
            </Text>
          </TouchableOpacity>
        );
      })}
    </ScrollView>
  );
};

export default ChildSelector;

const styles = StyleSheet.create({
  chipRow: {flexDirection: 'row', gap: 8, paddingVertical: 4},
  childChip: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: '#D0D7DE',
    backgroundColor: '#FFFFFF',
    minHeight: 44,
    justifyContent: 'center',
  },
  childChipSelected: {backgroundColor: '#2563EB', borderColor: '#2563EB'},
  childChipName: {fontSize: 14, fontWeight: '700', color: '#1F2328'},
  childChipNameSelected: {color: '#FFFFFF'},
  childChipAge: {fontSize: 12, color: '#57606A', marginTop: 1},
  childChipAgeSelected: {color: '#DBEAFE'},

  singleChildRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 4,
  },
  singleChildAvatar: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#EFF6FF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  singleChildName: {fontSize: 15, fontWeight: '700', color: '#1F2328'},
  singleChildAge: {fontSize: 12, color: '#57606A', marginTop: 1},

  emptyState: {
    alignItems: 'center',
    paddingVertical: 20,
    paddingHorizontal: 16,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#D8DEE4',
    borderStyle: 'dashed',
    backgroundColor: '#F6F8FA',
  },
  emptyTitle: {fontSize: 14, fontWeight: '700', color: '#1F2328', marginTop: 8, textAlign: 'center'},
  emptyBody: {fontSize: 13, color: '#57606A', marginTop: 4, textAlign: 'center'},
  addButton: {
    marginTop: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#2563EB',
    paddingHorizontal: 16,
    height: 40,
    borderRadius: 10,
  },
  addButtonText: {color: '#FFFFFF', fontSize: 13, fontWeight: '700'},
});
