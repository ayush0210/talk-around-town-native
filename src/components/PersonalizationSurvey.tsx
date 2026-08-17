import React, {useContext, useEffect, useMemo, useState} from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  SafeAreaView,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import LinearGradient from 'react-native-linear-gradient';
import MaterialIcons from 'react-native-vector-icons/MaterialIcons';
import {AuthContext} from '../context/AuthContext';
import {BASE_URL} from '../config';

interface SurveyData {
  contentPreferences: string[];
  developmentalGoals: string[];
  activityPreferences: string[];
}

interface Option {
  label: string;
  icon: string;
}

const QUESTIONS: Array<{
  eyebrow: string;
  title: string;
  helper: string;
  limit?: number;
  field: keyof SurveyData;
  options: Option[];
}> = [
  {
    eyebrow: 'LEARNING FOCUS',
    title: 'What should we build into your child’s tips?',
    helper: 'Choose the areas that feel most useful right now.',
    field: 'contentPreferences',
    options: [
      {label: 'Language', icon: 'forum'},
      {label: 'Literacy', icon: 'menu-book'},
      {label: 'Early science', icon: 'science'},
      {label: 'Social-emotional skills', icon: 'favorite'},
    ],
  },
  {
    eyebrow: 'CURRENT GOALS',
    title: 'What would you most like to help your child with?',
    helper: 'Select up to three. You can change these anytime.',
    limit: 3,
    field: 'developmentalGoals',
    options: [
      {label: 'Talking and conversations', icon: 'record-voice-over'},
      {label: 'Books and reading', icon: 'auto-stories'},
      {label: 'Curiosity and exploration', icon: 'travel-explore'},
      {label: 'Emotions and frustration', icon: 'sentiment-satisfied'},
      {label: 'Sharing and social skills', icon: 'groups'},
      {label: 'Independence and routines', icon: 'task-alt'},
    ],
  },
  {
    eyebrow: 'FAMILY FIT',
    title: 'What kinds of activities work best for your family?',
    helper: 'Select all that apply—we’ll keep suggestions practical.',
    field: 'activityPreferences',
    options: [
      {label: 'Under five minutes', icon: 'timer'},
      {label: 'No materials needed', icon: 'backpack'},
      {label: 'Common household items', icon: 'home'},
      {label: 'Active and playful', icon: 'directions-run'},
      {label: 'Calm and quiet', icon: 'self-improvement'},
      {label: 'Examples of words to say', icon: 'format-quote'},
      {label: 'Step-by-step guidance', icon: 'format-list-numbered'},
    ],
  },
];

const EMPTY_SURVEY: SurveyData = {
  contentPreferences: [],
  developmentalGoals: [],
  activityPreferences: [],
};

const PersonalizationSurvey: React.FC<{
  visible: boolean;
  onClose: () => void;
  onComplete: (data: SurveyData) => void | Promise<void>;
  onSkip?: () => void;
}> = ({visible, onClose, onComplete, onSkip}) => {
  const {userInfo} = useContext<any>(AuthContext);
  const [step, setStep] = useState(0);
  const [answers, setAnswers] = useState<SurveyData>(EMPTY_SURVEY);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const question = QUESTIONS[step - 1];
  const progress = step > 0 && step <= QUESTIONS.length ? step / QUESTIONS.length : 0;
  const selected = question ? answers[question.field] : [];
  const firstName = useMemo(() => {
    const value = userInfo?.name || userInfo?.user?.name || '';
    return typeof value === 'string' ? value.trim().split(/\s+/)[0] : '';
  }, [userInfo]);

  useEffect(() => {
    if (!visible) {
      return;
    }
    setStep(0);
    setAnswers(EMPTY_SURVEY);

    if (!userInfo?.access_token) {
      return;
    }
    fetch(`${BASE_URL}/api/personalization/survey`, {
      headers: {Authorization: `Bearer ${userInfo.access_token}`},
    })
      .then(response => (response.ok ? response.json() : null))
      .then(json => {
        const saved = json?.surveyData;
        if (!saved) {
          return;
        }
        setAnswers({
          contentPreferences: saved.contentPreferences || [],
          developmentalGoals: saved.developmentalGoals || [],
          activityPreferences: saved.activityPreferences || [],
        });
      })
      .catch(() => {});
  }, [visible, userInfo?.access_token]);

  const toggleOption = (value: string) => {
    if (!question) {
      return;
    }
    const values = answers[question.field];
    if (values.includes(value)) {
      setAnswers({...answers, [question.field]: values.filter(item => item !== value)});
      return;
    }
    if (question.limit && values.length >= question.limit) {
      return;
    }
    setAnswers({...answers, [question.field]: [...values, value]});
  };

  const handleSkip = () => {
    Alert.alert(
      'Personalize later?',
      'No problem. You can return to this survey from Settings at any time.',
      [
        {text: 'Keep going', style: 'cancel'},
        {
          text: 'Maybe later',
          onPress: () => {
            onSkip?.();
            onClose();
          },
        },
      ],
    );
  };

  const continueForward = async () => {
    if (step === 0) {
      setStep(1);
      return;
    }
    if (step < QUESTIONS.length) {
      setStep(step + 1);
      return;
    }
    setIsSubmitting(true);
    try {
      await onComplete(answers);
      setStep(QUESTIONS.length + 1);
    } catch (error) {
      Alert.alert('Couldn’t save', 'Please check your connection and try again.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const renderWelcome = () => (
    <View style={styles.centeredPage}>
      <View style={styles.sparkleWrap}>
        <LinearGradient colors={['#2563EB', '#7C3AED']} style={styles.sparkleIcon}>
          <MaterialIcons name="auto-awesome" size={30} color="#FFFFFF" />
        </LinearGradient>
      </View>
      <Text style={styles.welcomeEyebrow}>A BETTER START</Text>
      <Text style={styles.welcomeTitle}>
        {firstName ? `${firstName}, let’s` : 'Let’s'} make every tip feel more useful.
      </Text>
      <Text style={styles.welcomeBody}>
        Three quick questions help ENACT fit your child’s goals and your family’s routines.
      </Text>
      <View style={styles.timePill}>
        <MaterialIcons name="schedule" size={17} color="#57606A" />
        <Text style={styles.timeText}>Takes less than one minute</Text>
      </View>
    </View>
  );

  const renderQuestion = () => {
    if (!question) {
      return null;
    }
    return (
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.questionContent}
        showsVerticalScrollIndicator={false}>
        <Text style={styles.eyebrow}>{question.eyebrow}</Text>
        <Text style={styles.questionTitle}>{question.title}</Text>
        <Text style={styles.helper}>{question.helper}</Text>
        <View style={styles.optionList}>
          {question.options.map(option => {
            const isSelected = selected.includes(option.label);
            const limitReached = Boolean(
              question.limit && selected.length >= question.limit && !isSelected,
            );
            return (
              <TouchableOpacity
                key={option.label}
                activeOpacity={0.75}
                accessibilityRole="checkbox"
                accessibilityState={{checked: isSelected, disabled: limitReached}}
                disabled={limitReached}
                onPress={() => toggleOption(option.label)}
                style={[
                  styles.option,
                  isSelected && styles.optionSelected,
                  limitReached && styles.optionDisabled,
                ]}>
                <View style={[styles.optionIcon, isSelected && styles.optionIconSelected]}>
                  <MaterialIcons
                    name={option.icon}
                    size={21}
                    color={isSelected ? '#1D4ED8' : '#57606A'}
                  />
                </View>
                <Text style={[styles.optionText, isSelected && styles.optionTextSelected]}>
                  {option.label}
                </Text>
                <View style={[styles.check, isSelected && styles.checkSelected]}>
                  {isSelected && <MaterialIcons name="check" size={16} color="#FFFFFF" />}
                </View>
              </TouchableOpacity>
            );
          })}
        </View>
        <Text style={styles.selectionCount}>
          {selected.length === 0
            ? 'Nothing selected yet'
            : `${selected.length} selected${question.limit ? ` · ${question.limit} max` : ''}`}
        </Text>
      </ScrollView>
    );
  };

  const renderComplete = () => (
    <View style={styles.centeredPage}>
      <View style={styles.successIcon}>
        <MaterialIcons name="check" size={36} color="#FFFFFF" />
      </View>
      <Text style={styles.welcomeEyebrow}>YOU’RE ALL SET</Text>
      <Text style={styles.welcomeTitle}>Your tips now have a head start.</Text>
      <Text style={styles.welcomeBody}>
        ENACT will combine these choices with your child’s age and your likes and dislikes. Update them anytime in Settings.
      </Text>
      <View style={styles.summaryCard}>
        <View style={styles.summaryRow}>
          <MaterialIcons name="tune" size={20} color="#2563EB" />
          <Text style={styles.summaryText}>
            {Object.values(answers).reduce((total, values) => total + values.length, 0)} preferences saved
          </Text>
        </View>
      </View>
    </View>
  );

  const isComplete = step === QUESTIONS.length + 1;
  const canContinue = step === 0 || isComplete || selected.length > 0;

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="fullScreen">
      <SafeAreaView style={styles.safeArea}>
        <StatusBar barStyle="dark-content" backgroundColor="#FFFFFF" />
        <View style={styles.header}>
          <TouchableOpacity
            style={styles.headerAction}
            onPress={step > 0 && !isComplete ? () => setStep(step - 1) : onClose}
            accessibilityLabel={step > 0 && !isComplete ? 'Back' : 'Close'}>
            <MaterialIcons
              name={step > 0 && !isComplete ? 'arrow-back' : 'close'}
              size={22}
              color="#24292F"
            />
          </TouchableOpacity>
          {step > 0 && !isComplete ? (
            <View style={styles.progressHeader}>
              <Text style={styles.progressLabel}>Question {step} of {QUESTIONS.length}</Text>
              <View style={styles.progressTrack}>
                <View style={[styles.progressFill, {width: `${progress * 100}%`}]} />
              </View>
            </View>
          ) : (
            <Text style={styles.brand}>ENACT</Text>
          )}
          <TouchableOpacity
            style={styles.skipAction}
            onPress={isComplete ? onClose : handleSkip}>
            <Text style={styles.skipText}>{isComplete ? 'Done' : 'Skip'}</Text>
          </TouchableOpacity>
        </View>

        <View style={styles.body}>
          {step === 0 ? renderWelcome() : isComplete ? renderComplete() : renderQuestion()}
        </View>

        {!isComplete && (
          <View style={styles.footer}>
            <TouchableOpacity
              activeOpacity={0.8}
              disabled={!canContinue || isSubmitting}
              onPress={continueForward}
              style={[styles.primaryButton, !canContinue && styles.primaryButtonDisabled]}>
              {isSubmitting ? (
                <ActivityIndicator color="#FFFFFF" />
              ) : (
                <>
                  <Text style={styles.primaryButtonText}>
                    {step === 0 ? 'Personalize my tips' : step === QUESTIONS.length ? 'Save preferences' : 'Continue'}
                  </Text>
                  <MaterialIcons name="arrow-forward" size={20} color="#FFFFFF" />
                </>
              )}
            </TouchableOpacity>
            {step === 0 && (
              <TouchableOpacity onPress={handleSkip} style={styles.laterButton}>
                <Text style={styles.laterText}>Maybe later</Text>
              </TouchableOpacity>
            )}
          </View>
        )}
      </SafeAreaView>
    </Modal>
  );
};

const styles = StyleSheet.create({
  safeArea: {flex: 1, backgroundColor: '#FFFFFF'},
  header: {
    height: 64,
    paddingHorizontal: 18,
    flexDirection: 'row',
    alignItems: 'center',
    borderBottomWidth: 1,
    borderBottomColor: '#D8DEE4',
  },
  headerAction: {width: 42, height: 42, alignItems: 'center', justifyContent: 'center'},
  skipAction: {minWidth: 52, height: 42, alignItems: 'flex-end', justifyContent: 'center'},
  skipText: {fontSize: 15, fontWeight: '600', color: '#2563EB'},
  brand: {flex: 1, textAlign: 'center', fontSize: 15, fontWeight: '800', letterSpacing: 1.7, color: '#24292F'},
  progressHeader: {flex: 1, paddingHorizontal: 12},
  progressLabel: {fontSize: 12, fontWeight: '600', color: '#57606A', marginBottom: 7},
  progressTrack: {height: 5, borderRadius: 99, backgroundColor: '#EAEEF2', overflow: 'hidden'},
  progressFill: {height: '100%', borderRadius: 99, backgroundColor: '#2563EB'},
  body: {flex: 1},
  scroll: {flex: 1},
  questionContent: {paddingHorizontal: 24, paddingTop: 34, paddingBottom: 32},
  centeredPage: {flex: 1, paddingHorizontal: 30, alignItems: 'center', justifyContent: 'center'},
  sparkleWrap: {padding: 7, borderRadius: 26, backgroundColor: '#F0F6FF', marginBottom: 27},
  sparkleIcon: {width: 64, height: 64, borderRadius: 20, alignItems: 'center', justifyContent: 'center'},
  successIcon: {width: 72, height: 72, borderRadius: 36, alignItems: 'center', justifyContent: 'center', backgroundColor: '#1F883D', marginBottom: 27},
  welcomeEyebrow: {fontSize: 12, fontWeight: '800', letterSpacing: 1.5, color: '#2563EB', marginBottom: 13},
  welcomeTitle: {maxWidth: 340, textAlign: 'center', fontSize: 30, lineHeight: 37, fontWeight: '800', color: '#1F2328', letterSpacing: -0.5},
  welcomeBody: {maxWidth: 345, textAlign: 'center', fontSize: 16, lineHeight: 24, color: '#57606A', marginTop: 16},
  timePill: {marginTop: 24, paddingHorizontal: 14, paddingVertical: 9, borderRadius: 20, flexDirection: 'row', alignItems: 'center', gap: 7, backgroundColor: '#F6F8FA', borderWidth: 1, borderColor: '#D8DEE4'},
  timeText: {fontSize: 13, fontWeight: '600', color: '#57606A'},
  eyebrow: {fontSize: 12, fontWeight: '800', letterSpacing: 1.4, color: '#2563EB', marginBottom: 12},
  questionTitle: {fontSize: 27, lineHeight: 34, fontWeight: '800', letterSpacing: -0.4, color: '#1F2328'},
  helper: {fontSize: 15, lineHeight: 22, color: '#57606A', marginTop: 10},
  optionList: {marginTop: 27, gap: 11},
  option: {minHeight: 64, paddingHorizontal: 14, paddingVertical: 10, borderRadius: 12, borderWidth: 1, borderColor: '#D0D7DE', backgroundColor: '#FFFFFF', flexDirection: 'row', alignItems: 'center'},
  optionSelected: {borderWidth: 2, borderColor: '#2563EB', paddingHorizontal: 13, paddingVertical: 9, backgroundColor: '#F0F6FF'},
  optionDisabled: {opacity: 0.42},
  optionIcon: {width: 39, height: 39, borderRadius: 10, backgroundColor: '#F6F8FA', alignItems: 'center', justifyContent: 'center', marginRight: 13},
  optionIconSelected: {backgroundColor: '#DDEBFF'},
  optionText: {flex: 1, fontSize: 15, lineHeight: 20, fontWeight: '600', color: '#24292F'},
  optionTextSelected: {color: '#0A3069'},
  check: {width: 23, height: 23, borderRadius: 7, borderWidth: 1.5, borderColor: '#AFB8C1', alignItems: 'center', justifyContent: 'center', marginLeft: 10},
  checkSelected: {borderColor: '#2563EB', backgroundColor: '#2563EB'},
  selectionCount: {fontSize: 12, color: '#6E7781', marginTop: 16, textAlign: 'right'},
  summaryCard: {width: '100%', maxWidth: 345, marginTop: 26, padding: 16, borderRadius: 12, backgroundColor: '#F6F8FA', borderWidth: 1, borderColor: '#D8DEE4'},
  summaryRow: {flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 9},
  summaryText: {fontSize: 14, fontWeight: '700', color: '#24292F'},
  footer: {paddingHorizontal: 20, paddingTop: 13, paddingBottom: 14, borderTopWidth: 1, borderTopColor: '#D8DEE4', backgroundColor: '#FFFFFF'},
  primaryButton: {height: 52, borderRadius: 10, backgroundColor: '#2563EB', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 9, shadowColor: '#2563EB', shadowOffset: {width: 0, height: 5}, shadowOpacity: 0.18, shadowRadius: 10, elevation: 3},
  primaryButtonDisabled: {backgroundColor: '#AFB8C1', shadowOpacity: 0},
  primaryButtonText: {fontSize: 16, fontWeight: '700', color: '#FFFFFF'},
  laterButton: {height: 42, alignItems: 'center', justifyContent: 'center'},
  laterText: {fontSize: 14, fontWeight: '600', color: '#57606A'},
});

export default PersonalizationSurvey;
