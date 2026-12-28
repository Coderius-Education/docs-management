import {
  Accordion,
  Badge,
  Button,
  Card,
  Group,
  Loader,
  Modal,
  Stack,
  Table,
  Tabs,
  Text,
  ThemeIcon,
  Timeline,
  Title,
} from '@mantine/core';
import { notifications } from '@mantine/notifications';
import {
  IconAlertCircle,
  IconCheck,
  IconClock,
  IconFileDiff,
  IconPackage,
  IconPencil,
  IconRefresh,
  IconRocket,
  IconSparkles,
  IconX,
} from '@tabler/icons-react';
import { useEffect, useRef, useState } from 'react';
import { useParams } from 'react-router';

import { ApiError } from '../api/client';
import { CiMeldingen } from '../components/CiMeldingen';
import {
  type ConceptActivityEvent,
  type ConceptDetail as ConceptData,
  type ConceptFile,
  type ConflictChoice,
  type UpdateResult,
  useConcept,
  useConceptActivity,
  useConceptFiles,
  useDiscardConcept,
  usePublishConcept,
  useResolveConflicts,
  useUpdateConcept,
} from '../api/git';
import { allChosen, ConflictResolver } from '../components/ConflictResolver';
import { DiffView } from '../components/DiffView';
import { blokkerendeChecks } from '../lib/meldingen';
import {
  checkLabel,
  conceptFileStatus,
  STATUS_COLOR,
  STATUS_LABEL,
} from '../lib/concepts';

type Conflicts = Extract<UpdateResult, { status: 'conflicten' }>;

function checkBadge(status: string, conclusion: string | null, blocking: boolean) {
  if (status !== 'completed')
    return (
      <Badge color="blue" variant="light">
        bezig
      </Badge>
    );
  if (conclusion === 'success')
    return (
      <Badge color="green" variant="light">
        geslaagd
      </Badge>
    );
  if (conclusion === 'skipped' || conclusion === 'neutral')
    return (
      <Badge color="gray" variant="light">
        niet nodig
      </Badge>
    );
  return blocking ? (
    <Badge color="red" variant="light">
      mislukt
    </Badge>
  ) : (
    <Badge color="gray" variant="light">
      heeft suggesties
    </Badge>
  );
}

/** The server names jobs by their technical name; the reason shows the readable one. */
function blockedReason(reason: string): string {
  const failed = blokkerendeChecks(reason);
  const shown = failed.length > 1 ? failed.filter((name) => name !== 'build') : failed;
  return shown.length ? `Niet gelukt: ${shown.map(checkLabel).join(', ')}.` : reason;
}

const FILE_STATUS_COLOR: Record<string, string> = {
  added: 'green',
  removed: 'red',
  modified: 'yellow',
  renamed: 'blue',
};

function fmtTime(ts: string | null): string {
  if (!ts) return '';
  const d = new Date(ts);
  return Number.isNaN(d.getTime()) ? ts : d.toLocaleString('nl-NL');
}

export function ConceptDetail() {
  const { number = '0' } = useParams();
  const conceptNumber = parseInt(number, 10);
  const { data: concept, isLoading } = useConcept(conceptNumber);
  const { data: files } = useConceptFiles(conceptNumber);
  const { data: activity } = useConceptActivity(conceptNumber);
  const publish = usePublishConcept(conceptNumber);
  const discard = useDiscardConcept(conceptNumber);
  const [discardOpen, setDiscardOpen] = useState(false);
  const update = useUpdateConcept(conceptNumber);
  const resolve = useResolveConflicts(conceptNumber);
  const [conflicts, setConflicts] = useState<Conflicts | null>(null);
  const [choices, setChoices] = useState<
    Record<string, Record<string, ConflictChoice>>
  >({});
  const autoUpdated = useRef(false);

  function handleUpdate(result: UpdateResult) {
    if (result.status === 'conflicten') {
      setConflicts(result);
      setChoices({});
    } else {
      setConflicts(null);
      if (result.status === 'bijgewerkt')
        notifications.show({
          message: 'Het concept is bijgewerkt met de gepubliceerde versie.',
          color: 'green',
        });
    }
  }

  async function runUpdate() {
    try {
      handleUpdate(await update.mutateAsync());
    } catch (err) {
      notifications.show({ message: String(err), color: 'red' });
    }
  }

  // When the published version moved on, bring it into the concept right away.
  useEffect(() => {
    if (
      concept &&
      concept.state === 'open' &&
      concept.behind_by > 0 &&
      !autoUpdated.current
    ) {
      autoUpdated.current = true;
      void runUpdate();
    }
  }, [concept]);

  if (isLoading || !concept) return <Loader />;

  const blocked = conflicts
    ? 'Eerst conflicten oplossen.'
    : concept.publish_blocked;
  const failed = blokkerendeChecks(blocked).length > 0;

  async function handlePublish() {
    try {
      await publish.mutateAsync();
      notifications.show({
        message: 'Gepubliceerd. De site wordt opnieuw gebouwd.',
        color: 'green',
      });
    } catch (err) {
      notifications.show({ message: String(err), color: 'red' });
    }
  }

  async function handleResolve() {
    if (!conflicts) return;
    try {
      handleUpdate(
        await resolve.mutateAsync({
          choices,
          expected_head: conflicts.branch_sha,
          expected_main: conflicts.main_sha,
        }),
      );
    } catch (err) {
      const detail =
        err instanceof ApiError
          ? (err.detail as { conflicts?: Conflicts } | undefined)
          : undefined;
      if (detail?.conflicts) handleUpdate(detail.conflicts);
      else {
        notifications.show({ message: String(err), color: 'red' });
        void runUpdate();
      }
    }
  }

  return (
    <Stack>
      <Modal
        opened={discardOpen}
        onClose={() => {
          if (!discard.isPending) setDiscardOpen(false);
        }}
        title="Concept verwerpen?"
      >
        <Stack>
          <Text size="sm">
            Alle wijzigingen in ‘{concept.title}’ verdwijnen. De gepubliceerde
            versie blijft zoals hij is. Dit kun je hier niet ongedaan maken.
          </Text>
          {discard.error && (
            <Text size="sm" c="red">
              Verwerpen lukte niet: {String(discard.error)}
            </Text>
          )}
          <Group justify="flex-end">
            <Button
              variant="default"
              onClick={() => setDiscardOpen(false)}
              disabled={discard.isPending}
            >
              Annuleren
            </Button>
            <Button
              color="red"
              loading={discard.isPending}
              onClick={() =>
                discard.mutate(undefined, { onSuccess: () => setDiscardOpen(false) })
              }
            >
              Verwerpen
            </Button>
          </Group>
        </Stack>
      </Modal>
      <div>
        <Title order={3}>{concept.title}</Title>
        <Group gap="xs" mt={4}>
          <Badge color={STATUS_COLOR[concept.status]} variant="light">
            {STATUS_LABEL[concept.status]}
          </Badge>
          <Text size="sm" c="dimmed">
            Concept van {concept.author_login}
          </Text>
        </Group>
      </div>

      {concept.state === 'open' && (
        <Card withBorder component="section" aria-label="Publiceren">
          <Group justify="space-between">
            <Group gap="sm" wrap="nowrap" style={{ flex: '1 1 260px' }}>
              <ThemeIcon
                variant="light"
                color={failed ? 'red' : blocked ? 'gray' : 'green'}
                size="lg"
                radius="xl"
              >
                {failed ? (
                  <IconAlertCircle size={18} />
                ) : blocked ? (
                  <IconClock size={18} />
                ) : (
                  <IconCheck size={18} />
                )}
              </ThemeIcon>
              <div>
                <Text fw={600}>
                  {blocked ? 'Publiceren kan nog niet' : 'Je kunt dit concept publiceren'}
                </Text>
                <Text size="sm" c="dimmed" role="status">
                  {blocked
                    ? blockedReason(blocked)
                    : 'De controle is gelukt en er zijn geen conflicten.'}
                </Text>
              </div>
            </Group>
            <Group gap="xs">
              <Button
                variant="default"
                leftSection={<IconX size={14} />}
                onClick={() => setDiscardOpen(true)}
              >
                Verwerpen
              </Button>
              <Button
                leftSection={<IconRocket size={14} />}
                color="green"
                onClick={handlePublish}
                loading={publish.isPending}
                disabled={!!blocked}
              >
                Publiceren
              </Button>
            </Group>
          </Group>
        </Card>
      )}

      {concept.state === 'open' && (concept.behind_by > 0 || conflicts) && (
        <Card withBorder>
          <Group justify="space-between" mb={conflicts ? 'sm' : 0}>
            <div>
              <Title order={5}>Gepubliceerde versie is veranderd</Title>
              <Text size="sm" c="dimmed">
                {conflicts
                  ? 'Een paar blokken zijn in beide versies veranderd. Kies per blok wat blijft; de rest is al samengevoegd.'
                  : 'Haal de nieuwste gepubliceerde versie binnen in dit concept.'}
              </Text>
            </div>
            <Button
              variant="light"
              leftSection={<IconRefresh size={14} />}
              onClick={runUpdate}
              loading={update.isPending}
            >
              Bijwerken met gepubliceerde versie
            </Button>
          </Group>
          {conflicts && (
            <Stack>
              {conflicts.files.map((file) => (
                <ConflictResolver
                  key={file.file}
                  file={file.file}
                  hunks={file.hunks}
                  binary={file.binary}
                  wholeFile={file.whole_file}
                  choices={choices[file.file] ?? {}}
                  onChange={(next) =>
                    setChoices((all) => ({ ...all, [file.file]: next }))
                  }
                />
              ))}
              <Group justify="flex-end">
                <Button
                  onClick={handleResolve}
                  loading={resolve.isPending}
                  disabled={
                    !conflicts.files.every((file) =>
                      allChosen(file.hunks, choices[file.file] ?? {}),
                    )
                  }
                >
                  Samenvoegen
                </Button>
              </Group>
            </Stack>
          )}
        </Card>
      )}

      <Tabs defaultValue="overzicht">
        <Tabs.List>
          <Tabs.Tab value="overzicht">Overzicht</Tabs.Tab>
          <Tabs.Tab value="bestanden" leftSection={<IconFileDiff size={14} />}>
            Wijzigingen{files ? ` (${files.length})` : ''}
          </Tabs.Tab>
          <Tabs.Tab value="activiteit">Activiteit</Tabs.Tab>
        </Tabs.List>

        <Tabs.Panel value="overzicht" pt="md">
          <Overview concept={concept} />
        </Tabs.Panel>

        <Tabs.Panel value="bestanden" pt="md">
          <FilesTab files={files} />
        </Tabs.Panel>

        <Tabs.Panel value="activiteit" pt="md">
          <ActivityTab events={activity} />
        </Tabs.Panel>
      </Tabs>
    </Stack>
  );
}

function Overview({ concept }: { concept: ConceptData }) {
  const blocking = blokkerendeChecks(concept.publish_blocked);
  const open = concept.state === 'open';
  const [details, setDetails] = useState<string | null>(null);
  const heading = open ? 'Nog te doen' : 'Controle';
  return (
    <Stack>
      <Card withBorder component="section" aria-label={heading}>
        <Title order={5} mb="xs">
          {heading}
        </Title>
        {open && <CiMeldingen concept={concept} />}
        {concept.checks.length > 0 && (
          <Accordion
            variant="default"
            mt="md"
            chevronPosition="left"
            value={details}
            onChange={setDetails}
          >
            <Accordion.Item value="controle" style={{ borderBottom: 0 }}>
              <Accordion.Control px={0}>
                <Text size="sm">Details van de controle</Text>
              </Accordion.Control>
              <Accordion.Panel>
                <Table style={{ visibility: details ? undefined : 'hidden' }}>
                  <Table.Tbody>
                    {concept.checks.map((check) => (
                      <Table.Tr key={check.id || check.name}>
                        <Table.Td>{checkLabel(check.name)}</Table.Td>
                        <Table.Td>
                          {checkBadge(
                            check.status,
                            check.conclusion,
                            blocking.includes(check.name),
                          )}
                        </Table.Td>
                      </Table.Tr>
                    ))}
                  </Table.Tbody>
                </Table>
              </Accordion.Panel>
            </Accordion.Item>
          </Accordion>
        )}
      </Card>

      <Card withBorder>
        <Title order={5} mb="xs">
          Voorbeelden
        </Title>
        {concept.previews.length > 0 ? (
          <Group gap="xs">
            {concept.previews.map((preview) => (
              <Button
                key={preview.url}
                component="a"
                href={preview.url}
                target="_blank"
                variant="light"
                size="xs"
                leftSection={<IconCheck size={12} />}
              >
                {preview.label ?? preview.site}
              </Button>
            ))}
          </Group>
        ) : (
          <Text c="dimmed" size="sm">
            Het voorbeeld wordt nog gebouwd. Zodra de controle klaar is, staat het
            op {concept.expected_previews[0]?.url.replace('https://', '')}.
          </Text>
        )}
      </Card>
    </Stack>
  );
}

function FilesTab({ files }: { files: ConceptFile[] | undefined }) {
  if (!files) return <Loader />;
  if (files.length === 0)
    return (
      <Text c="dimmed" size="sm">
        Nog geen wijzigingen.
      </Text>
    );
  return (
    <Accordion variant="separated" multiple>
      {files.map((f) => (
        <Accordion.Item key={f.filename} value={f.filename}>
          <Accordion.Control>
            <Group gap="xs" wrap="nowrap">
              <Badge color={FILE_STATUS_COLOR[f.status] ?? 'gray'} variant="light" size="sm">
                {conceptFileStatus(f.status)}
              </Badge>
              <Text size="sm" style={{ fontFamily: 'var(--mantine-font-family-monospace)' }}>
                {f.filename}
              </Text>
              <Text size="xs" c="green">
                +{f.additions}
              </Text>
              <Text size="xs" c="red">
                −{f.deletions}
              </Text>
            </Group>
          </Accordion.Control>
          <Accordion.Panel>
            {f.patch ? (
              <DiffView patch={f.patch} />
            ) : (
              <Text c="dimmed" size="sm">
                Geen tekstvergelijking beschikbaar (afbeelding of groot bestand).
              </Text>
            )}
          </Accordion.Panel>
        </Accordion.Item>
      ))}
    </Accordion>
  );
}

function activityVisual(e: ConceptActivityEvent): {
  color: string;
  icon: React.ReactNode;
  title: string;
} {
  switch (e.type) {
    case 'commit':
      return {
        color: 'blue',
        icon: <IconPencil size={14} />,
        title: `Opgeslagen: ${e.message ?? ''}`,
      };
    case 'build':
      return {
        color: e.status === 'ready' ? 'green' : e.status === 'failed' ? 'red' : 'gray',
        icon: <IconPackage size={14} />,
        title: `Voorbeeld ${e.site}: ${
          e.status === 'ready' ? 'klaar' : e.status === 'failed' ? 'mislukt' : 'bezig'
        }`,
      };
    case 'opened':
      return { color: 'teal', icon: <IconSparkles size={14} />, title: 'Concept gemaakt' };
    case 'merged':
      return { color: 'grape', icon: <IconRocket size={14} />, title: 'Gepubliceerd' };
    case 'closed':
      return { color: 'gray', icon: <IconX size={14} />, title: 'Verworpen' };
  }
}

function ActivityTab({ events }: { events: ConceptActivityEvent[] | undefined }) {
  if (!events) return <Loader />;
  if (events.length === 0)
    return (
      <Text c="dimmed" size="sm">
        Nog geen activiteit.
      </Text>
    );
  return (
    <Timeline active={-1} bulletSize={24} lineWidth={2}>
      {events.map((e, i) => {
        const v = activityVisual(e);
        return (
          <Timeline.Item
            // biome-ignore lint/suspicious/noArrayIndexKey: events hebben geen stabiele id
            key={i}
            color={v.color}
            bullet={v.icon}
            title={<Text size="sm">{v.title}</Text>}
          >
            <Text size="xs" c="dimmed">
              {[e.author, fmtTime(e.ts)].filter(Boolean).join(' · ')}
            </Text>
          </Timeline.Item>
        );
      })}
    </Timeline>
  );
}

