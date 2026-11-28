import { Alert, Anchor, Button, Group, Stack, Text } from '@mantine/core';
import { IconAlertTriangle, IconCircleX } from '@tabler/icons-react';
import { useState } from 'react';
import { Link } from 'react-router';

import { type CiMelding, useConceptMeldingen, useConcepts } from '../api/git';
import { checkLabel, meldingenVoor, sortMeldingen } from '../lib/concepts';

const MAX_WARNINGS = 5;

export function editorLink(melding: CiMelding, branch: string): string | null {
  if (!melding.file) return null;
  const { site, scope, path } = melding.file;
  return `/sites/${site}/edit?${new URLSearchParams({ path, ref: branch, scope })}`;
}

export function MeldingRegel({ melding, branch }: { melding: CiMelding; branch?: string }) {
  const link = branch ? editorLink(melding, branch) : null;
  const error = melding.level === 'error';
  return (
    <Group gap="xs" wrap="nowrap" align="flex-start">
      {error ? (
        <IconCircleX size={16} color="var(--mantine-color-red-6)" style={{ flexShrink: 0, marginTop: 2 }} />
      ) : (
        <IconAlertTriangle size={16} color="var(--mantine-color-yellow-7)" style={{ flexShrink: 0, marginTop: 2 }} />
      )}
      <div style={{ minWidth: 0 }}>
        <Text size="sm" style={{ overflowWrap: 'anywhere' }}>
          {melding.title && <b>{melding.title}: </b>}
          {melding.message}
        </Text>
        <Text size="xs" c="dimmed">
          {checkLabel(melding.check)}
          {melding.file && (
            <>
              {' · '}
              {link ? (
                <Anchor component={Link} to={link} size="xs">
                  {melding.file.path}
                </Anchor>
              ) : (
                melding.file.path
              )}
            </>
          )}
          {melding.line ? `, regel ${melding.line}` : ''}
        </Text>
      </div>
    </Group>
  );
}

/** What the check found, for the concept page: errors first, warnings folded. */
export function CiMeldingen({
  number,
  headSha,
  branch,
  enabled,
}: {
  number: number;
  headSha: string;
  branch: string;
  enabled: boolean;
}) {
  const { data, isLoading, error } = useConceptMeldingen(enabled ? number : undefined, headSha);
  const [allWarnings, setAllWarnings] = useState(false);
  if (!enabled || isLoading) return null;
  if (error)
    return (
      <Text size="sm" c="dimmed" mt="sm">
        De meldingen van de controle konden niet worden geladen.
      </Text>
    );
  const meldingen = sortMeldingen(data?.meldingen ?? []);
  if (meldingen.length === 0) return null;
  const errors = meldingen.filter((m) => m.level === 'error');
  const warnings = meldingen.filter((m) => m.level !== 'error');
  const shownWarnings = allWarnings ? warnings : warnings.slice(0, MAX_WARNINGS);
  return (
    <Stack gap="sm" mt="md" aria-label="Meldingen van de controle">
      {errors.length > 0 && (
        <Alert color="red" title={`${errors.length} ${errors.length === 1 ? 'probleem houdt' : 'problemen houden'} publiceren tegen`}>
          <Stack gap="xs">
            {errors.map((m, i) => (
              <MeldingRegel key={i} melding={m} branch={branch} />
            ))}
          </Stack>
        </Alert>
      )}
      {warnings.length > 0 && (
        <Alert color="yellow" title={`${warnings.length} ${warnings.length === 1 ? 'waarschuwing' : 'waarschuwingen'}`}>
          <Stack gap="xs">
            <Text size="xs">Deze houden publiceren niet tegen, maar kijk ze even na.</Text>
            {shownWarnings.map((m, i) => (
              <MeldingRegel key={i} melding={m} branch={branch} />
            ))}
            {warnings.length > MAX_WARNINGS && (
              <Button variant="subtle" size="xs" onClick={() => setAllWarnings((v) => !v)} w="fit-content">
                {allWarnings ? 'Minder tonen' : `Alle ${warnings.length} tonen`}
              </Button>
            )}
          </Stack>
        </Alert>
      )}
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
