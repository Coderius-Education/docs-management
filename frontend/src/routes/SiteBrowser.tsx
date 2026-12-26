import {
  Alert,
  Button,
  Anchor,
  Breadcrumbs,
  Code,
  Grid,
  Group,
  Loader,
  Paper,
  ScrollArea,
  SegmentedControl,
  Select,
  Text,
  Title,
  Stack,
} from '@mantine/core';
import {
  IconAlertCircle,
  IconFolderPlus,
  IconPencil,
  IconPlus,
} from '@tabler/icons-react';
import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';

import { newSiteBranch, useConcepts } from '../api/git';
import { usePage, usePreviews, useSites, useTree } from '../api/hooks';
import { type ContentScope, contentScope, scopedKey, siteHost } from '../api/types';
import { categoryContent, friendlyName } from '../lib/authoring/folders';
import { splitFrontmatter } from '../lib/frontmatter';
import { MdxPreview } from '../lib/mdx-preview/MdxPreview';
import { type FileAction, FileActionModal } from '../components/FileActionModal';
import { NewFolderModal } from '../components/NewFolderModal';
import { NewMetadataModal } from '../components/NewMetadataModal';
import { NewPageModal } from '../components/NewPageModal';
import { PageTree, TreeFilter } from '../components/PageTree';

/** One row with every part of a course. */
function CourseSections({
  site,
  branch,
  scope,
}: {
  site: string;
  branch: string;
  scope: ContentScope;
}) {
  const browse = (next: ContentScope) =>
    `/sites/${site}?${new URLSearchParams({ ref: branch, scope: next })}`;
  const sections = [
    { label: 'Lessen', scope: 'docs', to: browse('docs') },
    { label: "Pagina's", scope: 'pages', to: browse('pages') },
    ...(site === 'home'
      ? []
      : [
          {
            label: 'Startpagina en vormgeving',
            scope: 'homepage',
            to: `/sites/${site}/edit?${new URLSearchParams({ scope: 'homepage', path: 'homepage.mdx', ref: branch })}`,
          },
        ]),
    { label: 'Geavanceerd', scope: 'metadata', to: browse('metadata') },
  ];
  return (
    <Group
      component="nav"
      aria-label="Onderdelen van de cursus"
      gap={4}
      mb="md"
      wrap="nowrap"
      style={{ overflowX: 'auto' }}
    >
      {sections.map((section) => (
        <Button
          key={section.scope}
          component={Link}
          to={section.to}
          size="sm"
          px="sm"
          variant={section.scope === scope ? 'light' : 'subtle'}
          color={section.scope === scope ? undefined : 'gray'}
          c={section.scope === scope ? undefined : 'var(--mantine-color-text)'}
          style={{ flexShrink: 0 }}
          aria-current={section.scope === scope ? 'page' : undefined}
        >
          {section.label}
        </Button>
      ))}
    </Group>
  );
}

export function SiteBrowser() {
  const { site = '' } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const [ref, setRef] = useState(searchParams.get('ref') ?? 'main');
  const [newPageOpen, setNewPageOpen] = useState(false);
  const [newFolderOpen, setNewFolderOpen] = useState(false);
  const [actionError, setActionError] = useState('');
  const [fileAction, setFileAction] = useState<FileAction | null>(null);

  const scope = contentScope(searchParams.get('scope'));
  const selectedPath = searchParams.get('path');
  const [filter, setFilter] = useState('');
  useEffect(() => setFilter(''), [site, scope]);
  useEffect(() => {
    setRef(searchParams.get('ref') ?? 'main');
  }, [searchParams]);
  const { data: sites } = useSites();
  const { data: concepts } = useConcepts('open', false);
  const unmerged = concepts?.some((c) => c.branch === newSiteBranch(site));
  useEffect(() => {
    if (!unmerged || searchParams.has('ref')) return;
    const next = new URLSearchParams(searchParams);
    next.set('ref', newSiteBranch(site));
    setSearchParams(next, { replace: true });
  }, [unmerged, site, searchParams, setSearchParams]);
  const versionOptions = useMemo(() => {
    const own = (concepts ?? [])
      .filter((c) => c.site === site || c.branch === ref)
      .map((c) => ({ value: c.branch, label: c.title }));
    if (ref !== 'main' && !own.some((o) => o.value === ref))
      own.unshift({ value: ref, label: 'Huidig concept' });
    return [{ value: 'main', label: 'Gepubliceerde versie' }, ...own];
  }, [concepts, site, ref]);
  const {
    data: tree,
    isLoading: treeLoading,
    error: treeError,
  } = useTree(site, ref, scope);
  const {
    data: metadataTree,
    isLoading: metadataLoading,
    error: metadataError,
  } = useTree(site, ref, 'metadata');
  const requestedFolder =
    searchParams.get('folder') ??
    selectedPath?.split('/').slice(0, -1).join('/') ??
    '';
  const selectedFolder = tree?.some(
    (item) => item.type === 'tree' && item.path === requestedFolder,
  )
    ? requestedFolder
    : '';
  const { data: page, isLoading: pageLoading } = usePage(
    site,
    selectedPath,
    ref,
    scope,
  );

  const [view, setView] = useState<'voorbeeld' | 'bron'>('voorbeeld');
  const { data: previews } = usePreviews();
  const split = useMemo(
    () =>
      page && scope !== 'metadata' ? splitFrontmatter(page.content) : null,
    [page, scope],
  );

  const siteInfo = sites?.find((s) => s.slug === site);
  const previewOrigin = previews?.find(
    (p) => p.site === site && p.branch === ref,
  )?.url;
  const rootLabel =
    scope === 'pages'
      ? "Alle pagina's"
      : scope === 'metadata'
        ? 'Alle instellingen'
        : 'Alle lessen';
  const editPage = (path: string) =>
    navigate(
      `/sites/${site}/${scope === 'metadata' ? 'metadata' : 'edit'}?path=${encodeURIComponent(path)}&ref=${encodeURIComponent(ref)}&scope=${scope}`,
    );
  function selectFolder(folder: string) {
    setSearchParams({ ref, scope, ...(folder ? { folder } : {}) });
  }
  function folderSettings(folder: string) {
    const existing = metadataTree?.find(
      (item) =>
        item.type === 'blob' &&
        item.path.startsWith(`${folder}/`) &&
        /^_category_\.(json|ya?ml)$/.test(item.path.slice(folder.length + 1)),
    );
    const path = existing?.path ?? `${folder}/_category_.json`;
    if (!existing) {
      try {
        sessionStorage.setItem(
          `nieuw:${site}:${scopedKey('metadata', path)}`,
          categoryContent(friendlyName(folder)),
        );
      } catch {
        setActionError(
          'Je browser kan het concept niet bewaren. Sta browseropslag toe en probeer opnieuw.',
        );
        return;
      }
    }
    navigate(
      `/sites/${site}/metadata?${new URLSearchParams({ path, ref, scope: 'metadata', ...(!existing ? { nieuw: '1' } : {}) })}`,
    );
  }

  return (
    <>
      <Group justify="space-between" mb="md">
        <div>
          <Title order={3}>{siteInfo?.display_name ?? site}</Title>
          <Text size="sm" c="dimmed">
            {siteInfo?.url?.replace(/^https?:\/\//, "") ?? siteInfo?.domain}
          </Text>
        </div>
        <Group align="flex-end" gap="xs">
          <Select
            label="Versie"
            aria-label="Versie"
            value={ref}
            onChange={(next) => {
              if (!next) return;
              setRef(next);
              setSearchParams({ ref: next, scope });
            }}
            data={versionOptions}
            allowDeselect={false}
            searchable
            w={240}
            size="xs"
          />
          {scope === 'docs' && (
            <Button
              size="xs"
              variant="light"
              leftSection={<IconFolderPlus size={14} />}
              disabled={treeLoading || !!treeError || !tree}
              onClick={() => setNewFolderOpen(true)}
            >
              Nieuwe map
            </Button>
          )}
          <Button
            size="xs"
            leftSection={<IconPlus size={14} />}
            disabled={treeLoading || !!treeError || !tree}
            onClick={() => setNewPageOpen(true)}
          >
            {scope === 'docs'
              ? 'Nieuwe les'
              : scope === 'metadata'
                ? 'Instellingen toevoegen'
                : 'Nieuwe pagina'}
          </Button>
        </Group>
      </Group>

      <NewFolderModal
        opened={newFolderOpen}
        onClose={() => setNewFolderOpen(false)}
        site={site}
        branch={ref}
        tree={tree ?? []}
        initialDirectory={selectedFolder}
        onCreated={(folder, branch) => {
          setRef(branch);
          setSearchParams({ ref: branch, scope: 'docs', folder });
        }}
      />

      <FileActionModal
        action={fileAction}
        onClose={() => setFileAction(null)}
        site={site}
        branch={ref}
        scope={scope}
        tree={tree ?? []}
        onDone={({ branch, path }) => {
          setRef(branch);
          const target = fileAction?.target;
          const untouched = (p: string | null) =>
            !!p && !!target && p !== target.path && !p.startsWith(`${target.path}/`);
          const next: Record<string, string> = { ref: branch, scope };
          if (path && target?.kind === 'page') next.path = path;
          else if (path) next.folder = path;
          else if (untouched(selectedPath)) next.path = selectedPath!;
          else if (untouched(selectedFolder)) next.folder = selectedFolder;
          setSearchParams(next);
        }}
      />

      {scope === 'metadata' ? (
        <NewMetadataModal
          opened={newPageOpen}
          onClose={() => setNewPageOpen(false)}
          site={site}
          branch={ref}
          tree={tree ?? []}
        />
      ) : (
        <NewPageModal
          opened={newPageOpen}
          onClose={() => setNewPageOpen(false)}
          site={site}
          tree={tree ?? []}
          branch={ref}
          scope={scope}
          initialDirectory={selectedFolder}
        />
      )}

      <CourseSections site={site} branch={ref} scope={scope} />
      {scope === 'metadata' && (
        <Text size="sm" c="dimmed" mb="md">
          Mappen beheer je bij Lessen. Hier kun je de onderliggende
          categorie-instellingen en tags aanpassen.
        </Text>
      )}
      {actionError && (
        <Alert color="red" mb="md">
          {actionError}
        </Alert>
      )}
      {treeError && (
        <Alert icon={<IconAlertCircle size={16} />} color="red" mb="md">
          Kon de bestandsboom niet laden: {String(treeError)}
        </Alert>
      )}

      <Grid>
        <Grid.Col span={{ base: 12, md: 4 }}>
          <Paper withBorder p="xs">
            <TreeFilter
              value={filter}
              onChange={setFilter}
              label={
                scope === 'docs'
                  ? 'Zoek een les of map'
                  : scope === 'metadata'
                    ? 'Zoek een instelling'
                    : 'Zoek een pagina of map'
              }
            />
            <Button
              variant={selectedFolder ? 'subtle' : 'light'}
              fullWidth
              justify="flex-start"
              mb="xs"
              onClick={() => selectFolder('')}
            >
              {rootLabel}
            </Button>
            <ScrollArea h="70vh">
              {treeLoading ? (
                <Loader size="sm" m="md" />
              ) : (
                <PageTree
                  items={tree ?? []}
                  selected={selectedPath}
                  query={filter}
                  onSelect={(path) => setSearchParams({ path, ref, scope })}
                  onOpen={editPage}
                  metadata={scope === 'metadata'}
                  selectedFolder={selectedFolder}
                  onFolderSelect={selectFolder}
                  onAction={
                    !treeError && tree && scope !== 'homepage'
                      ? setFileAction
                      : undefined
                  }
                  onFolderSettings={
                    scope === 'docs' &&
                    !metadataLoading &&
                    !metadataError &&
                    metadataTree
                      ? folderSettings
                      : undefined
                  }
                />
              )}
            </ScrollArea>
          </Paper>
        </Grid.Col>
        <Grid.Col span={{ base: 12, md: 8 }}>
          <Paper withBorder p="md">
            <Breadcrumbs
              aria-label="Huidige map"
              mb="md"
              style={{ flexWrap: 'wrap' }}
            >
              <Anchor
                component="button"
                size="sm"
                onClick={() => selectFolder('')}
              >
                {rootLabel}
              </Anchor>
              {selectedFolder
                .split('/')
                .filter(Boolean)
                .map((part, index, parts) => (
                  <Anchor
                    component="button"
                    size="sm"
                    key={index}
                    onClick={() =>
                      selectFolder(parts.slice(0, index + 1).join('/'))
                    }
                  >
                    {friendlyName(part)}
                  </Anchor>
                ))}
            </Breadcrumbs>
            {!selectedPath && (
              <Stack gap="sm">
                <Title order={4}>
                  {selectedFolder
                    ? friendlyName(selectedFolder)
                    : scope === 'metadata'
                      ? 'Categorie-instellingen en tags'
                      : 'Bouw je cursus stap voor stap'}
                </Title>
                <Text c="dimmed">
                  {scope === 'docs'
                    ? 'Maak een map voor een hoofdstuk of onderwerp. Voeg daarna lessen toe aan de gekozen map, of open een bestaande les links.'
                    : 'Kies links een bestand om het te openen, of voeg nieuwe inhoud toe.'}
                </Text>
                {scope === 'docs' && (
                  <Text size="sm" c="dimmed">
                    Nieuwe mappen en lessen komen in{' '}
                    {selectedFolder
                      ? `‘${friendlyName(selectedFolder)}’`
                      : 'de hoofdmap'}
                    .
                  </Text>
                )}
              </Stack>
            )}
            {pageLoading && <Loader size="sm" />}
            {page && (
              <>
                <Group justify="space-between" mb="sm">
                  <div>
                    <Text fw={600}>{friendlyName(page.path)}</Text>
                    <Text size="xs" c="dimmed">
                      {page.path}
                    </Text>
                  </div>
                  <Group gap="xs">
                    {split && (
                      <SegmentedControl
                        size="xs"
                        aria-label="Weergave"
                        value={view}
                        onChange={(v) => setView(v as 'voorbeeld' | 'bron')}
                        data={[
                          { value: 'voorbeeld', label: 'Voorbeeld' },
                          { value: 'bron', label: 'Broncode' },
                        ]}
                      />
                    )}
                    <Button
                      size="xs"
                      leftSection={<IconPencil size={14} />}
                      onClick={() => editPage(page.path)}
                    >
                      Bewerken
                    </Button>
                  </Group>
                </Group>
                {split?.error && view === 'voorbeeld' && (
                  <Text size="sm" c="dimmed" mb="sm" role="status">
                    Dit voorbeeld lukt nog niet, daarom zie je de broncode. {split.error}
                  </Text>
                )}
                <ScrollArea h="62vh">
                  {split && !split.error && view === 'voorbeeld' ? (
                    <MdxPreview
                      body={split.body}
                      site={site}
                      scope={scope}
                      domain={siteHost(siteInfo)}
                      path={page.path}
                      branch={ref}
                      previewOrigin={previewOrigin}
                      title={
                        typeof split.frontmatter.title === 'string'
                          ? split.frontmatter.title
                          : undefined
                      }
                    />
                  ) : (
                    <Code block>{page.content}</Code>
                  )}
                </ScrollArea>
              </>
            )}
          </Paper>
        </Grid.Col>
      </Grid>
    </>
  );
}
