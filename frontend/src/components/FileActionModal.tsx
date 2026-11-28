import {
  Alert,
  Button,
  Group,
  List,
  Loader,
  Modal,
  Select,
  Stack,
  Text,
  TextInput,
} from '@mantine/core';
import { useEffect, useState } from 'react';

import { useFileOperation } from '../api/git';
import { useInboundLinks } from '../api/links';
import type { ContentScope, TreeItem } from '../api/types';
import {
  type FileTarget,
  lessonsInside,
  moveDetails,
  parentFolder,
} from '../lib/authoring/fileOps';
import { folderLabel, folderOptions, friendlyName } from '../lib/authoring/folders';
import { SaveModal } from './SaveModal';

export type FileAction = { type: 'move' | 'delete'; target: FileTarget };

const LINK_NOTE =
  'Links worden niet automatisch aangepast. Een link die niet meer werkt, meldt de controle van het concept voordat je publiceert.';

const MAX_SHOWN = 8;

/** Pages on the published sites that link to what is about to move or disappear. */
function InboundWarning({
  site,
  scope,
  target,
  deleting,
}: {
  site: string;
  scope: 'docs' | 'pages';
  target: FileTarget;
  deleting: boolean;
}) {
  const { data, isLoading, error } = useInboundLinks(site, target, scope);
  if (isLoading)
    return (
      <Group gap="xs">
        <Loader size="xs" />
        <Text size="xs" c="dimmed">
          Links naar deze plek zoeken…
        </Text>
      </Group>
    );
  if (error || !data)
    return (
      <Text size="xs" c="dimmed">
        Links naar deze plek konden niet worden gezocht. {LINK_NOTE}
      </Text>
    );
  if (!data.checked)
    return (
      <Text size="xs" c="dimmed">
        {data.reason === 'niet_gepubliceerd'
          ? 'Dit is niet gevonden op de gepubliceerde site (bijvoorbeeld omdat het nieuw is), dus links ernaartoe konden niet worden gezocht.'
          : 'Er is nog geen gepubliceerde versie van deze site om links in te zoeken.'}{' '}
        {LINK_NOTE}
      </Text>
    );
  // Bij verwijderen gaan links binnen de map mee; bij verplaatsen veranderen ook die adressen.
  const links = data.links.filter((link) => !(deleting && link.inside));
  if (links.length === 0)
    return (
      <Text size="xs" c="dimmed">
        Geen gepubliceerde pagina linkt hiernaartoe.
      </Text>
    );
  return (
    <Alert color="orange" title={`${links.length} ${links.length === 1 ? 'pagina linkt' : "pagina's linken"} hiernaartoe`}>
      <Stack gap={4}>
        <List size="xs" spacing={2}>
          {links.slice(0, MAX_SHOWN).map((link) => (
            <List.Item key={`${link.site}${link.path}`}>
              {link.title}
              {link.site !== site ? ` (${link.label})` : ''}{' '}
              <Text span size="xs" c="dimmed">
                {link.path}
              </Text>
            </List.Item>
          ))}
        </List>
        {links.length > MAX_SHOWN && (
          <Text size="xs" c="dimmed">
            En nog {links.length - MAX_SHOWN} andere.
          </Text>
        )}
        <Text size="xs">
          Pas die links daarna aan, anders houdt de controle het concept tegen.
          {data.stale ? ' Gebaseerd op een oudere versie van de site.' : ''}
        </Text>
      </Stack>
    </Alert>
  );
}

export function FileActionModal({
  action,
  onClose,
  site,
  branch,
  scope,
  tree,
  onDone,
}: {
  action: FileAction | null;
  onClose: () => void;
  site: string;
  branch: string;
  scope: ContentScope;
  tree: TreeItem[];
  onDone: (result: { branch: string; path: string | null }) => void;
}) {
  const operation = useFileOperation(site);
  const [name, setName] = useState('');
  const [parent, setParent] = useState('');
  const [confirmed, setConfirmed] = useState<{ path: string; branch: string } | null>(null);
  const [saved, setSaved] = useState(false);
  useEffect(() => {
    if (!action) return;
    setName(friendlyName(action.target.path));
    setParent(parentFolder(action.target.path));
    setConfirmed(null);
    setSaved(false);
  }, [action]);
  if (!action) return null;

  const { target } = action;
  const isFolder = target.kind === 'folder';
  const label = `‘${isFolder ? folderLabel(target.path) : friendlyName(target.path)}’`;
  const noun = isFolder ? 'map' : scope === 'docs' ? 'les' : 'pagina';
  const close = () => (saved ? onClose() : confirmed ? setConfirmed(null) : onClose());

  if (action.type === 'delete' || confirmed) {
    const newPath = confirmed?.path ?? null;
    const count = isFolder ? lessonsInside(target.path, tree) : 0;
    return (
      <SaveModal
        opened
        onClose={action.type === 'delete' ? onClose : close}
        site={site}
        path={target.path}
        scope={scope}
        originalContent=""
        newContent=""
        sha={null}
        currentBranch={confirmed?.branch ?? branch}
        title={action.type === 'delete' ? `${capital(noun)} verwijderen` : `${capital(noun)} verplaatsen`}
        summary="De wijziging komt in een concept. Leerlingen zien haar pas nadat je het concept publiceert."
        defaultMessage={
          action.type === 'delete'
            ? `${capital(noun)} verwijderen: ${target.path}`
            : `${capital(noun)} verplaatsen: ${target.path} → ${newPath}`
        }
        submitLabel={action.type === 'delete' ? 'Verwijderen in concept' : 'Verplaatsen in concept'}
        submitColor={action.type === 'delete' ? 'red' : undefined}
        continueLabel="Sluiten"
        overview={
          <Alert color={action.type === 'delete' ? 'red' : 'blue'}>
            <Stack gap={4}>
              <Text size="sm">
                {action.type === 'delete'
                  ? isFolder
                    ? `De map ${label} wordt verwijderd, met alles erin${count ? ` (${count} ${count === 1 ? 'les' : 'lessen'})` : ''}.`
                    : `De ${noun} ${label} wordt verwijderd.`
                  : `${capital(noun)} ${label} gaat naar ${newPath}.`}
              </Text>
            </Stack>
          </Alert>
        }
        warning={
          scope === 'docs' || scope === 'pages' ? (
            <InboundWarning
              site={site}
              scope={scope}
              target={target}
              deleting={action.type === 'delete'}
            />
          ) : undefined
        }
        saveResource={async (target_branch, _snapshot, message) => {
          const result = await operation.mutateAsync({
            ...(action.type === 'delete'
              ? { endpoint: isFolder ? 'folder/delete' : 'page/delete', path: target.path }
              : isFolder
                ? {
                    endpoint: 'folder/rename',
                    old_path: target.path,
                    new_path: newPath ?? '',
                    label: name.trim(),
                  }
                : { endpoint: 'page/rename', old_path: target.path, new_path: newPath ?? '' }),
            scope,
            branch: target_branch,
            message,
          });
          return result.commit_sha;
        }}
        onSaved={(result) => {
          setSaved(true);
          onDone({ branch: result.branch, path: newPath });
        }}
      />
    );
  }

  const details = moveDetails(target, name, parent, tree);
  const parents = folderOptions(tree, scope === 'docs' ? 'Alle lessen' : "Alle pagina's").filter(
    (option) =>
      !isFolder || (option.value !== target.path && !option.value.startsWith(`${target.path}/`)),
  );
  return (
    <Modal opened onClose={onClose} title={`${capital(noun)} hernoemen of verplaatsen`} size="md">
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (!details.error) setConfirmed({ path: details.path, branch });
        }}
      >
        <Stack>
          <TextInput
            label="Naam"
            description={
              isFolder
                ? 'Zo heet de map ook in het cursusmenu.'
                : 'Dit is de naam in het adres. De titel die leerlingen zien, pas je aan in de editor.'
            }
            value={name}
            onChange={(event) => setName(event.currentTarget.value)}
            required
            data-autofocus
            error={name && details.error ? details.error : undefined}
          />
          <Select
            label={isFolder ? 'Bovenliggende map' : 'Map'}
            data={parents}
            value={parent}
            onChange={(value) => setParent(value ?? '')}
            searchable
            allowDeselect={false}
          />
          <Text size="xs" c="dimmed">
            Dit verandert het adres{isFolder ? ' van alle lessen in deze map' : ''}.
          </Text>
          {(scope === 'docs' || scope === 'pages') && (
            <InboundWarning site={site} scope={scope} target={target} deleting={false} />
          )}
          {!details.error && (
            <Text size="xs" c="dimmed" style={{ overflowWrap: 'anywhere' }}>
              Nieuwe plek: {details.path}
            </Text>
          )}
          <Group justify="flex-end">
            <Button variant="default" onClick={onClose}>
              Annuleren
            </Button>
            <Button type="submit" disabled={!!details.error}>
              Verder
            </Button>
          </Group>
        </Stack>
      </form>
    </Modal>
  );
}

function capital(word: string) {
  return word.charAt(0).toUpperCase() + word.slice(1);
}
