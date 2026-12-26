import { json } from '@codemirror/lang-json';
import { markdown } from '@codemirror/lang-markdown';
import { useComputedColorScheme } from '@mantine/core';
import CodeMirror, {
  Decoration,
  EditorView,
  StateEffect,
  StateField,
  type DecorationSet,
  type ReactCodeMirrorRef,
} from '@uiw/react-codemirror';
import { forwardRef, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef } from 'react';
import { editBetween } from '../../lib/suggestions/edits';
import type { SuggestionsState } from '../../lib/suggestions/types';
import { ID_ATTRIBUTE, markAttributes, markedId, opensCard, TARGET_ID } from '../suggestions/marks';
import { useSuggestionsContext } from '../suggestions/SuggestionsContext';

const setMarks = StateEffect.define<DecorationSet>();
const marks = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(value, transaction) {
    for (const effect of transaction.effects) if (effect.is(setMarks)) return effect.value;
    return value.map(transaction.changes);
  },
  provide: (field) => EditorView.decorations.from(field),
});

function idAt(view: EditorView, position: number): string | null {
  let id: string | null = null;
  view.state.field(marks).between(position, position, (_from, _to, mark) => {
    const found = mark.spec.attributes?.[ID_ATTRIBUTE];
    if (found && found !== TARGET_ID) id = found;
  });
  return id;
}

function suggestionExtension(state: { current: SuggestionsState | null }) {
  return [
    marks,
    EditorView.domEventHandlers({
      click(event) {
        const id = markedId(event.target);
        if (id) state.current?.open(id, { focus: false });
      },
      keydown(event, view) {
        if (!opensCard(event)) return false;
        const id = idAt(view, view.state.selection.main.head);
        if (!id) return false;
        event.preventDefault();
        state.current?.open(id);
        return true;
      },
    }),
  ];
}

export const RawEditor = forwardRef<
  ReactCodeMirrorRef,
  {
    value: string;
    onChange: (value: string) => void;
    language?: 'markdown' | 'json';
    /** A fixed height for editors inside panels, which have no height of their own. */
    height?: string;
    /** Underlines the page's suggestions; only when `value` is the full file. */
    withSuggestions?: boolean;
  }
>(function RawEditor({ value, onChange, language = 'markdown', height, withSuggestions }, ref) {
  const colorScheme = useComputedColorScheme('light');
  const editor = useRef<ReactCodeMirrorRef>(null);
  useImperativeHandle(ref, () => ({
    get editor() {
      return editor.current?.editor;
    },
    get state() {
      return editor.current?.state;
    },
    get view() {
      return editor.current?.view;
    },
  }), []);
  const context = useSuggestionsContext();
  const suggestions = withSuggestions ? context : null;
  const latest = useRef(suggestions);
  latest.current = suggestions;
  const extensions = useMemo(
    () => [
      language === 'json' ? json() : markdown(),
      ...(withSuggestions ? [suggestionExtension(latest)] : []),
    ],
    [language, withSuggestions],
  );

  // CodeMirror replaces the whole text for a new value, which moves the cursor to
  // the start. Changing only what differs keeps the cursor and one undo step.
  useLayoutEffect(() => {
    const view = editor.current?.view;
    if (!view) return;
    const edit = editBetween(view.state.doc.toString(), value);
    if (edit)
      view.dispatch({
        changes: { from: edit.from, to: edit.oldTo, insert: value.slice(edit.from, edit.newTo) },
      });
  }, [value]);

  const items = suggestions?.suggestions;
  const active = suggestions?.active;
  const target = suggestions?.target;
  const draw = () => {
    const view = editor.current?.view;
    if (!view?.state.field(marks, false) || !items) return;
    const length = view.state.doc.length;
    // CodeMirror counts a line ending as one character.
    const shorter = length !== value.length;
    const at = (offset: number) =>
      Math.min(length, shorter ? value.slice(0, offset).replace(/\r\n/g, '\n').length : offset);
    const ranges = items.flatMap((item) => {
      if (!item.range || item.range.to <= item.range.from) return [];
      const attributes = markAttributes(item, item.id === active?.id);
      return [Decoration.mark({ attributes }).range(at(item.range.from), at(item.range.to))];
    });
    if (target && target.to > target.from)
      ranges.push(
        Decoration.mark({ attributes: { [ID_ATTRIBUTE]: TARGET_ID } }).range(at(target.from), at(target.to)),
      );
    view.dispatch({ effects: setMarks.of(Decoration.set(ranges.filter((r) => r.to > r.from), true)) });
  };
  const signature = `${suggestions?.version}:${items?.map((item) => item.id).join()}:${active?.id}`;
  useEffect(draw, [signature, target]);

  // Lines outside the screen do not exist yet, so the card cannot scroll to them.
  const reveal = (from: number) => {
    const view = editor.current?.view;
    if (view)
      view.dispatch({
        effects: EditorView.scrollIntoView(Math.min(from, view.state.doc.length), { y: 'center' }),
      });
  };
  useEffect(() => {
    if (target) reveal(target.from);
  }, [target]);
  useEffect(() => {
    const range = active && items?.find((item) => item.id === active.id)?.range;
    if (range) reveal(range.from);
  }, [active]);

  return (
    <CodeMirror
      ref={editor}
      value={value}
      onChange={onChange}
      onCreateEditor={() => requestAnimationFrame(draw)}
      extensions={extensions}
      theme={colorScheme}
      height={height ?? '100%'}
      style={{ height: height ?? '100%', fontSize: 13 }}
    />
  );
});

export type { ReactCodeMirrorRef };
