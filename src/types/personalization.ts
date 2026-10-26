// Typed interfaces for the personalization feature's UI layer.
//
// These stay label-based (not canonical option ids) on purpose —
// `src/services/PersonalizationDataSource.ts` is the boundary that converts
// to/from the backend's id-based `ChildPersonalizationProfile` contract (see
// talk-around-town-backend's routes/childPersonalization.js), so
// PersonalizationAccordion and everything above it never has to think about
// ids.

export interface PersonalizationAnswers {
  favorites: string[];
  favoritesOther: string;
  skills: string[];
  skillsOther: string;
  supportNeeds: string[];
  supportNeedsOther: string;
}

export type PersonalizationSectionKey = 'favorites' | 'skills' | 'supportNeeds';

export interface ChildPersonalization {
  childId: number;
  answers: PersonalizationAnswers;
  // ISO date string, or null if preferences have never been reviewed/saved.
  lastReviewedAt: string | null;
  // True once the caregiver has saved at least one answer for this child.
  completed: boolean;
  // ISO date string of the most recent "Not now" / skip action, if any.
  skippedAt: string | null;
}

export const EMPTY_PERSONALIZATION_ANSWERS: PersonalizationAnswers = {
  favorites: [],
  favoritesOther: '',
  skills: [],
  skillsOther: '',
  supportNeeds: [],
  supportNeedsOther: '',
};

export const emptyChildPersonalization = (childId: number): ChildPersonalization => ({
  childId,
  answers: {...EMPTY_PERSONALIZATION_ANSWERS},
  lastReviewedAt: null,
  completed: false,
  skippedAt: null,
});
