import { Alert, Anchor, Badge, Button, Group, List, Stack, Text, Title } from '@mantine/core';
import { useState } from 'react';
import { Link } from 'react-router';

import {
  type CiMelding,
  type ConceptDetail,
  useConceptMeldingen,
  useConcepts,
} from '../api/git';
import { checkLabel, meldingenVoor } from '../lib/concepts';
import { meldingTitel, type TodoGroup, type TodoItem, todoGroups } from '../lib/meldingen';

const MAX_SUGGESTIONS = 5;

export function MeldingRegel({ melding }: { melding: CiMelding }) {
  const title = meldingTitel(melding);
  return (
    <div style={{ minWidth: 0 }}>
      <Text size="sm" style={{ overflowWrap: 'anywhere' }}>
        {!melding.message.startsWith(title) && <b>{title}: </b>}
        {melding.message}
      </Text>
      <Text size="xs" c="dimmed">
        {checkLabel(melding.check)}
        {melding.line ? `, regel ${melding.line}` : ''}
      </Text>
    </div>
  );
}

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
          {all ? 'Minder tonen' : `Alle ${suggestions.length} suggesties tonen`}
        </Button>
      )}
    </section>
  );
}

function summary(blockers: number, suggestions: number): string {
  const tips = `${suggestions} ${suggestions === 1 ? 'suggestie houdt' : 'suggesties houden'} publiceren niet tegen.`;
  if (!blockers) return tips;
  const first = `Los eerst ${blockers} ${blockers === 1 ? 'punt' : 'punten'} op om te kunnen publiceren.`;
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

/** In the editor: what the check of this concept found in the open file. */
export function FileMeldingen({
  site,
  scope,
  path,
  branch,
}: {
  site: string;
  scope: string;
  path: string;
  branch: string;
}) {
  const { data: concepts } = useConcepts('open', false);
  const concept = branch === 'main' ? undefined : concepts?.find((c) => c.branch === branch);
  const { data } = useConceptMeldingen(concept?.number, concept?.head_sha);
  const meldingen = meldingenVoor(data?.meldingen ?? [], site, scope, path);
  if (!concept || meldingen.length === 0) return null;
  const errors = meldingen.some((m) => m.level === 'error');
  return (
    <Alert
      color={errors ? 'red' : 'yellow'}
      title={`De controle van het concept meldt ${meldingen.length} ${meldingen.length === 1 ? 'punt' : 'punten'} in dit bestand`}
    >
      <Stack gap="xs">
        {meldingen.map((m, i) => (
          <MeldingRegel key={i} melding={m} />
        ))}
        <Text size="xs" c="dimmed">
          Na opslaan controleert het concept opnieuw.{' '}
          <Anchor component={Link} to={`/concepten/${concept.number}`} size="xs">
            Naar het concept
          </Anchor>
        </Text>
      </Stack>
    </Alert>
  );
}
