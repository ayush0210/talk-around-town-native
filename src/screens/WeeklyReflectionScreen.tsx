// A per-child weekly like-pattern summary, built only from data the app
// already has (likes attributed to a child + tips.domain) — no "worked
// well"/outcome claims. See migrations/004_add_domain_to_tips.sql and
// migrations/005_add_child_id_to_user_tip_interactions.sql in the backend
// repo, and personalizationService.js's getWeeklyReflection(), for the data
// this screen depends on.
import React, {useCallback, useContext, useEffect, useState} from 'react';
import {
  ActivityIndicator,
  Platform,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import LinearGradient from 'react-native-linear-gradient';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {NavigationProp} from '@react-navigation/native';
import Icon from 'react-native-vector-icons/MaterialIcons';
import {AuthContext} from '../context/AuthContext';
import {fetchWithAuth} from '../api/auth';
import {BASE_URL} from '../config';
import {useChildrenInfo} from '../hooks/useChildrenInfo';
import ChildSelector from '../components/Personalization/ChildSelector';

interface WeeklyReflectionTip {
  id: number;
  title: string;
  body: string;
  domain: string;
}

interface WeeklyReflectionData {
  childId: number;
  likedCount: number;
  domainCounts: {domain: string; count: number}[];
  favoriteToRevisit: WeeklyReflectionTip | null;
  somethingNew: WeeklyReflectionTip | null;
}

// Short display labels for the backend's canonical domain strings
// (SELECTABLE_DOMAINS in personalizationService.js) — the mockup framed
// these as Science/Language/Literacy/Social-Emotional; the backend keeps
// its own longer canonical names so there's one source of truth there, and
// this screen is the only place that needs the shorter display form.
const DOMAIN_LABELS: Record<string, string> = {
  'Language Development': 'Language',
  'Early Science Skills': 'Science',
  'Literacy Foundations': 'Literacy',
  'Social-Emotional Learning': 'Social-Emotional',
};
const domainLabel = (domain: string) => DOMAIN_LABELS[domain] ?? domain;

type HelpfulResponse = 'yes' | 'somewhat' | 'no';

interface WeeklyReflectionScreenProps {
  navigation: NavigationProp<any>;
}

const WeeklyReflectionScreen: React.FC<WeeklyReflectionScreenProps> = ({
  navigation,
}) => {
  const insets = useSafeAreaInsets();
  const {userInfo} = useContext<any>(AuthContext);
  const {children: childrenInfo, isLoading: isLoadingChildren} =
    useChildrenInfo();

  const [selectedChildId, setSelectedChildId] = useState<number | null>(null);
  const [reflection, setReflection] = useState<WeeklyReflectionData | null>(
    null,
  );
  const [isLoadingReflection, setIsLoadingReflection] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  // Local-only for now — there is no backend field to persist this signal
  // against yet (no outcome-feedback table exists). Revisit once that
  // lands; today this only confirms the interaction locally.
  const [helpfulResponse, setHelpfulResponse] =
    useState<HelpfulResponse | null>(null);

  useEffect(() => {
    if (selectedChildId === null && childrenInfo.length > 0) {
      setSelectedChildId(childrenInfo[0].id);
    }
  }, [childrenInfo, selectedChildId]);

  const fetchReflection = useCallback(async () => {
    if (selectedChildId === null || !userInfo?.access_token) {
      return;
    }
    setIsLoadingReflection(true);
    setLoadError(null);
    setHelpfulResponse(null);
    try {
      const res = await fetchWithAuth(
        `${BASE_URL}/api/children/${selectedChildId}/weekly-reflection`,
        {headers: {Authorization: `Bearer ${userInfo.access_token}`}},
      );
      if (!res.ok) {
        throw new Error(`Failed to load weekly reflection (${res.status})`);
      }
      const data = await res.json();
      setReflection(data.reflection);
    } catch (err) {
      console.error('Error loading weekly reflection:', err);
      setLoadError("Couldn't load your weekly reflection. Please try again.");
    } finally {
      setIsLoadingReflection(false);
    }
  }, [selectedChildId, userInfo]);

  useEffect(() => {
    fetchReflection();
  }, [fetchReflection]);

  const selectedChild = childrenInfo.find(c => c.id === selectedChildId);
  const childName = selectedChild?.nickname || 'your child';

  return (
    <LinearGradient
      colors={['#3B82F6', '#8B5CF6']}
      start={{x: 0, y: 0}}
      end={{x: 1, y: 1}}
      style={{flex: 1}}>
      <View style={{flex: 1, marginTop: insets.top + 5}}>
        <StatusBar
          barStyle="light-content"
          translucent
          backgroundColor="#4A90E2"
        />
        <View style={styles.headerContainer}>
          <TouchableOpacity
            style={styles.backButton}
            onPress={() => navigation.goBack()}>
            <Icon name="arrow-back" size={24} color="#fff" />
          </TouchableOpacity>
          <Text style={styles.headerTitle}>Weekly Reflection</Text>
          <View style={styles.placeholderView} />
        </View>
        <View style={styles.border} />

        <ScrollView
          style={styles.scrollView}
          contentContainerStyle={styles.scrollContent}>
          {childrenInfo.length > 1 && (
            <View style={styles.childSelectorCard}>
              <ChildSelector
                children={childrenInfo}
                selectedChildId={selectedChildId}
                onSelect={id => {
                  setSelectedChildId(id);
                  setReflection(null);
                }}
              />
            </View>
          )}

          {isLoadingChildren || (isLoadingReflection && !reflection) ? (
            <View style={styles.centerBlock}>
              <ActivityIndicator color="#fff" size="large" />
            </View>
          ) : childrenInfo.length === 0 ? (
            <View style={styles.card}>
              <Text style={styles.cardTitle}>
                No children on this account yet
              </Text>
              <Text style={styles.cardBody}>
                Add a child to start seeing a weekly reflection.
              </Text>
            </View>
          ) : loadError ? (
            <View style={styles.card}>
              <Text style={styles.cardTitle}>Something went wrong</Text>
              <Text style={styles.cardBody}>{loadError}</Text>
              <TouchableOpacity
                style={styles.retryButton}
                onPress={fetchReflection}>
                <Text style={styles.retryButtonText}>Try again</Text>
              </TouchableOpacity>
            </View>
          ) : reflection ? (
            <>
              <Text style={styles.screenSubtitle}>
                Your week, for {childName}
              </Text>

              {reflection.likedCount === 0 ? (
                <View style={styles.card}>
                  <Text style={styles.cardTitle}>
                    No likes yet for {childName} this week — that's okay.
                  </Text>
                  {reflection.somethingNew ? (
                    <>
                      <Text style={styles.cardBody}>
                        Here's one idea to start with.
                      </Text>
                      <TipCardView tip={reflection.somethingNew} />
                    </>
                  ) : (
                    <Text style={styles.cardBody}>
                      Check back after you've liked a few tips this week.
                    </Text>
                  )}
                </View>
              ) : (
                <>
                  <View style={styles.statCard}>
                    <Text style={styles.statNumber}>
                      {reflection.likedCount}
                    </Text>
                    <Text style={styles.statLabel}>
                      tip{reflection.likedCount === 1 ? '' : 's'} you liked
                      for {childName} this week
                    </Text>
                    {reflection.domainCounts.length > 0 && (
                      <Text style={styles.statBreakdown}>
                        Mostly:{' '}
                        {reflection.domainCounts
                          .slice(0, 2)
                          .map(d => `${domainLabel(d.domain)} (${d.count})`)
                          .join(', ')}
                      </Text>
                    )}
                  </View>

                  {reflection.favoriteToRevisit && (
                    <View style={styles.card}>
                      <Text style={styles.cardTitle}>
                        A favorite to revisit
                      </Text>
                      <TipCardView
                        tip={reflection.favoriteToRevisit}
                        highlight={`One of the ideas you liked most for ${childName} this week`}
                      />
                    </View>
                  )}

                  {reflection.somethingNew && (
                    <View style={styles.card}>
                      <Text style={styles.cardTitle}>Something new to try</Text>
                      <TipCardView tip={reflection.somethingNew} />
                    </View>
                  )}
                </>
              )}

              <View style={styles.card}>
                <Text style={styles.cardTitle}>Was this week helpful?</Text>
                {helpfulResponse ? (
                  <Text style={styles.cardBody}>
                    Thanks — that helps us shape next week's reflection.
                  </Text>
                ) : (
                  <View style={styles.helpfulRow}>
                    {(
                      [
                        {key: 'yes', label: 'Yes'},
                        {key: 'somewhat', label: 'Somewhat'},
                        {key: 'no', label: 'Not really'},
                      ] as const
                    ).map(opt => (
                      <TouchableOpacity
                        key={opt.key}
                        style={styles.helpfulButton}
                        onPress={() => setHelpfulResponse(opt.key)}>
                        <Text style={styles.helpfulButtonText}>
                          {opt.label}
                        </Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                )}
              </View>
            </>
          ) : null}
        </ScrollView>
      </View>
    </LinearGradient>
  );
};

const TipCardView: React.FC<{tip: WeeklyReflectionTip; highlight?: string}> =
  ({tip, highlight}) => (
    <View style={styles.tipCard}>
      <View style={styles.tipCardTop}>
        <Text style={styles.tipTitle}>{tip.title}</Text>
        <Text style={styles.tipDomainBadge}>{domainLabel(tip.domain)}</Text>
      </View>
      <Text style={styles.tipBody}>{tip.body}</Text>
      {highlight && <Text style={styles.tipHighlight}>{highlight}</Text>}
    </View>
  );

export default WeeklyReflectionScreen;

const styles = StyleSheet.create({
  headerContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Platform.select({ios: 20, android: 16, default: 16}),
  },
  backButton: {
    padding: Platform.select({ios: 8, android: 6, default: 6}),
  },
  headerTitle: {
    fontSize: Platform.select({ios: 20, android: 18, default: 18}),
    fontWeight: '700',
    color: '#FFFFFF',
  },
  placeholderView: {
    width: 40,
  },
  border: {
    borderBottomColor: 'rgba(255, 255, 255, 0.8)',
    borderBottomWidth: 1,
    marginVertical: Platform.select({ios: 12, android: 8, default: 8}),
  },
  scrollView: {
    flex: 1,
    paddingHorizontal: Platform.select({ios: 16, android: 14, default: 14}),
    paddingTop: Platform.select({ios: 16, android: 12, default: 12}),
  },
  scrollContent: {
    paddingBottom: Platform.select({ios: 30, android: 24, default: 24}),
  },
  screenSubtitle: {
    fontSize: 15,
    fontWeight: '600',
    color: '#FFFFFF',
    marginBottom: 10,
  },
  centerBlock: {
    paddingVertical: 48,
    alignItems: 'center',
  },
  childSelectorCard: {
    backgroundColor: '#fff',
    borderRadius: 10,
    padding: 12,
    marginBottom: 14,
  },
  card: {
    marginBottom: Platform.select({ios: 20, android: 14, default: 14}),
    backgroundColor: '#fff',
    borderRadius: Platform.select({ios: 12, android: 10, default: 10}),
    padding: Platform.select({ios: 16, android: 12, default: 12}),
    shadowColor: '#000',
    shadowOffset: {width: 0, height: 2},
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 3,
  },
  cardTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: '#1F2328',
    marginBottom: 4,
  },
  cardBody: {
    fontSize: 13,
    color: '#57606A',
    marginBottom: 10,
  },
  statCard: {
    backgroundColor: '#fff',
    borderRadius: 12,
    padding: 18,
    alignItems: 'center',
    marginBottom: 14,
  },
  statNumber: {
    fontSize: 32,
    fontWeight: '800',
    color: '#6366F1',
  },
  statLabel: {
    fontSize: 13,
    color: '#1F2328',
    marginTop: 2,
    textAlign: 'center',
  },
  statBreakdown: {
    fontSize: 12,
    color: '#57606A',
    marginTop: 6,
  },
  retryButton: {
    alignSelf: 'flex-start',
    backgroundColor: '#6366F1',
    borderRadius: 8,
    paddingVertical: 8,
    paddingHorizontal: 14,
  },
  retryButtonText: {
    color: '#fff',
    fontWeight: '600',
    fontSize: 13,
  },
  tipCard: {
    borderWidth: 1,
    borderColor: '#E5E7EB',
    borderRadius: 10,
    padding: 12,
  },
  tipCardTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 6,
  },
  tipTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: '#1F2328',
    flex: 1,
    marginRight: 8,
  },
  tipDomainBadge: {
    fontSize: 10,
    fontWeight: '700',
    textTransform: 'uppercase',
    color: '#274A72',
    backgroundColor: '#EAF1FB',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
    overflow: 'hidden',
  },
  tipBody: {
    fontSize: 13,
    color: '#333',
    lineHeight: 18,
  },
  tipHighlight: {
    fontSize: 12,
    fontStyle: 'italic',
    color: '#4338CA',
    marginTop: 6,
  },
  helpfulRow: {
    flexDirection: 'row',
    gap: 8,
  },
  helpfulButton: {
    flex: 1,
    borderWidth: 1,
    borderColor: '#D0D7DE',
    borderRadius: 999,
    paddingVertical: 8,
    alignItems: 'center',
  },
  helpfulButtonText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#1F2328',
  },
});
