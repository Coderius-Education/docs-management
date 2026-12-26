import { CloseButton, Group, Popover, Text } from '@mantine/core';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { SuggestionsState } from '../../lib/suggestions/types';
import { findMark, TARGET_ID } from './marks';
import { SuggestionActions } from './SuggestionActions';

/** Editors load on their own; until then there is nothing to point at. */
const FIND_WAIT = 10_000;

/** Calls back once the mark is on screen; returns a function that gives up. */
function whenMarked(id: string, use: (mark: HTMLElement) => void): () => void {
  let frame = 0;
  const until = performance.now() + FIND_WAIT;
  const look = () => {
    const mark = findMark(id);
    if (mark?.getClientRects().length) use(mark);
    else if (performance.now() < until) frame = requestAnimationFrame(look);
  };
  look();
  return () => cancelAnimationFrame(frame);
}

function bringIntoView(mark: HTMLElement) {
  const { top, bottom } = mark.getBoundingClientRect();
  if (top < 80 || bottom > window.innerHeight - 160) mark.scrollIntoView({ block: 'center' });
}

interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** The card with the explanation, at the underlined text. */
export function SuggestionCard({ state }: { state: SuggestionsState }) {
  const { active, target, close } = state;
  const suggestion = active && state.suggestions.find((item) => item.id === active.id);
  const [box, setBox] = useState<Box | null>(null);
  const editor = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!target) return;
    return whenMarked(TARGET_ID, (mark) => mark.scrollIntoView({ block: 'center' }));
  }, [target]);

  useEffect(() => {
    setBox(null);
    if (!active) return;
    const place = () => {
      // The first line of the text: the card belongs at its beginning.
      const rect = findMark(active.id)?.getClientRects()[0];
      if (rect)
        setBox({ left: rect.left, top: rect.top, width: rect.width, height: rect.height });
    };
    const giveUp = whenMarked(active.id, (mark) => {
      editor.current = mark.closest<HTMLElement>('[contenteditable="true"]');
      bringIntoView(mark);
      place();
    });
    const keydown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      close();
    };
    window.addEventListener('scroll', place, { capture: true, passive: true });
    window.addEventListener('resize', place);
    window.addEventListener('keydown', keydown, { capture: true });
    // Typing on is an answer too.
    document.addEventListener('beforeinput', close);
    return () => {
      giveUp();
      window.removeEventListener('scroll', place, { capture: true });
      window.removeEventListener('resize', place);
      window.removeEventListener('keydown', keydown, { capture: true });
      document.removeEventListener('beforeinput', close);
    };
  }, [active, close]);

  // The buttons disappear with the card; without this the focus would be lost.
  const refocus = useRef(false);
  useLayoutEffect(() => {
    if (active || !refocus.current) return;
    refocus.current = false;
    editor.current?.focus({ preventScroll: true });
  }, [active]);

  if (!active || !suggestion || !box) return null;
  return (
    <Popover
      opened
      onClose={close}
      position="bottom-start"
      width={320}
      shadow="md"
      trapFocus={active.focus}
      returnFocus={active.focus}
      withinPortal
      middlewares={{ flip: true, shift: { padding: 8 } }}
    >
      <Popover.Target>
        <div aria-hidden style={{ position: 'fixed', pointerEvents: 'none', ...box }} />
      </Popover.Target>
      <Popover.Dropdown
        className="suggestie-kaart"
        aria-label={suggestion.title}
        maw="calc(100vw - 16px)"
        p="sm"
        // A click in the card must not take the cursor out of the text.
        onMouseDown={(event) => {
          if (!active.focus) event.preventDefault();
        }}
      >
        <Group justify="space-between" align="flex-start" wrap="nowrap" gap="xs">
          <Text size="sm" fw={600} style={{ overflowWrap: 'anywhere' }}>
            {suggestion.title}
          </Text>
          <CloseButton size="sm" aria-label="Uitleg sluiten" onClick={close} />
        </Group>
        <Text size="sm" mt={4}>
          {suggestion.message}
        </Text>
        <SuggestionActions
          suggestion={suggestion}
          state={state}
          onDone={() => {
            refocus.current = true;
          }}
        />
      </Popover.Dropdown>
    </Popover>
  );
}
