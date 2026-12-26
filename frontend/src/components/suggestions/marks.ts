import type { Suggestion } from '../../lib/suggestions/types';

/** Every underline and block marker carries the id, so the card can find it. */
export const ID_ATTRIBUTE = 'data-suggestie';
/** Id of the line `&regel=<n>` asks for; scrolled to, but not underlined. */
export const TARGET_ID = 'regel';

export function markAttributes(item: Pick<Suggestion, 'id' | 'severity'>, active: boolean) {
  return {
    class: `suggestie${item.severity === 'blocking' ? ' suggestie-blokkeert' : ''}${active ? ' suggestie-open' : ''}`,
    [ID_ATTRIBUTE]: item.id,
  };
}

export function findMark(id: string): HTMLElement | null {
  return document.querySelector<HTMLElement>(`[${ID_ATTRIBUTE}="${CSS.escape(id)}"]`);
}

/** The suggestion under a click; the innermost one when they overlap. */
export function markedId(target: EventTarget | null): string | null {
  const id =
    target instanceof Element
      ? target.closest(`[${ID_ATTRIBUTE}]`)?.getAttribute(ID_ATTRIBUTE)
      : null;
  return id && id !== TARGET_ID ? id : null;
}

/** Ctrl+. (Cmd+. on a Mac), as in other editors with suggestions. */
export function opensCard(event: KeyboardEvent): boolean {
  return event.key === '.' && (event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey;
}
