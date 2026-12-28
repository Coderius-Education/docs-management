// Spelling as `cspell` checks it in the docs repo: the same dictionaries, word
// list and ignore patterns (docs/cspell.json), without cspell itself, which
// needs Node. The splitting rules follow cspell-lib's lineValidatorFactory and
// wordSplitter. README ("Suggesties in de tekst") lists the known differences.
import {
  mapDictionaryInformationToWeightMap,
  parseDictionary,
  suggestionCollector,
  type ITrie,
} from 'cspell-trie-lib';
import type { TextRange } from './types';

export interface UnknownWord extends TextRange {
  word: string;
}

const MIN_LENGTH = 4;

/** cspell's own ignore patterns for Markdown and MDX, on top of cspell.json. */
const STANDARD_IGNORE = [
  /(\bc?spell(?:-?checker)?::?)\s*disable(?!-line|-next)\b(?!-)[\s\S]*?((?:\1\s*enable\b)|$)/gi,
  /^.*\bc?spell(?:-?checker)?::?\s*disable-line\b.*/gim,
  /\bc?spell(?:-?checker)?::?\s*disable-next\b.*\s\s?.*/gi,
  /\bc?spell(?:-?checker)?::?\s*(ignoreRegExp|word|ignore).*/gim,
  /(?:https?|ftp):\/\/[^\s"]+/gi,
  /<?\b[\w.\-+]{1,128}@\w{1,63}(\.\w{1,63}){1,4}\b>?/gi,
  /\b(?![a-f]+\b)(?:0x)?[0-9a-f]{7,}\b/gi,
  /\[[0-9a-f]{7,}\]/gi,
  /\b0x[0-9a-f_]+n?\b/gi,
  /#[0-9a-f]{3,8}\b/gi,
  /\bsha\d+-[a-z0-9+/]{25,}={0,3}/gi,
  /\bU\+[0-9a-f]{4,5}(?:-[0-9a-f]{4,5})?/gi,
  /\b[0-9a-fx]{8}-[0-9a-fx]{4}-[0-9a-fx]{4}-[0-9a-fx]{4}-[0-9a-fx]{12}\b/gi,
  /(?<=\])\[[-\w.`'"*&;#@ ]+\]/g,
  /\[[-\w.`'"*&;#@ ]+\]:( [^\s]*)?/g,
  /(?<=\]\()[^)\s]+/g,
  /&[a-z]+;/g,
  /\\x[a-f0-9]{2}/gi,
  /\\u[a-f0-9]{4}/gi,
];

/** Turns cspell.json's `"/…/g"` strings into regular expressions. */
export function ignorePatterns(config: { ignoreRegExpList: string[] }): RegExp[] {
  return [
    ...config.ignoreRegExpList.map((entry) => {
      const [, source, flags] = entry.match(/^\/([\s\S]*)\/([gimuy]*)$/)!;
      return new RegExp(source, flags.includes('g') ? flags : `${flags}g`);
    }),
    ...STANDARD_IGNORE,
  ];
}

/** Blanks out everything that is not checked, keeping every offset. */
function mask(text: string, patterns: RegExp[]): string {
  // cspell looks for every pattern in the original text, so one match cannot
  // hide the start of another.
  const chars = text.split('');
  for (const pattern of patterns)
    for (const match of text.matchAll(pattern))
      for (let i = match.index; i < match.index + match[0].length; i++)
        if (chars[i] !== '\n') chars[i] = ' ';
  return chars.join('');
}

/** `{/* cspell:ignore Szeminska *​/}` in the page itself. */
function pageWords(text: string): Set<string> {
  const words = new Set<string>();
  for (const [, list] of text.matchAll(
    /\bc?spell(?:-?checker)?::?\s*(?:ignore|words?)\b:?(.*)/gi,
  ))
    for (const word of list.match(/[\p{L}\p{M}'’-]+/gu) ?? []) words.add(word.toLowerCase());
  return words;
}

const POSSIBLE_WORD = /[\p{L}\w'’`.+\u00AD-](?:(?:\\(?=[']))?[\p{L}\p{M}\w'’`.+\u00AD-])*/gu;
const WORD = /\p{L}\p{M}?(?:(?:\\?['’])?\p{L}\p{M}?)*/gu;
const CAMEL =
  /(?<=\p{Ll}\p{M}?)(?=\p{Lu})|(?<=\p{Lu}\p{M}?)(?=\p{Lu}\p{M}?\p{Ll})(?!\p{Lu}\p{M}?(?:s|ing|ies|es|ings|ed|ning)(?!\p{Ll}))|\u00AD/gu;
const CAPS_WITH_SUFFIX = /^([\p{Lu}\p{M}]{2,})['’]?(?:s|ing|ies|es|ings|ize|ed|ning)$/u;
const BREAKS = [
  /(?<=\p{Ll}\p{M}?)(?=\p{Lu})/gu,
  /(?<=\p{Lu}\p{M}?)(?=\p{Lu}\p{M}?\p{Ll})/gu,
  /(?<=\p{Lu}\p{M}?\p{Lu}\p{M}?)(?=\p{Ll})/gu, // ATmega: AT|mega
  /[-+_’'`.\s]/g,
  /\d+/g,
  /(?<=(?:\p{Lu}\p{M}?){2})['’]?(?:s|d|ings?|ies|e[ds]?|ning|th|nth)(?!\p{Ll})/gu,
];
const NO_WORD = /^[-.+\d_eE'’`\\\s\u00AD]*$/;
const MAX_BREAKS = 40;
/** One letter over and over ("aaaa"), as cspell skips it. */
const REPEATED = /^(\p{L})\1{3,}$/u;

/** Swapped and doubled letters are the usual slips, so they weigh less. */
function typingSlip(typed: string, found: string): number {
  const a = typed.toLowerCase();
  const b = found.replace(/^~/, '').toLowerCase();
  const sorted = (word: string) => [...word].sort().join('');
  const single = (word: string) => word.replace(/(\p{L})\1+/gu, '$1');
  return sorted(a) === sorted(b) || single(a) === single(b) ? 60 : 0;
}

const D_OR_T = /^(.*[^dt])([dt]{1,2})$/;
const FINAL_D_OR_T = ['d', 't', 'dt'];

/**
 * A wrong final d, t or dt is the usual slip in Dutch, so it goes before every
 * other edit; a doubled vowel can cost less than nothing. A letter typed twice comes first, then an ending of the same length.
 */
function endingCost(typed: string, ending: string): number {
  if (typed === ending + ending) return -50;
  return typed.length === ending.length ? -40 : -30;
}

export class Speller {
  private known = new Map<string, boolean>();
  private dictionaries: ITrie[];

  /** `dutch` holds the Dutch and own words; their replacements come first. */
  constructor(
    private dutch: ITrie[],
    private other: ITrie[],
    private patterns: RegExp[],
    private weights?: ReturnType<typeof mapDictionaryInformationToWeightMap>,
  ) {
    this.dictionaries = [...dutch, ...other];
  }

  has(word: string): boolean {
    let found = this.known.get(word);
    if (found === undefined) {
      found = this.lookup(word);
      this.known.set(word, found);
    }
    return found;
  }

  private lookup(raw: string): boolean {
    const word = raw.replaceAll('\\', '').replaceAll('’', "'").normalize('NFC');
    const lower = word.toLowerCase();
    return this.dictionaries.some(
      (trie) =>
        trie.findWord(word, { caseSensitive: false }).found !== false ||
        (lower !== word && trie.findWord(lower, { caseSensitive: false }).found !== false),
    );
  }

  /** Whether a word is right, in one piece or as camelCase parts. */
  private partsOf(word: string, from: number): UnknownWord[] {
    if (this.fine(word)) return [];
    const unknown: UnknownWord[] = [];
    let at = 0;
    for (const end of [...[...word.matchAll(CAMEL)].map((m) => m.index), word.length]) {
      const part = word.slice(at, end).replace(/^\u00AD/, '');
      const start = end - part.length;
      if (part.length >= MIN_LENGTH && !this.fine(part) && !REPEATED.test(part))
        unknown.push({ word: part, from: from + start, to: from + end });
      at = end;
    }
    return unknown;
  }

  private fine(word: string): boolean {
    if (this.has(word)) return true;
    const caps = word.match(CAPS_WITH_SUFFIX)?.[1];
    return !!caps && (caps.length < MIN_LENGTH || this.has(caps));
  }

  /** Splits differently when that leaves fewer unknown words, as cspell does. */
  private resplit(text: string, from: number, unknown: UnknownWord[]): UnknownWord[] {
    const cuts = new Set([0, text.length]);
    for (const pattern of BREAKS)
      for (const match of text.matchAll(pattern)) {
        cuts.add(match.index);
        cuts.add(match.index + match[0].length);
      }
    if (cuts.size > MAX_BREAKS) return unknown;
    const points = [...cuts].sort((a, b) => a - b);
    // Cheapest way from each point to the end; the cost is the unknown letters.
    const best: { cost: number; words: UnknownWord[] }[] = [];
    best[points.length - 1] = { cost: 0, words: [] };
    for (let i = points.length - 2; i >= 0; i--)
      for (let j = points.length - 1; j > i; j--) {
        const part = text.slice(points[i], points[j]);
        const alone =
          !/\p{L}$/u.test(text.slice(0, points[i])) && !/^\p{L}/u.test(text.slice(points[j]));
        const right =
          NO_WORD.test(part) || (part.length < MIN_LENGTH && alone) || this.fine(part);
        const cost = best[j].cost + (right ? 0 : part.length);
        if (!best[i] || cost < best[i].cost)
          best[i] = {
            cost,
            words: right
              ? best[j].words
              : [{ word: part, from: from + points[i], to: from + points[j] }, ...best[j].words],
          };
      }
    const words = best[0].words.filter((w) => w.word.length >= 3 || /[^\x00-\x7F]/.test(w.word));
    return words.length < unknown.length ? words : unknown;
  }

  check(text: string): UnknownWord[] {
    const ignored = pageWords(text);
    const found: UnknownWord[] = [];
    for (const match of mask(text, this.patterns).matchAll(POSSIBLE_WORD)) {
      const possible = match[0];
      const unknown: UnknownWord[] = [];
      for (const word of possible.matchAll(WORD))
        if (word[0].length >= MIN_LENGTH)
          unknown.push(...this.partsOf(word[0], match.index + word.index));
      if (!unknown.length) continue;
      for (const item of this.resplit(possible, match.index, unknown))
        if (!ignored.has(item.word.toLowerCase())) found.push(item);
    }
    return found;
  }

  /** The same word with another d, t or dt at the end, as far as that is Dutch. */
  private otherEndings(word: string): { word: string; cost: number }[] {
    const [, stem, typed] = word.toLowerCase().match(D_OR_T) ?? [];
    if (!stem) return [];
    return FINAL_D_OR_T.filter(
      (ending) =>
        ending !== typed &&
        this.dutch.some((trie) => trie.findWord(stem + ending, { caseSensitive: false }).found !== false),
    ).map((ending) => ({ word: stem + ending, cost: endingCost(typed, ending) }));
  }

  /** Words that look like this one, best first. */
  suggest(word: string, limit = 4): string[] {
    const clean = word.replaceAll('’', "'").normalize('NFC');
    const near = (tries: ITrie[], penalty: number) => {
      const collector = suggestionCollector(clean, {
        numSuggestions: 12,
        changeLimit: 3,
        ignoreCase: true,
        timeout: 300,
        ...(this.weights && { weightMap: this.weights }),
      });
      for (const trie of tries) trie.genSuggestions(collector);
      return collector.suggestions.map(({ word: found, cost }) => ({
        word: found.replace(/^~/, ''),
        cost: cost + penalty - typingSlip(clean, found),
      }));
    };
    // An edit costs about 100, so an English word has to be clearly closer.
    const candidates = [
      ...this.otherEndings(clean),
      ...near(this.dutch, 0),
      ...near(this.other, 70),
    ].sort((x, y) => x.cost - y.cost);
    const capital = /^\p{Lu}\p{Ll}/u.test(clean);
    const seen = new Set([clean.toLowerCase()]);
    const words: string[] = [];
    for (const { word: plain } of candidates) {
      const shown = capital ? plain[0].toUpperCase() + plain.slice(1) : plain;
      if (seen.has(shown.toLowerCase()) || !this.has(shown)) continue;
      seen.add(shown.toLowerCase());
      words.push(shown);
      if (words.length === limit) break;
    }
    return words;
  }
}

/** A word list from a dictionary package or from cspell-woorden.txt. */
export function parseWordList(text: string): ITrie {
  return parseDictionary(text);
}

export { mapDictionaryInformationToWeightMap };
