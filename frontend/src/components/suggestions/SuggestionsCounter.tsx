import { Button, type ButtonProps } from '@mantine/core';
import { IconAlertCircle, IconBulb } from '@tabler/icons-react';
import { countSuggestions, countText } from '../../lib/suggestions/count';
import type { SuggestionsState } from '../../lib/suggestions/types';

function counterText(state: SuggestionsState): string {
  return (
    countText(countSuggestions(state.suggestions)) ||
    (state.checking ? 'Tekst nakijken…' : 'Geen suggesties')
  );
}

/** The same split for a narrow toolbar; the text next to it names the button. */
function ShortCount({ state }: { state: SuggestionsState }) {
  const { problems, suggestions } = countSuggestions(state.suggestions);
  return (
    <span aria-hidden className="editor-suggestions-count">
      {problems > 0 && (
        <span>
          <IconAlertCircle size={14} />
          {problems}
        </span>
      )}
      {(suggestions > 0 || !problems) && (
        <span>
          <IconBulb size={14} />
          {suggestions}
        </span>
      )}
    </span>
  );
}

/** A quiet count that opens the list. Extra button props are passed on. */
export function SuggestionsCounter({
  state,
  opened,
  onClick,
  ...rest
}: {
  state: SuggestionsState;
  opened?: boolean;
  onClick: () => void;
} & Omit<ButtonProps, 'children'>) {
  return (
    <Button
      variant="subtle"
      color="gray"
      size="xs"
      aria-expanded={opened}
      onClick={onClick}
      leftSection={<IconBulb size={14} aria-hidden />}
      rightSection={<ShortCount state={state} />}
      {...rest}
    >
      {counterText(state)}
    </Button>
  );
}
