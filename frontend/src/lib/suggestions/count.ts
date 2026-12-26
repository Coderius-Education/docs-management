import type { Suggestion } from './types';

export interface SuggestionCounts {
  /** What stops saving or publishing. */
  problems: number;
  suggestions: number;
}

export function countSuggestions(items: Pick<Suggestion, 'severity'>[]): SuggestionCounts {
  const problems = items.filter((item) => item.severity === 'blocking').length;
  return { problems, suggestions: items.length - problems };
}

export const problemCount = (count: number) => `${count} ${count === 1 ? 'probleem' : 'problemen'}`;
export const tipCount = (count: number) => `${count} ${count === 1 ? 'suggestie' : 'suggesties'}`;

/** "2 problemen · 8 suggesties"; a part that is zero is left out. */
export function countText({ problems, suggestions }: SuggestionCounts): string {
  return [problems && problemCount(problems), suggestions && tipCount(suggestions)]
    .filter(Boolean)
    .join(' · ');
}
