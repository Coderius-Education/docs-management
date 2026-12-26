import {
  Alert,
  Button,
  Group,
  Loader,
  Modal,
  Paper,
  Stack,
  Text,
} from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { IconBulb, IconHistory } from '@tabler/icons-react';
import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  useBlocker,
  useLocation,
  useNavigate,
  useParams,
  useSearchParams,
} from 'react-router';
import { pageKey, useMe, usePage, useSites, usePreviews } from '../api/hooks';
import {
  uploadImage,
  useConcepts,
  useConceptTitle,
  useCreateConcept,
  useSavePage,
} from '../api/git';
import {
  FrontmatterForm,
  settingErrors,
  settingLabel,
  SettingProblemMark,
  type SettingFocus,
  type YamlDrafts,
} from '../components/editor/FrontmatterForm';
import {
  contentScope,
  scopedKey,
  siteHost,
  type ContentScope,
} from '../api/types';
import {
  MetadataEditor,
  readMetadata,
} from '../components/editor/MetadataEditor';
import { HomepageStudio } from './HomepageStudio';
import { LessonEditor } from '../components/editor/LessonEditor';
import { EditorNotice } from '../components/editor/EditorNotice';
import {
  EditorSidePanel,
  useSidePanel,
} from '../components/editor/EditorSidePanel';
import {
  EditorToolbar,
  type SaveObstacle,
} from '../components/editor/EditorToolbar';
import { IMAGE_PROBLEM_CLASS } from '../components/editor/imageNotice';
import {
  createInsertTargets,
  InsertTargetContext,
} from '../components/editor/insertTarget';
import { useFocusMode } from '../lib/focusMode';
import { SiteLinkProvider } from '../components/editor/SiteLinkPicker';
import {
  RawEditor,
  type ReactCodeMirrorRef,
} from '../components/editor/RawEditor';
import { SaveModal } from '../components/SaveModal';
import { joinFrontmatter, splitFrontmatter } from '../lib/frontmatter';
import { MdxPreview } from '../lib/mdx-preview/MdxPreview';
import {
  readRecovery,
  recoveryKey,
  writeRecovery,
  clearRecovery,
} from '../lib/authoring/session';
import { findImageProblems, type ImageProblem } from '../lib/authoring/assets';
import { propertySchema } from '../lib/authoring/properties';
import { lineRange } from '../lib/suggestions/edits';
import { parseLesson } from '../lib/authoring/document';
import {
  pageProblem,
  pageTitle,
  settingAt,
} from '../lib/authoring/pageProblem';
import type { Range } from '../lib/authoring/syntax';
import {
  afterSave,
  defaultSaveMessage,
  savedContent,
  saveFailure,
  type SavedPage,
  type SaveFailure,
} from '../lib/pageSave';
import { folderLabel } from '../lib/authoring/folders';
import { SuggestionsCounter } from '../components/suggestions/SuggestionsCounter';
import { SuggestionsPanel } from '../components/suggestions/SuggestionsPanel';
import { SuggestionsProvider } from '../components/suggestions/SuggestionsContext';
import { useSuggestions } from '../lib/suggestions/useSuggestions';
import type { Suggestion } from '../lib/suggestions/types';
import { whenReady, whenSettled } from '../lib/whenReady';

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
  if (!isNew && !page)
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
  const [failure, setFailure] = useState<SaveFailure>();
  const [saving, setSaving] = useState(false);
  const [savedAt, setSavedAt] = useState<Date>();
  const savePage = useSavePage(site);
  const { data: concepts } = useConcepts('open', false);
  const concept =
    baseline.branch === 'main'
      ? undefined
      : concepts?.find((c) => c.branch === baseline.branch);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const [uploading, setUploading] = useState(false);
  const imageBranch = useRef<string | null>(null);
  const createConcept = useCreateConcept();
  const conceptTitle = useConceptTitle(baseline.branch);
  const [mode, setMode] = useState('visual');
  const panel = useSidePanel();
  const [settingFocus, setSettingFocus] = useState<SettingFocus>();
  const [yamlDrafts, setYamlDrafts] = useState<YamlDrafts>({});
  const raw = useRef<ReactCodeMirrorRef>(null);
  const page = useRef<HTMLDivElement>(null);
  const recoveryChoice = useRef<HTMLButtonElement>(null);
  const obstacleButton = useRef<HTMLButtonElement>(null);
  const cancelGo = useRef<() => void>();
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
      if (
        target?.closest('[role="dialog"], [role="menu"], .milkdown, .cm-editor')
      )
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
  const metadataError = useMemo(() => {
    if (scope !== 'metadata') return undefined;
    try {
      readMetadata(content, path);
      return undefined;
    } catch (e) {
      return String(e);
    }
  }, [scope, content, path]);
  const lesson = useMemo(
    () =>
      scope === 'metadata' || split.error
        ? undefined
        : parseLesson(split.body, site),
    [split.body, split.error, site, scope],
  );
  const problem = metadataError
    ? {
        message:
          'Deze instellingen zijn niet te lezen. Verbeter de tekst in de broncode.',
        detail: metadataError,
        line: undefined,
      }
    : pageProblem(content, split, lesson?.error);
  const kind = scope === 'docs' ? 'docs' : 'pages';
  const settingProblems = useMemo(
    () =>
      scope === 'metadata' || split.error
        ? {}
        : settingErrors(split.frontmatter, kind, yamlDrafts),
    [scope, split, kind, yamlDrafts],
  );
  const settingKeys = Object.keys(settingProblems);
  const settingsMark = settingKeys.length ? (
    <SettingProblemMark count={settingKeys.length} />
  ) : undefined;
  const images = useMemo(() => findImageProblems(split.body), [split.body]);
  const bodyStart = content.length - split.body.length;
  const dirty = content !== baseline.content;

  function go(
    find: () => HTMLElement | null | undefined,
    then?: (element: HTMLElement) => void,
  ) {
    cancelGo.current?.();
    cancelGo.current = whenSettled(find, (element) => {
      element.scrollIntoView({ block: 'center' });
      if (then) then(element);
      else element.focus({ preventScroll: true });
    });
  }
  useEffect(() => () => cancelGo.current?.(), []);
  function goToSource(target?: number | Range) {
    setMode('raw');
    cancelGo.current?.();
    cancelGo.current = whenReady(
      () => raw.current?.view,
      (view) => {
        const { doc } = view.state;
        const selection =
          typeof target === 'object'
            ? { anchor: target.from, head: target.to }
            : { anchor: doc.line(Math.min(target ?? 1, doc.lines)).from };
        view.dispatch({ selection, scrollIntoView: true });
        view.focus();
      },
    );
  }
  /** Shows why, at the place itself; the cursor stays in the source. */
  function explain(source: Suggestion['source'], from?: number) {
    const found = suggestions.suggestions.find(
      (item) =>
        item.source === source &&
        item.range &&
        (from === undefined || item.range.from === from),
    );
    if (found) suggestions.open(found.id, { focus: false });
  }
  function goToProblem() {
    goToSource(problem?.line);
    explain('syntax');
  }
  const clearSettingFocus = useCallback(() => setSettingFocus(undefined), []);
  function goToSetting(key: string) {
    panel.show('instellingen');
    setSettingFocus({ key });
  }
  function imageNoticeOf(image: ImageProblem) {
    return [
      ...(page.current?.querySelectorAll<HTMLElement>(
        `.${IMAGE_PROBLEM_CLASS}`,
      ) ?? []),
    ].find((notice) => notice.dataset.url === image.url);
  }
  function goToImage(image: ImageProblem) {
    if (mode === 'raw') {
      goToSource({ from: image.from + bodyStart, to: image.to + bodyStart });
      explain('afbeelding', image.from + bodyStart);
      return;
    }
    setMode('visual');
    go(
      () => imageNoticeOf(image),
      (element) =>
        element.querySelector('button')?.focus({ preventScroll: true }),
    );
  }
  function saveObstacle(): SaveObstacle | undefined {
    if (recovery)
      return {
        label: 'Kies eerst een versie',
        onGo: () => go(() => recoveryChoice.current),
      };
    if (uploading) return { label: 'Afbeelding wordt geüpload' };
    if (problem && (split.error || metadataError))
      return {
        label: problem.line
          ? `Regel ${problem.line} is niet te lezen`
          : 'Instellingen niet te lezen',
        message: problem.message,
        onGo: goToProblem,
      };
    if (settingKeys.length)
      return {
        label:
          settingKeys.length === 1
            ? `Controleer ‘${settingLabel(settingKeys[0], kind)}’`
            : `Controleer ${settingKeys.length} instellingen`,
        message: settingProblems[settingKeys[0]],
        onGo: () => goToSetting(settingKeys[0]),
      };
    if (images.length)
      return {
        label:
          images.length === 1
            ? 'Vervang een afbeelding'
            : `Vervang ${images.length} afbeeldingen`,
        onGo: () => goToImage(images[0]),
      };
    return undefined;
  }
  const obstacle = saveObstacle();
  const canSave = dirty && !obstacle && !saving;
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
    const next = afterSave(result, current.current, baseline.sha);
    try {
      if (next.text !== next.baseline.content)
        writeRecovery(localStorage, newKey, next.text, next.baseline.sha);
      else clearRecovery(localStorage, newKey, current.current);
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
    setBaseline({ ...next.baseline, branch: result.branch });
    setSavedAt(new Date());
    if (next.text !== current.current) setContent(next.text);
    qc.setQueryData(pageKey(site, path, result.branch, scope), {
      content: result.content,
      sha: result.sha,
      path,
      ref: result.branch,
    });
    adoptedBranch.current = result.branch;
    // The teacher left while the save was running: do not pull them back.
    if (!mounted.current) return;
    navigate(
      {
        pathname: `/sites/${site}/edit`,
        search: `?${new URLSearchParams({ path, ref: result.branch, scope })}`,
      },
      { replace: true, state: { editorSession: identity } },
    );
  }
  async function saveDirectly(branch: string) {
    const sent = current.current;
    setSaving(true);
    try {
      const result = await savePage.mutateAsync({
        path,
        scope,
        branch,
        content: sent,
        message: defaultSaveMessage(path),
        sha: baseline.sha,
        // Send the loaded text along, so a parallel save can be merged for us.
        base_text: baseline.sha ? baseline.content : null,
      });
      saved({ branch, ...savedContent(result, sent), sent });
    } catch (err) {
      if (mounted.current) {
        setFailure(saveFailure(err, branch, sent));
        setSaveOpen(true);
      } else
        notifications.show({
          color: 'red',
          title: 'Opslaan niet gelukt',
          message: `Je wijzigingen in ${path} staan nog als herstelkopie in deze browser.`,
        });
    } finally {
      setSaving(false);
    }
  }
  function openSaveDialog() {
    setFailure(undefined);
    setSaveOpen(true);
  }
  function save() {
    if (!canSave) return;
    if (concept) void saveDirectly(concept.branch);
    else openSaveDialog();
  }
  const shortcut = useRef(() => {});
  shortcut.current = () => {
    if (saveOpen || blocker.state === 'blocked') return;
    if (obstacle) obstacleButton.current?.focus();
    else save();
  };
  useEffect(() => {
    function keydown(event: KeyboardEvent) {
      if (
        event.key.toLowerCase() !== 's' ||
        !(event.ctrlKey || event.metaKey) ||
        event.altKey ||
        event.shiftKey
      )
        return;
      event.preventDefault();
      // A dialog holds text that is not in the page yet.
      if (event.repeat || document.querySelector('.mantine-Modal-content'))
        return;
      // Some fields hand over their text when they lose focus.
      const field =
        document.activeElement instanceof HTMLInputElement
          ? document.activeElement
          : null;
      field?.blur();
      setTimeout(() => {
        field?.focus({ preventScroll: true });
        shortcut.current();
      });
    }
    window.addEventListener('keydown', keydown);
    return () => window.removeEventListener('keydown', keydown);
  }, []);
  const [params] = useSearchParams();
  const line = Number(params.get('regel')) || undefined;
  const suggestions = useSuggestions({
    content,
    onChange: setContent,
    site,
    scope,
    path,
    branch: baseline.branch,
    line,
    enabled: !recovery,
  });
  function openSuggestion(suggestion: Suggestion) {
    if (suggestion.field) {
      goToSetting(suggestion.field);
      return false;
    }
    // A drawer covers the text the suggestion is about.
    if (panel.drawer) panel.close();
    const image =
      suggestion.source === 'afbeelding' &&
      images.find((item) => item.from + bodyStart === suggestion.range?.from);
    if (
      image &&
      mode !== 'raw' &&
      (mode === 'preview' || imageNoticeOf(image))
    ) {
      goToImage(image);
      return false;
    }
    return suggestion.range ? showPlace(suggestion.range) : undefined;
  }
  /** False when the place is a setting; otherwise the text on screen contains it. */
  function showPlace(range: Range): boolean {
    if (mode === 'raw') return true;
    const inSettings = range.from < bodyStart;
    const setting =
      inSettings && !split.error && scope !== 'metadata'
        ? settingAt(content, range.from)
        : undefined;
    if (setting && propertySchema(kind).some(({ key }) => key === setting)) {
      goToSetting(setting);
      return false;
    }
    const onlyInSource =
      inSettings ||
      scope === 'metadata' ||
      !!problem ||
      lesson?.blocks.some(
        (block) =>
          block.kind === 'imports' &&
          range.from - bodyStart < block.to &&
          range.to - bodyStart > block.from,
      );
    setMode(onlyInSource ? 'raw' : 'visual');
    return true;
  }
  const choosing = !!recovery;
  useEffect(() => {
    const range = line && !choosing ? lineRange(content, line) : undefined;
    if (range) showPlace(range);
  }, [line, choosing]);
  const siteInfo = sites?.find((s) => s.slug === site);
  const previewOrigin = previews?.find(
    (p) => p.site === site && p.branch === baseline.branch,
  )?.url;
  const preview =
    scope === 'metadata' ? (
      <Paper p="md">
        <pre style={{ whiteSpace: 'pre-wrap' }}>{content}</pre>
      </Paper>
    ) : problem ? (
      <Text size="sm" c="dimmed">
        Het voorbeeld verschijnt weer zodra de broncode klopt.
      </Text>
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
  const sourceButton = problem && (
    <Button size="compact-sm" variant="light" onClick={goToProblem}>
      {mode !== 'raw'
        ? 'Broncode openen'
        : problem.line
          ? `Naar regel ${problem.line}`
          : 'Naar het begin'}
    </Button>
  );
  const problemNotice = problem && (
    <EditorNotice detail={problem.detail} actions={sourceButton}>
      {problem.line && <b>Regel {problem.line}: </b>}
      {problem.message} Je tekst blijft bewaard.
    </EditorNotice>
  );
  const settings =
    scope === 'metadata' || recovery ? undefined : split.error ? (
      <Text size="sm" c="dimmed">
        De instellingen verschijnen weer zodra de broncode klopt.
      </Text>
    ) : (
      <FrontmatterForm
        kind={kind}
        rawFrontmatter={split.rawFrontmatter}
        value={split.frontmatter}
        drafts={yamlDrafts}
        onDraftsChange={setYamlDrafts}
        focus={settingFocus}
        onFocused={clearSettingFocus}
        onChange={(fm) => setContent(joinFrontmatter(split, fm, split.body))}
      />
    );
  const hasPanel = !!settings;
  return (
    <InsertTargetContext.Provider value={insertTargets}>
      <Stack
        gap="sm"
        ref={page}
        className={focus ? 'editor-page is-focus' : 'editor-page'}
      >
        <EditorToolbar
          title={
            scope === 'metadata'
              ? metadataTitle(path)
              : pageTitle(split.frontmatter, lesson?.tree, path)
          }
          location={`${siteInfo?.display_name ?? site} / ${path}`}
          concept={{ title: conceptTitle, number: concept?.number }}
          saveState={saving ? 'saving' : dirty ? 'dirty' : 'saved'}
          savedAt={savedAt}
          obstacle={obstacle}
          obstacleRef={obstacleButton}
          saveDisabled={!canSave}
          onSave={save}
          onSaveAs={openSaveDialog}
          mode={mode}
          onModeChange={setMode}
          modeDisabled={uploading}
          blocks={
            scope === 'metadata'
              ? undefined
              : {
                  site,
                  disabled: mode !== 'visual' || !!problem || !!recovery,
                  onPick: (kind) => insertTargets.current()?.insertBlock(kind),
                }
          }
          settings={
            hasPanel
              ? {
                  open: panel.open && panel.tab === 'instellingen',
                  mark: settingsMark,
                  onToggle: () => panel.toggle('instellingen'),
                }
              : undefined
          }
          suggestions={
            hasPanel && (
              <SuggestionsCounter
                state={suggestions}
                opened={panel.open && panel.tab === 'suggesties'}
                onClick={() => panel.toggle('suggesties')}
                className="editor-suggestions-button"
                leftSection={<IconBulb size={14} aria-hidden />}
                rightSection={
                  <span aria-hidden className="editor-suggestions-count">
                    {suggestions.suggestions.length}
                  </span>
                }
              />
            )
          }
          previewOrigin={previewOrigin}
          focus={focus}
          onToggleFocus={toggleFocus}
        />
        {storageError && <EditorNotice>{storageError}</EditorNotice>}
        {recovery && (
          <Paper
            withBorder
            p="sm"
            role="region"
            aria-label="Herstelkopie"
            className="editor-recovery"
          >
            <Group gap="sm" justify="space-between">
              <Group gap="xs" wrap="nowrap" className="editor-notice-text">
                <IconHistory size={18} aria-hidden />
                <Text size="sm">
                  <b>Er is een herstelkopie beschikbaar.</b>{' '}
                  {recovery.baseSha !== initialSha
                    ? 'De opgeslagen pagina is intussen gewijzigd. Controleer je herstelkopie voor je opslaat.'
                    : 'Wil je verdergaan met je niet-opgeslagen wijzigingen?'}
                </Text>
              </Group>
              <Group gap="xs">
                <Button
                  ref={recoveryChoice}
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
                      setStorageError(
                        'Herstelkopie kon niet worden verwijderd.',
                      );
                    }
                    setRecovery(null);
                  }}
                >
                  Opgeslagen versie gebruiken
                </Button>
              </Group>
            </Group>
          </Paper>
        )}
        {!recovery && (
          <SuggestionsProvider state={suggestions}>
            <div
              className={
                hasPanel && panel.open && !panel.drawer
                  ? 'editor-workspace has-panel'
                  : 'editor-workspace'
              }
            >
              <div className={`editor-pane editor-pane-${mode}`}>
                {mode === 'preview' ? (
                  preview
                ) : mode === 'raw' ? (
                  <Stack gap="xs">
                    {scope === 'metadata' && problemNotice}
                    <RawEditor
                      ref={raw}
                      withSuggestions
                      value={content}
                      onChange={setContent}
                    />
                  </Stack>
                ) : problem ? (
                  problemNotice
                ) : scope === 'metadata' ? (
                  <MetadataEditor
                    value={content}
                    path={path}
                    onChange={setContent}
                  />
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
                      offset={bodyStart}
                      onChange={(body) =>
                        setContent(
                          joinFrontmatter(split, split.frontmatter, body),
                        )
                      }
                    />
                  </SiteLinkProvider>
                )}
              </div>
              {hasPanel && (
                <EditorSidePanel
                  panel={panel}
                  settings={settings}
                  settingsMark={settingsMark}
                  suggestions={
                    <SuggestionsPanel
                      state={suggestions}
                      onOpen={openSuggestion}
                    />
                  }
                  preview={mode === 'preview' ? undefined : preview}
                />
              )}
            </div>
          </SuggestionsProvider>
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
            failure={failure}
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

function metadataTitle(path: string) {
  if (/(^|\/)tags\.ya?ml$/.test(path)) return 'Tags van deze cursus';
  return `Map ‘${folderLabel(path.split('/').slice(0, -1).join('/'))}’`;
}
