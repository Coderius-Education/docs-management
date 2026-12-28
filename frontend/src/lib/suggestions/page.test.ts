import { describe, expect, it } from 'vitest';
import type { LinkIndex } from '../../api/links';
import { checkPage, type PageContext } from './page';

const links: LinkIndex = {
  missing: ['nieuw'],
  sites: [
    {
      site: 'python', label: 'Python', subject: 'informatica', build_id: 1, built_at: null, stale: false,
      pages: [
        { path: '/docs/lussen', title: 'Lussen', kind: 'docs', headings: [['for', 'For', 2]] },
        { path: '/docs/basis/functies', title: 'Functies', kind: 'docs', headings: [] },
      ],
    },
  ],
};
const context: PageContext = { site: 'python', scope: 'docs', path: 'les.mdx', links };
const check = (content: string, extra: Partial<PageContext> = {}) =>
  checkPage(content, { ...context, ...extra }).map((d) => ({
    ...d,
    text: d.range && content.slice(d.range.from, d.range.to),
  }));

describe('links', () => {
  const link = (url: string, extra?: Partial<PageContext>) => check(`Zie [de les](${url}) nu.`, extra);
  it('stays quiet about links that are right or cannot be judged', () => {
    for (const url of [
      'site:python/docs/lussen', 'site:python/docs/lussen/#for', '/docs/lussen', '/python/docs/lussen#for',
      'site:nieuw/docs/x', 'https://example.org/x', './ander.md', '#kop', '/img/a.png', '/docs/a.pdf',
      '/speeltuin', 'mailto:a@b.nl',
    ])
      expect(link(url), url).toEqual([]);
    expect(link('site:python/docs/weg', { links: undefined })).toEqual([]);
    expect(
      link('site:python/docs/weg', { links: { ...links, sites: [{ ...links.sites[0], stale: true }] } }),
    ).toEqual([]);
  });
  it('never calls an unknown page broken', () => {
    const [draft] = link('site:python/docs/weg');
    expect(draft).toMatchObject({
      title: 'Link nog niet te controleren', severity: 'suggestion', text: '[de les](site:python/docs/weg)',
    });
    expect(link('/docs/weg')).toHaveLength(1);
    expect(link('site:python/docs/lussen#nergens')[0].title).toBe('Kopje nog niet te controleren');
    expect(link('site:onbekend/docs/x')[0].severity).toBe('suggestion');
  });
  it('knows pages that are new in the concept', () => {
    const files = ['02-basis/03-weg.mdx', 'map/index.md', 'blok/blok.mdx'];
    for (const url of ['site:python/docs/basis/weg', '/docs/map', '/docs/blok'])
      expect(link(url, { files }), url).toEqual([]);
    expect(link('/docs/basis/anders', { files })).toHaveLength(1);
  });
  it('offers a page with the same name and replaces only the address', () => {
    const content = 'Zie [functies](site:python/docs/functies) nu.';
    const [{ fixes }] = check(content);
    expect(fixes![0].label).toBe('Functies');
    const { range, replacement } = fixes![0];
    expect(content.slice(0, range!.from) + replacement + content.slice(range!.to)).toBe(
      'Zie [functies](site:python/docs/basis/functies) nu.',
    );
  });
  it('blocks only a link the site cannot build', () => {
    expect(link('site:python')[0]).toMatchObject({ severity: 'blocking', title: 'Deze link klopt niet' });
  });
});

describe('syntax, settings and images', () => {
  it('points at the opening tag that is not closed', () => {
    const [draft] = check('---\ntitle: a\n---\n\nTekst\n\n<Tabs>\n\nmeer tekst\n');
    expect(draft).toMatchObject({ source: 'syntax', severity: 'blocking', text: '<Tabs>' });
    expect(draft.message).toContain('</Tabs>');
  });
  it('points at a character MDX does not accept', () => {
    const [draft] = check('Goed.\n\nAls a <3 dan.\n');
    expect(draft.severity).toBe('blocking');
    expect(draft.text).toContain('3 dan.');
    expect(check('Goed.\n\nEen {kapotte uitdrukking hier.\n')[0].severity).toBe('blocking');
  });
  it('points at the setting', () => {
    const [draft] = check('---\ntitle: a\nsidebar_position: x\n---\nTekst\n');
    expect(draft).toMatchObject({
      field: 'sidebar_position', title: 'Volgorde in menu', severity: 'blocking', text: 'sidebar_position: x',
    });
    expect(check('---\nlast_update:\n  date: gisteren\n---\n')[0]).toMatchObject({
      field: 'last_update.date', text: 'last_update:',
    });
  });
  it('points at the YAML line that is wrong', () => {
    const [draft] = check('---\ntitle: a\ndescription: "open\n---\nTekst\n');
    expect(draft).toMatchObject({ source: 'syntax', severity: 'blocking' });
    expect(draft.range).toBeDefined();
  });
  it('points at an image that is not saved', () => {
    const [draft] = check('---\ntitle: a\n---\nTekst ![een kat](blob:abc) hier.\n');
    expect(draft).toMatchObject({ source: 'afbeelding', severity: 'blocking', text: '![een kat](blob:abc)' });
    expect(check('![een kat](/img/a.png)')).toEqual([]);
  });
  it('checks category files as data', () => {
    const metadata = { scope: 'metadata', path: '_category_.json' } as const;
    expect(check('{"label": "eigenlijk"}', metadata)).toEqual([]);
    expect(check('{"label": ', metadata)[0]).toMatchObject({ severity: 'blocking' });
  });
});
