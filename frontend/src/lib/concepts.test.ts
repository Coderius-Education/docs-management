import { describe, expect, it } from 'vitest';

import type { ConflictSegment } from '../api/git';
import { applyChoices, checkLabel, meldingenVoor, sortMeldingen } from './concepts';

const segments: ConflictSegment[] = [
  { type: 'text', text: 'Intro.\n' },
  { type: 'conflict', id: '0', base: 'Uitleg.\n', ours: 'Mijn.\n', theirs: 'Hun.\n' },
  { type: 'text', text: 'Slot.\n' },
];

describe('applyChoices', () => {
  it('builds the text from the chosen blocks', () => {
    expect(applyChoices(segments, { '0': 'ours' })).toBe('Intro.\nMijn.\nSlot.\n');
    expect(applyChoices(segments, { '0': 'theirs' })).toBe('Intro.\nHun.\nSlot.\n');
    expect(applyChoices(segments, { '0': 'both' })).toBe('Intro.\nMijn.\nHun.\nSlot.\n');
    expect(applyChoices(segments, { '0': { custom: 'Samen.\n' } })).toBe(
      'Intro.\nSamen.\nSlot.\n',
    );
  });

  it('stays undefined while a block is undecided', () => {
    expect(applyChoices(segments, {})).toBeUndefined();
  });
});

it('gives CI jobs readable names', () => {
  expect(checkLabel('build')).toBe('Eindcontrole');
  expect(checkLabel('site (python)')).toBe('Cursus python bouwen');
  expect(checkLabel('onbekend')).toBe('onbekend');
});

describe('meldingen', () => {
  const m = (level: 'error' | 'warning', path: string | null, check = 'tekst') => ({
    check,
    level,
    title: '',
    message: `${level} ${path}`,
    file: path ? { site: 'python', scope: 'docs' as const, path } : null,
    line: path ? 3 : null,
    page: null,
  });

  it('puts errors before warnings and keeps their order', () => {
    const list = [m('warning', 'a.md'), m('error', null, 'build (python)'), m('error', 'b.md')];
    expect(sortMeldingen(list).map((x) => x.message)).toEqual([
      'error null',
      'error b.md',
      'warning a.md',
    ]);
  });

  it('selects the messages about one file in one site', () => {
    const list = [m('warning', 'a.md'), m('error', 'b.md'), m('error', null)];
    expect(meldingenVoor(list, 'python', 'docs', 'a.md').map((x) => x.message)).toEqual([
      'warning a.md',
    ]);
    expect(meldingenVoor(list, 'web', 'docs', 'a.md')).toEqual([]);
    expect(meldingenVoor(list, 'python', 'pages', 'a.md')).toEqual([]);
  });
});
