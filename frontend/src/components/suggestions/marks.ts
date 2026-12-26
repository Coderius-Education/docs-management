import type { Suggestion, SuggestionsState } from '../../lib/suggestions/types';

/** Every underline and block marker carries the id, so the card can find it. */
export const ID_ATTRIBUTE = 'data-suggestie';
/** Id of the line `&regel=<n>` asks for; scrolled to, but not underlined. */
export const TARGET_ID = 'regel';

export function markAttributes(item: Pick<Suggestion, 'id' | 'severity'>) {
  return {
    class: `suggestie${item.severity === 'blocking' ? ' suggestie-blokkeert' : ''}`,
    [ID_ATTRIBUTE]: item.id,
  };
}

export function findMark(id: string): HTMLElement | null {
  return document.querySelector<HTMLElement>(`[${ID_ATTRIBUTE}="${CSS.escape(id)}"]`);
}

/** Every suggestion under a click; they can overlap. */
export function markedIds(target: EventTarget | null): string[] {
  const ids: string[] = [];
  let mark = target instanceof Element ? target.closest(`[${ID_ATTRIBUTE}]`) : null;
  while (mark) {
    ids.push(mark.getAttribute(ID_ATTRIBUTE)!);
    mark = mark.parentElement?.closest(`[${ID_ATTRIBUTE}]`) ?? null;
  }
  return ids;
}

/** Opens the one with the shortest text: a word inside an underlined line. */
export function openMark(
  state: SuggestionsState | null,
  ids: string[],
  options: { focus: boolean },
): boolean {
  const length = (item: Suggestion) => (item.range ? item.range.to - item.range.from : Infinity);
  const [found] = (state?.suggestions ?? [])
    .filter((item) => ids.includes(item.id))
    .sort((a, b) => length(a) - length(b));
  if (!found) return false;
  state!.open(found.id, options);
  return true;
}

/** Ctrl+. (Cmd+. on a Mac), as in other editors with suggestions. */
export function opensCard(event: KeyboardEvent): boolean {
  return event.key === '.' && (event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey;
}
