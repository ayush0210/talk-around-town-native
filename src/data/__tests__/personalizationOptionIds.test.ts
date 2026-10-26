import {describe, it, expect} from '@jest/globals';
import {
  FAVORITES_BY_AGE,
  SKILLS_BY_AGE,
  SUPPORT_NEEDS_OPTIONS,
  SupportedChildAge,
} from '../personalizationOptionsByAge';
import {
  favoriteIdForLabel,
  skillIdForLabel,
  supportNeedIdForLabel,
  labelForOptionId,
  ALL_OPTION_ID_ENTRIES,
  PREFER_NOT_TO_ANSWER_ID,
} from '../personalizationOptionIds';

const AGES: SupportedChildAge[] = [0, 1, 2, 3, 4, 5];

// This is the frontend half of the id/label drift guard described in
// personalizationOptionIds.ts: every label the chip UI can render for a given
// age must resolve to a canonical id. If someone adds/renames a label in
// personalizationOptionsByAge.ts without updating personalizationOptionIds.ts
// (or vice versa, or without mirroring the backend's
// utils/personalizationOptions.js), this test fails immediately instead of
// the mismatch surfacing as a silent 400 from the backend in production.
describe('personalization option id/label drift guard', () => {
  it('resolves a canonical id for every favorite label at every age it appears', () => {
    for (const age of AGES) {
      for (const label of FAVORITES_BY_AGE[age]) {
        const id = favoriteIdForLabel(label, age);
        if (id === null) {
          throw new Error(`favorite "${label}" at age ${age} did not resolve to an id`);
        }
      }
    }
  });

  it('resolves a canonical id for every skill label at every age it appears', () => {
    for (const age of AGES) {
      for (const label of SKILLS_BY_AGE[age]) {
        const id = skillIdForLabel(label, age);
        if (id === null) {
          throw new Error(`skill "${label}" at age ${age} did not resolve to an id`);
        }
      }
    }
  });

  it('resolves a canonical id for every support-need label', () => {
    for (const label of SUPPORT_NEEDS_OPTIONS) {
      expect(supportNeedIdForLabel(label)).not.toBeNull();
    }
  });

  it('has no duplicate ids across the whole registry', () => {
    const ids = ALL_OPTION_ID_ENTRIES.map(e => e.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('reverses id -> label correctly', () => {
    const dinosaurId = favoriteIdForLabel('Dinosaurs', 4);
    expect(dinosaurId).not.toBeNull();
    expect(labelForOptionId(dinosaurId as string)).toBe('Dinosaurs');
  });

  it('disambiguates "Music" by age (non-contiguous availability)', () => {
    const infantMusic = favoriteIdForLabel('Music', 0);
    const olderMusic = favoriteIdForLabel('Music', 5);
    expect(infantMusic).not.toBeNull();
    expect(olderMusic).not.toBeNull();
    expect(infantMusic).not.toBe(olderMusic);
    // Not available at age 2 (gap between the two bands).
    expect(favoriteIdForLabel('Music', 2)).toBeNull();
  });

  it('disambiguates "Taking turns" by age (non-contiguous availability)', () => {
    const earlyTurns = skillIdForLabel('Taking turns', 1);
    const laterTurns = skillIdForLabel('Taking turns', 3);
    expect(earlyTurns).not.toBeNull();
    expect(laterTurns).not.toBeNull();
    expect(earlyTurns).not.toBe(laterTurns);
    expect(skillIdForLabel('Taking turns', 2)).toBeNull();
  });

  it('"Prefer not to answer" has a stable, known id', () => {
    expect(supportNeedIdForLabel('Prefer not to answer')).toBe(PREFER_NOT_TO_ANSWER_ID);
  });
});
