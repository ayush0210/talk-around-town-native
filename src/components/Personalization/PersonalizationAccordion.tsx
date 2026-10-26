import React, {useEffect, useMemo, useState} from 'react';
import {
  LayoutAnimation,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  UIManager,
  View,
} from 'react-native';
import MaterialIcons from 'react-native-vector-icons/MaterialIcons';
import {
  FAVORITES_BY_AGE,
  PREFER_NOT_TO_ANSWER,
  SKILLS_BY_AGE,
  SUPPORT_NEEDS_OPTIONS,
  SupportedChildAge,
} from '../../data/personalizationOptionsByAge';
import {PersonalizationAnswers, PersonalizationSectionKey} from '../../types/personalization';
import {
  CUSTOM_ANSWER_MAX_LENGTH,
  validateCustomAnswer,
} from '../../utils/personalizationValidation';

if (Platform.OS === 'android') {
  UIManager.setLayoutAnimationEnabledExperimental?.(true);
}

interface SectionConfig {
  key: PersonalizationSectionKey;
  eyebrow: string;
  question: string;
  helper: string;
  chips: string[];
  otherField: 'favoritesOther' | 'skillsOther' | 'supportNeedsOther';
}

interface PersonalizationAccordionProps {
  childName: string;
  childAge: SupportedChildAge;
  answers: PersonalizationAnswers;
  onChange: (next: PersonalizationAnswers) => void;
  onValidityChange?: (isValid: boolean) => void;
  // Backend-rejected custom answers (e.g. failed moderation), keyed by
  // section. Shown the same way as a client-side validation error, and
  // cleared automatically as soon as the caregiver edits that field again —
  // see handleOtherChange below. The backend is authoritative here; this is
  // just where its answer gets displayed.
  serverErrors?: Partial<Record<PersonalizationSectionKey, string | null>>;
}

const summarize = (selected: string[], other: string): string => {
  const parts = [...selected];
  const trimmedOther = other.trim();
  if (trimmedOther) {
    parts.push(trimmedOther);
  }
  return parts.length > 0 ? parts.join(', ') : 'No answer yet';
};

const PersonalizationAccordion: React.FC<PersonalizationAccordionProps> = ({
  childName,
  childAge,
  answers,
  onChange,
  onValidityChange,
  serverErrors,
}) => {
  const [expanded, setExpanded] = useState<PersonalizationSectionKey | null>('favorites');
  const [otherErrors, setOtherErrors] = useState<Record<string, string | null>>({});

  // A backend rejection is otherwise invisible if it lands on a section that
  // isn't the one currently open — the error text only renders inside the
  // expanded section's body, and only one section can be open at a time. Jump
  // to whichever section the server just rejected so the message is actually
  // seen, instead of silently doing nothing from the caregiver's perspective.
  useEffect(() => {
    const rejectedSection = (Object.keys(serverErrors ?? {}) as PersonalizationSectionKey[]).find(
      key => serverErrors?.[key],
    );
    if (rejectedSection) {
      setExpanded(rejectedSection);
    }
  }, [serverErrors]);

  const sections: SectionConfig[] = useMemo(
    () => [
      {
        key: 'favorites',
        eyebrow: 'FAVORITES',
        question: `What are some of ${childName}'s favorite things?`,
        helper: 'Select any that apply, or add another favorite.',
        chips: FAVORITES_BY_AGE[childAge],
        otherField: 'favoritesOther',
      },
      {
        key: 'skills',
        eyebrow: 'SKILLS IN PROGRESS',
        question: `What skills are you helping ${childName} learn right now?`,
        helper: "Options are based on your child's age. Select any that apply.",
        chips: SKILLS_BY_AGE[childAge],
        otherField: 'skillsOther',
      },
      {
        key: 'supportNeeds',
        eyebrow: 'SUPPORT NEEDS',
        question: `Does ${childName} have developmental delays, disabilities, or other support needs that may affect how they learn?`,
        helper: 'Sharing this is optional. Select any that would help us adapt activity suggestions.',
        chips: SUPPORT_NEEDS_OPTIONS,
        otherField: 'supportNeedsOther',
      },
    ],
    [childName, childAge],
  );

  useEffect(() => {
    const hasError = Object.values(otherErrors).some(Boolean);
    onValidityChange?.(!hasError);
  }, [otherErrors, onValidityChange]);

  const toggleSection = (key: PersonalizationSectionKey) => {
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    setExpanded(current => (current === key ? null : key));
  };

  const toggleChip = (section: SectionConfig, value: string) => {
    const current = answers[section.key];
    let next: string[];

    if (section.key === 'supportNeeds') {
      if (value === PREFER_NOT_TO_ANSWER) {
        // Selecting "Prefer not to answer" clears every other support-need
        // selection (and its custom text) since they'd conflict.
        const turningOn = !current.includes(PREFER_NOT_TO_ANSWER);
        next = turningOn ? [PREFER_NOT_TO_ANSWER] : [];
        if (turningOn) {
          onChange({...answers, supportNeeds: next, supportNeedsOther: ''});
          return;
        }
      } else {
        // Selecting any other option clears "Prefer not to answer" first.
        const withoutPreferNot = current.filter(v => v !== PREFER_NOT_TO_ANSWER);
        next = withoutPreferNot.includes(value)
          ? withoutPreferNot.filter(v => v !== value)
          : [...withoutPreferNot, value];
      }
    } else {
      next = current.includes(value)
        ? current.filter(v => v !== value)
        : [...current, value];
    }

    onChange({...answers, [section.key]: next});
  };

  const handleOtherChange = (section: SectionConfig, rawText: string) => {
    const result = validateCustomAnswer(rawText);
    setOtherErrors(prev => ({...prev, [section.key]: result.error}));
    // Keep the raw (length-capped) text in state as the caregiver types —
    // only the error banner communicates rejection, per the neutral message
    // requirement. Blocked text is never echoed anywhere else in the UI.
    onChange({...answers, [section.otherField]: rawText.slice(0, CUSTOM_ANSWER_MAX_LENGTH)});
  };

  const preferNotToAnswerActive = answers.supportNeeds.includes(PREFER_NOT_TO_ANSWER);

  return (
    <View>
      {sections.map(section => {
        const isExpanded = expanded === section.key;
        const selected = answers[section.key];
        const otherValue = answers[section.otherField];
        // Local (client-side) validation takes precedence once the caregiver
        // has touched the field this session (even a value of `null` there
        // means "checked, currently fine") — a server error only shows
        // before that first edit.
        const error =
          otherErrors[section.key] !== undefined
            ? otherErrors[section.key]
            : serverErrors?.[section.key] ?? null;
        const remaining = CUSTOM_ANSWER_MAX_LENGTH - otherValue.length;

        return (
          <View key={section.key} style={styles.card}>
            <Pressable
              onPress={() => toggleSection(section.key)}
              accessibilityRole="button"
              accessibilityLabel={section.question}
              accessibilityState={{expanded: isExpanded}}
              style={styles.header}>
              <View style={styles.headerText}>
                <Text style={styles.eyebrow}>{section.eyebrow}</Text>
                <Text style={styles.question}>{section.question}</Text>
                {!isExpanded && (
                  <Text style={styles.summary} numberOfLines={2}>
                    {summarize(selected, otherValue)}
                  </Text>
                )}
              </View>
              <MaterialIcons
                name={isExpanded ? 'expand-less' : 'expand-more'}
                size={24}
                color="#57606A"
              />
            </Pressable>

            {isExpanded && (
              <View style={styles.body}>
                <Text style={styles.helper}>{section.helper}</Text>
                <Text style={styles.optionalNote}>Optional — skip if you'd rather not answer.</Text>

                <View style={styles.chipRow}>
                  {section.chips.map(chip => {
                    const isSelected = selected.includes(chip);
                    const isDisabled =
                      section.key === 'supportNeeds' &&
                      preferNotToAnswerActive &&
                      chip !== PREFER_NOT_TO_ANSWER;
                    return (
                      <Pressable
                        key={chip}
                        onPress={() => toggleChip(section, chip)}
                        disabled={isDisabled}
                        hitSlop={{top: 4, bottom: 4, left: 4, right: 4}}
                        accessibilityRole="checkbox"
                        accessibilityState={{checked: isSelected, disabled: isDisabled}}
                        accessibilityLabel={chip}
                        style={[
                          styles.chip,
                          isSelected && styles.chipSelected,
                          isDisabled && styles.chipDisabled,
                        ]}>
                        {isSelected && (
                          <MaterialIcons
                            name="check"
                            size={14}
                            color="#FFFFFF"
                            style={styles.chipCheck}
                          />
                        )}
                        <Text
                          style={[
                            styles.chipText,
                            isSelected && styles.chipTextSelected,
                            isDisabled && styles.chipTextDisabled,
                          ]}>
                          {chip}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>

                {!(section.key === 'supportNeeds' && preferNotToAnswerActive) && (
                  <View style={styles.otherWrap}>
                    <Text style={styles.otherLabel}>Other (optional)</Text>
                    <TextInput
                      style={[styles.otherInput, !!error && styles.otherInputError]}
                      value={otherValue}
                      onChangeText={text => handleOtherChange(section, text)}
                      placeholder={`Anything else? (${CUSTOM_ANSWER_MAX_LENGTH} characters max)`}
                      placeholderTextColor="#9AA0A6"
                      maxLength={CUSTOM_ANSWER_MAX_LENGTH}
                      multiline
                      accessibilityLabel={`${section.eyebrow} — other, optional`}
                    />
                    <View style={styles.otherFooter}>
                      {error ? (
                        <Text style={styles.otherError}>{error}</Text>
                      ) : (
                        <View />
                      )}
                      <Text style={styles.otherCount}>{remaining} left</Text>
                    </View>
                  </View>
                )}
              </View>
            )}
          </View>
        );
      })}
    </View>
  );
};

export default PersonalizationAccordion;

const styles = StyleSheet.create({
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#D8DEE4',
    marginBottom: 12,
    overflow: 'hidden',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    padding: 16,
    minHeight: 48,
  },
  headerText: {flex: 1, paddingRight: 12},
  eyebrow: {fontSize: 11, fontWeight: '800', letterSpacing: 1.1, color: '#2563EB', marginBottom: 6},
  question: {fontSize: 16, fontWeight: '700', color: '#1F2328', lineHeight: 21},
  summary: {fontSize: 13, color: '#57606A', marginTop: 6},
  body: {paddingHorizontal: 16, paddingBottom: 18},
  helper: {fontSize: 14, lineHeight: 20, color: '#57606A', marginTop: 2},
  optionalNote: {fontSize: 12, color: '#9AA0A6', marginTop: 4, marginBottom: 12, fontStyle: 'italic'},

  chipRow: {flexDirection: 'row', flexWrap: 'wrap', gap: 8},
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: '#D0D7DE',
    backgroundColor: '#FFFFFF',
    minHeight: 40,
  },
  chipSelected: {backgroundColor: '#2563EB', borderColor: '#2563EB'},
  chipDisabled: {opacity: 0.4},
  chipCheck: {marginRight: 6},
  chipText: {fontSize: 13, fontWeight: '600', color: '#24292F'},
  chipTextSelected: {color: '#FFFFFF'},
  chipTextDisabled: {color: '#9AA0A6'},

  otherWrap: {marginTop: 16},
  otherLabel: {fontSize: 12, fontWeight: '700', color: '#57606A', marginBottom: 6},
  otherInput: {
    borderWidth: 1,
    borderColor: '#D0D7DE',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    color: '#1F2328',
    minHeight: 56,
    backgroundColor: '#FFFFFF',
    textAlignVertical: 'top',
  },
  otherInputError: {borderColor: '#DC2626'},
  otherFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginTop: 6,
  },
  otherError: {flex: 1, fontSize: 12, color: '#DC2626', marginRight: 8},
  otherCount: {fontSize: 11, color: '#9AA0A6'},
});
