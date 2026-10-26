// Client-side sanitization/validation for the personalization survey's
// optional free-text "Other" answers.
//
// IMPORTANT: this is a UX safeguard only — it catches obviously bad input
// fast, in-app, before anything is sent anywhere. It is NOT a moderation
// system and must never be relied on as the sole line of defense once this
// data reaches a backend. Real moderation (profanity/PII/safety filtering)
// must also be enforced server-side; keep this module isolated so it can be
// combined with (or superseded by) server-side moderation results later
// without touching the UI components that call it.

export const CUSTOM_ANSWER_MAX_LENGTH = 100;

export const NEUTRAL_VALIDATION_MESSAGE =
  'Please enter information related to your child’s interests, learning goals, or support needs.';

// Small, deliberately conservative keyword list for obviously inappropriate
// input (profanity, sexual content involving minors, violent instructions,
// hate speech). This is not exhaustive — see the module comment above.
const BLOCKED_PATTERNS: RegExp[] = [
  /fuck/i,
  /shit/i,
  /bitch/i,
  /cunt/i,
  /ass\s?hole/i,
  /nigger/i,
  /faggot/i,
  /\brape\w*/i,
  /\bkill\s+(yourself|him|her|them|me)\b/i,
  /\bhow\s+to\s+(make|build)\s+a\s+(bomb|weapon|gun)\b/i,
  /\bchild\s*porn\w*/i,
  /\bsex\w*\s+with\s+(a\s+)?(kid|child|minor)/i,
];

// Rough PII detectors: email addresses, phone numbers, and long digit runs
// (e.g. SSNs/card numbers).
const PII_PATTERNS: RegExp[] = [
  /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/i,
  /\b\d{3}[-.\s]?\d{3}[-.\s]?\d{4}\b/,
  /\b\d{9,}\b/,
];

const collapseWhitespace = (value: string): string => value.replace(/\s+/g, ' ').trim();

// Strips characters that could be interpreted as HTML/markup so custom
// answers are always rendered as plain text, never as HTML.
const stripHtml = (value: string): string => value.replace(/[<>]/g, '');

export interface CustomAnswerValidationResult {
  ok: boolean;
  value: string;
  error: string | null;
  remaining: number;
}

/**
 * Trims, normalizes, length-limits, and screens a single free-text "Other"
 * answer. Returns the sanitized value plus whether it's safe to accept.
 */
export const validateCustomAnswer = (
  rawInput: string,
): CustomAnswerValidationResult => {
  const collapsed = collapseWhitespace(stripHtml(rawInput));
  const truncated = collapsed.slice(0, CUSTOM_ANSWER_MAX_LENGTH);
  const remaining = CUSTOM_ANSWER_MAX_LENGTH - truncated.length;

  if (truncated.length === 0) {
    // Empty is allowed (the field is optional) — just nothing to flag.
    return {ok: true, value: '', error: null, remaining: CUSTOM_ANSWER_MAX_LENGTH};
  }

  const isBlocked =
    BLOCKED_PATTERNS.some(pattern => pattern.test(truncated)) ||
    PII_PATTERNS.some(pattern => pattern.test(truncated));

  if (isBlocked) {
    return {ok: false, value: truncated, error: NEUTRAL_VALIDATION_MESSAGE, remaining};
  }

  return {ok: true, value: truncated, error: null, remaining};
};

// Rejects whitespace-only input for cases where an empty answer shouldn't
// be treated the same as "no answer given yet" (e.g. before persisting).
export const isBlankCustomAnswer = (value: string): boolean =>
  collapseWhitespace(value).length === 0;
