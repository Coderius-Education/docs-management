// Where a place in the Markdown source is in the visual editor.
//
// The visual editor has no source offsets. Both sides do have the same visible
// text, paragraph by paragraph: here with the source offset of every character,
// there with its position in the document. Only when a paragraph reads exactly
// the same on both sides is a place in it used; repeated words then need no
// guessing, and anything else counts as "no place found".
import type { Node as EditorNode } from '@milkdown/kit/prose/model';
import { parseTree, range, type LessonNode } from '../authoring/syntax';
import type { TextRange } from './types';

/** A paragraph, heading, table cell or code block. */
interface SourceBlock {
  text: string;
  /** Source offset per character; -1 when that character has none of its own. */
  at: number[];
}
interface EditorBlock {
  text: string;
  /** Position in the editor's document per character. */
  at: number[];
}

/** An image or something else that takes one position and has no text. */
const OBJECT = '\uFFFC';
const isSpace = (char: string) => /\s/.test(char);

/** Pairs the characters of a text node with its source, past escapes and prefixes. */
function pairText(value: string, source: string, from: number, to: number): number[] | null {
  const at: number[] = [];
  let i = from;
  for (let v = 0; v < value.length; v++) {
    const char = value[v];
    // The indentation or `>` of a next line is not part of the text.
    if (v > 0 && value[v - 1] === '\n')
      while (i < to && source[i] !== char && /[ \t>]/.test(source[i])) i++;
    if (source[i] === '\r' && char === '\n') i++;
    if (source[i] === '\\' && source[i + 1] === char && char !== '\n') i++;
    if (source[i] === '&' && !source.startsWith(value.slice(v, v + 5), i)) {
      const entity = source.slice(i, to).match(/^&(?:#\d+|#x[\da-f]+|[a-z][a-z\d]*);/i);
      if (entity) {
        at.push(i);
        i += entity[0].length;
        continue;
      }
    }
    if (i >= to || source[i] !== char) {
      // Trailing spaces before a line ending are dropped from the text.
      const next = source.slice(i, to).match(/^[ \t]+(?=\r?\n)/);
      if (!next || char !== '\n') return null;
      i += next[0].length;
      if (source[i] === '\r') i++;
    }
    at.push(i++);
  }
  return at;
}

function pairCode(value: string, source: string, from: number, to: number): number[] | null {
  const raw = source.slice(from, to).replace(/\r?\n/g, (end) => ' '.repeat(end.length));
  const start = raw.indexOf(value.replace(/\n/g, ' '), raw.match(/^`+/)?.[0].length ?? 0);
  return start < 0 ? null : Array.from({ length: value.length }, (_, i) => from + start + i);
}

function inline(node: LessonNode, source: string, block: SourceBlock): void {
  const r = range(node);
  const add = (value: string, at: number[] | null) => {
    block.text += value;
    block.at.push(...(at ?? new Array<number>(value.length).fill(-1)));
  };
  switch (node.type) {
    case 'text':
      return add(node.value ?? '', pairText(node.value ?? '', source, r.from, r.to));
    case 'inlineCode': {
      const value = node.value ?? '';
      const at = pairCode(value, source, r.from, r.to);
      return add(value, at);
    }
    case 'break':
      return add('\n', [r.from]);
    default:
      if (!node.children?.length) return add(OBJECT, [r.from]);
      for (const child of node.children) inline(child, source, block);
  }
}

const TEXT_BLOCKS = new Set(['paragraph', 'heading', 'tableCell']);

function sourceBlocks(source: string): SourceBlock[] {
  const blocks: SourceBlock[] = [];
  const visit = (node: LessonNode) => {
    if (TEXT_BLOCKS.has(node.type)) {
      const block: SourceBlock = { text: '', at: [] };
      node.children?.forEach((child) => inline(child, source, block));
      blocks.push(block);
    } else if (node.type === 'code') {
      const value = node.value ?? '';
      blocks.push({ text: value, at: new Array<number>(value.length).fill(-1) });
    } else node.children?.forEach(visit);
  };
  visit(parseTree(source));
  return blocks.filter((block) => block.text !== '');
}

function editorBlocks(doc: EditorNode): EditorBlock[] {
  const blocks: EditorBlock[] = [];
  doc.descendants((node, position) => {
    if (!node.isTextblock) return true;
    const block: EditorBlock = { text: '', at: [] };
    node.forEach((child, offset) => {
      const start = position + 1 + offset;
      const text = child.isText
        ? child.text!
        : child.type.name === 'hardbreak' || child.type.name === 'hard_break'
          ? '\n'
          : OBJECT;
      block.text += text;
      for (let i = 0; i < text.length; i++) block.at.push(start + i);
    });
    if (block.text !== '') blocks.push(block);
    return false;
  });
  return blocks;
}

const comparable = (text: string) => text.replace(/\s/g, ' ').trimEnd();

/** Null when the texts do not line up at all, for instance while one is behind. */
export function createPlaceFinder(
  source: string,
  doc: EditorNode,
): ((range: TextRange) => TextRange[]) | null {
  let inSource: SourceBlock[];
  try {
    inSource = sourceBlocks(source);
  } catch {
    return null;
  }
  const inEditor = editorBlocks(doc);
  if (inSource.length !== inEditor.length) return null;
  const pairs = inSource.map((block, i) =>
    comparable(block.text) === comparable(inEditor[i].text)
      ? { from: block.at, to: inEditor[i].at, text: block.text }
      : null,
  );
  /** The visible parts of a range, one per paragraph; empty when there are none. */
  return ({ from, to }) =>
    pairs.flatMap((pair) => {
      if (!pair) return [];
      let first = -1;
      let last = -1;
      for (let i = 0; i < pair.from.length; i++) {
        if (pair.from[i] < from || pair.from[i] >= to || pair.to[i] === undefined) continue;
        if (isSpace(pair.text[i]) && first < 0) continue;
        if (first < 0) first = i;
        if (!isSpace(pair.text[i])) last = i;
      }
      return first < 0 || last < first ? [] : [{ from: pair.to[first], to: pair.to[last] + 1 }];
    });
}
