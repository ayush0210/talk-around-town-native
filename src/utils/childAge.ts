import {clampChildAge, SupportedChildAge, AGE_LABELS} from '../data/personalizationOptionsByAge';

// Deliberately narrower than any single screen's full `Child` interface —
// several near-duplicate `Child` shapes exist across the app (MainScreen,
// ChildrenInfoService, useChildrenInfo, ChildInfoModal); this only needs the
// fields common to all of them, so it works with whichever one a caller has.
export interface AgeableChild {
  nickname?: string;
  date_of_birth?: string;
  age?: number;
}

// Resolves a child's age into the app's supported 0–5 bucket, preferring a
// precomputed `age` (as ChildrenInfoService/useChildrenInfo provide) and
// falling back to deriving it from date_of_birth.
export const getChildAgeYears = (child: AgeableChild): SupportedChildAge => {
  if (typeof child.age === 'number') {
    return clampChildAge(child.age);
  }
  if (child.date_of_birth) {
    const dob = new Date(child.date_of_birth);
    if (!Number.isNaN(dob.getTime())) {
      const years = (Date.now() - dob.getTime()) / (365.25 * 24 * 60 * 60 * 1000);
      return clampChildAge(years);
    }
  }
  return 0;
};

export const getChildAgeLabel = (child: AgeableChild): string => AGE_LABELS[getChildAgeYears(child)];

export const getChildDisplayName = (child: AgeableChild): string =>
  child.nickname?.trim() || 'your child';
