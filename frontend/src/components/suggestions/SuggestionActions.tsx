import { Button, Group } from '@mantine/core';
import type { Suggestion, SuggestionsState } from '../../lib/suggestions/types';

export function SuggestionActions({
  suggestion,
  state,
  onDone,
}: {
  suggestion: Suggestion;
  state: SuggestionsState;
  onDone?: () => void;
}) {
  const { fixes = [], severity, title } = suggestion;
  if (!fixes.length && severity === 'blocking') return null;
  return (
    <Group gap={6} mt="xs">
      {fixes.map((fix, index) => (
        <Button
          key={`${index}:${fix.label}`}
          size="compact-sm"
          variant={index === 0 ? 'light' : 'default'}
          style={{ maxWidth: '100%' }}
          onClick={() => {
            state.apply(suggestion, fix);
            onDone?.();
          }}
        >
          {fix.label}
        </Button>
      ))}
      {severity !== 'blocking' && (
        <Button
          size="compact-sm"
          variant="subtle"
          color="gray"
          className="suggestie-negeren"
          aria-label={`Negeren: ${title}`}
          onClick={() => {
            state.ignore(suggestion);
            onDone?.();
          }}
        >
          Negeren
        </Button>
      )}
    </Group>
  );
}
