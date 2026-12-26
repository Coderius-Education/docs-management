import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import herkomst from './docs/herkomst.json';
import { REGELNAMEN } from './docs/stijl.js';
import { REGEL_TITEL } from '../meldingen';
import { checkStyle } from './style';

const file = 'sites/vak/python/docs/les.mdx';
const found = (content: string, path = file) =>
  checkStyle(content, path).map((d) => [d.rule, content.slice(d.range!.from, d.range!.to)]);
const fixed = (content: string, rule: string) =>
  checkStyle(content, file)
    .filter((d) => d.rule === rule)
    .flatMap((d) => (d.fixes ?? []).map((fix) => ({ replacement: fix.replacement, ...(fix.range ?? d.range!) })))
    .map(({ replacement, from, to }) => content.slice(0, from) + replacement + content.slice(to));

describe('style rules from the docs repo', () => {
  it('uses an unedited copy (change the docs repo, then run `pnpm docs-regels`)', () => {
    for (const [name, { sha256 }] of Object.entries(herkomst.bestanden))
      expect(
        createHash('sha256').update(readFileSync(`src/lib/suggestions/docs/${name}`)).digest('hex'),
        name,
      ).toBe(sha256);
  });

  it('has a readable title for every rule', () => {
    for (const rule of REGELNAMEN) expect(REGEL_TITEL[rule], rule).toBeTruthy();
  });

  it('points at the words, not at the line', () => {
    expect(found('Kop\n\nDat is eigenlijk zo.')).toEqual([['vulwoord', 'eigenlijk']]);
    expect(found('Hier kunt u klikken op uw naam.')).toEqual([['u-vorm', 'uw'], ['u-vorm', 'u']]);
    expect(found('Klaar 🎉 nu')).toEqual([['emoji', '🎉']]);
    expect(found('Heel goed!')).toEqual([['uitroepteken', 'goed!']]);
    expect(found('Dit is BELANGRIJK om')).toEqual([['all-caps', 'BELANGRIJK']]);
    expect(found('Een kop\n\n  Kortom, het werkt.')).toEqual([['lege-overgang', 'Kortom']]);
    expect(found('## Samenvatting\n\nTekst.')).toEqual([['samenvatting', 'Samenvatting']]);
    expect(found('![](/a.png)')).toEqual([['alt-tekst', '![](']]);
  });

  it('points at one place in a paragraph, not at all of it', () => {
    expect(found('Een — twee — drie — vier.')).toEqual([['em-dash', 'drie — vier.']]);
    expect(found('**a** **b** **c** **d** **e** f')).toEqual([['vet-overdaad', '**e**']]);
    expect(found('- Kies a\n- Kies b\n- Kies c')).toEqual([['herhaalde-opening', 'Kies']]);
  });

  it('honours the exceptions of the docs repo', () => {
    expect(found('{/* stijl-uitzondering: vulwoord citaat */}\n\nDat is eigenlijk zo.\n\nEn gewoon zo.')).toEqual([
      ['vulwoord', 'gewoon'],
    ]);
    expect(found('{/* stijl-uitzondering-bestand: vulwoord citaat */}\n\neigenlijk\n\ngewoon')).toEqual([]);
    expect(found('Laat de leerling lezen.')).toEqual([['leerling-vorm', 'de leerling']]);
    expect(found('Laat de leerling lezen.', 'sites/vak/python/docs/voor-de-docent/a.md')).toEqual([]);
    expect(found('Laat de leerling lezen.', 'sites/vak/didactiek/docs/a.md')).toEqual([]);
    expect(found('`eigenlijk` en\n\n```\neigenlijk\n```\n')).toEqual([]);
  });

  it('offers fixes that leave a correct sentence', () => {
    expect(fixed('Hier kunt u klikken.', 'u-vorm')).toEqual(['Hier kun je klikken.']);
    expect(fixed('Als u heeft gekozen.', 'u-vorm')).toEqual(['Als je hebt gekozen.']);
    expect(fixed('Uw naam.', 'u-vorm')).toEqual(['Jouw naam.']);
    expect(fixed('Dat is eigenlijk zo.', 'vulwoord')).toEqual(['Dat is zo.']);
    expect(fixed('Dat is zo eigenlijk.', 'vulwoord')).toEqual(['Dat is zo.']);
    expect(fixed('Eigenlijk is dat zo.', 'vulwoord')).toEqual([]);
    expect(fixed('Goed! Verder.', 'uitroepteken')).toEqual(['Goed. Verder.']);
    expect(fixed('Klaar 🎉 nu', 'emoji')).toEqual(['Klaar nu']);
  });
});
