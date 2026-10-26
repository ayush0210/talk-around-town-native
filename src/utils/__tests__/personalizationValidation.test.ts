import {describe, it, expect} from '@jest/globals';
import {
  validateCustomAnswer,
  isBlankCustomAnswer,
  CUSTOM_ANSWER_MAX_LENGTH,
  NEUTRAL_VALIDATION_MESSAGE,
} from '../personalizationValidation';

describe('validateCustomAnswer', () => {
  it('trims leading and trailing whitespace', () => {
    expect(validateCustomAnswer('   loves dinosaurs   ').value).toBe('loves dinosaurs');
  });

  it('collapses repeated internal whitespace', () => {
    expect(validateCustomAnswer('loves   dinosaurs\n\nand trains').value).toBe(
      'loves dinosaurs and trains',
    );
  });

  it('enforces the maximum length', () => {
    const result = validateCustomAnswer('a'.repeat(CUSTOM_ANSWER_MAX_LENGTH + 50));
    expect(result.value.length).toBe(CUSTOM_ANSWER_MAX_LENGTH);
    expect(result.remaining).toBe(0);
  });

  it('reports remaining characters', () => {
    const result = validateCustomAnswer('hello');
    expect(result.remaining).toBe(CUSTOM_ANSWER_MAX_LENGTH - 5);
  });

  it('treats an empty answer as valid (the field is optional)', () => {
    const result = validateCustomAnswer('');
    expect(result.ok).toBe(true);
    expect(result.error).toBeNull();
  });

  it('strips angle brackets so input is never rendered as HTML', () => {
    const result = validateCustomAnswer('<script>alert(1)</script>');
    expect(result.value).not.toContain('<');
    expect(result.value).not.toContain('>');
  });

  it('flags obvious profanity with the neutral validation message', () => {
    const result = validateCustomAnswer('this is such bullshit');
    expect(result.ok).toBe(false);
    expect(result.error).toBe(NEUTRAL_VALIDATION_MESSAGE);
  });

  it('flags PII such as an email address', () => {
    const result = validateCustomAnswer('contact me at parent@example.com');
    expect(result.ok).toBe(false);
    expect(result.error).toBe(NEUTRAL_VALIDATION_MESSAGE);
  });

  it('flags PII such as a phone number', () => {
    const result = validateCustomAnswer('call 555-123-4567');
    expect(result.ok).toBe(false);
  });

  it('does not flag ordinary child-interest text', () => {
    const result = validateCustomAnswer('Loves building towers and knocking them down');
    expect(result.ok).toBe(true);
    expect(result.error).toBeNull();
  });
});

describe('isBlankCustomAnswer', () => {
  it('treats whitespace-only input as blank', () => {
    expect(isBlankCustomAnswer('   \n\t ')).toBe(true);
  });

  it('treats real content as non-blank', () => {
    expect(isBlankCustomAnswer('trains')).toBe(false);
  });
});
