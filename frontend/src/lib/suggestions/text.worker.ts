// Style and spelling, away from the thread that handles typing.
import type { Speller, UnknownWord } from './spelling';
import { checkStyle } from './style';
import type { Draft } from './ids';

export interface CheckRequest {
  id: number;
  content: string;
  /** Path as in the docs repo. */
  file: string;
}
export type CheckResponse =
  | { id: number; type: 'style'; drafts: Draft[] }
  | { id: number; type: 'spelling'; words: UnknownWord[] }
  | { id: number; type: 'replacements'; replacements: Record<string, string[]> }
  | { id: number; type: 'failed' };

const scope = self as unknown as {
  onmessage: ((event: MessageEvent<CheckRequest>) => void) | null;
  postMessage: (message: CheckResponse) => void;
};
let speller: Promise<Speller> | undefined;
let latest = 0;
const replacements = new Map<string, string[]>();
const pause = () => new Promise((resolve) => setTimeout(resolve));

scope.onmessage = async ({ data: { id, content, file } }) => {
  latest = id;
  scope.postMessage({ id, type: 'style', drafts: checkStyle(content, file) });
  let checker: Speller;
  try {
    // Apart, so style does not wait for the dictionaries.
    speller ??= import('./dictionaries').then((module) => module.loadSpeller());
    checker = await speller;
  } catch {
    speller = undefined; // The next change tries again.
    scope.postMessage({ id, type: 'failed' });
    return;
  }
  if (id !== latest) return;
  const words = checker.check(content);
  scope.postMessage({ id, type: 'spelling', words });
  // Looking up replacements takes about 0.1 s per word, so they follow in batches.
  let batch: Record<string, string[]> = {};
  let sent = performance.now();
  for (const word of new Set(words.map((entry) => entry.word))) {
    let found = replacements.get(word);
    if (!found) {
      await pause();
      if (id !== latest) return;
      found = checker.suggest(word);
      replacements.set(word, found);
    }
    batch[word] = found;
    if (performance.now() - sent < 500) continue;
    scope.postMessage({ id, type: 'replacements', replacements: batch });
    batch = {};
    sent = performance.now();
  }
  if (Object.keys(batch).length)
    scope.postMessage({ id, type: 'replacements', replacements: batch });
};
