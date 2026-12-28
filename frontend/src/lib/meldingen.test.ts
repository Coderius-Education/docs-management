import { describe, expect, it } from 'vitest';

import type { CiMelding } from '../api/git';
import { blokkerendeChecks, editorLink, meldingTitel, REGEL_TITEL, todoGroups } from './meldingen';

const melding = (over: Partial<CiMelding> = {}): CiMelding => ({
  check: 'tekst',
  level: 'error',
  title: 'u-vorm',
  message: '"u": spreek de lezer aan met "je"',
  file: { site: 'python', scope: 'docs', path: '01-basis/02-lussen.md' },
  line: 14,
  page: null,
  ...over,
});

describe('meldingTitel', () => {
  it('never shows a rule id, also not one we do not know', () => {
    for (const id of Object.keys(REGEL_TITEL))
      expect(meldingTitel({ title: id, check: 'tekst' })).not.toBe(id);
    expect(meldingTitel({ title: 'nieuwe-regel', check: 'tekst' })).toBe('Spelling en schrijfstijl');
    expect(meldingTitel({ title: '', check: 'cross-links' })).toBe('Links tussen cursussen');
  });

  it('keeps a title that is already a sentence', () => {
    expect(meldingTitel({ title: 'Kapotte link', check: 'x' })).toBe('Kapotte link');
    expect(meldingTitel({ title: 'link naar web', check: 'x' })).toBe('Link naar web');
  });
});

it('reads the failed jobs from the reason of the server', () => {
  expect(blokkerendeChecks('Controle mislukt: build (python), test.')).toEqual([
    'build (python)',
    'test',
  ]);
  expect(blokkerendeChecks('Wordt nog gecontroleerd…')).toEqual([]);
  expect(blokkerendeChecks(null)).toEqual([]);
});

it('links to the line in the editor', () => {
  expect(editorLink(melding(), 'concept/python-1')).toBe(
    '/sites/python/edit?path=01-basis%2F02-lussen.md&ref=concept%2Fpython-1&scope=docs&regel=14',
  );
  expect(editorLink(melding({ line: null }), 'b')).not.toContain('regel');
  expect(editorLink(melding({ file: null }), 'b')).toBeNull();
});

describe('todoGroups', () => {
  it('only calls an error blocking when the server names its check', () => {
    const list = [melding(), melding({ check: 'build (python)', file: null, line: null, page: '/python/docs/intro' })];
    const blocked = todoGroups(list, 'b', 'Controle mislukt: build (python).');
    expect(blocked.map((g) => [g.title, g.items[0].blocking])).toEqual([
      ['Intro', true],
      ['Lussen', false],
    ]);
    expect(todoGroups(list, 'b', null).flatMap((g) => g.items).some((i) => i.blocking)).toBe(false);
  });

  it('follows the server on whether text findings block', () => {
    const blocking = (reason: string | null) =>
      todoGroups([melding()], 'b', reason).flatMap((g) => g.items.map((i) => i.blocking));
    expect(blocking(null)).toEqual([false]);
    expect(blocking('Controle mislukt: tekst.')).toEqual([true]);
    expect(blocking('Controle mislukt: test.').filter(Boolean)).toHaveLength(1);
    expect(todoGroups([melding()], 'b', 'Controle mislukt: test.')[0].items[0].title).toBe(
      'Niet gelukt: Automatische tests',
    );
  });

  it('groups by page and keeps findings without a file', () => {
    const groups = todoGroups(
      [
        melding({ level: 'warning', title: 'lange-zin' }),
        melding({ file: null, line: null, message: 'Los' }),
        melding(),
        melding({ file: { site: 'web', scope: 'docs', path: '01-basis/02-lussen.md' } }),
      ],
      'b',
      null,
    );
    expect(groups.map((g) => [g.detail, g.items.length])).toEqual([
      ['python / 01-basis/02-lussen.md', 2],
      [null, 1],
      ['web / 01-basis/02-lussen.md', 1],
    ]);
  });

  it('says in Dutch which word is unknown', () => {
    const spelling = melding({ title: 'spelling', message: 'Unknown word (lusjee)' });
    expect(todoGroups([spelling], 'b', null)[0].items[0].message).toBe('"lusjee" staat niet in de woordenlijst.');
  });

  it('names a failed check that explains nothing', () => {
    const names = (reason: string) => todoGroups([], 'b', reason).flatMap((g) => g.items.map((i) => i.title));
    expect(names('Controle mislukt: build, test.')).toEqual(['Niet gelukt: Automatische tests']);
    expect(names('Controle mislukt: build.')).toEqual(['Niet gelukt: Eindcontrole']);
  });
});
