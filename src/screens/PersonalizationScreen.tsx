import React, {useEffect, useState} from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import MaterialIcons from 'react-native-vector-icons/MaterialIcons';
import {useNavigation} from '@react-navigation/native';
import ChildSelector from '../components/Personalization/ChildSelector';
import PersonalizationInfoModal from '../components/Personalization/PersonalizationInfoModal';
import PersonalizationAccordion from '../components/Personalization/PersonalizationAccordion';
import {useChildrenInfo} from '../hooks/useChildrenInfo';
import {Child} from '../services/ChildrenInfoService';
import {
  PersonalizationSaveError,
  getChildPersonalization,
  saveChildPersonalization,
  skipPersonalization,
} from '../services/PersonalizationDataSource';
import {
  ChildPersonalization,
  EMPTY_PERSONALIZATION_ANSWERS,
  PersonalizationAnswers,
  PersonalizationSectionKey,
} from '../types/personalization';
import {getChildAgeYears, getChildDisplayName} from '../utils/childAge';

interface PersonalizationScreenProps {
  visible: boolean;
  onClose: () => void;
  initialChildId?: number;
  onSaved?: (childId: number) => void;
  onSkipped?: (childId: number) => void;
}

const PersonalizationScreen: React.FC<PersonalizationScreenProps> = ({
  visible,
  onClose,
  initialChildId,
  onSaved,
  onSkipped,
}) => {
  const navigation = useNavigation<any>();
  const {children}: {children: Child[]} = useChildrenInfo();

  const [selectedChildId, setSelectedChildId] = useState<number | null>(null);
  const [answers, setAnswers] = useState<PersonalizationAnswers>(EMPTY_PERSONALIZATION_ANSWERS);
  const [record, setRecord] = useState<ChildPersonalization | null>(null);
  const [isAnswersValid, setIsAnswersValid] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [showSavedNote, setShowSavedNote] = useState(false);
  const [isLoadingAnswers, setIsLoadingAnswers] = useState(false);
  const [saveFieldErrors, setSaveFieldErrors] = useState<
    Partial<Record<PersonalizationSectionKey, string>>
  >({});
  const [saveError, setSaveError] = useState<string | null>(null);

  // Pick a default child whenever the survey opens or the child list changes.
  useEffect(() => {
    if (!visible || children.length === 0) {return;}
    const stillValid = children.some(c => c.id === selectedChildId);
    if (!stillValid) {
      const preferred = children.find(c => c.id === initialChildId) ?? children[0];
      setSelectedChildId(preferred.id);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, children, initialChildId]);

  // Load that child's saved answers whenever the selection changes.
  // getChildPersonalization degrades to an empty profile on any fetch
  // failure rather than throwing (same resilience contract it had when it
  // only read AsyncStorage), so there's no separate "load failed" state to
  // show here — only a brief loading indicator while the request is in flight.
  useEffect(() => {
    if (selectedChildId === null) {return;}
    let cancelled = false;
    setIsLoadingAnswers(true);
    getChildPersonalization(selectedChildId).then(loaded => {
      if (cancelled) {return;}
      setRecord(loaded);
      setAnswers(loaded.answers);
      setShowSavedNote(false);
      setSaveFieldErrors({});
      setSaveError(null);
      setIsLoadingAnswers(false);
    });
    return () => {
      cancelled = true;
    };
  }, [selectedChildId]);

  const selectedChild = children.find(c => c.id === selectedChildId) ?? null;
  const childName = selectedChild ? getChildDisplayName(selectedChild) : 'your child';
  const childAge = selectedChild ? getChildAgeYears(selectedChild) : 0;

  const handleAddChild = () => {
    onClose();
    navigation.navigate('Settings', {openAddChild: true});
  };

  const handleSave = async () => {
    if (selectedChildId === null || isSaving) {return;}
    setIsSaving(true);
    setSaveFieldErrors({});
    setSaveError(null);
    try {
      const saved = await saveChildPersonalization(selectedChildId, answers, childAge);
      setRecord(saved);
      setShowSavedNote(true);
      onSaved?.(selectedChildId);
      setTimeout(() => {
        setShowSavedNote(false);
        onClose();
      }, 900);
    } catch (err) {
      // Never show the caregiver a raw server error or moderation reason
      // code — PersonalizationSaveError already carries only a neutral
      // message. Safe selections in `answers` are untouched here, so the
      // form keeps whatever the caregiver had picked.
      if (err instanceof PersonalizationSaveError && err.field) {
        setSaveFieldErrors({[err.field]: err.message});
        // The accordion auto-expands the rejected section (see
        // PersonalizationAccordion), but that section may be scrolled out of
        // view — this banner near Save is what's actually guaranteed visible.
        setSaveError('One of your answers needs to be changed before saving. See the highlighted question above.');
      } else if (err instanceof PersonalizationSaveError) {
        setSaveError(err.message);
      } else {
        setSaveError("Couldn't save preferences. Please check your connection and try again.");
      }
    } finally {
      setIsSaving(false);
    }
  };

  const handleNotNow = async () => {
    if (selectedChildId !== null && !record?.completed) {
      await skipPersonalization(selectedChildId);
      onSkipped?.(selectedChildId);
    }
    onClose();
  };

  const cancelLabel = record?.completed ? 'Cancel' : 'Not now';

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="fullScreen" onRequestClose={onClose}>
      <SafeAreaView style={styles.safeArea}>
        <KeyboardAvoidingView
          style={styles.keyboardAvoiding}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <View style={styles.header}>
            <View style={styles.titleRow}>
              <Text style={styles.title}>Personalize tips</Text>
              <PersonalizationInfoModal />
            </View>
            <TouchableOpacity
              onPress={onClose}
              hitSlop={{top: 10, bottom: 10, left: 10, right: 10}}
              accessibilityRole="button"
              accessibilityLabel="Close">
              <MaterialIcons name="close" size={24} color="#24292F" />
            </TouchableOpacity>
          </View>

          <ScrollView
            style={styles.scroll}
            contentContainerStyle={styles.scrollContent}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}>
            <ChildSelector
              children={children}
              selectedChildId={selectedChildId}
              onSelect={setSelectedChildId}
              onAddChild={handleAddChild}
            />

            {selectedChild && isLoadingAnswers && (
              <View style={styles.loadingRow}>
                <ActivityIndicator size="small" color="#2563EB" />
                <Text style={styles.loadingText}>Loading {childName}'s preferences…</Text>
              </View>
            )}

            {selectedChild && !isLoadingAnswers && (
              <>
                <Text style={styles.instruction}>
                  Please respond to the optional questions below to help us personalize your
                  tips.
                </Text>

                <PersonalizationAccordion
                  childName={childName}
                  childAge={childAge}
                  answers={answers}
                  onChange={setAnswers}
                  onValidityChange={setIsAnswersValid}
                  serverErrors={saveFieldErrors}
                />
              </>
            )}
          </ScrollView>

          {selectedChild && (
            <View style={styles.footer}>
              {!!saveError && <Text style={styles.saveErrorText}>{saveError}</Text>}
              {showSavedNote && (
                <View style={styles.savedNote}>
                  <MaterialIcons name="check-circle" size={16} color="#1F883D" />
                  <Text style={styles.savedNoteText}>Preferences saved</Text>
                </View>
              )}
              <View style={styles.footerActions}>
                <TouchableOpacity
                  style={styles.secondaryButton}
                  onPress={handleNotNow}
                  accessibilityRole="button">
                  <Text style={styles.secondaryButtonText}>{cancelLabel}</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.primaryButton, !isAnswersValid && styles.primaryButtonDisabled]}
                  onPress={handleSave}
                  disabled={!isAnswersValid || isSaving}
                  accessibilityRole="button">
                  <Text style={styles.primaryButtonText}>{isSaving ? 'Saving…' : 'Save'}</Text>
                </TouchableOpacity>
              </View>
            </View>
          )}
        </KeyboardAvoidingView>
      </SafeAreaView>
    </Modal>
  );
};

export default PersonalizationScreen;

const styles = StyleSheet.create({
  safeArea: {flex: 1, backgroundColor: '#FFFFFF'},
  keyboardAvoiding: {flex: 1},
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: '#D8DEE4',
  },
  titleRow: {flexDirection: 'row', alignItems: 'center', gap: 8},
  title: {fontSize: 20, fontWeight: '800', color: '#1F2328'},
  scroll: {flex: 1},
  scrollContent: {padding: 20, paddingBottom: 32},
  instruction: {fontSize: 14, lineHeight: 20, color: '#57606A', marginTop: 18, marginBottom: 14},
  loadingRow: {flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 24},
  loadingText: {fontSize: 13, color: '#57606A'},
  saveErrorText: {fontSize: 12, color: '#DC2626', textAlign: 'center', marginBottom: 8},
  footer: {
    paddingHorizontal: 20,
    paddingTop: 10,
    paddingBottom: Platform.select({ios: 24, android: 16, default: 16}),
    borderTopWidth: 1,
    borderTopColor: '#D8DEE4',
    backgroundColor: '#FFFFFF',
  },
  savedNote: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    marginBottom: 10,
  },
  savedNoteText: {fontSize: 13, fontWeight: '600', color: '#1F883D'},
  footerActions: {flexDirection: 'row', gap: 10},
  secondaryButton: {
    flex: 1,
    height: 48,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#D0D7DE',
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryButtonText: {fontSize: 14, fontWeight: '700', color: '#57606A'},
  primaryButton: {
    flex: 1,
    height: 48,
    borderRadius: 10,
    backgroundColor: '#2563EB',
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryButtonDisabled: {backgroundColor: '#AFB8C1'},
  primaryButtonText: {fontSize: 14, fontWeight: '700', color: '#FFFFFF'},
});
