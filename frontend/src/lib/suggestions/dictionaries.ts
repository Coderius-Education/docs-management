/// <reference types="vite/client" />
// The dictionaries docs/cspell.json names, as separate files that only load
// when a page is opened. The packages do not export these files, hence the paths.
import dutch from '../../../node_modules/@cspell/dict-nl-nl/Dutch.trie.gz?url';
import english from '../../../node_modules/@cspell/dict-en_us/en_US.trie.gz?url';
import softwareTerms from '../../../node_modules/@cspell/dict-software-terms/dict/softwareTerms.txt.gz?url';
import softwareTools from '../../../node_modules/@cspell/dict-software-terms/dict/software-tools.txt?url';
import compoundTerms from '../../../node_modules/@cspell/dict-software-terms/dict/coding-compound-terms.txt?url';
import acronyms from '../../../node_modules/@cspell/dict-software-terms/dict/computing-acronyms.txt?url';
import webServices from '../../../node_modules/@cspell/dict-software-terms/dict/webServices.txt?url';
import companies from '../../../node_modules/@cspell/dict-companies/dict/companies.txt?url';
import typescript from '../../../node_modules/@cspell/dict-typescript/dict/typescript.txt?url';
import python from '../../../node_modules/@cspell/dict-python/dict/python.txt?url';
import pythonCommon from '../../../node_modules/@cspell/dict-python/dict/python-common.txt?url';
import html from '../../../node_modules/@cspell/dict-html/dict/html.txt.gz?url';
import css from '../../../node_modules/@cspell/dict-css/dict/css.txt?url';
import node from '../../../node_modules/@cspell/dict-node/dict/node.txt?url';
import filetypes from '../../../node_modules/@cspell/dict-filetypes/filetypes.txt.gz?url';
import dutchInfo from '@cspell/dict-nl-nl/cspell-ext.json';
import { decodeTrie } from 'cspell-trie-lib';
import config from './docs/cspell.json';
import ownWords from './docs/cspell-woorden.txt?raw';
import {
  ignorePatterns,
  mapDictionaryInformationToWeightMap,
  parseWordList,
  Speller,
} from './spelling';

const LISTS = [
  softwareTerms, softwareTools, compoundTerms, acronyms, webServices, companies, typescript,
  python, pythonCommon, html, css, node, filetypes,
];

async function load(url: string): Promise<Uint8Array<ArrayBuffer>> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Woordenboek niet geladen (${response.status})`);
  const bytes = new Uint8Array(await response.arrayBuffer());
  // Some servers send a .gz file as already compressed content; then the browser
  // has unpacked it.
  if (bytes[0] !== 0x1f || bytes[1] !== 0x8b) return bytes;
  const unpacked = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Uint8Array(await new Response(unpacked).arrayBuffer());
}

export async function loadSpeller(): Promise<Speller> {
  const text = new TextDecoder();
  const [nl, en, ...lists] = await Promise.all([dutch, english, ...LISTS].map(load));
  return new Speller(
    [decodeTrie(nl), parseWordList(ownWords)],
    [decodeTrie(en), ...lists.map((list) => parseWordList(text.decode(list)))],
    ignorePatterns(config),
    mapDictionaryInformationToWeightMap(
      dutchInfo.dictionaryDefinitions[0].dictionaryInformation as Parameters<
        typeof mapDictionaryInformationToWeightMap
      >[0],
    ),
  );
}
