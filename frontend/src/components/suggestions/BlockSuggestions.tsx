import { Button } from '@mantine/core';
import type { Suggestion, TextRange } from '../../lib/suggestions/types';
import { ID_ATTRIBUTE, TARGET_ID } from './marks';
import { useSuggestionsContext } from './SuggestionsContext';

const within = (range: TextRange, outer: TextRange) => range.from < outer.to && range.to > outer.from;

/** Markers for suggestions without an exact place in the text on screen. */
export function SuggestionMarkers({ items }: { items: Suggestion[] }) {
  const state = useSuggestionsContext();
  if (!state || !items.length) return null;
  return (
    <div className="suggestie-blok">
      {items.map((item) => (
        <Button
          key={item.id}
          size="compact-xs"
          variant="light"
          color={item.severity === 'blocking' ? 'red' : 'gray'}
          className={item.severity === 'blocking' ? 'suggestie-moet' : 'suggestie-negeren'}
          {...{ [ID_ATTRIBUTE]: item.id }}
          onClick={(event) => state.open(item.id, { focus: event.detail === 0 })}
        >
          {item.severity === 'blocking' ? 'Moet opgelost: ' : 'Suggestie: '}
          {item.title}
        </Button>
      ))}
    </div>
  );
}

/**
 * For a block without a text editor, such as a code example or a component.
 * `inner` are the parts of it that do have their own editor.
 */
export function BlockSuggestions({
  offset,
  block,
  inner = [],
  imagesShown = false,
}: {
  /** Where the text of `block` starts in the full file; without it nothing shows. */
  offset?: number;
  block: TextRange;
  inner?: TextRange[];
  /** The block already says itself which images cannot be kept. */
  imagesShown?: boolean;
}) {
  const state = useSuggestionsContext();
  if (!state || offset === undefined) return null;
  const own = (range: TextRange) => {
    const local = { from: range.from - offset, to: range.to - offset };
    return within(local, block) && !inner.some((part) => within(local, part));
  };
  return (
    <>
      {state.target && own(state.target) && <span {...{ [ID_ATTRIBUTE]: TARGET_ID }}>{'\u200B'}</span>}
      <SuggestionMarkers
        items={state.suggestions.filter(
          (item) => item.range && own(item.range) && !(imagesShown && item.source === 'afbeelding'),
        )}
      />
    </>
  );
}
