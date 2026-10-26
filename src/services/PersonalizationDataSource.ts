// Backend-integrated data/storage layer for the personalization feature.
//
// This used to be an AsyncStorage-only stand-in (see git history / the old
// TODO(backend) comments) — it now calls the real API added in
// talk-around-town-backend (routes/childPersonalization.js):
//   GET/PUT   /api/children/:childId/personalization
//   POST      /api/children/:childId/personalization/confirm-current
//
// The exported function signatures are kept as close as possible to the
// AsyncStorage-era ones (saveChildPersonalization gained a required
// `childAge` param, needed to resolve labels to canonical ids) specifically
// so PersonalizationScreen / SavedPreferencesSummary / MainScreen didn't need
// structural changes — only their call sites for save() pass the extra arg.
//
// ID/label boundary: the UI (PersonalizationAccordion and everything above
// it) works entirely in display labels, matching personalizationOptionsByAge.ts.
// This module is the ONLY place that converts labels <-> canonical option
// ids (via personalizationOptionIds.ts) for the wire format the backend
// expects. The backend is authoritative on which ids are valid — see the
// trust-boundary comment in personalizationOptionIds.ts.
import AsyncStorage from '@react-native-async-storage/async-storage';
import {fetchWithAuth} from '../api/auth';
import {BASE_URL} from '../config';
import {
  ChildPersonalization,
  PersonalizationAnswers,
  PersonalizationSectionKey,
  emptyChildPersonalization,
} from '../types/personalization';
import {
  PERSONALIZATION_REVIEW_INTERVAL_DAYS,
  SupportedChildAge,
} from '../data/personalizationOptionsByAge';
import {
  favoriteIdForLabel,
  skillIdForLabel,
  supportNeedIdForLabel,
  labelForOptionId,
} from '../data/personalizationOptionIds';
const FIRST_SURVEY_HANDLED_PREFIX = '@personalization:firstSurveyHandled:';
const firstSurveyKey = (accountKey: string) => `${FIRST_SURVEY_HANDLED_PREFIX}${accountKey}`;

// ---------------------------------------------------------------------------
// Auth
// ---------------------------------------------------------------------------
// Plain (non-hook) module, so it reads the stored session the same way
// src/services/ChildrenInfoService.tsx does rather than via AuthContext.
async function getAuthToken(): Promise<string | null> {
  try {
    const raw = await AsyncStorage.getItem('userInfo');
    if (!raw) {return null;}
    const parsed = JSON.parse(raw);
    return typeof parsed?.access_token === 'string' ? parsed.access_token : null;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Save error — lets the caller show a neutral, field-scoped message without
// ever surfacing a raw server error or moderation reason code.
// ---------------------------------------------------------------------------
export class PersonalizationSaveError extends Error {
  // Which accordion section to attach the message to, if any (a rejected
  // custom answer). Null for a generic/network failure.
  field: PersonalizationSectionKey | null;

  constructor(message: string, field: PersonalizationSectionKey | null = null) {
    super(message);
    this.name = 'PersonalizationSaveError';
    this.field = field;
  }
}

const GENERIC_SAVE_ERROR_MESSAGE = "Couldn't save preferences. Please check your connection and try again.";

interface ApiChildPersonalizationProfile {
  childId: number;
  favorites: string[];
  skillsInProgress: string[];
  supportNeeds: string[];
  customFavorites: string[];
  customSkills: string[];
  customSupportNeeds: string[];
  lastReviewedAt: string | null;
  createdAt: string | null;
  updatedAt: string | null;
}

const idsToLabels = (ids: string[]): string[] =>
  ids.map(labelForOptionId).filter((label): label is string => !!label);

function mapApiProfileToLocal(
  childId: number,
  api: ApiChildPersonalizationProfile,
): ChildPersonalization {
  const answers: PersonalizationAnswers = {
    favorites: idsToLabels(api.favorites ?? []),
    favoritesOther: (api.customFavorites ?? [])[0] ?? '',
    skills: idsToLabels(api.skillsInProgress ?? []),
    skillsOther: (api.customSkills ?? [])[0] ?? '',
    supportNeeds: idsToLabels(api.supportNeeds ?? []),
    supportNeedsOther: (api.customSupportNeeds ?? [])[0] ?? '',
  };

  return {
    childId,
    answers,
    lastReviewedAt: api.lastReviewedAt ?? null,
    // The backend has no separate "completed" flag — PUT always stamps
    // lastReviewedAt, so its presence IS "has saved at least once."
    completed: !!api.lastReviewedAt,
    // Skip/first-login state is intentionally not part of the server
    // record — see hasHandledFirstLoginSurvey below.
    skippedAt: null,
  };
}

// ---------------------------------------------------------------------------
// Per-child answers
// ---------------------------------------------------------------------------

export const getChildPersonalization = async (
  childId: number,
): Promise<ChildPersonalization> => {
  try {
    const token = await getAuthToken();
    if (!token) {return emptyChildPersonalization(childId);}

    const res = await fetchWithAuth(
      `${BASE_URL}/api/children/${childId}/personalization`,
      {method: 'GET'},
      token,
    );
    if (!res.ok) {
      console.warn('[PersonalizationDataSource] getChildPersonalization failed', res.status);
      return emptyChildPersonalization(childId);
    }
    const json = await res.json();
    return mapApiProfileToLocal(childId, json.profile);
  } catch (e) {
    console.warn('[PersonalizationDataSource] getChildPersonalization error', e);
    return emptyChildPersonalization(childId);
  }
};

export const saveChildPersonalization = async (
  childId: number,
  answers: PersonalizationAnswers,
  childAge: SupportedChildAge,
): Promise<ChildPersonalization> => {
  const favorites = answers.favorites
    .map(label => favoriteIdForLabel(label, childAge))
    .filter((id): id is string => !!id);
  const skillsInProgress = answers.skills
    .map(label => skillIdForLabel(label, childAge))
    .filter((id): id is string => !!id);
  const supportNeeds = answers.supportNeeds
    .map(label => supportNeedIdForLabel(label))
    .filter((id): id is string => !!id);

  const customFavorites = answers.favoritesOther.trim() ? [answers.favoritesOther.trim()] : [];
  const customSkills = answers.skillsOther.trim() ? [answers.skillsOther.trim()] : [];
  const customSupportNeeds = answers.supportNeedsOther.trim()
    ? [answers.supportNeedsOther.trim()]
    : [];

  const token = await getAuthToken();
  if (!token) {
    throw new PersonalizationSaveError('You need to be signed in to save preferences.');
  }

  let res: Response;
  try {
    res = await fetchWithAuth(
      `${BASE_URL}/api/children/${childId}/personalization`,
      {
        method: 'PUT',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          favorites,
          skillsInProgress,
          supportNeeds,
          customFavorites,
          customSkills,
          customSupportNeeds,
        }),
      },
      token,
    );
  } catch (e) {
    throw new PersonalizationSaveError(GENERIC_SAVE_ERROR_MESSAGE);
  }

  if (!res.ok) {
    const body = await res.json().catch(() => ({} as any));
    if (res.status === 422 && body?.field) {
      const sectionKey = customFieldToSectionKey(body.field);
      // Neutral message only — never the server's internal reasonCode.
      throw new PersonalizationSaveError(
        body.message || 'Please enter information related to your child’s interests, learning goals, or support needs.',
        sectionKey,
      );
    }
    throw new PersonalizationSaveError(GENERIC_SAVE_ERROR_MESSAGE);
  }

  const json = await res.json();
  return mapApiProfileToLocal(childId, json.profile);
};

function customFieldToSectionKey(field: string): PersonalizationSectionKey | null {
  switch (field) {
    case 'customFavorites':
      return 'favorites';
    case 'customSkills':
      return 'skills';
    case 'customSupportNeeds':
      return 'supportNeeds';
    default:
      return null;
  }
}

// Used by "Everything is correct" in the quarterly review — refreshes the
// review date without touching the saved answers.
export const markPersonalizationReviewed = async (
  childId: number,
): Promise<ChildPersonalization> => {
  try {
    const token = await getAuthToken();
    if (!token) {return getChildPersonalization(childId);}

    const res = await fetchWithAuth(
      `${BASE_URL}/api/children/${childId}/personalization/confirm-current`,
      {method: 'POST'},
      token,
    );
    if (!res.ok) {
      console.warn('[PersonalizationDataSource] markPersonalizationReviewed failed', res.status);
      return getChildPersonalization(childId);
    }
    const json = await res.json();
    return mapApiProfileToLocal(childId, json.profile);
  } catch (e) {
    console.warn('[PersonalizationDataSource] markPersonalizationReviewed error', e);
    return getChildPersonalization(childId);
  }
};

// Used by "Not now" on the full survey. There is no server-side "skipped"
// concept (a skip simply means PUT was never called) — first-login gating
// is handled entirely by hasHandledFirstLoginSurvey/markFirstLoginSurveyHandled
// below, which the caller (MainScreen) already invokes on skip. This is kept
// as a function (rather than removed) so call sites don't need to change,
// and as a place to hang a real "skip" concept if product ever wants a
// server-visible one.
export const skipPersonalization = async (_childId: number): Promise<void> => {};

export const isReviewDue = (lastReviewedAt: string | null): boolean => {
  if (!lastReviewedAt) {
    return false; // nothing saved yet — the "no answers" empty state covers this, not the quarterly nudge
  }
  const last = new Date(lastReviewedAt).getTime();
  if (Number.isNaN(last)) {
    return false;
  }
  const dueAt = last + PERSONALIZATION_REVIEW_INTERVAL_DAYS * 24 * 60 * 60 * 1000;
  return Date.now() >= dueAt;
};

// ---------------------------------------------------------------------------
// First-login survey gating (per account) — deliberately kept LOCAL.
// ---------------------------------------------------------------------------
// This is separate from whether the child has actually answered every
// question (the questions stay optional) — it only tracks "has this account
// seen the full first-login survey at least once." There's no backend
// endpoint for this and no product requirement for it to sync across
// devices, so it stays in AsyncStorage exactly as before.
export const hasHandledFirstLoginSurvey = async (accountKey: string): Promise<boolean> => {
  try {
    const raw = await AsyncStorage.getItem(firstSurveyKey(accountKey));
    return raw === 'true';
  } catch {
    return false;
  }
};

export const markFirstLoginSurveyHandled = async (accountKey: string): Promise<void> => {
  try {
    await AsyncStorage.setItem(firstSurveyKey(accountKey), 'true');
  } catch (e) {
    console.warn('[PersonalizationDataSource] failed to record first-login survey state', e);
  }
};

// ---------------------------------------------------------------------------
// In-feed card session visibility (mock rule — not backend-controlled)
// ---------------------------------------------------------------------------
// Deliberately in-memory only, and deliberately still local: "not appear
// repeatedly during the same session" means session, not account state, and
// there's no product requirement to sync a dismissal across devices.
//
// Keyed PER CHILD: this used to be a single shared boolean/counter, which
// meant dismissing the card while it was showing for one child (e.g. Mike)
// silently suppressed it for every other child (e.g. Ankit) for the rest of
// the session too. Each child's dismissal/frequency state is independent.
const feedCardDismissedThisSession = new Set<number>();
const tipsFeedOpenCountByChild = new Map<number, number>();

export const wasFeedCardDismissedThisSession = (childId: number): boolean =>
  feedCardDismissedThisSession.has(childId);

export const dismissFeedCardForSession = (childId: number): void => {
  feedCardDismissedThisSession.add(childId);
};

// Simple mock frequency rule: show the card only every Nth tips-feed open,
// per child. TODO(backend): replace with a server-controlled frequency/
// eligibility rule if product wants this centrally tunable; no such endpoint
// exists yet.
const FEED_CARD_SHOW_EVERY_N_OPENS = 2;

export const shouldShowFeedCardForThisOpen = (childId: number): boolean => {
  const nextCount = (tipsFeedOpenCountByChild.get(childId) ?? 0) + 1;
  tipsFeedOpenCountByChild.set(childId, nextCount);
  return (
    !feedCardDismissedThisSession.has(childId) &&
    nextCount % FEED_CARD_SHOW_EVERY_N_OPENS === 0
  );
};
