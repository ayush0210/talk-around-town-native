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
      /case 'out_of_scope':[\s\S]*?\bbreak;/,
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

// Regression guards for the reliability fixes added ahead of the moderated
// usability session: a client-side timeout, a retryable error, cleanup, and
// a stale-event guard, shared by both WS entry points (the main ask-bar
// flow and the child-disambiguation-modal flow) via one `startCompanionAttempt`
// function instead of two independently-maintained copies.
describe('Companion WS lifecycle: shared entry point, timeout, retry, and stale-event guard', () => {
  const startCompanionAttemptMatch = mainScreenSource.match(
    /const startCompanionAttempt = \(params: \{[\s\S]*?\n {2}\};\n/,
  );

  it('startCompanionAttempt is defined exactly once', () => {
    const occurrences = mainScreenSource.match(/const startCompanionAttempt = /g) || [];
    expect(occurrences.length).toBe(1);
  });

  it('both WS entry points call the shared startCompanionAttempt instead of opening their own WebSocket', () => {
    const callSites = mainScreenSource.match(/startCompanionAttempt\(\{/g) || [];
    // One definition's own signature plus two call sites (main ask-bar flow,
    // child-disambiguation-modal flow).
    expect(callSites.length).toBe(2);
    // Neither call site (nor anything outside the shared definition) should
    // construct a second, independent `new WebSocket(...)` for this path —
    // that's exactly the drift the pre-session review flagged.
    const wsConstructorCount = (mainScreenSource.match(/new WebSocket\(/g) || []).length;
    expect(wsConstructorCount).toBe(1);
  });

  it('defines a bounded client-side timeout for a Companion request', () => {
    expect(mainScreenSource).toMatch(/COMPANION_WS_TIMEOUT_MS\s*=\s*\d+/);
    expect(startCompanionAttemptMatch).not.toBeNull();
    expect(startCompanionAttemptMatch![0]).toMatch(/setTimeout\(/);
    expect(startCompanionAttemptMatch![0]).toMatch(/COMPANION_WS_TIMEOUT_MS/);
  });

  it('the timeout preserves tips already displayed instead of clearing them', () => {
    const timeoutBlockMatch = mainScreenSource.match(
      /timeoutHandle = setTimeout\(\(\) => \{([\s\S]*?)\}, COMPANION_WS_TIMEOUT_MS\);/,
    );
    expect(timeoutBlockMatch).not.toBeNull();
    const timeoutBody = timeoutBlockMatch![1];
    // When tips already arrived, it must soft-stop (no alert, nothing
    // cleared) rather than route into the retry/error path.
    expect(timeoutBody).toMatch(/if \(tipsReceived\)/);
    expect(timeoutBody).not.toMatch(/setTips\(\[\]\)/);
  });

  it('offers a retryable "Try Again" action that re-invokes the same attempt', () => {
    expect(mainScreenSource).toMatch(/const offerRetry = /);
    const offerRetryMatch = mainScreenSource.match(
      /const offerRetry = \([\s\S]*?\n {6}\};/,
    );
    expect(offerRetryMatch).not.toBeNull();
    expect(offerRetryMatch![0]).toMatch(/Try Again/);
    expect(offerRetryMatch![0]).toMatch(/startCompanionAttempt\(params\)/);
  });

  it('uses a generation counter to guard against stale events from a retried-over connection', () => {
    expect(mainScreenSource).toMatch(/companionGenerationRef/);
    expect(startCompanionAttemptMatch).not.toBeNull();
    const body = startCompanionAttemptMatch![0];
    expect(body).toMatch(/const isCurrent = \(\) => companionGenerationRef\.current === myGeneration/);
    // Every guarded point (post-token-fetch, onopen, onmessage, onerror,
    // onclose) must bail out when a newer attempt has superseded this one.
    // An exact count (not just "at least N") so removing any single guard
    // — not just all of them — fails this test.
    expect(body.match(/if \(!isCurrent\(\)\) \{return;\}/g)?.length).toBe(5);
  });

  it('cleans up the client-side timeout and the socket on every settled outcome', () => {
    expect(startCompanionAttemptMatch).not.toBeNull();
    const body = startCompanionAttemptMatch![0];
    expect(body).toMatch(/const settleOnce = /);
    const settleOnceMatch = body.match(/const settleOnce = \([\s\S]*?\n {6}\};/);
    expect(settleOnceMatch).not.toBeNull();
    expect(settleOnceMatch![0]).toMatch(/clearClientTimeout\(\)/);
    expect(settleOnceMatch![0]).toMatch(/closeWS\(\)/);
  });

  it('a raw disconnect with no tips received is no longer silent — it now offers retry too', () => {
    expect(startCompanionAttemptMatch).not.toBeNull();
    const oncloseMatch = startCompanionAttemptMatch![0].match(
      /ws\.onclose = \(\) => \{([\s\S]*?)\n {6}\};/,
    );
    expect(oncloseMatch).not.toBeNull();
    expect(oncloseMatch![1]).toMatch(/offerRetry\(/);
    expect(oncloseMatch![1]).toMatch(/Connection Lost/);
  });
});
