// Findings of the check (CI) as suggestions. They belong to the saved version
// the check read, so they are placed there and then followed to the text of now.
import type { CiMelding } from '../../api/git';
import { meldingTitel, REGEL_TITEL } from '../meldingen';
import { createLocator, lineRange } from './edits';
import type { Draft } from './ids';
import type { TextRange } from './types';

/** Spelling and style; the docs repo leaves this job out of its required check. */
const TEXT_CHECK = 'tekst';

export const spellingRule = (word: string) => `spelling:${word.toLowerCase()}`;
export const spellingTitle = (word: string) => `Onbekend woord: ${word}`;
export const SPELLING_MESSAGE =
  'Dit woord staat niet in de woordenlijst. Klopt het toch, kies dan Negeren.';

const sentence = (text: string) => {
  const trimmed = text.trim();
  return `${trimmed.charAt(0).toUpperCase()}${trimmed.slice(1)}${/[.!?]$/.test(trimmed) ? '' : '.'}`;
};

function unknownWord(message: string): string | undefined {
  const match = message.match(/unknown word\s*[:(]\s*"?([^)"]+)|onbekend woord:?\s*['"(]?([^'")]+)/i);
  return (match?.[1] ?? match?.[2])?.trim();
}

function wordInLine(saved: string, line: TextRange, word: string, column?: number | null): TextRange | null {
  const text = saved.slice(line.from, line.to);
  if (column && text.startsWith(word, column - 1))
    return { from: line.from + column - 1, to: line.from + column - 1 + word.length };
  for (let at = text.indexOf(word); at >= 0; at = text.indexOf(word, at + 1))
    if (
      !/[\p{L}\d]/u.test(text[at - 1] ?? '') &&
      !/[\p{L}\d]/u.test(text[at + word.length] ?? '')
    )
      return { from: line.from + at, to: line.from + at + word.length };
  return null;
}

function trimLine(content: string, { from, to }: TextRange): TextRange | null {
  while (from < to && /\s/.test(content[from])) from++;
  while (to > from && /\s/.test(content[to - 1])) to--;
  return from < to ? { from, to } : null;
}

function isWholeLine(content: string, { from, to }: TextRange): boolean {
  const start = content.lastIndexOf('\n', from - 1) + 1;
  const end = content.indexOf('\n', to);
  return !content.slice(start, from).trim() && !content.slice(to, end < 0 ? undefined : end).trim();
}

/** `saved` is the file as the check read it; without it nothing can be placed. */
export function findingsToDrafts(
  findings: CiMelding[],
  saved: string | undefined,
  content: string,
): Draft[] {
  const locate = saved === undefined ? undefined : createLocator(saved, content);
  return findings.flatMap((finding): Draft[] => {
    const aboutText = finding.check === TEXT_CHECK;
    const word = aboutText ? unknownWord(finding.message) : undefined;
    const styleRule = aboutText && !word && Object.hasOwn(REGEL_TITEL, finding.title);
    const draft: Draft = {
      source: 'controle',
      severity: finding.level === 'error' && !aboutText ? 'blocking' : 'suggestion',
      rule: word ? spellingRule(word) : styleRule ? finding.title : `controle:${finding.check}`,
      title: word ? spellingTitle(word) : meldingTitel(finding),
      message: word ? SPELLING_MESSAGE : sentence(finding.message),
    };
    if (!finding.line || saved === undefined || !locate) return [draft];
    const line = lineRange(saved, finding.line);
    const then = line && (word ? wordInLine(saved, line, word, finding.column) : trimLine(saved, line));
    // The line does not hold what the finding says: better no place than a wrong one.
    if (!then) return [draft];
    const range = locate(then);
    // Without a word the finding is about the whole line, so that must be the same.
    if (range && (word || isWholeLine(content, range))) return [{ ...draft, range }];
    // The text has changed. Spelling and style are checked again right here; for
    // the rest only the next check can tell whether it is solved.
    return aboutText ? [] : [{ ...draft, severity: 'suggestion', outdated: true }];
  });
}

function sameParagraph(content: string, a: TextRange, b: TextRange): boolean {
  const [first, second] = a.from <= b.from ? [a, b] : [b, a];
  return first.to >= second.from || !/\n[ \t]*\r?\n/.test(content.slice(first.to, second.from));
}

/** A page that cannot be read makes the build fail at the same place. */
const sameSyntaxError = (live: Draft, finding: Draft) =>
  live.source === 'syntax' && !!live.range && !!finding.range && finding.rule.startsWith('controle:build');

/** Leaves out findings of the check that a live check reports as well. */
export function withoutLiveDoubles<T extends Draft>(content: string, live: Draft[], findings: T[]): T[] {
  return findings.filter(
    (finding) =>
      !live.some(
        (item) =>
          (item.rule === finding.rule || sameSyntaxError(item, finding)) &&
          (!finding.range || !item.range || sameParagraph(content, item.range, finding.range)),
      ),
  );
}
