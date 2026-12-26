import { CloseButton, Group, Popover, Text } from '@mantine/core';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { SuggestionsState } from '../../lib/suggestions/types';
import { findMark, ID_ATTRIBUTE, TARGET_ID } from './marks';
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
  const covered = document.querySelector('.editor-session-toolbar')?.getBoundingClientRect().bottom ?? 0;
  if (top < covered + 16 || bottom > window.innerHeight - 160) mark.scrollIntoView({ block: 'center' });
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
  /** Where the focus goes back to when the card had it. */
  const origin = useRef<HTMLElement | null>(null);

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
      // From the list the reader is on the way to the text, not back to the list.
      origin.current =
        mark.closest<HTMLElement>('[contenteditable="true"]') ?? (mark.matches('button') ? mark : null);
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

  // The card leaves at once, and the focus with it.
  const hadFocus = useRef(false);
  useLayoutEffect(() => {
    if (active) {
      hadFocus.current = active.focus;
      return;
    }
    if (!hadFocus.current) return;
    hadFocus.current = false;
    origin.current?.focus({ preventScroll: true });
  }, [active]);

  if (!active || !suggestion || !box) return null;
  return (
    <>
      {/* Not a class on the mark: redrawing it during a click loses the cursor. */}
      <style>{`[${ID_ATTRIBUTE}="${CSS.escape(active.id)}"].suggestie { background-color: light-dark(#e7f0fa, #25364a); }`}</style>
      <Popover
        opened
        onClose={close}
        position="bottom-start"
        width={320}
        shadow="md"
        trapFocus={active.focus}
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
              hadFocus.current = true;
            }}
          />
        </Popover.Dropdown>
      </Popover>
    </>
  );
}
