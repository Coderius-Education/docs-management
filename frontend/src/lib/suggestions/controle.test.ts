import { describe, expect, it } from 'vitest';
import type { CiMelding } from '../../api/git';
import { findingsToDrafts, spellingRule, withoutLiveDoubles } from './controle';
import type { Draft } from './ids';

const saved = '---\ntitle: x\n---\n\nEen lusjee en nog een lusjee.\n\nDat is eigenlijk zo.\n\n```python\nprint(\n```\n';
const finding = (extra: Partial<CiMelding>): CiMelding => ({
  check: 'tekst', level: 'warning', title: 'spelling', message: 'Unknown word (lusjee)',
  file: { site: 'python', scope: 'docs', path: 'a.md' }, line: 5, page: null, ...extra,
});
const place = (content: string, draft: Draft) =>
  draft.range && content.slice(draft.range.from, draft.range.to);

describe('findings of the check', () => {
  it('uses the column to find the right one of two equal words', () => {
    const [draft] = findingsToDrafts([finding({ column: 23 })], saved, saved);
    expect(draft).toMatchObject({ title: 'Onbekend woord: lusjee', severity: 'suggestion' });
    expect(draft.range!.from).toBe(saved.lastIndexOf('lusjee'));
  });

  it('finds the word on the line without a column or with a wrong one', () => {
    for (const column of [undefined, null, 2])
      expect(findingsToDrafts([finding({ column })], saved, saved)[0].range!.from).toBe(
        saved.indexOf('lusjee'),
      );
  });

  it('gives no place when the line does not hold the word', () => {
    expect(findingsToDrafts([finding({ line: 7 })], saved, saved)[0].range).toBeUndefined();
    expect(findingsToDrafts([finding({ line: 99 })], saved, saved)[0].range).toBeUndefined();
    expect(findingsToDrafts([finding({})], undefined, saved)[0].range).toBeUndefined();
  });

  it('never shows a rule id', () => {
    const drafts = findingsToDrafts(
      [
        finding({ title: 'vulwoord', message: 'vulwoord "eigenlijk"', line: 7 }),
        finding({ check: 'python', title: '', message: 'SyntaxError', line: 10 }),
        finding({ check: 'python', title: 'blok-fout', message: 'x', line: 10 }),
        finding({ check: 'python', title: 'Codeblok werkt niet', message: 'x', line: 10 }),
      ],
      saved,
      saved,
    );
    expect(drafts.map((d) => d.title)).toEqual([
      'Vulwoord', 'Python-codeblokken', 'Python-codeblokken', 'Codeblok werkt niet',
    ]);
  });

  it('only calls it blocking when the failed check stops publishing', () => {
    const severity = (check: string, level: CiMelding['level']) =>
      findingsToDrafts([finding({ check, level, line: 10, title: 'u-vorm' })], saved, saved)[0].severity;
    expect(severity('tekst', 'error')).toBe('suggestion');
    expect(severity('python', 'error')).toBe('blocking');
    expect(severity('python', 'warning')).toBe('suggestion');
  });

  it('moves along with text added above it', () => {
    const now = saved.replace('Een lusjee', 'Nieuwe zin.\n\nEen lusjee');
    const drafts = findingsToDrafts(
      [finding({ column: 23 }), finding({ check: 'python', level: 'error', line: 10 })],
      saved,
      now,
    );
    expect(drafts[0].range!.from).toBe(now.lastIndexOf('lusjee'));
    expect(place(now, drafts[1])).toBe('print(');
  });

  it('drops a solved text finding and marks another one as outdated', () => {
    const now = saved.replaceAll('lusjee', 'lusje').replace('print(', 'print()');
    const drafts = findingsToDrafts(
      [finding({ column: 23 }), finding({ check: 'python', level: 'error', line: 10 })],
      saved,
      now,
    );
    expect(drafts).toHaveLength(1);
    expect(drafts[0]).toMatchObject({ outdated: true, severity: 'suggestion' });
    expect(drafts[0].range).toBeUndefined();
  });
});

describe('merging live checks and the check', () => {
  const live = (rule: string, needle: string): Draft => ({
    source: 'stijl', severity: 'suggestion', title: '', message: '', rule,
    range: { from: saved.indexOf(needle), to: saved.indexOf(needle) + needle.length },
  });
  const drafts = findingsToDrafts(
    [
      finding({ column: 5 }),
      finding({ title: 'vulwoord', message: 'vulwoord "eigenlijk"', line: 7 }),
      finding({ check: 'python', title: '', message: 'SyntaxError', line: 10 }),
    ],
    saved,
    saved,
  );
  it('lets the live check win from the same finding', () => {
    const rest = withoutLiveDoubles(
      saved, [live(spellingRule('lusjee'), 'lusjee'), live('vulwoord', 'eigenlijk')], drafts,
    );
    expect(rest.map((d) => d.rule)).toEqual(['controle:python']);
  });
  it('keeps the same rule in another paragraph, and another rule on the same line', () => {
    expect(withoutLiveDoubles(saved, [live('vulwoord', 'Een')], drafts)).toHaveLength(3);
    expect(withoutLiveDoubles(saved, [live('passief', 'eigenlijk')], drafts)).toHaveLength(3);
  });
  it('counts an unreadable page once, not again for the build that stops there', () => {
    const build = (line: number) =>
      findingsToDrafts([finding({ check: 'build (python)', level: 'error', title: 'Bouwen mislukt', line })], saved, saved);
    const syntax = { ...live('mdx', 'print('), source: 'syntax' as const };
    expect(withoutLiveDoubles(saved, [syntax], build(10))).toHaveLength(0);
    expect(withoutLiveDoubles(saved, [syntax], build(5))).toHaveLength(1);
  });
});
