import { Button, Kbd, Stack, Text, UnstyledButton } from '@mantine/core';
import { countSuggestions, countText } from '../../lib/suggestions/count';
import type { Suggestion, SuggestionsState } from '../../lib/suggestions/types';
import { SuggestionActions } from './SuggestionActions';
import './suggestions.css';

function Items({
  title,
  items,
  state,
  onOpen,
}: {
  title?: string;
  items: Suggestion[];
  state: SuggestionsState;
  onOpen?: (suggestion: Suggestion) => boolean | void;
}) {
  if (!items.length) return null;
  return (
    <section aria-label={title ?? 'Suggesties'}>
      {title && (
        <Text size="xs" fw={600} c="dimmed" component="h3" m={0}>
          {title}
        </Text>
      )}
      <ul className="suggestie-lijst">
        {items.map((item) => {
          const reachable = !!item.range || !!item.field;
          const heading = (
            <Text size="sm" fw={600} style={{ overflowWrap: 'anywhere' }}>
              {item.title}
            </Text>
          );
          return (
            <li key={item.id} className="suggestie-item">
              {reachable ? (
                <UnstyledButton
                  className="suggestie-titel"
                  aria-description="Toon de plek in de tekst"
                  onClick={() => {
                    if (onOpen?.(item) !== false) state.open(item.id);
                  }}
                >
                  {heading}
                </UnstyledButton>
              ) : (
                heading
              )}
              <Text size="sm" c="dimmed" mt={2} style={{ overflowWrap: 'anywhere' }}>
                {item.message}
              </Text>
              <SuggestionActions suggestion={item} state={state} />
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** The list. Has no frame, title or scroll of its own; the side panel gives those. */
export function SuggestionsPanel({
  state,
  onOpen,
}: {
  state: SuggestionsState;
  /**
   * Called before the place in the text is shown: switch to Bewerken here when the
   * text is not on screen, or go to the setting when `suggestion.field` is set.
   * Return false when that is all there is to do.
   */
  onOpen?: (suggestion: Suggestion) => boolean | void;
}) {
  const { suggestions, ignoredCount } = state;
  const blocking = suggestions.filter((item) => item.severity === 'blocking');
  const outdated = suggestions.filter((item) => item.outdated);
  const normal = suggestions.filter((item) => item.severity !== 'blocking' && !item.outdated);
  const several = [blocking, outdated, normal].filter((list) => list.length).length > 1;
  return (
    <Stack gap="sm">
      {suggestions.length > 0 ? (
        <Text size="sm">{countText(countSuggestions(suggestions))}</Text>
      ) : (
        <Text size="sm" c="dimmed">
          {state.checking ? 'De tekst wordt nagekeken…' : 'Er zijn geen suggesties voor deze pagina.'}
        </Text>
      )}
      <Items title="Eerst oplossen" items={blocking} state={state} onOpen={onOpen} />
      <Items title={several ? 'Suggesties' : undefined} items={normal} state={state} onOpen={onOpen} />
      <Items
        title="Uit de vorige controle, de tekst is daarna gewijzigd"
        items={outdated}
        state={state}
        onOpen={onOpen}
      />
      {state.spellingFailed && (
        <Text size="xs" c="dimmed">
          De spelling kon nu niet worden nagekeken. De controle van het concept doet dat na het opslaan.
        </Text>
      )}
      {ignoredCount > 0 && (
        <Text size="xs" c="dimmed">
          {ignoredCount} genegeerd.{' '}
          <Button size="compact-xs" variant="subtle" onClick={state.restoreIgnored}>
            Weer tonen
          </Button>
        </Text>
      )}
      {normal.length > 0 && (
        <Text size="xs" c="dimmed" visibleFrom="sm">
          Staat je cursor in een onderstreepte tekst? <Kbd size="xs">Ctrl</Kbd> + <Kbd size="xs">.</Kbd>{' '}
          opent de uitleg.
        </Text>
      )}
    </Stack>
  );
}
