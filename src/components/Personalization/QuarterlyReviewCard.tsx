import React from 'react';
import {StyleSheet, Text, TouchableOpacity, View} from 'react-native';
import MaterialIcons from 'react-native-vector-icons/MaterialIcons';
import {PERSONALIZATION_REVIEW_INTERVAL_DAYS} from '../../data/personalizationOptionsByAge';

interface QuarterlyReviewCardProps {
  childName: string;
  onEverythingCorrect: () => void;
  onReview: () => void;
  onRemindLater: () => void;
  onDismiss?: () => void;
}

const reviewMonths = Math.round(PERSONALIZATION_REVIEW_INTERVAL_DAYS / 30);

const QuarterlyReviewCard: React.FC<QuarterlyReviewCardProps> = ({
  childName,
  onEverythingCorrect,
  onReview,
  onRemindLater,
  onDismiss,
}) => (
  <View style={styles.banner} accessibilityRole="alert">
    <View style={styles.iconWrap}>
      <MaterialIcons name="event-repeat" size={20} color="#B45309" />
    </View>
    <View style={styles.body}>
      <Text style={styles.title}>Do you want to update your preferences for {childName}?</Text>
      <Text style={styles.text}>
        It has been {reviewMonths === 3 ? 'three months' : `${reviewMonths} months`} since these
        preferences were reviewed. Keeping them current helps us provide more relevant tips.
      </Text>
      <View style={styles.actions}>
        <TouchableOpacity onPress={onEverythingCorrect} accessibilityRole="button">
          <Text style={styles.linkPrimary}>Everything is correct</Text>
        </TouchableOpacity>
        <TouchableOpacity onPress={onReview} accessibilityRole="button">
          <Text style={styles.link}>Review preferences</Text>
        </TouchableOpacity>
        <TouchableOpacity onPress={onRemindLater} accessibilityRole="button">
          <Text style={styles.link}>Remind me later</Text>
        </TouchableOpacity>
      </View>
    </View>
    {!!onDismiss && (
      <TouchableOpacity
        onPress={onDismiss}
        hitSlop={{top: 8, bottom: 8, left: 8, right: 8}}
        accessibilityRole="button"
        accessibilityLabel="Dismiss">
        <MaterialIcons name="close" size={18} color="#92400E" />
      </TouchableOpacity>
    )}
  </View>
);

export default QuarterlyReviewCard;

const styles = StyleSheet.create({
  banner: {
    flexDirection: 'row',
    gap: 12,
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FDE68A',
    borderRadius: 14,
    padding: 14,
  },
  iconWrap: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: '#FEF3C7',
    alignItems: 'center',
    justifyContent: 'center',
  },
  body: {flex: 1},
  title: {fontSize: 14, fontWeight: '700', color: '#78350F'},
  text: {fontSize: 13, lineHeight: 18, color: '#92400E', marginTop: 4},
  actions: {flexDirection: 'row', flexWrap: 'wrap', gap: 16, marginTop: 10},
  linkPrimary: {fontSize: 13, fontWeight: '700', color: '#B45309'},
  link: {fontSize: 13, fontWeight: '600', color: '#92400E'},
});
