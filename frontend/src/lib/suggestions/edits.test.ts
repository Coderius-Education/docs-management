import { describe, expect, it } from 'vitest';
import { createLocator, editBetween, lineAt, lineRange, shiftSuggestions } from './edits';
import type { Suggestion } from './types';

const at = (text: string, needle: string, nth = 0) => {
  let from = text.indexOf(needle);
  for (let i = 0; i < nth; i++) from = text.indexOf(needle, from + 1);
  return { from, to: from + needle.length };
};
const item = (text: string, needle: string, nth = 0): Suggestion => ({
  id: 'x', source: 'stijl', severity: 'suggestion', title: '', message: '', rule: 'r',
  range: at(text, needle, nth),
});
const shifted = (before: string, after: string, needle: string, nth = 0) => {
  const [moved] = shiftSuggestions([item(before, needle, nth)], before, after);
  return moved?.range && after.slice(moved.range.from, moved.range.to);
};

describe('moving suggestions while typing', () => {
  it('finds the single changed stretch, also in repeated text', () => {
    expect(editBetween('abc', 'abc')).toBeNull();
    expect(editBetween('aaa', 'aaaa')).toEqual({ from: 3, oldTo: 3, newTo: 4 });
    expect(editBetween('een twee', 'een drie')).toMatchObject({ from: 4 });
  });

  it('follows text before and after the edit', () => {
    expect(shifted('een fuot hier', 'nu een fuot hier', 'fuot')).toBe('fuot');
    expect(shifted('een fuot hier', 'een fuot hier en daar', 'fuot')).toBe('fuot');
    expect(shifted('een fuot', 'een fuot.', 'fuot')).toBe('fuot');
    expect(shifted('een fuot', 'een  fuot', 'fuot')).toBe('fuot');
  });

  it('drops a suggestion as soon as its own text changes', () => {
    expect(shifted('een fuot hier', 'een fout hier', 'fuot')).toBeUndefined();
    expect(shifted('een fuot hier', 'een hier', 'fuot')).toBeUndefined();
    // Typing on at either end makes it another word.
    expect(shifted('een fuot', 'een fuotje', 'fuot')).toBeUndefined();
    expect(shifted('een fuot', 'een xfuot', 'fuot')).toBeUndefined();
  });

  it('moves the replacement along and drops one that no longer fits', () => {
    const before = 'dat is eigenlijk zo';
    const word = { ...item(before, 'eigenlijk'), fixes: [{ label: 'Weglaten', replacement: '', range: at(before, ' eigenlijk') }] };
    const after = `Ja, ${before}`;
    const [moved] = shiftSuggestions([word], before, after);
    expect(after.slice(moved.fixes![0].range!.from, moved.fixes![0].range!.to)).toBe(' eigenlijk');
    expect(shiftSuggestions([word], before, 'dat iseigenlijk zo')[0]?.fixes ?? []).toEqual([]);
  });
});

describe('following text of an older version', () => {
  const saved = 'kop\n\nregel een fuot\n\nregel twee fuot\n\neinde\n';
  const find = (after: string, needle: string, nth = 0) => {
    const range = createLocator(saved, after)(at(saved, needle, nth));
    return range && [after.slice(range.from, range.to), lineAt(after, range.from)];
  };
  it('follows a line past insertions and deletions above it', () => {
    expect(find(`nieuw\n\nmeer\n\n${saved}`, 'regel twee fuot')).toEqual(['regel twee fuot', 9]);
    expect(find(saved.replace('regel een fuot\n\n', ''), 'regel twee fuot')).toEqual(['regel twee fuot', 3]);
  });
  it('keeps repeated words apart', () => {
    const after = saved.replace('regel een fuot', 'regel een goed');
    expect(find(after, 'fuot', 0)).toBeNull();
    expect(find(after, 'fuot', 1)).toEqual(['fuot', 5]);
  });
  it('finds a word in a line that changed elsewhere, but not the changed line itself', () => {
    const after = saved.replace('regel twee', 'de tweede regel met');
    expect(find(after, 'fuot', 1)).toEqual(['fuot', 5]);
    expect(find(after, 'regel twee fuot')).toBeNull();
  });
  it('works after several separate edits and for removed text', () => {
    const after = saved.replace('kop', 'nieuwe kop').replace('einde', 'slot');
    expect(find(after, 'regel twee fuot')).toEqual(['regel twee fuot', 5]);
    expect(find(after, 'einde')).toBeNull();
    expect(find('', 'kop')).toBeNull();
  });
});

describe('lines', () => {
  it('gives the text of a line without its ending', () => {
    expect(lineRange('a\r\nbc\nd', 1)).toEqual({ from: 0, to: 1 });
    expect(lineRange('a\r\nbc\nd', 2)).toEqual({ from: 3, to: 5 });
    expect(lineRange('a\r\nbc\nd', 3)).toEqual({ from: 6, to: 7 });
    expect(lineRange('a', 2)).toBeNull();
    expect([0, 1, 3, 6].map((offset) => lineAt('a\r\nbc\nd', offset))).toEqual([1, 1, 2, 3]);
  });
});
