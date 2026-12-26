import { describe, expect, it } from 'vitest';
import { ignoreKey, withIds, type Draft } from './ids';
import { ignoredStorageKey, readIgnored, writeIgnored } from './ignored';

const draft = (content: string, needle: string, extra: Partial<Draft> = {}): Draft => ({
  source: 'stijl', severity: 'suggestion', title: '', message: '', rule: 'vulwoord',
  range: { from: content.indexOf(needle), to: content.indexOf(needle) + needle.length },
  ...extra,
});

describe('ids and ignoring', () => {
  const text = 'Een lange eerste alinea.\n\nDat is eigenlijk gewoon zo in deze les.';
  it('keeps the id while the text around it stays the same', () => {
    const later = `Nieuwe zin. ${text} En meer.`;
    const [a] = withIds(text, [draft(text, 'eigenlijk')]);
    const [b] = withIds(later, [draft(later, 'eigenlijk')]);
    expect(b.id).toBe(a.id);
    const other = text.replace('Dat is', 'Dat was');
    expect(withIds(other, [draft(other, 'eigenlijk')])[0].id).not.toBe(a.id);
  });
  it('gives equal places their own id', () => {
    const items = withIds(text, [draft(text, 'gewoon'), draft(text, 'gewoon')]);
    expect(new Set(items.map((i) => i.id)).size).toBe(2);
  });
  it('ignores a word on the whole page and a style rule only in its own text', () => {
    const word = { source: 'spelling', rule: 'spelling:zo' } as const;
    expect(ignoreKey(text, draft(text, 'zo', word))).toBe(ignoreKey('zo', draft('zo', 'zo', word)));
    expect(ignoreKey(text, draft(text, 'gewoon'))).not.toBe(ignoreKey('gewoon', draft('gewoon', 'gewoon')));
  });
  it('remembers per user and page, and survives broken storage', () => {
    const data = new Map<string, string>();
    const storage = {
      getItem: (key: string) => data.get(key) ?? null,
      setItem: (key: string, value: string) => void data.set(key, value),
      removeItem: (key: string) => void data.delete(key),
    };
    const key = ignoredStorageKey('docent', 'python', 'a.md');
    writeIgnored(storage, key, ['x']);
    expect(readIgnored(storage, key)).toEqual(['x']);
    expect(readIgnored(storage, ignoredStorageKey('ander', 'python', 'a.md'))).toEqual([]);
    writeIgnored(storage, key, []);
    expect(data.size).toBe(0);
    data.set(key, '{kapot');
    expect(readIgnored(storage, key)).toEqual([]);
    const full = { ...storage, setItem: () => { throw new Error('vol'); } };
    expect(() => writeIgnored(full, key, ['x'])).not.toThrow();
  });
});
