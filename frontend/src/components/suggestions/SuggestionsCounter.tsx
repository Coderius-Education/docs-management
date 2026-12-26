import { Button, type ButtonProps } from '@mantine/core';
import type { SuggestionsState } from '../../lib/suggestions/types';

export function suggestionCount(state: SuggestionsState): string {
  const count = state.suggestions.length;
  if (count === 0) return state.checking ? 'Tekst nakijken…' : 'Geen suggesties';
  return `${count} ${count === 1 ? 'suggestie' : 'suggesties'}`;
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
      {...rest}
    >
      {suggestionCount(state)}
    </Button>
  );
}
