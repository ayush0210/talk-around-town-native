import {describe, it, expect} from '@jest/globals';
import {normalizeDescriptionInput} from '../locationFormUtils';

describe('normalizeDescriptionInput', () => {
  it('converts an empty string to null', () => {
    expect(normalizeDescriptionInput('')).toBeNull();
  });

  it('converts a whitespace-only string to null', () => {
    expect(normalizeDescriptionInput('   \n\t ')).toBeNull();
  });

  it('trims a non-empty description', () => {
    expect(normalizeDescriptionInput('  Great for a rainy day  ')).toBe(
      'Great for a rainy day',
    );
  });

  it('leaves an already-trimmed description unchanged', () => {
    expect(normalizeDescriptionInput('Quiet corner')).toBe('Quiet corner');
  });
});
