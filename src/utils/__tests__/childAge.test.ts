import {describe, it, expect} from '@jest/globals';
import {getChildAgeYears, getChildAgeLabel, getChildDisplayName} from '../childAge';

describe('getChildAgeYears', () => {
  it('prefers a precomputed age field', () => {
    expect(getChildAgeYears({age: 3, date_of_birth: '2000-01-01'})).toBe(3);
  });

  it('clamps ages above 5 down to 5', () => {
    expect(getChildAgeYears({age: 9})).toBe(5);
  });

  it('clamps negative/invalid ages to 0', () => {
    expect(getChildAgeYears({age: -1})).toBe(0);
  });

  it('derives "Under 1" (age 0) from a recent date of birth', () => {
    const fourMonthsAgo = new Date();
    fourMonthsAgo.setMonth(fourMonthsAgo.getMonth() - 4);
    expect(getChildAgeYears({date_of_birth: fourMonthsAgo.toISOString()})).toBe(0);
  });

  it('derives an older age from date of birth when age is absent', () => {
    const threeYearsAgo = new Date();
    threeYearsAgo.setFullYear(threeYearsAgo.getFullYear() - 3);
    expect(getChildAgeYears({date_of_birth: threeYearsAgo.toISOString()})).toBe(3);
  });

  it('defaults to 0 when nothing is available', () => {
    expect(getChildAgeYears({})).toBe(0);
  });
});

describe('getChildAgeLabel', () => {
  it('labels age 0 as "Under 1"', () => {
    expect(getChildAgeLabel({age: 0})).toBe('Under 1');
  });

  it('labels age 5 as "5 years"', () => {
    expect(getChildAgeLabel({age: 5})).toBe('5 years');
  });
});

describe('getChildDisplayName', () => {
  it('uses the nickname when present', () => {
    expect(getChildDisplayName({nickname: 'Leo'})).toBe('Leo');
  });

  it('falls back to a generic label when no nickname is set', () => {
    expect(getChildDisplayName({})).toBe('your child');
  });
});
