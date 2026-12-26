import { Anchor, Badge, Button, Group, List, Stack, Text, Title } from '@mantine/core';
import { useState } from 'react';
import { Link } from 'react-router';

import { type ConceptDetail, useConceptMeldingen } from '../api/git';
import { problemCount, tipCount } from '../lib/suggestions/count';
import { type TodoGroup, type TodoItem, todoGroups } from '../lib/meldingen';

const MAX_SUGGESTIONS = 5;

function Item({ item, page }: { item: TodoItem; page: string }) {
  const title = (
    <>
      {item.title}
      {item.line ? ` (regel ${item.line})` : ''}
    </>
  );
  return (
    <List.Item style={{ overflowWrap: 'anywhere' }}>
      <Group gap={6} align="center">
        {item.blocking && (
          <Badge color="red.9" variant="filled" size="sm">
            Eerst oplossen
          </Badge>
        )}
        {item.link ? (
          <Anchor
            component={Link}
            to={item.link}
            size="sm"
            fw={500}
            aria-label={`${item.title}${item.line ? `, regel ${item.line}` : ''} in ${page} bekijken`}
          >
            {title}
          </Anchor>
        ) : (
          <Text size="sm" fw={500}>
            {title}
          </Text>
        )}
      </Group>
      <Text size="sm" c="dimmed">
        {item.message}
      </Text>
    </List.Item>
  );
}

function Page({ group }: { group: TodoGroup }) {
  const [all, setAll] = useState(false);
  const blockers = group.items.filter((item) => item.blocking);
  const suggestions = group.items.filter((item) => !item.blocking);
  const shown = [...blockers, ...(all ? suggestions : suggestions.slice(0, MAX_SUGGESTIONS))];
  return (
    <section aria-label={group.title}>
      <Group gap="xs" align="baseline">
        <Title order={6}>
          {group.link ? (
            <Anchor component={Link} to={group.link} inherit>
              {group.title}
            </Anchor>
          ) : (
            group.title
          )}
        </Title>
        {group.detail && (
          <Text size="xs" c="dimmed" style={{ overflowWrap: 'anywhere' }}>
            {group.detail}
          </Text>
        )}
      </Group>
      <List spacing="xs" mt={6} size="sm" listStyleType="disc">
        {shown.map((item, index) => (
          <Item key={index} item={item} page={group.title} />
        ))}
      </List>
      {suggestions.length > MAX_SUGGESTIONS && (
        <Button variant="subtle" size="compact-xs" mt={4} onClick={() => setAll((v) => !v)}>
          {all ? 'Minder tonen' : `Alle ${tipCount(suggestions.length)} tonen`}
        </Button>
      )}
    </section>
  );
}

function summary(blockers: number, suggestions: number): string {
  const tips = `${tipCount(suggestions)} ${suggestions === 1 ? 'houdt' : 'houden'} publiceren niet tegen.`;
  if (!blockers) return tips;
  const first = `Los eerst ${problemCount(blockers)} op om te kunnen publiceren.`;
  return suggestions ? `${first} ${tips}` : first;
}

/** The to-do list of a concept: what the check found, per page, blockers first. */
export function CiMeldingen({ concept }: { concept: ConceptDetail }) {
  const started = concept.checks.length > 0;
  const enabled = concept.checks.some((check) => check.status === 'completed');
  const running = concept.checks.some((check) => check.status !== 'completed');
  const { data, isLoading, error, refetch } = useConceptMeldingen(
    enabled ? concept.number : undefined,
    concept.head_sha,
  );
  if (enabled && isLoading)
    return (
      <Text size="sm" c="dimmed">
        De uitkomst van de controle wordt geladen…
      </Text>
    );
  const groups = todoGroups(data?.meldingen ?? [], concept.branch, concept.publish_blocked);
  const items = groups.flatMap((group) => group.items);
  const blockers = items.filter((item) => item.blocking).length;
  return (
    <Stack gap="md">
      {items.length > 0 ? (
        <Text size="sm">{summary(blockers, items.length - blockers)}</Text>
      ) : (
        !error && (
          <Text size="sm" c="dimmed">
            {!started
              ? 'De controle is nog niet gestart.'
              : running
                ? 'De controle loopt nog. Vindt hij iets, dan staat het hier.'
                : 'De controle vond niets om aan te passen.'}
          </Text>
        )
      )}
      {error && (
        <Group gap="xs">
          <Text size="sm" c="dimmed">
            De meldingen van de controle konden niet worden geladen.
          </Text>
          <Button size="compact-xs" variant="subtle" onClick={() => void refetch()}>
            Opnieuw proberen
          </Button>
        </Group>
      )}
      {groups.map((group) => (
        <Page key={group.key} group={group} />
      ))}
    </Stack>
  );
}
