import type { ContentScope } from '../../api/types';

/** Offsets in the full file, frontmatter included. */
export interface TextRange {
  from: number;
  to: number;
}

export type SuggestionSource =
  | 'stijl'
  | 'spelling'
  | 'link'
  | 'syntax'
  | 'instelling'
  | 'afbeelding'
  | 'controle';

export interface SuggestionFix {
  label: string;
  replacement: string;
  /** What the replacement covers, when that is not the suggestion's own range. */
  range?: TextRange;
}

export interface Suggestion {
  /** Stable while the text around it is unchanged. */
  id: string;
  source: SuggestionSource;
  /** `blocking` only when it really stops saving or publishing. */
  severity: 'blocking' | 'suggestion';
  /** Teacher language, never a rule id. */
  title: string;
  message: string;
  range?: TextRange;
  /** Page setting this belongs to, as in `validateProperties`. */
  field?: string;
  fixes?: SuggestionFix[];
  /** A finding of the check on text that has changed since; always without `range`. */
  outdated?: boolean;
  /** Internal: which rule or word this is about. Never shown. */
  rule: string;
}

export interface SuggestionsInput {
  /** The full file as it is now in the editor. */
  content: string;
  /** Receives the full file after a fix. */
  onChange: (content: string) => void;
  site: string;
  scope: ContentScope;
  path: string;
  /** Branch of the saved version ("main" for the published one). */
  branch: string;
  /** From `&regel=<n>`: scroll here once and open the suggestion on that line. */
  line?: number;
  /** False while the text is not on screen, e.g. during the recovery question. */
  enabled?: boolean;
}

export interface SuggestionsState {
  /** In reading order; ignored ones are left out. */
  suggestions: Suggestion[];
  /** True until the first round of checks is done. */
  checking: boolean;
  /** The spelling check could not load; the other checks still run. */
  spellingFailed: boolean;
  ignoredCount: number;
  /** The suggestion whose card is open. */
  activeId: string | null;
  /** A new object for every request to open, so the same one can be shown again. */
  active: { id: string; focus: boolean } | null;
  /** Goes up when the ranges come from a new check, so editors redraw. */
  version: number;
  /** Line to scroll to without a card, from `&regel=<n>`. */
  target: TextRange | null;
  /** Shows the place in the text and opens the card. */
  open: (id: string, options?: { focus?: boolean }) => void;
  close: () => void;
  apply: (suggestion: Suggestion, fix: SuggestionFix) => void;
  /** Hides it for this user, page and text. Blocking suggestions cannot be ignored. */
  ignore: (suggestion: Suggestion) => void;
  restoreIgnored: () => void;
}
