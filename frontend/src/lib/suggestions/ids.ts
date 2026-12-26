import type { Suggestion } from './types';

export type Draft = Omit<Suggestion, 'id'>;

const AROUND = 16;

function hash(text: string): string {
  let value = 0x811c9dc5;
  for (let i = 0; i < text.length; i++)
    value = Math.imul(value ^ text.charCodeAt(i), 0x01000193) >>> 0;
  return value.toString(36);
}

function fingerprint(content: string, draft: Draft): string {
  const { range } = draft;
  const place = range
    ? [
        content.slice(Math.max(0, range.from - AROUND), range.from),
        content.slice(range.from, range.to),
        content.slice(range.to, range.to + AROUND),
      ]
    : [draft.field ?? '', draft.message];
  return `${draft.source}-${hash(JSON.stringify([draft.rule, ...place]))}`;
}

/**
 * What "Negeren" remembers. A word is ignored on the whole page; anything else
 * only together with the text right around it.
 */
export function ignoreKey(content: string, draft: Draft): string {
  return draft.source === 'spelling' ? draft.rule : fingerprint(content, draft);
}

export function withIds(content: string, drafts: Draft[]): Suggestion[] {
  const seen = new Map<string, number>();
  return drafts.map((draft) => {
    const base = fingerprint(content, draft);
    const count = (seen.get(base) ?? 0) + 1;
    seen.set(base, count);
    return { ...draft, id: count === 1 ? base : `${base}-${count}` };
  });
}

export function byPlace(a: Draft, b: Draft): number {
  const place = (d: Draft) => d.range?.from ?? (d.field ? -1 : Number.MAX_SAFE_INTEGER);
  return place(a) - place(b);
}
