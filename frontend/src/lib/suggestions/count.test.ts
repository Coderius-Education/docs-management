import { describe, expect, it } from 'vitest';
import { countSuggestions, countText } from './count';

describe('counting problems apart from suggestions', () => {
  it('splits on what stops publishing', () => {
    expect(
      countSuggestions([
        { severity: 'suggestion' },
        { severity: 'blocking' },
        { severity: 'suggestion' },
      ]),
    ).toEqual({ problems: 1, suggestions: 2 });
  });
  it.each([
    [2, 8, '2 problemen · 8 suggesties'],
    [1, 1, '1 probleem · 1 suggestie'],
    [0, 3, '3 suggesties'],
    [2, 0, '2 problemen'],
    [0, 0, ''],
  ])('%i and %i', (problems, suggestions, text) => {
    expect(countText({ problems, suggestions })).toBe(text);
  });
});
