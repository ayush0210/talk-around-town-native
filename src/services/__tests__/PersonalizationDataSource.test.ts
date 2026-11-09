import {describe, it, expect, beforeEach, afterEach, jest} from '@jest/globals';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  PersonalizationSaveError,
  getChildPersonalization,
  saveChildPersonalization,
  markPersonalizationReviewed,
  skipPersonalization,
  isReviewDue,
  hasHandledFirstLoginSurvey,
  markFirstLoginSurveyHandled,
  dismissFeedCardForSession,
  shouldShowFeedCardForThisOpen,
} from '../PersonalizationDataSource';

const AUTH_TOKEN = 'test-access-token';

const emptyApiProfile = (childId: number) => ({
  childId,
  favorites: [],
  skillsInProgress: [],
  customFavorites: [],
  customSkills: [],
  lastReviewedAt: null,
  createdAt: null,
  updatedAt: null,
});

const jsonResponse = (status: number, body: unknown) =>
  ({
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  }) as Response;

const originalFetch = global.fetch;

beforeEach(async () => {
  await AsyncStorage.clear();
  await AsyncStorage.setItem('userInfo', JSON.stringify({access_token: AUTH_TOKEN}));
});

afterEach(() => {
  global.fetch = originalFetch;
  jest.restoreAllMocks();
});

describe('getChildPersonalization', () => {
  it('returns an empty record when the backend has no saved profile yet', async () => {
    global.fetch = jest.fn(async () => jsonResponse(200, {profile: emptyApiProfile(1)})) as any;

    const record = await getChildPersonalization(1);
    expect(record.completed).toBe(false);
    expect(record.answers.favorites).toEqual([]);
    expect(record.lastReviewedAt).toBeNull();
  });

  it('maps canonical option ids back to display labels', async () => {
    global.fetch = jest.fn(async () =>
      jsonResponse(200, {
        profile: {
          ...emptyApiProfile(1),
          favorites: ['fav-dinosaurs'],
          skillsInProgress: ['skill-counting'],
          customFavorites: ['loves painting'],
          lastReviewedAt: '2026-01-01T00:00:00.000Z',
        },
      }),
    ) as any;

    const record = await getChildPersonalization(1);
    expect(record.answers.favorites).toEqual(['Dinosaurs']);
    expect(record.answers.skills).toEqual(['Counting']);
    expect(record.answers.favoritesOther).toBe('loves painting');
    expect(record.completed).toBe(true);
    expect(record.lastReviewedAt).toBe('2026-01-01T00:00:00.000Z');
  });

  // IRB compliance: even if the backend (or a cached response from an older
  // app version) still returns a legacy supportNeeds field, it must never
  // surface in the mapped answers — PersonalizationAnswers no longer has
  // this key at all.
  it('ignores a legacy supportNeeds field if the backend still returns one', async () => {
    global.fetch = jest.fn(async () =>
      jsonResponse(200, {
        profile: {
          ...emptyApiProfile(1),
          favorites: ['fav-dinosaurs'],
          supportNeeds: ['support-aac-device'],
          lastReviewedAt: '2026-01-01T00:00:00.000Z',
        },
      }),
    ) as any;

    const record = await getChildPersonalization(1);
    expect(record.answers).not.toHaveProperty('supportNeeds');
    expect(record.answers).not.toHaveProperty('supportNeedsOther');
  });

  it('sends the bearer token from stored session info', async () => {
    global.fetch = jest.fn(async () => jsonResponse(200, {profile: emptyApiProfile(1)})) as any;

    await getChildPersonalization(1);
    const [, options] = (global.fetch as jest.Mock).mock.calls[0] as [string, RequestInit];
    expect((options.headers as Record<string, string>).Authorization).toBe(`Bearer ${AUTH_TOKEN}`);
  });

  it('degrades to an empty profile (never throws) when there is no session', async () => {
    await AsyncStorage.removeItem('userInfo');
    global.fetch = jest.fn() as any;

    const record = await getChildPersonalization(1);
    expect(record.completed).toBe(false);
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it('degrades to an empty profile when the request fails', async () => {
    global.fetch = jest.fn(async () => jsonResponse(500, {success: false})) as any;

    const record = await getChildPersonalization(1);
    expect(record.completed).toBe(false);
    expect(record.answers.favorites).toEqual([]);
  });
});

describe('saveChildPersonalization', () => {
  it('resolves labels to canonical ids for the child’s age and PUTs them', async () => {
    let capturedBody: any = null;
    global.fetch = jest.fn(async (url: string, options: any) => {
      capturedBody = JSON.parse(options.body);
      return jsonResponse(200, {
        profile: {
          ...emptyApiProfile(1),
          favorites: capturedBody.favorites,
          lastReviewedAt: '2026-01-01T00:00:00.000Z',
        },
      });
    }) as any;

    await saveChildPersonalization(
      1,
      {favorites: ['Dinosaurs'], favoritesOther: '', skills: [], skillsOther: ''},
      4,
    );

    expect(capturedBody.favorites).toEqual(['fav-dinosaurs']);
  });

  it('sends the "Other" text as a single-item custom array', async () => {
    let capturedBody: any = null;
    global.fetch = jest.fn(async (url: string, options: any) => {
      capturedBody = JSON.parse(options.body);
      return jsonResponse(200, {profile: emptyApiProfile(1)});
    }) as any;

    await saveChildPersonalization(
      1,
      {favorites: [], favoritesOther: '  loves painting  ', skills: [], skillsOther: ''},
      4,
    );

    expect(capturedBody.customFavorites).toEqual(['loves painting']);
    expect(capturedBody.customSkills).toEqual([]);
  });

  // IRB compliance: the save payload must never include a Support needs
  // field or its custom-text counterpart, for any caller.
  it('never sends supportNeeds/customSupportNeeds in the save payload', async () => {
    let capturedBody: any = null;
    global.fetch = jest.fn(async (url: string, options: any) => {
      capturedBody = JSON.parse(options.body);
      return jsonResponse(200, {profile: emptyApiProfile(1)});
    }) as any;

    await saveChildPersonalization(
      1,
      {favorites: ['Dinosaurs'], favoritesOther: '', skills: ['Counting'], skillsOther: ''},
      4,
    );

    expect(capturedBody).not.toHaveProperty('supportNeeds');
    expect(capturedBody).not.toHaveProperty('customSupportNeeds');
  });

  it('returns the server-approved, normalized profile', async () => {
    global.fetch = jest.fn(async () =>
      jsonResponse(200, {
        profile: {...emptyApiProfile(1), favorites: ['fav-dinosaurs'], lastReviewedAt: '2026-01-01T00:00:00.000Z'},
      }),
    ) as any;

    const saved = await saveChildPersonalization(
      1,
      {favorites: ['Dinosaurs'], favoritesOther: '', skills: [], skillsOther: ''},
      4,
    );
    expect(saved.answers.favorites).toEqual(['Dinosaurs']);
    expect(saved.completed).toBe(true);
  });

  it('throws a field-scoped, neutral PersonalizationSaveError on a 422 rejection', async () => {
    global.fetch = jest.fn(async () =>
      jsonResponse(422, {
        success: false,
        error: 'personalization_rejected',
        field: 'customFavorites',
        message: 'Please enter information related to your child’s interests or learning goals.',
      }),
    ) as any;

    await expect(
      saveChildPersonalization(
        1,
        {favorites: [], favoritesOther: 'cocaine tips', skills: [], skillsOther: ''},
        4,
      ),
    ).rejects.toMatchObject({field: 'favorites'});
  });

  it('never surfaces the raw rejected text in the thrown error', async () => {
    global.fetch = jest.fn(async () =>
      jsonResponse(422, {
        success: false,
        field: 'customFavorites',
        message: 'Please enter information related to your child’s interests or learning goals.',
      }),
    ) as any;

    try {
      await saveChildPersonalization(
        1,
        {favorites: [], favoritesOther: 'cocaine tips', skills: [], skillsOther: ''},
        4,
      );
      throw new Error('expected saveChildPersonalization to throw');
    } catch (err) {
      expect(err).toBeInstanceOf(PersonalizationSaveError);
      expect((err as Error).message.toLowerCase()).not.toContain('cocaine');
    }
  });

  it('throws a generic error (not a crash) on an unexpected server failure', async () => {
    global.fetch = jest.fn(async () => jsonResponse(500, {success: false})) as any;

    await expect(
      saveChildPersonalization(
        1,
        {favorites: [], favoritesOther: '', skills: [], skillsOther: ''},
        4,
      ),
    ).rejects.toBeInstanceOf(PersonalizationSaveError);
  });

  it('throws when there is no authenticated session', async () => {
    await AsyncStorage.removeItem('userInfo');
    global.fetch = jest.fn() as any;

    await expect(
      saveChildPersonalization(
        1,
        {favorites: [], favoritesOther: '', skills: [], skillsOther: ''},
        4,
      ),
    ).rejects.toBeInstanceOf(PersonalizationSaveError);
    expect(global.fetch).not.toHaveBeenCalled();
  });
});

describe('markPersonalizationReviewed ("Everything is correct")', () => {
  it('calls the confirm-current endpoint and returns the updated profile', async () => {
    let calledUrl = '';
    global.fetch = jest.fn(async (url: string) => {
      calledUrl = url;
      return jsonResponse(200, {
        profile: {...emptyApiProfile(7), favorites: ['fav-dinosaurs'], lastReviewedAt: '2026-02-01T00:00:00.000Z'},
      });
    }) as any;

    const reviewed = await markPersonalizationReviewed(7);
    expect(calledUrl).toContain('/api/children/7/personalization/confirm-current');
    expect(reviewed.answers.favorites).toEqual(['Dinosaurs']);
    expect(reviewed.lastReviewedAt).toBe('2026-02-01T00:00:00.000Z');
  });
});

describe('skipPersonalization ("Not now")', () => {
  it('does not make a network call (there is no server-side skip concept)', async () => {
    global.fetch = jest.fn() as any;
    await skipPersonalization(9);
    expect(global.fetch).not.toHaveBeenCalled();
  });
});

describe('isReviewDue', () => {
  it('is not due when there is no saved review date', () => {
    expect(isReviewDue(null)).toBe(false);
  });

  it('is not due within the 90-day window', () => {
    const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
    expect(isReviewDue(thirtyDaysAgo)).toBe(false);
  });

  it('becomes eligible after the 90-day interval has elapsed', () => {
    const ninetyOneDaysAgo = new Date(Date.now() - 91 * 24 * 60 * 60 * 1000).toISOString();
    expect(isReviewDue(ninetyOneDaysAgo)).toBe(true);
  });
});

describe('in-feed card session dismissal (scenario 9: per-child isolation)', () => {
  // Regression: this used to be a single shared boolean/counter, so
  // dismissing the card while it was showing for Mike silently suppressed it
  // for Ankit too, for the rest of the session. Use distinct child ids per
  // test (module-level state persists across tests in this file) so results
  // don't depend on execution order.
  it('dismissing one child\'s card does not dismiss a different child\'s card', () => {
    const mikeId = 9001;
    const ankitId = 9002;

    // Get both children's counters in sync so the "every Nth open" rule
    // doesn't itself hide the card independent of dismissal.
    shouldShowFeedCardForThisOpen(mikeId);
    const mikeShouldShowBeforeDismiss = shouldShowFeedCardForThisOpen(mikeId);
    expect(mikeShouldShowBeforeDismiss).toBe(true);

    dismissFeedCardForSession(mikeId);

    shouldShowFeedCardForThisOpen(ankitId);
    const ankitShouldShow = shouldShowFeedCardForThisOpen(ankitId);
    expect(ankitShouldShow).toBe(true);
  });

  it('a dismissed child\'s card stays dismissed for the rest of the session', () => {
    const childId = 9003;
    shouldShowFeedCardForThisOpen(childId);
    shouldShowFeedCardForThisOpen(childId); // 2nd open — would show
    dismissFeedCardForSession(childId);

    for (let i = 0; i < 5; i++) {
      expect(shouldShowFeedCardForThisOpen(childId)).toBe(false);
    }
  });
});

describe('first-login survey gating (still local/device-only)', () => {
  it('is unhandled by default for a new account', async () => {
    expect(await hasHandledFirstLoginSurvey('account-1')).toBe(false);
  });

  it('remembers once marked handled, per account', async () => {
    await markFirstLoginSurveyHandled('account-1');
    expect(await hasHandledFirstLoginSurvey('account-1')).toBe(true);
    expect(await hasHandledFirstLoginSurvey('account-2')).toBe(false);
  });
});
