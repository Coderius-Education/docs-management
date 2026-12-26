import { diffLines, diffWordsWithSpace } from 'diff';
import type { Suggestion, TextRange } from './types';

/** The one stretch that differs between two versions of a text. */
export interface Edit {
  from: number;
  /** End in the old text and in the new text. */
  oldTo: number;
  newTo: number;
}

export function editBetween(before: string, after: string): Edit | null {
  if (before === after) return null;
  const max = Math.min(before.length, after.length);
  let from = 0;
  while (from < max && before.charCodeAt(from) === after.charCodeAt(from)) from++;
  let end = 0;
  while (
    end < max - from &&
    before.charCodeAt(before.length - 1 - end) === after.charCodeAt(after.length - 1 - end)
  )
    end++;
  return { from, oldTo: before.length - end, newTo: after.length - end };
}

const WORD = /[\p{L}\p{M}\d]/u;

/** Null when the edit touches the text of the range, or the word it is part of. */
export function shiftRange(range: TextRange, edit: Edit, after: string): TextRange | null {
  if (range.to <= edit.from) {
    const grown =
      range.to === edit.from &&
      edit.newTo > edit.from &&
      WORD.test(after[edit.from]) &&
      WORD.test(after[edit.from - 1] ?? '');
    return grown ? null : range;
  }
  if (range.from >= edit.oldTo) {
    const grown =
      range.from === edit.oldTo &&
      edit.newTo > edit.from &&
      WORD.test(after[edit.newTo - 1]) &&
      WORD.test(after[edit.newTo] ?? '');
    const by = edit.newTo - edit.oldTo;
    return grown ? null : { from: range.from + by, to: range.to + by };
  }
  return null;
}

/** Moves suggestions along with typing, until the next check. Touched ones go. */
export function shiftSuggestions(items: Suggestion[], before: string, after: string): Suggestion[] {
  const edit = editBetween(before, after);
  if (!edit) return items;
  return items.flatMap((item) => {
    if (!item.range) return [item];
    const range = shiftRange(item.range, edit, after);
    if (!range) return [];
    const fixes = item.fixes?.flatMap((fix) => {
      if (!fix.range) return [fix];
      const moved = shiftRange(fix.range, edit, after);
      return moved ? [{ ...fix, range: moved }] : [];
    });
    return [{ ...item, range, ...(fixes && { fixes }) }];
  });
}

interface Kept {
  from: number;
  to: number;
  by: number;
}

/**
 * Where text of an older version is now. Compares lines first and words only
 * inside changed lines, so a word in a rewritten sentence can still be found.
 */
export function createLocator(before: string, after: string): (range: TextRange) => TextRange | null {
  if (before === after) return (range) => range;
  const kept: Kept[] = [];
  let old = 0;
  let now = 0;
  const keep = (length: number) => {
    const last = kept.at(-1);
    if (last && last.to === old && last.by === now - old) last.to += length;
    else kept.push({ from: old, to: old + length, by: now - old });
    old += length;
    now += length;
  };
  const lines = diffLines(before, after);
  for (let i = 0; i < lines.length; i++) {
    const part = lines[i];
    const next = lines[i + 1];
    if (!part.added && !part.removed) keep(part.value.length);
    else if (next && ((part.removed && next.added) || (part.added && next.removed))) {
      const [gone, came] = part.removed ? [part.value, next.value] : [next.value, part.value];
      for (const word of diffWordsWithSpace(gone, came)) {
        if (word.removed) old += word.value.length;
        else if (word.added) now += word.value.length;
        else keep(word.value.length);
      }
      i++;
    } else if (part.removed) old += part.value.length;
    else now += part.value.length;
  }
  return (range) => {
    const piece = kept.find((k) => k.from <= range.from && range.to <= k.to);
    return piece ? { from: range.from + piece.by, to: range.to + piece.by } : null;
  };
}

/** Offsets of a 1-based line, without its line ending. */
export function lineRange(content: string, line: number): TextRange | null {
  let from = 0;
  for (let i = 1; i < line; i++) {
    const end = content.indexOf('\n', from);
    if (end < 0) return null;
    from = end + 1;
  }
  let to = content.indexOf('\n', from);
  if (to < 0) to = content.length;
  if (content[to - 1] === '\r') to--;
  return { from, to };
}

export function lineAt(content: string, offset: number): number {
  let line = 1;
  for (let i = content.indexOf('\n'); i >= 0 && i < offset; i = content.indexOf('\n', i + 1)) line++;
  return line;
}
