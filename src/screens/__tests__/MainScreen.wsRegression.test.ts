import {describe, it, expect} from '@jest/globals';
import fs from 'fs';
import path from 'path';

// Regression tests for the "every prompt rejected as unsupported" bug.
//
// Root cause was entirely backend-side (talk-around-town-backend's index.js
// called the async isStrictlyInScope without `await`) — see that repo's
// tests/wsScopeCheckRegression.test.js for the fix and its guards. This
// file covers the FRONTEND half of the same investigation: confirming the
// client's payload schema still matches what the backend expects, and that
// the client's response-handling correctly separates "the backend
// explicitly rejected this as out of scope" from ordinary connection
// lifecycle events (close/error) — a bug in EITHER direction could produce
// the same user-visible symptom ("every prompt looks unsupported").
//
// MainScreen.tsx has no existing render-based test harness (it's a very
// large screen with many native/geolocation/voice dependencies), so — same
// technique already used in this codebase for
// personalizationOptionIds.test.ts's drift guard — these are source-level
// regression guards rather than full component renders. They pin the exact
// structural contract that broke, so a regression fails a test immediately
// instead of silently reintroducing the "every prompt looks unsupported"
// symptom.
const mainScreenSource = fs.readFileSync(
  path.join(__dirname, '../MainScreen.tsx'),
  'utf8',
);

describe('WebSocket start payload schema (frontend/backend contract)', () => {
  it('sends every field the backend WS handler destructures from the start message', () => {
    // Mirrors talk-around-town-backend's index.js:
    //   const { prompt, contentPreferences = [], generateMode = 'hybrid', childId: rawChildId = null } = msg;
    const startPayloadMatch = mainScreenSource.match(
      /const startPayload = \{([\s\S]*?)\};/,
    );
    expect(startPayloadMatch).not.toBeNull();
    const startPayloadBody = startPayloadMatch![1];

    expect(startPayloadBody).toMatch(/type:\s*'start'/);
    expect(startPayloadBody).toMatch(/prompt,/);
    expect(startPayloadBody).toMatch(/contentPreferences,/);
    expect(startPayloadBody).toMatch(/generateMode:\s*'hybrid'/);
    expect(startPayloadBody).toMatch(/childId:/);
  });

  it('never sends `query` in place of `prompt`, or `child_id` in place of `childId`', () => {
    // Guards against the exact class of schema drift named in the bug
    // report (query vs prompt, childId vs child_id).
    const startPayloadMatch = mainScreenSource.match(
      /const startPayload = \{([\s\S]*?)\};/,
    );
    const startPayloadBody = startPayloadMatch![1];
    expect(startPayloadBody).not.toMatch(/\bquery:/);
    expect(startPayloadBody).not.toMatch(/child_id/);
  });
});

describe('unsupported-content modal is only shown for an explicit out_of_scope message', () => {
  it('the "Parenting Tips Only" alert only appears inside the out_of_scope message handler', () => {
    const outOfScopeBlockMatch = mainScreenSource.match(
      /case 'out_of_scope': \{[\s\S]*?\n {10}\}\n/,
    );
    expect(outOfScopeBlockMatch).not.toBeNull();
    expect(outOfScopeBlockMatch![0]).toMatch(/Parenting Tips Only/);
  });

  it('the generic connection-error handler does not show the "Parenting Tips Only" alert', () => {
    const errorCaseMatch = mainScreenSource.match(
      /case 'error':[\s\S]*?\bbreak;/,
    );
    expect(errorCaseMatch).not.toBeNull();
    expect(errorCaseMatch![0]).not.toMatch(/Parenting Tips Only/);
    // It should use the generic failure copy instead.
    expect(errorCaseMatch![0]).toMatch(/Failed to load tips/);
  });

  it('ws.onerror does not show the "Parenting Tips Only" alert', () => {
    const onErrorMatch = mainScreenSource.match(
      /ws\.onerror = \(\) => \{[\s\S]*?\n {6}\};/,
    );
    expect(onErrorMatch).not.toBeNull();
    expect(onErrorMatch![0]).not.toMatch(/Parenting Tips Only/);
  });

  it('the "done" (no tips found) handler does not show the "Parenting Tips Only" alert', () => {
    const doneCaseMatch = mainScreenSource.match(
      /case 'done':[\s\S]*?\n {10,12}break;/,
    );
    expect(doneCaseMatch).not.toBeNull();
    expect(doneCaseMatch![0]).not.toMatch(/Parenting Tips Only/);
    expect(doneCaseMatch![0]).toMatch(/No Tips Found/);
  });
});

describe('query is not contaminated by survey/personalization data before it is sent', () => {
  it('the prompt sent to the backend is built only from the query and child name/age context, not survey answer text', () => {
    // The frontend never appends personalization survey text to the prompt
    // itself — that concatenation (when it happens at all) is a backend-only
    // concern that runs AFTER scope validation (see backend regression
    // guard). The frontend's own prompt-building block must only reference
    // `query` and `childContext` (name/age), never a personalization/survey
    // answers variable.
    const promptBuildMatch = mainScreenSource.match(
      /const promptLines = \[query\];([\s\S]*?)const prompt = promptLines\.join\(/,
    );
    expect(promptBuildMatch).not.toBeNull();
    const promptBuildBody = promptBuildMatch![1];
    expect(promptBuildBody).not.toMatch(/favorite|skill|supportNeed|survey/i);
  });
});
