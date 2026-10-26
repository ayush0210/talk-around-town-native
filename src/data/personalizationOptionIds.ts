// Canonical option IDs for the labels in personalizationOptionsByAge.ts.
//
// TRUST BOUNDARY NOTE: this file is presentation-side convenience only — it
// lets the UI keep working with plain label strings (as PersonalizationAccordion
// and friends already do) while PersonalizationDataSource.ts talks to the
// backend in canonical IDs. The BACKEND (talk-around-town-backend's
// utils/personalizationOptions.js) is the authoritative registry: it
// revalidates every ID against category + the child's current age on every
// write, regardless of what this file says. If this mapping ever falls out
// of sync with the backend, the backend simply rejects the mismatched ID —
// it never trusts this file's idea of what's valid.
//
// Kept as a hand-maintained parallel registry (separate repos/languages)
// rather than a shared package. See
// src/data/__tests__/personalizationOptionIds.test.ts, which pins this exact
// id/label/category set — a change here or on the backend that isn't
// mirrored on the other side fails a test instead of silently drifting.
//
// Two labels are intentionally NOT age-contiguous ("Music": ages 0 and 4–5,
// not 1–3; "Taking turns": ages 1 and 3, not 2), so a single label can map to
// two different canonical IDs depending on the child's age — that's why
// lookups below take the age band into account for favorites/skills instead
// of using one flat label -> id map.
import {SupportedChildAge} from './personalizationOptionsByAge';

export type PersonalizationOptionCategory = 'favorite' | 'skill' | 'support';

export const PREFER_NOT_TO_ANSWER_ID = 'support-prefer-not-to-answer';

interface AgeBandEntry {
  id: string;
  label: string;
  minAge: SupportedChildAge;
  maxAge: SupportedChildAge;
}

const FAVORITE_ENTRIES: AgeBandEntry[] = [
  {id: 'fav-faces', label: 'Faces', minAge: 0, maxAge: 0},
  {id: 'fav-music-infant', label: 'Music', minAge: 0, maxAge: 0},
  {id: 'fav-rattles', label: 'Rattles', minAge: 0, maxAge: 0},
  {id: 'fav-peekaboo', label: 'Peekaboo', minAge: 0, maxAge: 0},
  {id: 'fav-mirrors', label: 'Mirrors', minAge: 0, maxAge: 0},
  {id: 'fav-bath-time', label: 'Bath time', minAge: 0, maxAge: 0},
  {id: 'fav-soft-toys', label: 'Soft toys', minAge: 0, maxAge: 0},
  {id: 'fav-being-held', label: 'Being held', minAge: 0, maxAge: 0},

  {id: 'fav-animals', label: 'Animals', minAge: 1, maxAge: 4},
  {id: 'fav-songs', label: 'Songs', minAge: 1, maxAge: 3},
  {id: 'fav-balls', label: 'Balls', minAge: 1, maxAge: 1},
  {id: 'fav-bubbles', label: 'Bubbles', minAge: 1, maxAge: 1},
  {id: 'fav-blocks', label: 'Blocks', minAge: 1, maxAge: 1},
  {id: 'fav-water-play', label: 'Water play', minAge: 1, maxAge: 2},
  {id: 'fav-dancing', label: 'Dancing', minAge: 1, maxAge: 1},
  {id: 'fav-picture-books', label: 'Picture books', minAge: 1, maxAge: 1},

  {id: 'fav-cars-trucks', label: 'Cars & trucks', minAge: 2, maxAge: 2},
  {id: 'fav-building-blocks', label: 'Building blocks', minAge: 2, maxAge: 2},
  {id: 'fav-pretend-play', label: 'Pretend play', minAge: 2, maxAge: 4},
  {id: 'fav-playground', label: 'Playground', minAge: 2, maxAge: 2},
  {id: 'fav-art', label: 'Art', minAge: 2, maxAge: 5},

  {id: 'fav-dinosaurs', label: 'Dinosaurs', minAge: 3, maxAge: 5},
  {id: 'fav-sports', label: 'Sports', minAge: 3, maxAge: 5},
  {id: 'fav-building', label: 'Building', minAge: 3, maxAge: 5},
  {id: 'fav-storybooks', label: 'Storybooks', minAge: 3, maxAge: 3},

  {id: 'fav-music', label: 'Music', minAge: 4, maxAge: 5},
  {id: 'fav-space', label: 'Space', minAge: 4, maxAge: 5},
  {id: 'fav-nature', label: 'Nature', minAge: 5, maxAge: 5},
  {id: 'fav-books-stories', label: 'Books & stories', minAge: 5, maxAge: 5},
];

const SKILL_ENTRIES: AgeBandEntry[] = [
  {id: 'skill-tummy-time', label: 'Tummy time', minAge: 0, maxAge: 0},
  {id: 'skill-reaching-grasping', label: 'Reaching and grasping', minAge: 0, maxAge: 0},
  {id: 'skill-sitting-with-support', label: 'Sitting with support', minAge: 0, maxAge: 0},
  {id: 'skill-responding-to-sounds', label: 'Responding to sounds', minAge: 0, maxAge: 0},
  {id: 'skill-babbling', label: 'Babbling', minAge: 0, maxAge: 0},
  {id: 'skill-tracking-objects', label: 'Tracking objects', minAge: 0, maxAge: 0},
  {id: 'skill-exploring-textures', label: 'Exploring textures', minAge: 0, maxAge: 0},

  {id: 'skill-first-words', label: 'First words', minAge: 1, maxAge: 1},
  {id: 'skill-walking', label: 'Walking', minAge: 1, maxAge: 1},
  {id: 'skill-pointing', label: 'Pointing', minAge: 1, maxAge: 1},
  {id: 'skill-using-a-spoon', label: 'Using a spoon', minAge: 1, maxAge: 1},
  {id: 'skill-following-simple-directions', label: 'Following simple directions', minAge: 1, maxAge: 1},
  {id: 'skill-stacking-blocks', label: 'Stacking blocks', minAge: 1, maxAge: 1},
  {id: 'skill-taking-turns-early', label: 'Taking turns', minAge: 1, maxAge: 1},

  {id: 'skill-combining-words', label: 'Combining words', minAge: 2, maxAge: 2},
  {id: 'skill-naming-objects', label: 'Naming objects', minAge: 2, maxAge: 2},
  {id: 'skill-running-climbing', label: 'Running and climbing', minAge: 2, maxAge: 2},
  {id: 'skill-using-utensils', label: 'Using utensils', minAge: 2, maxAge: 2},
  {id: 'skill-simple-pretend-play', label: 'Simple pretend play', minAge: 2, maxAge: 2},
  {id: 'skill-sharing-toys', label: 'Sharing toys', minAge: 2, maxAge: 2},
  {id: 'skill-following-routines', label: 'Following routines', minAge: 2, maxAge: 2},

  {id: 'skill-speaking-in-sentences', label: 'Speaking in sentences', minAge: 3, maxAge: 3},
  {id: 'skill-taking-turns', label: 'Taking turns', minAge: 3, maxAge: 3},
  {id: 'skill-dressing-with-help', label: 'Dressing with help', minAge: 3, maxAge: 3},
  {id: 'skill-counting-small-groups', label: 'Counting small groups', minAge: 3, maxAge: 3},
  {id: 'skill-recognizing-emotions', label: 'Recognizing emotions', minAge: 3, maxAge: 3},
  {id: 'skill-using-the-toilet', label: 'Using the toilet', minAge: 3, maxAge: 3},
  {id: 'skill-following-two-step-directions', label: 'Following two-step directions', minAge: 3, maxAge: 3},

  {id: 'skill-telling-stories', label: 'Telling stories', minAge: 4, maxAge: 4},
  {id: 'skill-recognizing-letters', label: 'Recognizing letters', minAge: 4, maxAge: 4},
  {id: 'skill-counting', label: 'Counting', minAge: 4, maxAge: 4},
  {id: 'skill-cooperative-play', label: 'Cooperative play', minAge: 4, maxAge: 4},
  {id: 'skill-managing-emotions', label: 'Managing emotions', minAge: 4, maxAge: 4},
  {id: 'skill-dressing-independently', label: 'Dressing independently', minAge: 4, maxAge: 4},
  {id: 'skill-using-scissors', label: 'Using scissors', minAge: 4, maxAge: 4},

  {id: 'skill-letter-sounds', label: 'Letter sounds', minAge: 5, maxAge: 5},
  {id: 'skill-writing-their-name', label: 'Writing their name', minAge: 5, maxAge: 5},
  {id: 'skill-simple-addition', label: 'Simple addition', minAge: 5, maxAge: 5},
  {id: 'skill-following-multi-step-directions', label: 'Following multi-step directions', minAge: 5, maxAge: 5},
  {id: 'skill-problem-solving', label: 'Problem-solving', minAge: 5, maxAge: 5},
  {id: 'skill-preparing-for-school-routines', label: 'Preparing for school routines', minAge: 5, maxAge: 5},
  {id: 'skill-resolving-peer-conflicts', label: 'Resolving peer conflicts', minAge: 5, maxAge: 5},
];

// Not age-scoped.
const SUPPORT_NEED_ENTRIES: {id: string; label: string}[] = [
  {id: 'support-aac-device', label: 'Uses an AAC device'},
  {id: 'support-speech-language', label: 'Speech or language support'},
  {id: 'support-hearing-impairment', label: 'Hearing impairment'},
  {id: 'support-visual-impairment', label: 'Visual impairment'},
  {id: 'support-physical-motor-impairment', label: 'Physical or motor impairment'},
  {id: 'support-sensory-needs', label: 'Sensory support needs'},
  {id: 'support-cognitive-learning-delay', label: 'Cognitive or learning delay'},
  {id: 'support-autism-related', label: 'Autism-related support'},
  {id: 'support-other', label: 'Other support need'},
  {id: PREFER_NOT_TO_ANSWER_ID, label: 'Prefer not to answer'},
];

const ID_TO_LABEL = new Map<string, string>([
  ...FAVORITE_ENTRIES.map(e => [e.id, e.label] as const),
  ...SKILL_ENTRIES.map(e => [e.id, e.label] as const),
  ...SUPPORT_NEED_ENTRIES.map(e => [e.id, e.label] as const),
]);

const findByLabelAndAge = (entries: AgeBandEntry[], label: string, age: SupportedChildAge) =>
  entries.find(e => e.label === label && age >= e.minAge && age <= e.maxAge) ?? null;

export const favoriteIdForLabel = (label: string, age: SupportedChildAge): string | null =>
  findByLabelAndAge(FAVORITE_ENTRIES, label, age)?.id ?? null;

export const skillIdForLabel = (label: string, age: SupportedChildAge): string | null =>
  findByLabelAndAge(SKILL_ENTRIES, label, age)?.id ?? null;

export const supportNeedIdForLabel = (label: string): string | null =>
  SUPPORT_NEED_ENTRIES.find(e => e.label === label)?.id ?? null;

export const labelForOptionId = (id: string): string | null => ID_TO_LABEL.get(id) ?? null;

// For the drift-detection test: every entry this file defines, flattened.
export const ALL_OPTION_ID_ENTRIES = [
  ...FAVORITE_ENTRIES.map(e => ({...e, category: 'favorite' as const})),
  ...SKILL_ENTRIES.map(e => ({...e, category: 'skill' as const})),
  ...SUPPORT_NEED_ENTRIES.map(e => ({
    ...e,
    minAge: 0 as SupportedChildAge,
    maxAge: 5 as SupportedChildAge,
    category: 'support' as const,
  })),
];
