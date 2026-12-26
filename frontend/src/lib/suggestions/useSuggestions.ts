import { useState } from 'react';
import type { SuggestionsInput, SuggestionsState } from './types';

/** Every check on one page, merged into one list. */
export function useSuggestions(_input: SuggestionsInput): SuggestionsState {
  const [activeId, setActiveId] = useState<string | null>(null);
  return {
    suggestions: [],
    checking: false,
    spellingFailed: false,
    ignoredCount: 0,
    activeId,
    activeFocus: false,
    version: 0,
    target: null,
    open: setActiveId,
    close: () => setActiveId(null),
    apply: () => {},
    ignore: () => {},
    restoreIgnored: () => {},
  };
}
