import type { ImageProblem } from './assets';
import { attributes, literal } from './components';
import {
  escapeText,
  parseTree,
  range,
  replaceRange,
  type LessonNode,
  type Range,
} from './syntax';

function nodeAt(node: LessonNode, place: Range): LessonNode | undefined {
  for (const child of node.children ?? []) {
    const { from, to } = range(child);
    const image =
      child.type === 'image' ||
      child.type === 'imageReference' ||
      child.type.startsWith('mdxJsx');
    if (image && from === place.from && to === place.to) return child;
    if (from <= place.from && to >= place.to) {
      const inner = nodeAt(child, place);
      if (inner) return inner;
    }
  }
  return undefined;
}

export function imageAlt(source: string, problem: ImageProblem): string {
  const node = nodeAt(parseTree(source), problem);
  if (!node) return '';
  if (!node.type.startsWith('mdxJsx')) return node.alt ?? '';
  const value = attributes(node).find((a) => a.name === 'alt')?.value;
  const text =
    value && typeof value === 'object' ? literal(value.value) : value;
  return typeof text === 'string' ? text : '';
}

export function markdownImage(url: string, alt: string): string {
  return `![${escapeText(alt)}](<${url.replace(/[<>]/g, encodeURIComponent)}>)`;
}

/** An <img> or <Picture> keeps its other attributes. */
export function replaceImage(
  source: string,
  problem: ImageProblem,
  url: string,
  alt: string,
): string {
  const node = nodeAt(parseTree(source), problem);
  const attribute = (name: string) =>
    node?.type.startsWith('mdxJsx')
      ? attributes(node).find((a) => a.name === name)
      : undefined;
  const src = attribute('src');
  if (!src) return replaceRange(source, problem, markdownImage(url, alt));
  const altAttribute = attribute('alt');
  const srcText = `src={${JSON.stringify(url)}}`;
  const altText = `alt={${JSON.stringify(alt)}}`;
  const edits: [Range, string][] = altAttribute
    ? [
        [range(src), srcText],
        [range(altAttribute), altText],
      ]
    : [[range(src), `${srcText} ${altText}`]];
  return edits
    .sort(([a], [b]) => b.from - a.from)
    .reduce((text, [place, next]) => replaceRange(text, place, next), source);
}
