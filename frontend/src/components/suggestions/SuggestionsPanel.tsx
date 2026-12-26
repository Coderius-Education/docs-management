import type { Suggestion, SuggestionsState } from '../../lib/suggestions/types';

/** The list. Has no frame, title or scroll of its own; the side panel gives those. */
export function SuggestionsPanel({
  state: _state,
  onOpen: _onOpen,
}: {
  state: SuggestionsState;
  /**
   * Called before the place in the text is shown: switch to Bewerken here when the
   * text is not on screen, or go to the setting when `suggestion.field` is set.
   * Return false when that is all there is to do.
   */
  onOpen?: (suggestion: Suggestion) => boolean | void;
}) {
  return null;
}
