import { describe, expect, it } from 'vitest';
import { splitFrontmatter } from '../frontmatter';
import { parseLesson } from './document';
import { pageProblem, pageTitle, settingAt } from './pageProblem';

function check(content: string) {
  const split = splitFrontmatter(content);
  return pageProblem(content, split, parseLesson(split.body, 'python').error);
}

describe('pageProblem', () => {
  it('counts lines in the full file, page settings included', () => {
    expect(check('---\ntitle: Les\n---\n\nGoed.\n\nEen los <teken\n')?.line).toBe(7);
  });
  it('points at the unreadable page setting', () => {
    const problem = check('---\ntitle: Les\ndescription: "open\n---\nTekst');
    expect(problem?.line).toBeGreaterThanOrEqual(3);
    expect(problem?.message).toContain('instellingen bovenaan');
  });
  it('has nothing to say about a readable page', () => {
    expect(check('---\ntitle: Les\n---\nTekst')).toBeUndefined();
  });
});

describe('pageTitle', () => {
  const tree = (body: string) => parseLesson(body, 'python').tree;
  it('prefers the title setting, then the first heading, then the file name', () => {
    expect(pageTitle({ title: 'Lussen' }, tree('# Kop'), 'a.mdx')).toBe('Lussen');
    expect(pageTitle({}, tree('Intro\n\n# Kop met `code`'), 'a.mdx')).toBe('Kop met code');
    expect(pageTitle({}, tree('## Tussenkop'), 'h1/02-mijn-les.mdx')).toBe('Mijn les');
  });
});

it('knows which setting a place in the frontmatter belongs to', () => {
  const content = '---\ntitle: Les\ntags:\n  - een\n---\n\nnaam: tekst';
  expect(settingAt(content, content.indexOf('Les'))).toBe('title');
  expect(settingAt(content, content.indexOf('een'))).toBe('tags');
  expect(settingAt(content, 0)).toBeUndefined();
});
