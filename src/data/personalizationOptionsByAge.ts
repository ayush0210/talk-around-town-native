// Age-indexed option sets for the personalization survey. Ages match the
// app's existing supported child ages (see AGES in src/screens/ChildInfoModal.tsx):
// "Under 1" is treated as age 0, through age 5.

export const PERSONALIZATION_REVIEW_INTERVAL_DAYS = 90;

export type SupportedChildAge = 0 | 1 | 2 | 3 | 4 | 5;

export const AGE_LABELS: Record<SupportedChildAge, string> = {
  0: 'Under 1',
  1: '1 year',
  2: '2 years',
  3: '3 years',
  4: '4 years',
  5: '5 years',
};

// Clamps any numeric age (e.g. computed from a date of birth) into the
// app's supported 0–5 range so option lookups never go out of bounds.
export const clampChildAge = (age: number | undefined | null): SupportedChildAge => {
  if (age === undefined || age === null || Number.isNaN(age)) {
    return 0;
  }
  const rounded = Math.floor(age);
  if (rounded <= 0) {return 0;}
  if (rounded >= 5) {return 5;}
  return rounded as SupportedChildAge;
};

export const FAVORITES_BY_AGE: Record<SupportedChildAge, string[]> = {
  0: ['Faces', 'Music', 'Rattles', 'Peekaboo', 'Mirrors', 'Bath time', 'Soft toys', 'Being held'],
  1: ['Animals', 'Songs', 'Balls', 'Bubbles', 'Blocks', 'Water play', 'Dancing', 'Picture books'],
  2: ['Animals', 'Cars & trucks', 'Songs', 'Building blocks', 'Pretend play', 'Playground', 'Art', 'Water play'],
  3: ['Dinosaurs', 'Animals', 'Sports', 'Songs', 'Pretend play', 'Building', 'Art', 'Storybooks'],
  4: ['Dinosaurs', 'Space', 'Animals', 'Sports', 'Music', 'Art', 'Building', 'Pretend play'],
  5: ['Dinosaurs', 'Space', 'Nature', 'Sports', 'Music', 'Art', 'Building', 'Books & stories'],
};

export const SKILLS_BY_AGE: Record<SupportedChildAge, string[]> = {
  0: [
    'Tummy time',
    'Reaching and grasping',
    'Sitting with support',
    'Responding to sounds',
    'Babbling',
    'Tracking objects',
    'Exploring textures',
  ],
  1: [
    'First words',
    'Walking',
    'Pointing',
    'Using a spoon',
    'Following simple directions',
    'Stacking blocks',
    'Taking turns',
  ],
  2: [
    'Combining words',
    'Naming objects',
    'Running and climbing',
    'Using utensils',
    'Simple pretend play',
    'Sharing toys',
    'Following routines',
  ],
  3: [
    'Speaking in sentences',
    'Taking turns',
    'Dressing with help',
    'Counting small groups',
    'Recognizing emotions',
    'Using the toilet',
    'Following two-step directions',
  ],
  4: [
    'Telling stories',
    'Recognizing letters',
    'Counting',
    'Cooperative play',
    'Managing emotions',
    'Dressing independently',
    'Using scissors',
  ],
  5: [
    'Letter sounds',
    'Writing their name',
    'Simple addition',
    'Following multi-step directions',
    'Problem-solving',
    'Preparing for school routines',
    'Resolving peer conflicts',
  ],
};

// Support needs are not age-specific and intentionally avoid implying a
// diagnosis or requesting medical detail.
export const SUPPORT_NEEDS_OPTIONS: string[] = [
  'Uses an AAC device',
  'Speech or language support',
  'Hearing impairment',
  'Visual impairment',
  'Physical or motor impairment',
  'Sensory support needs',
  'Cognitive or learning delay',
  'Autism-related support',
  'Other support need',
  'Prefer not to answer',
];

export const PREFER_NOT_TO_ANSWER = 'Prefer not to answer';
