import { useQuery } from '@tanstack/react-query';
import { useDebouncedValue } from '@mantine/hooks';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../../api/client';
import { type CiMelding, useConcepts } from '../../api/git';
import { useMe } from '../../api/hooks';
import { useLinkIndex } from '../../api/links';
import type { PageContent, TreeItem } from '../../api/types';
import { scopedKey } from '../../api/types';
import { meldingenVoor } from '../concepts';
import {
  findingsToDrafts,
  SPELLING_MESSAGE,
  spellingRule,
  spellingTitle,
  withoutLiveDoubles,
} from './controle';
import { lineAt, lineRange, shiftSuggestions } from './edits';
import { byPlace, ignoreKey, withIds, type Draft } from './ids';
import { ignoredStorageKey, readIgnored, writeIgnored } from './ignored';
import { checkPage } from './page';
import type { UnknownWord } from './spelling';
import { checkText } from './textChecks';
import type {
  Suggestion,
  SuggestionFix,
  SuggestionsInput,
  SuggestionsState,
  TextRange,
} from './types';

const PAUSE = 400;
/** How long `&regel=` waits for a suggestion on that line. */
const LINE_WAIT = 15_000;

/** The result of one check, with the text it belongs to. */
interface Checked {
  content: string;
  items: Suggestion[];
  keys: Map<string, string>;
}
function checked(content: string, drafts: Draft[]): Checked {
  const items = withIds(content, drafts);
  return {
    content,
    items,
    keys: new Map(items.map((item) => [item.id, ignoreKey(content, item)])),
  };
}
const NOTHING = checked('', []);

function wordDrafts(words: UnknownWord[], replacements: Record<string, string[]>): Draft[] {
  return words.map(({ word, from, to }) => ({
    source: 'spelling',
    severity: 'suggestion',
    rule: spellingRule(word),
    title: spellingTitle(word),
    message: SPELLING_MESSAGE,
    range: { from, to },
    ...(replacements[word]?.length && {
      fixes: replacements[word].map((text) => ({ label: text, replacement: text })),
    }),
  }));
}

/** What the check of the open concept found in this file, and the file it read. */
function useFindings({ site, scope, path, branch }: SuggestionsInput) {
  const { data: concepts, isLoading: conceptsLoading } = useConcepts('open', false);
  const concept = branch === 'main' ? undefined : concepts?.find((c) => c.branch === branch);
  const { data, isLoading } = useQuery({
    queryKey: ['concept', concept?.number, 'meldingen', concept?.head_sha],
    queryFn: () =>
      api<{ head_sha: string; meldingen: CiMelding[] }>(
        `/api/concepts/${concept!.number}/meldingen`,
      ),
    enabled: !!concept?.head_sha,
    staleTime: 60_000,
    // The check takes minutes; its result should arrive while the page is open.
    refetchInterval: 120_000,
  });
  const findings = useMemo(
    () => meldingenVoor(data?.meldingen ?? [], site, scope, path),
    [data, site, scope, path],
  );
  const sha = data?.head_sha;
  const placed = findings.some((finding) => finding.line);
  // Read at that exact version: someone else may have saved since this page opened.
  const saved = useQuery({
    queryKey: ['page-at-version', site, scope, path, sha],
    queryFn: () =>
      api<PageContent>(`/api/sites/${site}/page`, { params: { path, ref: sha!, scope } }),
    enabled: !!sha && placed,
    staleTime: Infinity,
    retry: 1,
  });
  return {
    findings,
    saved: saved.data?.content,
    ready: branch === 'main' || (!conceptsLoading && !isLoading && !saved.isLoading),
  };
}

/** Every check on one page, merged into one list. */
export function useSuggestions(input: SuggestionsInput): SuggestionsState {
  const { content, site, scope, path, branch, line, enabled = true } = input;
  const latest = useRef(input);
  latest.current = input;
  const [settled] = useDebouncedValue(content, PAUSE);

  const { data: links } = useLinkIndex(scope !== 'metadata');
  const { data: tree } = useQuery({
    queryKey: ['tree', site, branch],
    queryFn: () =>
      api<TreeItem[]>(`/api/sites/${site}/tree`, { params: { ref: branch, scope: 'docs' } }),
    enabled: scope !== 'metadata',
  });
  const files = useMemo(
    () =>
      Array.isArray(tree)
        ? tree.filter((item) => item.type === 'blob').map((item) => item.path)
        : undefined,
    [tree],
  );
  const page = useMemo(
    () => checked(settled, checkPage(settled, { site, scope, path, links, files })),
    [settled, site, scope, path, links, files],
  );

  const [style, setStyle] = useState<Checked>(NOTHING);
  const [words, setWords] = useState<{ content: string; list: UnknownWord[] }>();
  const [replacements, setReplacements] = useState<Record<string, string[]>>({});
  const [spellingFailed, setSpellingFailed] = useState(false);
  const [styleReady, setStyleReady] = useState(false);
  useEffect(() => {
    if (scope === 'metadata') {
      setStyleReady(true);
      return;
    }
    // The rules look at the path, not at the subject the course belongs to.
    const root = scope === 'docs' ? 'docs' : 'src/pages';
    return checkText({ content: settled, file: `sites/vak/${site}/${root}/${path}` }, (response) => {
      if (response.type === 'style') {
        setStyle(checked(settled, response.drafts));
        setStyleReady(true);
      } else if (response.type === 'spelling') {
        setWords({ content: settled, list: response.words });
        setSpellingFailed(false);
      } else if (response.type === 'replacements')
        setReplacements((known) =>
          Object.keys(response.replacements).every((word) => known[word])
            ? known
            : { ...known, ...response.replacements },
        );
      else {
        setSpellingFailed(true);
        setStyleReady(true);
      }
    });
  }, [settled, site, scope, path]);
  const spelling = useMemo(
    () => (words ? checked(words.content, wordDrafts(words.list, replacements)) : NOTHING),
    [words, replacements],
  );

  const ci = useFindings(input);
  const controle = useMemo(
    () => checked(settled, findingsToDrafts(ci.findings, ci.saved, settled)),
    [ci.findings, ci.saved, settled],
  );

  const { data: me } = useMe();
  const storageKey = ignoredStorageKey(me?.login ?? 'unknown', site, scopedKey(scope, path));
  const [ignored, setIgnored] = useState<string[]>([]);
  useEffect(() => {
    try {
      setIgnored(readIgnored(localStorage, storageKey));
    } catch {
      setIgnored([]);
    }
  }, [storageKey]);
  const changeIgnored = useCallback(
    (change: (known: string[]) => string[]) =>
      setIgnored((known) => {
        const next = change(known);
        try {
          writeIgnored(localStorage, storageKey, next);
        } catch {
          // Zonder opslag geldt de keuze tot de pagina sluit.
        }
        return next;
      }),
    [storageKey],
  );

  const parts = useMemo(() => [page, style, spelling, controle], [page, style, spelling, controle]);
  const version = useRef({ parts, ignored, count: 0 });
  if (version.current.parts !== parts || version.current.ignored !== ignored)
    version.current = { parts, ignored, count: version.current.count + 1 };

  const keyOf = useCallback(
    (item: Suggestion) => parts.map((part) => part.keys.get(item.id)).find(Boolean) ?? item.id,
    [parts],
  );
  const all = useMemo(() => {
    const [onPage, inStyle, inSpelling, fromCheck] = parts.map((part) =>
      shiftSuggestions(part.items, part.content, content),
    );
    const live = [...onPage, ...inStyle, ...inSpelling];
    return [...live, ...withoutLiveDoubles(content, live, fromCheck)].sort(byPlace);
  }, [parts, content]);
  const suggestions = useMemo(() => {
    const hidden = new Set(ignored);
    return all.filter((item) => item.severity === 'blocking' || !hidden.has(keyOf(item)));
  }, [all, ignored, keyOf]);

  const [active, setActive] = useState<SuggestionsState['active']>(null);
  const shown = active && suggestions.some((item) => item.id === active.id) ? active : null;
  const open = useCallback<SuggestionsState['open']>(
    (id, { focus = true } = {}) => setActive({ id, focus }),
    [],
  );
  const close = useCallback(() => setActive(null), []);
  const apply = useCallback((suggestion: Suggestion, fix: SuggestionFix) => {
    const range = fix.range ?? suggestion.range;
    if (!range) return;
    const text = latest.current.content;
    setActive(null);
    latest.current.onChange(text.slice(0, range.from) + fix.replacement + text.slice(range.to));
  }, []);
  const ignore = useCallback(
    (suggestion: Suggestion) => {
      if (suggestion.severity === 'blocking') return;
      setActive(null);
      const key = keyOf(suggestion);
      changeIgnored((known) => (known.includes(key) ? known : [...known, key]));
    },
    [changeIgnored, keyOf],
  );
  const restoreIgnored = useCallback(() => changeIgnored(() => []), [changeIgnored]);

  const [target, setTarget] = useState<TextRange | null>(null);
  // Goes back to true when the address asks for another line.
  const [waiting, setWaiting] = useState(false);
  useEffect(() => {
    if (!line || !enabled) return;
    setTarget(lineRange(latest.current.content, line));
    setWaiting(true);
    const stop = () => setWaiting(false);
    const timer = setTimeout(stop, LINE_WAIT);
    // Whoever is already reading or typing must not be pulled away.
    window.addEventListener('keydown', stop);
    window.addEventListener('pointerdown', stop);
    window.addEventListener('wheel', stop, { passive: true });
    return () => {
      clearTimeout(timer);
      window.removeEventListener('keydown', stop);
      window.removeEventListener('pointerdown', stop);
      window.removeEventListener('wheel', stop);
    };
  }, [line, enabled]);
  useEffect(() => {
    if (!waiting || !line || !ci.ready || !styleReady) return;
    const found = suggestions.find(
      ({ range }) => range && lineAt(content, range.from) <= line && lineAt(content, range.to) >= line,
    );
    if (!found) return;
    setWaiting(false);
    setActive({ id: found.id, focus: false });
  }, [waiting, line, ci.ready, styleReady, suggestions, content]);

  return {
    suggestions,
    checking: !styleReady,
    spellingFailed,
    ignoredCount: all.length - suggestions.length,
    activeId: shown?.id ?? null,
    active: shown,
    version: version.current.count,
    target,
    open,
    close,
    apply,
    ignore,
    restoreIgnored,
  };
}
