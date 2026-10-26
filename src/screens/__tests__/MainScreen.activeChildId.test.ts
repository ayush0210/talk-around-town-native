import {describe, it, expect} from '@jest/globals';
import fs from 'fs';
import path from 'path';

// Regression tests for Bug 1: an advice session for Mike (childId 149)
// showed an in-feed personalization card addressed to Ankit. Root cause:
// `personalizationFeedChild` (and the quarterly-review "primary child") were
// computed as `userChildren.find(c => typeof c.id === 'number')` — a blind
// "first child with a numeric id" pick, completely independent of which
// child the current advice session/request was actually for.
//
// MainScreen.tsx has no render-based test harness (see
// MainScreen.wsRegression.test.ts for the same rationale) — these are
// source-level regression guards pinning the exact structural contract that
// broke: a single `activeChildId` must flow from request resolution through
// to the feed card and quarterly review, and the banned "first child in
// array" pattern must never reappear.
const mainScreenSource = fs.readFileSync(
  path.join(__dirname, '../MainScreen.tsx'),
  'utf8',
);

describe('a single authoritative activeChildId drives personalization UI', () => {
  it('declares an activeChildId state', () => {
    expect(mainScreenSource).toMatch(
      /const \[activeChildId, setActiveChildId\] = useState<number \| null>\(null\)/,
    );
  });

  it('sets activeChildId when a request resolves a specific child', () => {
    // In getPersonalizedTips, right where personalizationChildId (the id
    // actually used for the WS payload) is computed.
    const setterIndex = mainScreenSource.indexOf('setActiveChildId(personalizationChildId ?? null)');
    expect(setterIndex).toBeGreaterThan(-1);
  });

  it('sets activeChildId when a child is picked from the disambiguation modal', () => {
    const disambiguationBlock = mainScreenSource.match(
      /selectedChildRef\.current = c;([\s\S]*?)setShowChildDisambiguationModal\(false\);/,
    );
    expect(disambiguationBlock).not.toBeNull();
    expect(disambiguationBlock![1]).toMatch(/setActiveChildId\(/);
  });

  it('the in-feed feed child is derived from activeChildId, not a blind array scan', () => {
    expect(mainScreenSource).toMatch(
      /const personalizationFeedChild = activeChild;/,
    );
    // The banned pattern must never reappear anywhere in the file.
    expect(mainScreenSource).not.toMatch(
      /userChildren\.find\(c => typeof c\.id === 'number'\)/,
    );
  });

  it('the quarterly-review child is derived from derivedActiveChildId, not "primaryChild"', () => {
    expect(mainScreenSource).not.toMatch(/const primaryChild = /);
    expect(mainScreenSource).toMatch(/getChildPersonalization\(derivedActiveChildId\)/);
  });

  it('the single-child fallback is the ONLY fallback path (never a multi-child array pick)', () => {
    const derivedMatch = mainScreenSource.match(
      /const derivedActiveChildId =\s*\n?\s*activeChildId \?\? \(userChildren\.length === 1 \? userChildren\[0\]\?\.id \?\? null : null\);/,
    );
    expect(derivedMatch).not.toBeNull();
  });

  it('resets activeChildId if the active child is no longer in the account (fail safe, no fallback to another child)', () => {
    const resetEffectMatch = mainScreenSource.match(
      /useEffect\(\(\) => \{\s*\n\s*if \(activeChildId !== null && !userChildren\.some\(c => c\.id === activeChildId\)\) \{\s*\n\s*setActiveChildId\(null\);/,
    );
    expect(resetEffectMatch).not.toBeNull();
  });

  it('opening personalization from the feed card uses the same active child', () => {
    const openFromFeedMatch = mainScreenSource.match(
      /const openPersonalizationFromFeed = \(\) => \{([\s\S]*?)\};/,
    );
    expect(openFromFeedMatch).not.toBeNull();
    expect(openFromFeedMatch![1]).toMatch(/personalizationFeedChild\?\.id/);
  });

  it('TipsModal receives the active child id so its per-child session state is correctly scoped', () => {
    expect(mainScreenSource).toMatch(
      /personalizationChildId=\{personalizationFeedChild\?\.id\}/,
    );
  });
});
