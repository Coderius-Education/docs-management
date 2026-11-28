import { describe, expect, it } from 'vitest';

import type { TreeItem } from '../../api/types';
import { lessonsInside, moveDetails } from './fileOps';

const blob = (path: string): TreeItem => ({ path, type: 'blob', sha: path });
const dir = (path: string): TreeItem => ({ path, type: 'tree', sha: path });

const tree: TreeItem[] = [
  blob('intro.md'),
  dir('unit'),
  blob('unit/_category_.json'),
  blob('unit/01-lijsten.mdx'),
  blob('unit/02-lussen.md'),
  dir('unit/sub'),
  blob('unit/sub/extra.md'),
  dir('unit2'),
  blob('unit2/andere.md'),
];

describe('moveDetails', () => {
  it('keeps the number prefix and extension of a renamed lesson', () => {
    expect(moveDetails({ kind: 'page', path: 'unit/01-lijsten.mdx' }, 'Werken met lijsten', 'unit', tree)).toEqual({
      path: 'unit/01-werken-met-lijsten.mdx',
      error: '',
    });
  });

  it('moves a lesson to another folder under its own name', () => {
    expect(moveDetails({ kind: 'page', path: 'unit/02-lussen.md' }, 'Lussen', 'unit2', tree).path).toBe(
      'unit2/02-lussen.md',
    );
  });

  it('keeps the number prefix of a renamed folder', () => {
    const t = [dir('03-basis'), blob('03-basis/les.md')];
    expect(moveDetails({ kind: 'folder', path: '03-basis' }, 'Grondbeginselen', '', t)).toEqual({
      path: '03-grondbeginselen',
      error: '',
    });
  });

  it('refuses a name that is taken by a lesson or a folder', () => {
    expect(moveDetails({ kind: 'page', path: 'unit2/andere.md' }, 'Lussen', 'unit', tree).error).toBe('');
    expect(moveDetails({ kind: 'page', path: 'intro.md' }, 'Andere', 'unit2', tree).error).toMatch(/bestaat al/);
    expect(moveDetails({ kind: 'folder', path: 'unit' }, 'Unit2', '', tree).error).toMatch(/bestaat al/);
  });

  it('refuses moving a folder into itself', () => {
    expect(moveDetails({ kind: 'folder', path: 'unit' }, 'Unit', 'unit/sub', tree).error).toMatch(/in zichzelf/);
  });

  it('asks for a change when nothing changes', () => {
    expect(moveDetails({ kind: 'page', path: 'intro.md' }, 'Intro', '', tree).error).toMatch(/andere naam/);
  });

  it('asks for a name with letters or digits', () => {
    expect(moveDetails({ kind: 'page', path: 'intro.md' }, '  !! ', '', tree).error).toMatch(/letters of cijfers/);
  });

  it('refuses a parent folder that does not exist', () => {
    expect(moveDetails({ kind: 'page', path: 'intro.md' }, 'Intro', 'weg', tree).error).toMatch(/bestaande/);
  });
});

describe('lessonsInside', () => {
  it('counts lessons in a folder and its subfolders, not lookalikes', () => {
    expect(lessonsInside('unit', tree)).toBe(3);
  });
});
