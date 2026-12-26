import { controleer, REGELS, type Treffer } from './docs/stijl.js';
import type { Draft } from './ids';
import type { SuggestionFix, TextRange } from './types';

// `controleer` knows the exceptions but only returns line numbers. The place
// travels along in `bericht`, so those rules stay in one file: the docs repo's.
interface Place {
  index: number;
  length: number;
  text: string;
}
for (const rule of REGELS) {
  const search = rule.zoek;
  rule.zoek = function* (text) {
    for (const hit of search(text))
      yield {
        ...hit,
        bericht: {
          index: hit.index,
          length: hit.lengte ?? 0,
          text: hit.bericht,
        } satisfies Place as unknown as string,
      } as Treffer;
  };
}

interface Wording {
  title: string;
  message: (found: string, original: string) => string;
}
const say = (message: string) => () => message;

export const styleWording: Record<string, Wording> = {
  emoji: {
    title: 'Emoji in de tekst',
    message: say('Emoji leiden af van de uitleg. Alleen ✓, ⚠ en pijlen horen in een les.'),
  },
  'u-vorm': {
    title: 'Schrijf je en jouw',
    message: say('In de lessen spreken we de lezer aan met je en jouw, niet met u en uw.'),
  },
  uitroepteken: {
    title: 'Uitroepteken',
    message: say('Een punt leest rustiger dan een uitroepteken.'),
  },
  'all-caps': {
    title: 'Woord in hoofdletters',
    message: say(
      'Een heel woord in hoofdletters leest als schreeuwen. Gebruik kleine letters, of maak het woord vet.',
    ),
  },
  'alt-tekst': {
    title: 'Afbeelding zonder beschrijving',
    message: say(
      'Beschrijf in een paar woorden wat er te zien is, voor wie de afbeelding niet kan zien.',
    ),
  },
  vulwoord: {
    title: 'Vulwoord',
    message: (found) =>
      `De zin zegt hetzelfde zonder "${found}". Voor wie het lastig vindt, klinkt zo'n woord alsof het makkelijk had moeten zijn.`,
  },
  superlatief: {
    title: 'Groot woord',
    message: (found) => `"${found}" overtuigt minder dan een goed voorbeeld. Laat het weg of wees concreet.`,
  },
  'formulaire-opener': {
    title: 'Begin met de inhoud',
    message: (found) => `"${found}" stelt de uitleg uit. Begin meteen met waar het over gaat.`,
  },
  'lege-overgang': {
    title: 'Lege overgang',
    message: (found) => `"${found}" voegt hier niets toe. De zin kan zonder.`,
  },
  'engels-opvulling': {
    title: 'Engels woord',
    message: (found) => `Schrijf "${found}" in het Nederlands, of laat het weg.`,
  },
  passief: {
    title: 'Lijdende vorm',
    message: (found) => `Met "${found}" blijft onduidelijk wie iets doet. Schrijf wie het doet, bijvoorbeeld met je.`,
  },
  'em-dash': {
    title: 'Veel gedachtestreepjes',
    message: say('Deze alinea heeft drie of meer gedachtestreepjes. Maak er losse zinnen van.'),
  },
  'vet-overdaad': {
    title: 'Veel vetgedrukte tekst',
    message: say('Deze alinea heeft vijf of meer vette stukken. Dan valt niets meer op; kies de belangrijkste.'),
  },
  'lange-zin': {
    title: 'Lange zin',
    message: (_found, original) => `Dit is een ${original}. Knip hem in tweeën.`,
  },
  'herhaalde-opening': {
    title: 'Steeds hetzelfde begin',
    message: (found) => `Drie regels op rij beginnen met "${found}". Wissel af.`,
  },
  samenvatting: {
    title: 'Samenvatting aan het eind',
    message: say('De leerling heeft dit net gelezen. Laat de samenvatting weg of eindig met een opdracht.'),
  },
  'leerling-vorm': {
    title: 'Schrijf je en jouw',
    message: say('Spreek de lezer aan met je, in plaats van over "de leerling" te schrijven.'),
  },
};

/** Also for findings of the check, which carry the rule's name as title. */
export function styleTitle(rule: string): string | undefined {
  return styleWording[rule]?.title;
}

const trimmed = (content: string, from: number, to: number): TextRange => {
  while (from < to && /\s/.test(content[from])) from++;
  while (to > from && /\s/.test(content[to - 1])) to--;
  return { from, to };
};

/** From `from`, the match with the given number (0 is the first). */
function nth(content: string, pattern: RegExp, from: number, to: number, n: number): TextRange | null {
  const match = [...content.slice(from, to).matchAll(pattern)][n];
  return match ? { from: from + match.index, to: from + match.index + match[0].length } : null;
}

/**
 * The words to underline. Rules report a paragraph or only a starting point;
 * a whole paragraph underlined is not calm, so those point at the first place
 * that is one too many.
 */
function placeOf(content: string, rule: string, { index, length }: Place): TextRange {
  const end = index + length;
  const wide = { from: index, to: end };
  switch (rule) {
    case 'emoji':
      return { from: index, to: index + String.fromCodePoint(content.codePointAt(index)!).length };
    case 'u-vorm':
      return (
        nth(content, /(?<![\p{L}\d_-])[Uu]w?(?![\p{L}\d_-])/gu, index, index + 60, 0) ?? {
          from: index,
          to: index + 1,
        }
      );
    case 'all-caps':
      return nth(content, /[A-Z]+/g, index, index + 80, 0)!;
    case 'uitroepteken': {
      let from = index;
      while (from > 0 && /[\p{L}\d]/u.test(content[from - 1])) from--;
      return { from, to: end };
    }
    case 'em-dash': {
      // With the words next to it: a dash alone is hard to see and to click.
      const dash = nth(content, /—/g, index, end, 2);
      if (!dash) return trimmed(content, index, end);
      return {
        from: dash.from - content.slice(index, dash.from).match(/[^\s—]*\s?$/)![0].length,
        to: dash.to + content.slice(dash.to, end).match(/^\s?[^\s—]*/)![0].length,
      };
    }
    case 'vet-overdaad':
      return nth(content, /\*\*[^*\n]+\*\*/g, index, end, 4) ?? trimmed(content, index, end);
    case 'herhaalde-opening':
      return nth(content, /(?<=^[ \t]*(?:[-*][ \t]+)?)\w+/gm, index, end, 2) ?? trimmed(content, index, end);
    case 'samenvatting': {
      const heading = nth(content, /(?<=#\s+)[^\s#][^\n]*/g, index, end, 0);
      return heading ?? trimmed(content, index, end);
    }
    default:
      return trimmed(content, wide.from, wide.to);
  }
}

/** The verb goes along when it comes first: "kunt u" becomes "kun je". */
const BEFORE_JE: Record<string, string> = {
  kunt: 'kun', kan: 'kan', kon: 'kon', heeft: 'heb', hebt: 'heb', had: 'had', bent: 'ben',
  was: 'was', moet: 'moet', wilt: 'wil', wil: 'wil', ziet: 'zie', krijgt: 'krijg', gaat: 'ga',
  doet: 'doe', maakt: 'maak', vindt: 'vind', weet: 'weet', mag: 'mag', zult: 'zul', zou: 'zou',
};
const AFTER_JE: Record<string, string> = { heeft: 'hebt' };
const sameCase = (example: string, word: string) =>
  /^\p{Lu}/u.test(example) ? word[0].toUpperCase() + word.slice(1) : word;

function politeFix(content: string, range: TextRange): SuggestionFix[] {
  const found = content.slice(range.from, range.to);
  if (/^uw$/i.test(found)) {
    const word = sameCase(found, 'jouw');
    return [{ label: word, replacement: word }];
  }
  const before = content.slice(0, range.from).match(/([A-Za-z]+)([ \t]+)$/);
  const after = content.slice(range.to).match(/^([ \t]+)([A-Za-z]+)/);
  const first = before && BEFORE_JE[before[1].toLowerCase()];
  const second = after && BEFORE_JE[after[2].toLowerCase()];
  if (first && second) return [];
  if (first) {
    const text = `${sameCase(before[1], first)}${before[2]}je`;
    return [
      { label: text, replacement: text, range: { from: range.from - before[0].length, to: range.to } },
    ];
  }
  if (second) {
    const text = `${sameCase(found, 'je')}${after[1]}${AFTER_JE[after[2].toLowerCase()] ?? after[2]}`;
    return [{ label: text, replacement: text, range: { from: range.from, to: range.to + after[0].length } }];
  }
  return [];
}

/** Leaves a word out with one of the spaces around it; not at the start of a sentence. */
function dropWord(content: string, range: TextRange): SuggestionFix[] {
  const before = content[range.from - 1];
  if (before !== ' ' || !/[\p{Ll},;:)]\s$/u.test(content.slice(range.from - 2, range.from))) return [];
  return [
    { label: 'Weglaten', replacement: '', range: { from: range.from - 1, to: range.to } },
  ];
}

function fixesFor(content: string, rule: string, range: TextRange): SuggestionFix[] {
  const found = content.slice(range.from, range.to);
  switch (rule) {
    case 'u-vorm':
      return politeFix(content, range);
    case 'uitroepteken':
      return [
        { label: `${found.slice(0, -1)}.`, replacement: '.', range: { from: range.to - 1, to: range.to } },
      ];
    case 'all-caps':
      return [{ label: found.toLowerCase(), replacement: found.toLowerCase() }];
    case 'emoji': {
      // The variation selector and the space in front go along.
      let { from, to } = range;
      while (content[to] === '\uFE0F' || content[to] === '\u200D') to++;
      if (content[from - 1] === ' ') from--;
      return [{ label: 'Weglaten', replacement: '', range: { from, to } }];
    }
    case 'vulwoord':
      return dropWord(content, range);
    default:
      return [];
  }
}

/** The docs repo's style rules, with the place in the text. `file` as in that repo. */
export function checkStyle(content: string, file: string): Draft[] {
  return controleer(content, { bestand: file }).map(({ naam, bericht }) => {
    const place = bericht as unknown as Place;
    const range = placeOf(content, naam, place);
    const fixes = fixesFor(content, naam, range);
    const found = content.slice(range.from, range.to);
    const wording = styleWording[naam];
    return {
      source: 'stijl',
      severity: 'suggestion',
      rule: naam,
      title: wording?.title ?? 'Schrijfstijl',
      message: wording?.message(found, place.text) ?? `${place.text[0].toUpperCase()}${place.text.slice(1)}.`,
      range,
      ...(fixes.length > 0 && { fixes }),
    };
  });
}
