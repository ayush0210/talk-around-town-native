// UI MOCKUP ONLY — no network calls, no persistence. All state is local
// (useState) and resets when this screen unmounts. Safe to render standalone
// for design review; see the bottom of this file for wiring notes.
import React, {useState} from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  SafeAreaView,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import LinearGradient from 'react-native-linear-gradient';
import MaterialIcons from 'react-native-vector-icons/MaterialIcons';

const CHILD_NAME = 'Leo';

// ---------------------------------------------------------------------------
// Shared mock data
// ---------------------------------------------------------------------------

type PreferenceKey = 'favorites' | 'skills' | 'needs';

interface QuestionConfig {
  key: PreferenceKey;
  eyebrow: string;
  label: string;
  question: string;
  helper: string;
  chips: string[];
  placeholder: string;
}

const QUESTIONS: QuestionConfig[] = [
  {
    key: 'favorites',
    eyebrow: 'FAVORITE THINGS',
    label: 'Favorites',
    question: `What are some of ${CHILD_NAME}'s favorite things?`,
    helper: `Toys, characters, colors, or activities ${CHILD_NAME} lights up for — for example, dinosaurs, sports, songs.`,
    chips: ['Dinosaurs', 'Sports', 'Songs', 'Animals', 'Cars & trucks', 'Building blocks', 'Water play'],
    placeholder: `Anything else ${CHILD_NAME} loves? (optional)`,
  },
  {
    key: 'skills',
    eyebrow: 'SKILLS IN PROGRESS',
    label: 'Skills',
    question: `What skills are you helping ${CHILD_NAME} learn right now?`,
    helper: "Everyday skills you're practicing together — for example, eating with a spoon, sharing toys.",
    chips: [
      'Eating with a spoon',
      'Sharing toys',
      'Potty training',
      'Getting dressed',
      'Taking turns',
      'Naming feelings',
    ],
    placeholder: 'Any other skills you’re working on? (optional)',
  },
  {
    key: 'needs',
    eyebrow: 'SUPPORT NEEDS',
    label: 'Support Needs',
    question: `Are there developmental or support needs that affect how ${CHILD_NAME} learns?`,
    helper: `This helps us tailor tips to what works for ${CHILD_NAME} — for example, uses an AAC device, physical impairment.`,
    chips: [
      'Uses an AAC device',
      'Physical impairment',
      'Sensory sensitivities',
      'Speech delay',
      'Uses a mobility aid',
      'Prefers visual cues',
    ],
    placeholder: 'Anything else we should know? (optional)',
  },
];

interface Answers {
  favorites: string[];
  skills: string[];
  needs: string[];
}

interface OtherText {
  favorites: string;
  skills: string;
  needs: string;
}

const EMPTY_ANSWERS: Answers = {favorites: [], skills: [], needs: []};
const EMPTY_OTHER: OtherText = {favorites: '', skills: '', needs: ''};

const summarizeAnswer = (selected: string[], other: string): string => {
  const parts = [...selected];
  if (other.trim()) {
    parts.push(other.trim());
  }
  return parts.length > 0 ? parts.join(', ') : 'No answer yet';
};

const makeChipToggler =
  (setAnswers: React.Dispatch<React.SetStateAction<Answers>>) =>
  (field: PreferenceKey, value: string) => {
    setAnswers(prev => {
      const values = prev[field];
      const nextValues = values.includes(value)
        ? values.filter(item => item !== value)
        : [...values, value];
      return {...prev, [field]: nextValues};
    });
  };

const makeOtherSetter =
  (setOther: React.Dispatch<React.SetStateAction<OtherText>>) =>
  (field: PreferenceKey, value: string) => {
    setOther(prev => ({...prev, [field]: value}));
  };

// ---------------------------------------------------------------------------
// Shared pieces
// ---------------------------------------------------------------------------

const ChipField: React.FC<{
  chips: string[];
  selected: string[];
  onToggle: (value: string) => void;
  otherValue: string;
  onOtherChange: (value: string) => void;
  otherPlaceholder: string;
}> = ({chips, selected, onToggle, otherValue, onOtherChange, otherPlaceholder}) => (
  <View>
    <View style={styles.chipRow}>
      {chips.map(chip => {
        const isSelected = selected.includes(chip);
        return (
          <Pressable
            key={chip}
            onPress={() => onToggle(chip)}
            hitSlop={{top: 4, bottom: 4, left: 4, right: 4}}
            accessibilityRole="button"
            accessibilityState={{selected: isSelected}}
            accessibilityLabel={chip}
            style={({pressed}) => [
              styles.chip,
              isSelected && styles.chipSelected,
              pressed && styles.chipPressed,
            ]}>
            <Text style={[styles.chipText, isSelected && styles.chipTextSelected]}>{chip}</Text>
          </Pressable>
        );
      })}
    </View>
    <Text style={styles.otherLabel}>Other</Text>
    <TextInput
      style={styles.otherInput}
      value={otherValue}
      onChangeText={onOtherChange}
      placeholder={otherPlaceholder}
      placeholderTextColor="#9AA0A6"
      multiline
      numberOfLines={3}
      textAlignVertical="top"
      blurOnSubmit
    />
  </View>
);

const SegmentedControl: React.FC<{
  active: ConceptKey;
  onChange: (key: ConceptKey) => void;
}> = ({active, onChange}) => (
  <View style={styles.segmentedWrap}>
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={styles.segmentedContent}>
      {CONCEPTS.map(concept => {
        const isActive = active === concept.key;
        return (
          <TouchableOpacity
            key={concept.key}
            onPress={() => onChange(concept.key)}
            accessibilityRole="button"
            accessibilityState={{selected: isActive}}
            style={[styles.segment, isActive && styles.segmentActive]}>
            <Text style={[styles.segmentText, isActive && styles.segmentTextActive]}>
              {concept.label}
            </Text>
          </TouchableOpacity>
        );
      })}
    </ScrollView>
  </View>
);

// ---------------------------------------------------------------------------
// Concept 1 — Card Wizard
// ---------------------------------------------------------------------------

const CardWizard: React.FC = () => {
  const [step, setStep] = useState(0);
  const [answers, setAnswers] = useState<Answers>(EMPTY_ANSWERS);
  const [other, setOther] = useState<OtherText>(EMPTY_OTHER);
  const [done, setDone] = useState(false);

  const toggleChip = makeChipToggler(setAnswers);
  const setOtherField = makeOtherSetter(setOther);
  const question = QUESTIONS[step];
  const progress = (step + 1) / QUESTIONS.length;

  const reset = () => {
    setStep(0);
    setAnswers(EMPTY_ANSWERS);
    setOther(EMPTY_OTHER);
    setDone(false);
  };

  const goNext = () => {
    if (step === QUESTIONS.length - 1) {
      setDone(true);
      return;
    }
    setStep(current => current + 1);
  };

  const goBack = () => setStep(current => Math.max(0, current - 1));

  if (done) {
    return (
      <View style={styles.wizardCard}>
        <View style={styles.successIcon}>
          <MaterialIcons name="check" size={28} color="#FFFFFF" />
        </View>
        <Text style={styles.sectionTitle}>All set for {CHILD_NAME}!</Text>
        <Text style={styles.helperText}>
          ENACT will use these answers, along with {CHILD_NAME}'s age, to tailor tips. You can
          update them anytime.
        </Text>
        <TouchableOpacity style={styles.primaryButton} onPress={reset} accessibilityRole="button">
          <Text style={styles.primaryButtonText}>Start over</Text>
        </TouchableOpacity>
      </View>
    );
  }

  return (
    <View style={styles.wizardCard}>
      <View style={styles.progressHeader}>
        <Text style={styles.progressLabel}>
          Step {step + 1} of {QUESTIONS.length}
        </Text>
        <View style={styles.progressTrack}>
          <View style={[styles.progressFill, {width: `${progress * 100}%`}]} />
        </View>
      </View>
      <View style={styles.stepDots}>
        {QUESTIONS.map((item, index) => (
          <View
            key={item.key}
            style={[styles.stepDot, index <= step && styles.stepDotActive]}
          />
        ))}
      </View>

      <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
        <Text style={styles.eyebrow}>{question.eyebrow}</Text>
        <Text style={styles.questionTitle}>{question.question}</Text>
        <Text style={styles.helperText}>{question.helper}</Text>

        <ChipField
          chips={question.chips}
          selected={answers[question.key]}
          onToggle={value => toggleChip(question.key, value)}
          otherValue={other[question.key]}
          onOtherChange={value => setOtherField(question.key, value)}
          otherPlaceholder={question.placeholder}
        />
        <Text style={styles.optionalNote}>Optional — you can skip any question.</Text>
      </ScrollView>

      <View style={styles.wizardActions}>
        <TouchableOpacity
          style={[styles.secondaryButton, step === 0 && styles.buttonDisabled]}
          onPress={goBack}
          disabled={step === 0}
          accessibilityRole="button">
          <Text style={styles.secondaryButtonText}>Back</Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.skipButton} onPress={goNext} accessibilityRole="button">
          <Text style={styles.skipButtonText}>Skip</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={styles.primaryButtonSmall}
          onPress={goNext}
          accessibilityRole="button">
          <Text style={styles.primaryButtonText}>
            {step === QUESTIONS.length - 1 ? 'Save' : 'Next'}
          </Text>
          <MaterialIcons name="arrow-forward" size={18} color="#FFFFFF" />
        </TouchableOpacity>
      </View>
    </View>
  );
};

// ---------------------------------------------------------------------------
// Concept 2 — Accordion Form
// ---------------------------------------------------------------------------

const AccordionForm: React.FC = () => {
  const [expanded, setExpanded] = useState<PreferenceKey | null>('favorites');
  const [answers, setAnswers] = useState<Answers>(EMPTY_ANSWERS);
  const [other, setOther] = useState<OtherText>(EMPTY_OTHER);
  const [savedMessageVisible, setSavedMessageVisible] = useState(false);

  const toggleChip = makeChipToggler(setAnswers);
  const setOtherField = makeOtherSetter(setOther);

  const toggleSection = (key: PreferenceKey) => {
    setExpanded(current => (current === key ? null : key));
  };

  return (
    <View>
      {QUESTIONS.map(question => {
        const isExpanded = expanded === question.key;
        return (
          <View key={question.key} style={styles.accordionCard}>
            <Pressable
              onPress={() => toggleSection(question.key)}
              accessibilityRole="button"
              accessibilityState={{expanded: isExpanded}}
              style={styles.accordionHeader}>
              <View style={styles.accordionHeaderText}>
                <Text style={styles.eyebrow}>{question.eyebrow}</Text>
                <Text style={styles.accordionQuestion}>{question.question}</Text>
                {!isExpanded && (
                  <Text style={styles.accordionSummary} numberOfLines={2}>
                    {summarizeAnswer(answers[question.key], other[question.key])}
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
              <View style={styles.accordionBody}>
                <Text style={styles.helperText}>{question.helper}</Text>
                <ChipField
                  chips={question.chips}
                  selected={answers[question.key]}
                  onToggle={value => toggleChip(question.key, value)}
                  otherValue={other[question.key]}
                  onOtherChange={value => setOtherField(question.key, value)}
                  otherPlaceholder={question.placeholder}
                />
              </View>
            )}
          </View>
        );
      })}

      <TouchableOpacity
        style={styles.primaryButton}
        onPress={() => setSavedMessageVisible(true)}
        accessibilityRole="button">
        <Text style={styles.primaryButtonText}>Save Preferences</Text>
      </TouchableOpacity>
      {savedMessageVisible && (
        <View style={styles.savedNote}>
          <MaterialIcons name="check-circle" size={16} color="#1F883D" />
          <Text style={styles.savedNoteText}>Preferences saved</Text>
        </View>
      )}
    </View>
  );
};

// ---------------------------------------------------------------------------
// Concept 3 — In-Feed Card
// ---------------------------------------------------------------------------

const MOCK_TIPS = [
  {
    title: 'Counting Steps Together',
    body: `Turn everyday walks into a counting game with ${CHILD_NAME} — count stairs, trees, or parked cars as you go.`,
  },
  {
    title: 'Story Time Twist',
    body: `Ask ${CHILD_NAME} to guess what happens next before you turn the page. It builds prediction and listening skills.`,
  },
];

const TipCard: React.FC<{title: string; body: string}> = ({title, body}) => (
  <View style={styles.tipCardShadow}>
    <LinearGradient colors={['#FFFFFF', '#F8F9FA']} style={styles.tipGradient}>
      <View style={styles.tipHeader}>
        <MaterialIcons name="auto-awesome" size={22} color="#8B5CF6" style={styles.tipHeaderIcon} />
        <Text style={styles.tipTitle}>{title}</Text>
      </View>
      <Text style={styles.tipBody}>{body}</Text>
    </LinearGradient>
  </View>
);

const InFeedCard: React.FC = () => {
  const quickChips = QUESTIONS[0].chips.slice(0, 4);
  const [dismissed, setDismissed] = useState(false);
  const [quickSelected, setQuickSelected] = useState<string[]>([]);
  const [modalVisible, setModalVisible] = useState(false);
  const [answers, setAnswers] = useState<Answers>(EMPTY_ANSWERS);
  const [other, setOther] = useState<OtherText>(EMPTY_OTHER);

  const toggleChip = makeChipToggler(setAnswers);
  const setOtherField = makeOtherSetter(setOther);

  const toggleQuickChip = (value: string) => {
    setQuickSelected(prev =>
      prev.includes(value) ? prev.filter(item => item !== value) : [...prev, value],
    );
  };

  const openFullQuestions = () => {
    setAnswers(prev => {
      const merged = new Set([...prev.favorites, ...quickSelected]);
      return {...prev, favorites: Array.from(merged)};
    });
    setModalVisible(true);
  };

  return (
    <View>
      <TipCard title={MOCK_TIPS[0].title} body={MOCK_TIPS[0].body} />

      {!dismissed && (
        <View style={styles.feedCardShadow}>
          <LinearGradient colors={['#EEF2FF', '#F5F3FF']} style={styles.feedGradient}>
            <View style={styles.feedHeader}>
              <View style={styles.feedIconWrap}>
                <MaterialIcons name="auto-awesome" size={20} color="#7C3AED" />
              </View>
              <View style={styles.feedHeaderText}>
                <Text style={styles.feedTitle}>Help us personalize {CHILD_NAME}'s tips</Text>
                <Text style={styles.feedSubtitle}>
                  A couple of quick picks go a long way. Totally optional.
                </Text>
              </View>
              <TouchableOpacity
                onPress={() => setDismissed(true)}
                hitSlop={{top: 8, bottom: 8, left: 8, right: 8}}
                accessibilityLabel="Dismiss personalization card">
                <MaterialIcons name="close" size={18} color="#6E7781" />
              </TouchableOpacity>
            </View>

            <View style={styles.chipRow}>
              {quickChips.map(chip => {
                const isSelected = quickSelected.includes(chip);
                return (
                  <Pressable
                    key={chip}
                    onPress={() => toggleQuickChip(chip)}
                    accessibilityRole="button"
                    accessibilityState={{selected: isSelected}}
                    style={[styles.chip, isSelected && styles.chipSelected]}>
                    <Text style={[styles.chipText, isSelected && styles.chipTextSelected]}>
                      {chip}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            <View style={styles.feedActions}>
              <TouchableOpacity onPress={() => setDismissed(true)} accessibilityRole="button">
                <Text style={styles.feedNotNow}>Not now</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.primaryButtonSmall}
                onPress={openFullQuestions}
                accessibilityRole="button">
                <Text style={styles.primaryButtonText}>Personalize Tips</Text>
                <MaterialIcons name="arrow-forward" size={16} color="#FFFFFF" />
              </TouchableOpacity>
            </View>
          </LinearGradient>
        </View>
      )}

      <TipCard title={MOCK_TIPS[1].title} body={MOCK_TIPS[1].body} />

      <Modal
        visible={modalVisible}
        transparent
        animationType="slide"
        onRequestClose={() => setModalVisible(false)}>
        <KeyboardAvoidingView
          style={styles.modalOverlay}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <View style={styles.modalSheet}>
            <View style={styles.modalHandle} />
            <View style={styles.modalHeaderRow}>
              <Text style={styles.modalTitle}>Personalize {CHILD_NAME}'s tips</Text>
              <TouchableOpacity
                onPress={() => setModalVisible(false)}
                hitSlop={{top: 8, bottom: 8, left: 8, right: 8}}
                accessibilityLabel="Close">
                <MaterialIcons name="close" size={22} color="#24292F" />
              </TouchableOpacity>
            </View>
            <ScrollView style={styles.modalScroll} showsVerticalScrollIndicator={false}>
              {QUESTIONS.map(question => (
                <View key={question.key} style={styles.modalSection}>
                  <Text style={styles.eyebrow}>{question.eyebrow}</Text>
                  <Text style={styles.modalSectionTitle}>{question.question}</Text>
                  <Text style={styles.helperText}>{question.helper}</Text>
                  <ChipField
                    chips={question.chips}
                    selected={answers[question.key]}
                    onToggle={value => toggleChip(question.key, value)}
                    otherValue={other[question.key]}
                    onOtherChange={value => setOtherField(question.key, value)}
                    otherPlaceholder={question.placeholder}
                  />
                </View>
              ))}
            </ScrollView>
            <View style={styles.modalActions}>
              <TouchableOpacity
                style={styles.secondaryButton}
                onPress={() => setModalVisible(false)}
                accessibilityRole="button">
                <Text style={styles.secondaryButtonText}>Not now</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.primaryButtonSmall}
                onPress={() => {
                  setDismissed(true);
                  setModalVisible(false);
                }}
                accessibilityRole="button">
                <Text style={styles.primaryButtonText}>Save</Text>
              </TouchableOpacity>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
};

// ---------------------------------------------------------------------------
// Concept 4 — Quarterly Review
// ---------------------------------------------------------------------------

const SAVED_FIXTURE: Answers = {
  favorites: ['Dinosaurs', 'Songs'],
  skills: ['Sharing toys'],
  needs: ['Uses an AAC device'],
};

const QuarterlyReview: React.FC = () => {
  const [hasAnswered, setHasAnswered] = useState(true);
  const [bannerDismissed, setBannerDismissed] = useState(false);
  const [reviewNote, setReviewNote] = useState<string | null>(null);
  const [lastReviewed, setLastReviewed] = useState('June 14, 2026');
  const [savedAnswers, setSavedAnswers] = useState<Answers>(SAVED_FIXTURE);
  const [savedOther, setSavedOther] = useState<OtherText>(EMPTY_OTHER);
  const [modalVisible, setModalVisible] = useState(false);
  const [draftAnswers, setDraftAnswers] = useState<Answers>(EMPTY_ANSWERS);
  const [draftOther, setDraftOther] = useState<OtherText>(EMPTY_OTHER);

  const toggleDraftChip = makeChipToggler(setDraftAnswers);
  const setDraftOtherField = makeOtherSetter(setDraftOther);

  const effectiveAnswers = hasAnswered ? savedAnswers : EMPTY_ANSWERS;
  const effectiveOther = hasAnswered ? savedOther : EMPTY_OTHER;

  const openReviewModal = () => {
    setDraftAnswers(hasAnswered ? savedAnswers : EMPTY_ANSWERS);
    setDraftOther(hasAnswered ? savedOther : EMPTY_OTHER);
    setModalVisible(true);
  };

  const handleEverythingCorrect = () => {
    setLastReviewed('Today');
    setBannerDismissed(true);
    setReviewNote("Thanks! We'll check back with you in a few months.");
  };

  const handleRemindLater = () => {
    setBannerDismissed(true);
    setReviewNote("No problem — we'll remind you again in two weeks.");
  };

  const handleSaveChanges = () => {
    setSavedAnswers(draftAnswers);
    setSavedOther(draftOther);
    setHasAnswered(true);
    setLastReviewed('Today');
    setModalVisible(false);
    setBannerDismissed(true);
    setReviewNote(`${CHILD_NAME}'s preferences are up to date.`);
  };

  const showBannerAgain = () => {
    setBannerDismissed(false);
    setReviewNote(null);
  };

  return (
    <View>
      <View style={styles.demoToggleRow}>
        <Text style={styles.demoToggleLabel}>Preview as</Text>
        <View style={styles.demoTogglePillWrap}>
          <TouchableOpacity
            style={[styles.demoTogglePill, hasAnswered && styles.demoTogglePillActive]}
            onPress={() => setHasAnswered(true)}
            accessibilityRole="button">
            <Text
              style={[
                styles.demoTogglePillText,
                hasAnswered && styles.demoTogglePillTextActive,
              ]}>
              Returning caregiver
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.demoTogglePill, !hasAnswered && styles.demoTogglePillActive]}
            onPress={() => setHasAnswered(false)}
            accessibilityRole="button">
            <Text
              style={[
                styles.demoTogglePillText,
                !hasAnswered && styles.demoTogglePillTextActive,
              ]}>
              New caregiver (empty)
            </Text>
          </TouchableOpacity>
        </View>
      </View>

      {!bannerDismissed && (
        <View style={styles.reviewBanner}>
          <View style={styles.reviewBannerIconWrap}>
            <MaterialIcons name="event-repeat" size={20} color="#B45309" />
          </View>
          <View style={styles.reviewBannerBody}>
            <Text style={styles.reviewBannerTitle}>
              Are {CHILD_NAME}'s preferences still up to date?
            </Text>
            <Text style={styles.reviewBannerText}>
              It has been three months since they were reviewed. Keeping them current helps us
              provide more relevant tips.
            </Text>
            <View style={styles.reviewBannerActions}>
              <TouchableOpacity onPress={handleEverythingCorrect} accessibilityRole="button">
                <Text style={styles.reviewBannerLinkPrimary}>Everything is correct</Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={openReviewModal} accessibilityRole="button">
                <Text style={styles.reviewBannerLink}>Review preferences</Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={handleRemindLater} accessibilityRole="button">
                <Text style={styles.reviewBannerLink}>Remind me later</Text>
              </TouchableOpacity>
            </View>
          </View>
          <TouchableOpacity
            onPress={() => setBannerDismissed(true)}
            hitSlop={{top: 8, bottom: 8, left: 8, right: 8}}
            accessibilityLabel="Dismiss banner">
            <MaterialIcons name="close" size={18} color="#92400E" />
          </TouchableOpacity>
        </View>
      )}

      {bannerDismissed && reviewNote && (
        <View style={styles.reviewNoteWrap}>
          <MaterialIcons name="check-circle" size={16} color="#1F883D" />
          <Text style={styles.savedNoteText}>{reviewNote}</Text>
          <TouchableOpacity onPress={showBannerAgain} accessibilityRole="button">
            <Text style={styles.reviewNoteReset}>Show banner again</Text>
          </TouchableOpacity>
        </View>
      )}

      {hasAnswered ? (
        <View style={styles.summaryCard}>
          <View style={styles.summaryCardHeader}>
            <Text style={styles.sectionTitle}>Saved preferences</Text>
            <Text style={styles.lastReviewedText}>Last reviewed {lastReviewed}</Text>
          </View>
          {QUESTIONS.map(question => (
            <View key={question.key} style={styles.summaryRow}>
              <Text style={styles.summaryRowLabel}>{question.label}</Text>
              <Text style={styles.summaryRowValue}>
                {summarizeAnswer(effectiveAnswers[question.key], effectiveOther[question.key])}
              </Text>
            </View>
          ))}
          <TouchableOpacity
            style={styles.secondaryButton}
            onPress={openReviewModal}
            accessibilityRole="button">
            <Text style={styles.secondaryButtonText}>Edit preferences</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <View style={styles.emptyStateCard}>
          <MaterialIcons name="tune" size={28} color="#9AA0A6" />
          <Text style={styles.sectionTitle}>No preferences saved yet</Text>
          <Text style={styles.helperText}>
            Answer a few quick questions so tips can be tailored to {CHILD_NAME}.
          </Text>
          <TouchableOpacity
            style={styles.primaryButtonSmall}
            onPress={openReviewModal}
            accessibilityRole="button">
            <Text style={styles.primaryButtonText}>Add preferences</Text>
          </TouchableOpacity>
        </View>
      )}

      <Modal
        visible={modalVisible}
        transparent
        animationType="slide"
        onRequestClose={() => setModalVisible(false)}>
        <KeyboardAvoidingView
          style={styles.modalOverlay}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <View style={styles.modalSheet}>
            <View style={styles.modalHandle} />
            <View style={styles.modalHeaderRow}>
              <Text style={styles.modalTitle}>Review {CHILD_NAME}'s preferences</Text>
              <TouchableOpacity
                onPress={() => setModalVisible(false)}
                hitSlop={{top: 8, bottom: 8, left: 8, right: 8}}
                accessibilityLabel="Close">
                <MaterialIcons name="close" size={22} color="#24292F" />
              </TouchableOpacity>
            </View>
            <ScrollView style={styles.modalScroll} showsVerticalScrollIndicator={false}>
              {QUESTIONS.map(question => (
                <View key={question.key} style={styles.modalSection}>
                  <Text style={styles.eyebrow}>{question.eyebrow}</Text>
                  <Text style={styles.modalSectionTitle}>{question.question}</Text>
                  <Text style={styles.helperText}>{question.helper}</Text>
                  <ChipField
                    chips={question.chips}
                    selected={draftAnswers[question.key]}
                    onToggle={value => toggleDraftChip(question.key, value)}
                    otherValue={draftOther[question.key]}
                    onOtherChange={value => setDraftOtherField(question.key, value)}
                    otherPlaceholder={question.placeholder}
                  />
                </View>
              ))}
            </ScrollView>
            <View style={styles.modalActions}>
              <TouchableOpacity
                style={styles.secondaryButton}
                onPress={() => setModalVisible(false)}
                accessibilityRole="button">
                <Text style={styles.secondaryButtonText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.primaryButtonSmall}
                onPress={handleSaveChanges}
                accessibilityRole="button">
                <Text style={styles.primaryButtonText}>Save Changes</Text>
              </TouchableOpacity>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
};

// ---------------------------------------------------------------------------
// Screen shell
// ---------------------------------------------------------------------------

type ConceptKey = 'wizard' | 'accordion' | 'feed' | 'review';

const CONCEPTS: {key: ConceptKey; label: string}[] = [
  {key: 'wizard', label: 'Card Wizard'},
  {key: 'accordion', label: 'Accordion'},
  {key: 'feed', label: 'In-Feed Card'},
  {key: 'review', label: 'Quarterly Review'},
];

const PersonalizationMockupScreen: React.FC = () => {
  const [activeConcept, setActiveConcept] = useState<ConceptKey>('wizard');

  return (
    <SafeAreaView style={styles.screen}>
      <StatusBar barStyle="dark-content" backgroundColor="#FFFFFF" />
      <View style={styles.header}>
        <Text style={styles.brand}>ENACT</Text>
        <Text style={styles.headerTitle}>Personalization mockups</Text>
        <Text style={styles.headerSubtitle}>UI review only — no data is saved</Text>
      </View>

      <SegmentedControl active={activeConcept} onChange={setActiveConcept} />

      <ScrollView
        style={styles.body}
        contentContainerStyle={styles.bodyContent}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}>
        {activeConcept === 'wizard' && <CardWizard />}
        {activeConcept === 'accordion' && <AccordionForm />}
        {activeConcept === 'feed' && <InFeedCard />}
        {activeConcept === 'review' && <QuarterlyReview />}
      </ScrollView>
    </SafeAreaView>
  );
};

export default PersonalizationMockupScreen;

// ---------------------------------------------------------------------------
// Styles
// ---------------------------------------------------------------------------

const styles = StyleSheet.create({
  screen: {flex: 1, backgroundColor: '#F6F8FA'},
  header: {
    paddingHorizontal: 20,
    paddingTop: 16,
    paddingBottom: 12,
    backgroundColor: '#FFFFFF',
    borderBottomWidth: 1,
    borderBottomColor: '#D8DEE4',
  },
  brand: {fontSize: 12, fontWeight: '800', letterSpacing: 1.7, color: '#2563EB'},
  headerTitle: {fontSize: 22, fontWeight: '800', color: '#1F2328', marginTop: 4},
  headerSubtitle: {fontSize: 13, color: '#57606A', marginTop: 2},

  segmentedWrap: {
    backgroundColor: '#FFFFFF',
    borderBottomWidth: 1,
    borderBottomColor: '#D8DEE4',
  },
  segmentedContent: {paddingHorizontal: 16, paddingVertical: 10, gap: 8},
  segment: {
    paddingHorizontal: 16,
    paddingVertical: 9,
    borderRadius: 20,
    backgroundColor: '#F6F8FA',
    borderWidth: 1,
    borderColor: '#D8DEE4',
    marginRight: 8,
  },
  segmentActive: {backgroundColor: '#2563EB', borderColor: '#2563EB'},
  segmentText: {fontSize: 13, fontWeight: '600', color: '#57606A'},
  segmentTextActive: {color: '#FFFFFF'},

  body: {flex: 1},
  bodyContent: {padding: 16, paddingBottom: 40},

  eyebrow: {fontSize: 11, fontWeight: '800', letterSpacing: 1.2, color: '#2563EB', marginBottom: 8},
  questionTitle: {fontSize: 21, lineHeight: 27, fontWeight: '800', color: '#1F2328', letterSpacing: -0.3},
  helperText: {fontSize: 14, lineHeight: 20, color: '#57606A', marginTop: 8, marginBottom: 4},
  sectionTitle: {fontSize: 17, fontWeight: '700', color: '#1F2328'},
  optionalNote: {fontSize: 12, color: '#9AA0A6', marginTop: 12, fontStyle: 'italic'},

  chipRow: {flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 14},
  chip: {
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: '#D0D7DE',
    backgroundColor: '#FFFFFF',
    minHeight: 36,
    justifyContent: 'center',
  },
  chipSelected: {backgroundColor: '#2563EB', borderColor: '#2563EB'},
  chipPressed: {opacity: 0.7},
  chipText: {fontSize: 13, fontWeight: '600', color: '#24292F'},
  chipTextSelected: {color: '#FFFFFF'},

  otherLabel: {fontSize: 12, fontWeight: '700', color: '#57606A', marginTop: 16, marginBottom: 6},
  otherInput: {
    borderWidth: 1,
    borderColor: '#D0D7DE',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    color: '#1F2328',
    minHeight: 72,
    backgroundColor: '#FFFFFF',
  },

  primaryButton: {
    height: 50,
    borderRadius: 10,
    backgroundColor: '#2563EB',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    marginTop: 18,
  },
  primaryButtonSmall: {
    flex: 1,
    height: 46,
    borderRadius: 10,
    backgroundColor: '#2563EB',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 12,
  },
  primaryButtonText: {fontSize: 14, fontWeight: '700', color: '#FFFFFF'},
  secondaryButton: {
    flex: 1,
    height: 46,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#D0D7DE',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 18,
  },
  secondaryButtonText: {fontSize: 14, fontWeight: '700', color: '#57606A'},
  buttonDisabled: {opacity: 0.4},

  // Card Wizard
  wizardCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#D8DEE4',
    padding: 18,
    minHeight: 420,
  },
  progressHeader: {marginBottom: 10},
  progressLabel: {fontSize: 12, fontWeight: '600', color: '#57606A', marginBottom: 7},
  progressTrack: {height: 5, borderRadius: 99, backgroundColor: '#EAEEF2', overflow: 'hidden'},
  progressFill: {height: '100%', borderRadius: 99, backgroundColor: '#2563EB'},
  stepDots: {flexDirection: 'row', gap: 6, marginBottom: 18},
  stepDot: {width: 8, height: 8, borderRadius: 4, backgroundColor: '#D8DEE4'},
  stepDotActive: {backgroundColor: '#2563EB'},
  wizardActions: {flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 16},
  skipButton: {paddingHorizontal: 10, height: 46, alignItems: 'center', justifyContent: 'center'},
  skipButtonText: {fontSize: 14, fontWeight: '600', color: '#6E7781'},
  successIcon: {
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: '#1F883D',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16,
    alignSelf: 'center',
  },

  // Accordion
  accordionCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#D8DEE4',
    marginBottom: 12,
    overflow: 'hidden',
  },
  accordionHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    padding: 16,
    minHeight: 48,
  },
  accordionHeaderText: {flex: 1, paddingRight: 12},
  accordionQuestion: {fontSize: 16, fontWeight: '700', color: '#1F2328', lineHeight: 21},
  accordionSummary: {fontSize: 13, color: '#57606A', marginTop: 6},
  accordionBody: {paddingHorizontal: 16, paddingBottom: 18},

  savedNote: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    justifyContent: 'center',
    marginTop: 12,
  },
  savedNoteText: {fontSize: 13, fontWeight: '600', color: '#1F883D'},

  // In-feed
  tipCardShadow: {
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    marginBottom: 14,
    shadowColor: '#000',
    shadowOffset: {width: 0, height: 2},
    shadowOpacity: 0.08,
    shadowRadius: 4,
    elevation: 3,
  },
  tipGradient: {borderRadius: 14, padding: 16},
  tipHeader: {flexDirection: 'row', alignItems: 'center', marginBottom: 8},
  tipHeaderIcon: {marginRight: 10},
  tipTitle: {fontSize: 15, fontWeight: '700', color: '#1F2328', flex: 1},
  tipBody: {fontSize: 14, lineHeight: 20, color: '#444C56'},

  feedCardShadow: {
    borderRadius: 16,
    marginBottom: 14,
    shadowColor: '#7C3AED',
    shadowOffset: {width: 0, height: 3},
    shadowOpacity: 0.12,
    shadowRadius: 6,
    elevation: 3,
  },
  feedGradient: {
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: '#E4DEFB',
  },
  feedHeader: {flexDirection: 'row', alignItems: 'flex-start', gap: 10},
  feedIconWrap: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  feedHeaderText: {flex: 1},
  feedTitle: {fontSize: 15, fontWeight: '700', color: '#312E81'},
  feedSubtitle: {fontSize: 12, color: '#5B21B6', marginTop: 2},
  feedActions: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 16,
    gap: 12,
  },
  feedNotNow: {fontSize: 13, fontWeight: '600', color: '#6E7781'},

  // Quarterly review
  demoToggleRow: {marginBottom: 14},
  demoToggleLabel: {fontSize: 11, fontWeight: '700', letterSpacing: 0.8, color: '#9AA0A6', marginBottom: 8, textTransform: 'uppercase'},
  demoTogglePillWrap: {flexDirection: 'row', gap: 8},
  demoTogglePill: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#D0D7DE',
    backgroundColor: '#FFFFFF',
  },
  demoTogglePillActive: {backgroundColor: '#1F2328', borderColor: '#1F2328'},
  demoTogglePillText: {fontSize: 12, fontWeight: '600', color: '#57606A'},
  demoTogglePillTextActive: {color: '#FFFFFF'},

  reviewBanner: {
    flexDirection: 'row',
    gap: 12,
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FDE68A',
    borderRadius: 14,
    padding: 14,
    marginBottom: 14,
  },
  reviewBannerIconWrap: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: '#FEF3C7',
    alignItems: 'center',
    justifyContent: 'center',
  },
  reviewBannerBody: {flex: 1},
  reviewBannerTitle: {fontSize: 14, fontWeight: '700', color: '#78350F'},
  reviewBannerText: {fontSize: 13, lineHeight: 18, color: '#92400E', marginTop: 4},
  reviewBannerActions: {flexDirection: 'row', flexWrap: 'wrap', gap: 16, marginTop: 10},
  reviewBannerLinkPrimary: {fontSize: 13, fontWeight: '700', color: '#B45309'},
  reviewBannerLink: {fontSize: 13, fontWeight: '600', color: '#92400E'},

  reviewNoteWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#F0FDF4',
    borderWidth: 1,
    borderColor: '#BBF7D0',
    borderRadius: 10,
    padding: 12,
    marginBottom: 14,
  },
  reviewNoteReset: {fontSize: 12, fontWeight: '700', color: '#2563EB', marginLeft: 'auto'},

  summaryCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#D8DEE4',
    padding: 16,
  },
  summaryCardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  lastReviewedText: {fontSize: 12, color: '#9AA0A6'},
  summaryRow: {
    borderTopWidth: 1,
    borderTopColor: '#EAEEF2',
    paddingVertical: 10,
  },
  summaryRowLabel: {fontSize: 12, fontWeight: '700', color: '#2563EB', marginBottom: 3},
  summaryRowValue: {fontSize: 14, color: '#24292F', lineHeight: 19},

  emptyStateCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#D8DEE4',
    borderStyle: 'dashed',
    padding: 24,
    alignItems: 'center',
  },

  // Modal (bottom sheet)
  modalOverlay: {flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'flex-end'},
  modalSheet: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    paddingHorizontal: 20,
    paddingTop: 10,
    paddingBottom: Platform.select({ios: 34, android: 22, default: 22}),
    maxHeight: '85%',
  },
  modalHandle: {
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#D8DEE4',
    alignSelf: 'center',
    marginBottom: 14,
  },
  modalHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  modalTitle: {fontSize: 18, fontWeight: '800', color: '#1F2328', flex: 1, marginRight: 12},
  modalScroll: {flexGrow: 0},
  modalSection: {marginBottom: 22},
  modalSectionTitle: {fontSize: 16, fontWeight: '700', color: '#1F2328', lineHeight: 21},
  modalActions: {flexDirection: 'row', gap: 10, marginTop: 4},
});

/**
 * MINIMAL WIRING TO PREVIEW THIS SCREEN
 * --------------------------------------
 * This screen is self-contained and not wired into navigation. To view it
 * temporarily, either:
 *
 * 1) Render it directly from App.tsx (simplest):
 *      import PersonalizationMockupScreen from './src/screens/PersonalizationMockupScreen';
 *      // replace the app's root render with:
 *      export default function App() {
 *        return <PersonalizationMockupScreen />;
 *      }
 *
 * 2) Or add a temporary stack screen in src/components/Navigation.tsx:
 *      import PersonalizationMockupScreen from '../screens/PersonalizationMockupScreen';
 *      <Stack.Screen name="PersonalizationMockup" component={PersonalizationMockupScreen} />
 *    then navigate to it with navigation.navigate('PersonalizationMockup').
 *
 * Remove either change once the design review is done — neither is meant to
 * ship.
 */
