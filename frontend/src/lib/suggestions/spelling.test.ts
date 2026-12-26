import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { decodeTrie } from 'cspell-trie-lib';
import { describe, expect, it } from 'vitest';
import config from './docs/cspell.json';
import { ignorePatterns, parseWordList, Speller } from './spelling';

const read = (path: string) => {
  const bytes = readFileSync(path);
  return path.endsWith('.gz') ? gunzipSync(bytes) : bytes;
};
const packages = 'node_modules/@cspell/dict-';
const speller = new Speller(
  [
    decodeTrie(read(`${packages}nl-nl/Dutch.trie.gz`)),
    parseWordList(read('src/lib/suggestions/docs/cspell-woorden.txt').toString()),
  ],
  [
    decodeTrie(read(`${packages}en_us/en_US.trie.gz`)),
    parseWordList(read(`${packages}python/dict/python.txt`).toString()),
  ],
  ignorePatterns(config),
);
const unknown = (text: string) =>
  speller.check(text).map(({ word, from, to }) => {
    expect(text.slice(from, to)).toBe(word);
    return word;
  });

describe('spelling as in docs/cspell.json', () => {
  it('finds each typing error at its own place', () => {
    const text = 'Een varriabele en nog een varriabele.';
    expect(speller.check(text).map((w) => w.from)).toEqual([4, 26]);
    expect(unknown("De foto's en zo'n Progamma's horen erbij.")).toEqual(["Progamma's"]);
  });
  it('accepts Dutch, English, own words and joined words', () => {
    expect(unknown('Een lesje over the keyboard met een for-lus, Informatica en één café.')).toEqual([]);
    expect(unknown('De JavaScript-functie userName en de ATmega gebruiken PDFs.')).toEqual([]);
  });
  it('skips what cspell.json skips, and short words', () => {
    expect(
      unknown(
        '---\ntitle: fuotje\n---\n`fuotje` <Tag naam="fuotje"/> [x](fuotje.md) https://fuotje.nl {/* fuotje */}\n\n```\nfuotje\n```\n\nxyz',
      ),
    ).toEqual([]);
  });
  it('skips words the page itself allows', () => {
    expect(unknown('{/* cspell:ignore Szeminska — naam */}\n\nAlina Szeminska en fuotje')).toEqual(['fuotje']);
  });
  it('puts the likely word first', () => {
    expect(speller.suggest('varriabele')[0]).toBe('variabele');
    expect(speller.suggest('fucntie')[0]).toBe('functie');
    expect(speller.suggest('Programmma')[0]).toBe('Programma');
  });
});
