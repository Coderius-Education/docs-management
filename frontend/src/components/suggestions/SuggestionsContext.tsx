import { createContext, useContext, type ReactNode } from 'react';
import type { SuggestionsState } from '../../lib/suggestions/types';
import { SuggestionCard } from './SuggestionCard';
import './suggestions.css';

const Context = createContext<SuggestionsState | null>(null);

/** Null outside a page with suggestions, for instance in the homepage editor. */
export const useSuggestionsContext = () => useContext(Context);

/** Goes around the text editors: they draw the underlines, this shows the card. */
export function SuggestionsProvider({
  state,
  children,
}: {
  state: SuggestionsState;
  children: ReactNode;
}) {
  return (
    <Context.Provider value={state}>
      {children}
      <SuggestionCard state={state} />
    </Context.Provider>
  );
}
