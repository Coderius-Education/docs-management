import {
  Alert,
  Button,
  Drawer,
  Group,
  Loader,
  Modal,
  Paper,
  Stack,
  Text,
} from '@mantine/core';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  useBlocker,
  useLocation,
  useNavigate,
  useParams,
  useSearchParams,
} from 'react-router';
import { pageKey, useMe, usePage, useSites, usePreviews } from '../api/hooks';
import { uploadImage, useConceptTitle, useCreateConcept } from '../api/git';
import { FrontmatterForm } from '../components/editor/FrontmatterForm';
import { contentScope, scopedKey, siteHost, type ContentScope } from '../api/types';
import {
  MetadataEditor,
  readMetadata,
} from '../components/editor/MetadataEditor';
import { HomepageStudio } from './HomepageStudio';
import { validateProperties } from '../lib/authoring/properties';
import { LessonEditor } from '../components/editor/LessonEditor';
import { EditorToolbar } from '../components/editor/EditorToolbar';
import {
  createInsertTargets,
  InsertTargetContext,
} from '../components/editor/insertTarget';
import { useFocusMode } from '../lib/focusMode';
import { SiteLinkProvider } from '../components/editor/SiteLinkPicker';
import { RawEditor } from '../components/editor/RawEditor';
import { SaveModal, type SavedPage } from '../components/SaveModal';
import { SuggestionsCounter } from '../components/suggestions/SuggestionsCounter';
import { SuggestionsPanel } from '../components/suggestions/SuggestionsPanel';
import { SuggestionsProvider } from '../components/suggestions/SuggestionsContext';
import { useSuggestions } from '../lib/suggestions/useSuggestions';
import { joinFrontmatter, splitFrontmatter } from '../lib/frontmatter';
import { MdxPreview } from '../lib/mdx-preview/MdxPreview';
import {
  readRecovery,
  recoveryKey,
  writeRecovery,
  clearRecovery,
} from '../lib/authoring/session';
import { imageProblems } from '../lib/authoring/assets';
import { parseLesson } from '../lib/authoring/document';

export function EditorPage() {
  const { site = '' } = useParams();
  const [params] = useSearchParams();
  // The homepage and the course appearance are edited together.
  if (params.get('scope') === 'homepage')
    return (
      <HomepageStudio
        site={site}
        branch={params.get('ref') ?? 'main'}
        panel={params.get('panel')}
      />
    );
  return <PageEditor />;
}

function PageEditor() {
  const { site = '' } = useParams();
  const [params] = useSearchParams();
  const location = useLocation();
  const path = params.get('path') ?? '';
  const branch = params.get('ref') ?? 'main';
  const scope = contentScope(params.get('scope'));
  const isNew = params.get('nieuw') === '1';
  const {
    data: page,
    isLoading,
    error,
    refetch,
  } = usePage(site, isNew || !path ? null : path, branch, scope);
  const { data: me } = useMe();
  if (!path)
    return <Alert color="orange">Kies eerst een pagina om te bewerken.</Alert>;
  if (!isNew && isLoading) return <Loader aria-label="Pagina laden" />;
  if (!isNew && (!page || error))
    return (
      <Alert color="red" title="Pagina niet geladen">
        <Text>{String(error ?? 'Pagina niet gevonden.')}</Text>
        <Button onClick={() => void refetch()}>Opnieuw proberen</Button>
      </Alert>
    );
  let template = '';
  if (isNew) {
    try {
      template =
        sessionStorage.getItem(`nieuw:${site}:${scopedKey(scope, path)}`) ?? '';
    } catch {
      return (
        <Alert color="orange">
          Het nieuwe concept kon niet worden geladen. Open de pagina opnieuw
          vanuit Nieuwe pagina.
        </Alert>
      );
    }
  }
  const identity =
    location.state?.editorSession ??
    JSON.stringify([site, path, branch, scope, isNew]);
  return (
    <EditorSession
      key={identity}
      identity={identity}
      user={me?.login ?? 'unknown'}
      site={site}
      path={path}
      scope={scope}
      initialBranch={branch}
      initialContent={isNew ? template : page!.content}
      initialSha={isNew ? null : page!.sha}
      isNew={isNew}
    />
  );
}
function EditorSession({
  identity,
  user,
  site,
  path,
  scope,
  initialBranch,
  initialContent,
  initialSha,
  isNew,
}: {
  identity: string;
  user: string;
  site: string;
  path: string;
  scope: ContentScope;
  initialBranch: string;
  initialContent: string;
  initialSha: string | null;
  isNew: boolean;
}) {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { data: sites } = useSites();
  const { data: previews } = usePreviews();
  const [content, setContent] = useState(initialContent);
  const current = useRef(content);
  current.current = content;
  const [baseline, setBaseline] = useState({
    content: isNew ? '' : initialContent,
    sha: initialSha,
    branch: initialBranch,
  });
  const [saveOpen, setSaveOpen] = useState(false);
  const [uploading, setUploading] = useState(false);
  const imageBranch = useRef<string | null>(null);
  const createConcept = useCreateConcept();
  const conceptTitle = useConceptTitle(baseline.branch);
  const [mode, setMode] = useState('visual');
  const insertTargets = useMemo(createInsertTargets, []);
  const { focus, setFocus } = useFocusMode();
  const nativeFullscreen = useRef(false);
  function toggleFocus() {
    if (focus) {
      setFocus(false);
      if (document.fullscreenElement)
        void document.exitFullscreen().catch(() => {});
      return;
    }
    setFocus(true);
    // De hele pagina, niet de editor: menu's en dialogen staan in een portal op <body>.
    void document.documentElement
      .requestFullscreen?.()
      .then(() => {
        nativeFullscreen.current = true;
      })
      .catch(() => {});
  }
  useEffect(() => {
    function fullscreenChange() {
      if (document.fullscreenElement || !nativeFullscreen.current) return;
      // De browser verliet volledig scherm (bv. met Esc): de editor ook.
      nativeFullscreen.current = false;
      setFocus(false);
    }
    document.addEventListener('fullscreenchange', fullscreenChange);
    return () => {
      document.removeEventListener('fullscreenchange', fullscreenChange);
      setFocus(false);
      if (document.fullscreenElement)
        void document.exitFullscreen().catch(() => {});
    };
  }, [setFocus]);
  useEffect(() => {
    if (!focus) return;
    function keydown(event: KeyboardEvent) {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      // Esc hoort bij dialogen, menu's en de editors zelf.
      const target = event.target instanceof Element ? event.target : null;
      if (target?.closest('[role="dialog"], [role="menu"], .milkdown, .cm-editor'))
        return;
      setFocus(false);
    }
    window.addEventListener('keydown', keydown);
    return () => window.removeEventListener('keydown', keydown);
  }, [focus, setFocus]);
  const [storageError, setStorageError] = useState('');
  const key = recoveryKey(user, site, baseline.branch, scopedKey(scope, path));
  const [recovery, setRecovery] = useState(() => {
    try {
      const saved = readRecovery(localStorage, key);
      return saved?.content !== initialContent ? saved : null;
    } catch {
      return null;
    }
  });
  const split = useMemo(
    () =>
      scope === 'metadata'
        ? { ...splitFrontmatter(''), body: content }
        : splitFrontmatter(content),
    [content, scope],
  );
  const parseError = useMemo(() => {
    if (scope === 'metadata') {
      try {
        readMetadata(content, path);
        return undefined;
      } catch (e) {
        return String(e);
      }
    }
    return split.error ?? parseLesson(split.body, site).error;
  }, [split.body, split.error, site, scope, content, path]);
  const [formErrors, setFormErrors] = useState<Record<string, string>>({});
  const propertyErrors =
    scope === 'metadata'
      ? {}
      : validateProperties(
          split.frontmatter,
          scope === 'docs' ? 'docs' : 'pages',
        );
  const invalid =
    !!split.error ||
    (scope === 'metadata' && !!parseError) ||
    Object.keys(propertyErrors).length > 0 ||
    Object.keys(formErrors).length > 0;
  const dirty = content !== baseline.content;
  const imagesInvalid = useMemo(
    () => imageProblems(split.body).length > 0,
    [split.body],
  );
  const adoptedBranch = useRef<string | null>(null);
  const blocker = useBlocker(({ nextLocation }) => {
    const params = new URLSearchParams(nextLocation.search);
    return (
      (dirty || uploading) &&
      !(
        nextLocation.state?.editorSession === identity &&
        params.get('ref') === adoptedBranch.current &&
        params.get('path') === path
      )
    );
  });
  useEffect(() => {
    function beforeUnload(event: BeforeUnloadEvent) {
      if (dirty || uploading) {
        event.preventDefault();
        event.returnValue = '';
      }
    }
    window.addEventListener('beforeunload', beforeUnload);
    return () => window.removeEventListener('beforeunload', beforeUnload);
  }, [dirty, uploading]);
  useEffect(() => {
    if (recovery) return;
    try {
      if (dirty) writeRecovery(localStorage, key, content, baseline.sha);
      else clearRecovery(localStorage, key, content);
      setStorageError('');
    } catch {
      setStorageError(
        'Automatisch herstel opslaan lukt niet in deze browser. Bewaar je wijzigingen met Opslaan.',
      );
    }
  }, [key, content, dirty, baseline.sha, recovery]);
  async function upload(file: File) {
    setUploading(true);
    try {
      let branch = baseline.branch;
      if (branch === 'main') {
        if (!imageBranch.current) {
          // Uploading from the published version starts a concept for this page.
          const created = await createConcept.mutateAsync({
            site,
            title: `Afbeelding bij ${path.split('/').pop() ?? path}`,
          });
          imageBranch.current = created.branch;
        }
        branch = imageBranch.current;
      }
      const result = await uploadImage(site, branch, path, file, scope);
      if (branch !== baseline.branch) {
        try {
          writeRecovery(
            localStorage,
            recoveryKey(user, site, branch, scopedKey(scope, path)),
            current.current,
            baseline.sha,
          );
          clearRecovery(localStorage, key, current.current);
        } catch {
          setStorageError(
            'De afbeelding is opgeslagen, maar de lokale herstelkopie kon niet worden bijgewerkt.',
          );
        }
        setBaseline((previous) => ({ ...previous, branch }));
        qc.setQueryData(pageKey(site, path, branch, scope), {
          content: baseline.content,
          sha: baseline.sha,
          path,
          ref: branch,
        });
        adoptedBranch.current = branch;
        const params = new URLSearchParams({ path, ref: branch, scope });
        if (baseline.sha === null) params.set('nieuw', '1');
        navigate(
          { pathname: `/sites/${site}/edit`, search: `?${params}` },
          { replace: true, state: { editorSession: identity } },
        );
      }
      return result.url;
    } finally {
      setUploading(false);
    }
  }
  function saved(result: SavedPage) {
    const newKey = recoveryKey(
      user,
      site,
      result.branch,
      scopedKey(scope, path),
    );
    try {
      if (current.current !== result.content && !result.merged)
        writeRecovery(localStorage, newKey, current.current, result.sha);
      else clearRecovery(localStorage, newKey, result.content);
      if (newKey !== key) {
        clearRecovery(localStorage, key, current.current);
        clearRecovery(localStorage, key, result.content);
      }
      sessionStorage.removeItem(`nieuw:${site}:${scopedKey(scope, path)}`);
    } catch {
      setStorageError(
        'Het concept is opgeslagen, maar de lokale herstelkopie kon niet worden bijgewerkt.',
      );
    }
    setBaseline({ content: result.content, sha: result.sha, branch: result.branch });
    // The server merged in a parallel save: show the merged text.
    if (result.merged) setContent(result.content);
    qc.setQueryData(pageKey(site, path, result.branch, scope), {
      content: result.content,
      sha: result.sha,
      path,
      ref: result.branch,
    });
    adoptedBranch.current = result.branch;
    navigate(
      {
        pathname: `/sites/${site}/edit`,
        search: `?${new URLSearchParams({ path, ref: result.branch, scope })}`,
      },
      { replace: true, state: { editorSession: identity } },
    );
  }
  const [params] = useSearchParams();
  const suggestions = useSuggestions({
    content,
    onChange: setContent,
    site,
    scope,
    path,
    branch: baseline.branch,
    line: Number(params.get('regel')) || undefined,
    enabled: !recovery,
  });
  const [suggestionsOpen, setSuggestionsOpen] = useState(false);
  const siteInfo = sites?.find((s) => s.slug === site);
  const previewOrigin = previews?.find(
    (p) => p.site === site && p.branch === baseline.branch,
  )?.url;
  const preview =
    scope === 'metadata' ? (
      <Paper p="md">
        <pre style={{ whiteSpace: 'pre-wrap' }}>{content}</pre>
      </Paper>
    ) : split.error ? (
      <Alert color="orange">{split.error}</Alert>
    ) : (
      <MdxPreview
        body={split.body}
        site={site}
        scope={scope}
        domain={siteHost(siteInfo)}
        path={path}
        branch={baseline.branch}
        previewOrigin={previewOrigin}
        title={
          typeof split.frontmatter.title === 'string'
            ? split.frontmatter.title
            : undefined
        }
      />
    );
  return (
    <InsertTargetContext.Provider value={insertTargets}>
      <Stack
        gap="md"
        className={focus ? 'editor-page is-focus' : 'editor-page'}
      >
        <EditorToolbar
          title={
            scope === 'metadata'
              ? 'Categorieën en tags'
              : scope === 'pages'
                ? 'Pagina bewerken'
                : 'Lesmateriaal bewerken'
          }
          location={`${siteInfo?.display_name ?? site} / ${path}`}
          previewOrigin={previewOrigin}
          conceptTitle={conceptTitle}
          dirty={dirty}
          saveDisabled={
            !dirty || !!recovery || imagesInvalid || uploading || invalid
          }
          onSave={() => setSaveOpen(true)}
          mode={mode}
          onModeChange={setMode}
          modeDisabled={uploading}
          blocks={
            scope === 'metadata'
              ? undefined
              : {
                  site,
                  disabled: mode !== 'visual' || !!parseError || !!recovery,
                  onPick: (kind) => insertTargets.current()?.insertBlock(kind),
                }
          }
          focus={focus}
          onToggleFocus={toggleFocus}
        />
        <SuggestionsCounter
          state={suggestions}
          opened={suggestionsOpen}
          onClick={() => setSuggestionsOpen((open) => !open)}
          style={{ alignSelf: 'flex-end' }}
        />
        <Drawer
          opened={suggestionsOpen}
          onClose={() => setSuggestionsOpen(false)}
          position="right"
          size="sm"
          title="Suggesties"
          withOverlay={false}
          lockScroll={false}
          trapFocus={false}
          closeOnClickOutside={false}
        >
          <SuggestionsPanel
            state={suggestions}
            onOpen={(suggestion) => {
              if (window.matchMedia('(max-width: 62em)').matches) setSuggestionsOpen(false);
              if (suggestion.field) {
                document
                  .getElementById('pagina-instellingen')
                  ?.scrollIntoView({ behavior: 'smooth' });
                return false;
              }
              if (mode === 'preview') setMode(parseError ? 'raw' : 'visual');
            }}
          />
        </Drawer>
        {invalid && (
          <Alert color="orange">
            <Group justify="space-between" gap="xs">
              <Text size="sm">
                Controleer de pagina-instellingen voordat je opslaat.
              </Text>
              <Button
                size="xs"
                variant="light"
                color="orange"
                onClick={() =>
                  document
                    .getElementById('pagina-instellingen')
                    ?.scrollIntoView({ behavior: 'smooth' })
                }
              >
                Naar pagina-instellingen
              </Button>
            </Group>
          </Alert>
        )}
        {imagesInvalid && (
          <Alert color="orange">
            Een afbeelding gebruikt een tijdelijke of ongeldige URL. Vervang deze
            via Broncode door een bestaande cursusafbeelding of HTTPS-URL voordat
            je opslaat.
          </Alert>
        )}
        {storageError && <Alert color="orange">{storageError}</Alert>}
        {recovery && (
          <Alert color="blue" title="Er is een herstelkopie beschikbaar">
            <Text size="sm">
              {recovery.baseSha !== initialSha
                ? 'De opgeslagen pagina is intussen gewijzigd. Controleer je herstelkopie voor je opslaat.'
                : 'Wil je verdergaan met je niet-opgeslagen wijzigingen?'}
            </Text>
            <Group mt="xs">
              <Button
                size="xs"
                onClick={() => {
                  setContent(recovery.content);
                  setRecovery(null);
                }}
              >
                Concept herstellen
              </Button>
              <Button
                size="xs"
                variant="default"
                onClick={() => {
                  try {
                    clearRecovery(localStorage, key, recovery.content);
                  } catch {
                    setStorageError('Herstelkopie kon niet worden verwijderd.');
                  }
                  setRecovery(null);
                }}
              >
                Opgeslagen versie gebruiken
              </Button>
            </Group>
          </Alert>
        )}
        {!recovery && (
          <SuggestionsProvider state={suggestions}>
            <div className={mode === 'preview' ? '' : 'editor-workspace'}>
              <Paper withBorder className="editor-pane">
                {mode === 'preview' ? (
                  preview
                ) : mode === 'raw' ? (
                  <RawEditor withSuggestions value={content} onChange={setContent} />
                ) : scope === 'metadata' ? (
                  <MetadataEditor
                    value={content}
                    path={path}
                    onChange={setContent}
                  />
                ) : parseError ? (
                  <Alert
                    color="orange"
                    title="Open de broncode om deze pagina te corrigeren"
                  >
                    <Text size="sm">{parseError}</Text>
                    <Button size="xs" mt="xs" onClick={() => setMode('raw')}>
                      Broncode openen
                    </Button>
                  </Alert>
                ) : (
                  <SiteLinkProvider site={site}>
                    <LessonEditor
                      menu="none"
                      onUploadImage={upload}
                      assetContext={{
                        site,
                        scope,
                        domain: siteHost(siteInfo),
                        path,
                        branch: baseline.branch,
                        previewOrigin,
                      }}
                      site={site}
                      value={split.body}
                      offset={content.length - split.body.length}
                      onChange={(body) =>
                        setContent(joinFrontmatter(split, split.frontmatter, body))
                      }
                    />
                  </SiteLinkProvider>
                )}
              </Paper>
              {mode !== 'preview' && (
                <Paper withBorder className="editor-pane editor-preview-secondary">
                  {preview}
                </Paper>
              )}
            </div>
          </SuggestionsProvider>
        )}
        {!split.error && scope !== 'metadata' && (
          <Paper withBorder p="sm" id="pagina-instellingen">
            <details open>
              <summary style={{ cursor: 'pointer', fontWeight: 600 }}>
                Pagina-instellingen
              </summary>
              <FrontmatterForm
                kind={scope === 'docs' ? 'docs' : 'pages'}
                onValidationChange={setFormErrors}
                rawFrontmatter={split.rawFrontmatter}
                value={split.frontmatter}
                onChange={(fm) =>
                  setContent(joinFrontmatter(split, fm, split.body))
                }
              />
            </details>
          </Paper>
        )}
        {saveOpen && (
          <SaveModal
            opened
            onClose={() => setSaveOpen(false)}
            site={site}
            scope={scope}
            path={path}
            originalContent={baseline.content}
            newContent={content}
            sha={baseline.sha}
            currentBranch={baseline.branch}
            onSaved={saved}
          />
        )}
        <Modal
          opened={blocker.state === 'blocked'}
          onClose={() => blocker.state === 'blocked' && blocker.reset()}
          title="Niet-opgeslagen wijzigingen"
        >
          <Stack>
            <Text>
              Je wijzigingen zijn nog niet op de server opgeslagen.
              {!storageError &&
                ' Een herstelkopie blijft in deze browser beschikbaar.'}
            </Text>
            <Group>
              <Button
                variant="default"
                onClick={() => blocker.state === 'blocked' && blocker.reset()}
              >
                Verder bewerken
              </Button>
              <Button
                color="orange"
                disabled={uploading}
                onClick={() => blocker.state === 'blocked' && blocker.proceed()}
              >
                Pagina verlaten
              </Button>
            </Group>
          </Stack>
        </Modal>
      </Stack>
    </InsertTargetContext.Provider>
  );
}
