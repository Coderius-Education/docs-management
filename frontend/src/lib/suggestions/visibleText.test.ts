import { Schema, type Node as EditorNode } from '@milkdown/kit/prose/model';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseLesson } from '../authoring/document';
import { parseTree, type LessonNode } from '../authoring/syntax';
import { createPlaceFinder } from './visibleText';

const schema = new Schema({
  nodes: {
    doc: { content: 'block+' },
    paragraph: { group: 'block', content: 'inline*' },
    heading: { group: 'block', content: 'inline*' },
    code_block: { group: 'block', content: 'text*' },
    wrap: { group: 'block', content: 'block*' },
    text: { group: 'inline' },
    image: { group: 'inline', inline: true },
    hardbreak: { group: 'inline', inline: true },
  },
});

/** The document the visual editor makes of the same Markdown, without its styling. */
function editorDoc(source: string): EditorNode {
  const inline = (node: LessonNode): EditorNode[] => {
    if (node.type === 'text')
      return node
        .value!.split('\n')
        .flatMap((text, i) => [
          ...(i ? [schema.nodes.hardbreak.create()] : []),
          ...(text ? [schema.text(text)] : []),
        ]);
    if (node.type === 'inlineCode') return [schema.text(node.value!)];
    if (node.type === 'break') return [schema.nodes.hardbreak.create()];
    if (!node.children?.length) return [schema.nodes.image.create()];
    return node.children.flatMap(inline);
  };
  const block = (node: LessonNode): EditorNode => {
    const content = () => (node.children ?? []).flatMap(inline);
    if (node.type === 'paragraph' || node.type === 'tableCell')
      return schema.nodes.paragraph.create(null, content());
    if (node.type === 'heading') return schema.nodes.heading.create(null, content());
    if (node.type === 'code') return schema.nodes.code_block.create(null, schema.text(node.value!));
    return schema.nodes.wrap.create(null, (node.children ?? []).map(block));
  };
  return schema.nodes.doc.create(null, parseTree(source).children!.map(block));
}

/** What the reader sees underlined for the nth `needle` in the source. */
function underlined(source: string, needle: string, nth = 0, doc = editorDoc(source)) {
  let from = source.indexOf(needle);
  for (let i = 0; i < nth; i++) from = source.indexOf(needle, from + 1);
  const places = createPlaceFinder(source, doc)?.({ from, to: from + needle.length }) ?? [];
  return places.map((place) => ({ text: doc.textBetween(place.from, place.to, '|', '¶'), ...place }));
}
const texts = (...args: Parameters<typeof underlined>) => underlined(...args).map((p) => p.text);

describe('places in the visual editor', () => {
  it('tells repeated words apart', () => {
    const source = 'fout en fout\n\nen weer fout\n';
    const places = [0, 1, 2].map((n) => underlined(source, 'fout', n)[0]);
    expect(places.map((p) => p.text)).toEqual(['fout', 'fout', 'fout']);
    expect(new Set(places.map((p) => p.from)).size).toBe(3);
    expect(places[1].from - places[0].from).toBe(8);
  });

  it('skips markup inside and around the text', () => {
    expect(texts('Dit is **heel vet** en *schuin*.', 'heel vet')).toEqual(['heel vet']);
    expect(texts('Dit is **heel vet** en *schuin*.', '**heel vet**')).toEqual(['heel vet']);
    expect(texts('Een half**vet**woord hier', 'half**vet**woord')).toEqual(['halfvetwoord']);
    expect(texts('Zie [de les](site:python/docs/x) nu', '[de les](site:python/docs/x)')).toEqual(['de les']);
  });

  it('keeps inline code apart from the same word in the text', () => {
    const source = 'Gebruik `pirnt` of pirnt en ``a`b`` klaar';
    expect(underlined(source, 'pirnt', 1)[0].from - underlined(source, 'pirnt', 0)[0].from).toBe(9);
    expect(texts(source, 'klaar')).toEqual(['klaar']);
  });

  it('finds text in tables, lists and quotes', () => {
    const table = '| Naam | Uitleg |\n| --- | --- |\n| a | fuot |\n| fuot | b |\n';
    const [first, second] = [0, 1].map((n) => underlined(table, 'fuot', n)[0]);
    expect([first.text, second.text]).toEqual(['fuot', 'fuot']);
    expect(second.from).toBeGreaterThan(first.from);
    expect(texts('- een\n  - twee fuot\n    doorgaand fuot\n- drie', 'fuot', 1)).toEqual(['fuot']);
    expect(texts('> regel een\n> regel fuot twee', 'fuot')).toEqual(['fuot']);
    expect(texts('- een\n-\n- fuot', 'fuot')).toEqual(['fuot']);
  });

  it('reads past escapes, entities, line endings and images', () => {
    expect(texts('Een \\*ster\\* en fuot', 'fuot')).toEqual(['fuot']);
    expect(texts('Een &amp; twee &lt;b fuot', 'fuot')).toEqual(['fuot']);
    expect(texts('Regel een\r\nregel fuot twee\r\n', 'fuot')).toEqual(['fuot']);
    expect(texts('Zie ![een fuot](/img/a.png) en fuot', 'fuot', 1)).toEqual(['fuot']);
    expect(texts('Een regel  \nen fuot', 'fuot')).toEqual(['fuot']);
    expect(texts('Kop fuot\n===\n\n## Nog fuot ##\n', 'fuot', 1)).toEqual(['fuot']);
  });

  it('underlines every paragraph of a longer range', () => {
    expect(texts('een twee\n\ndrie vier', 'twee\n\ndrie')).toEqual(['twee', 'drie']);
  });

  it('gives no place rather than a wrong one', () => {
    // Text that is not on screen.
    expect(texts('Zie [de les](/docs/fuot) nu', 'fuot')).toEqual([]);
    expect(texts('- a\n\n  ```py\n  fuot\n  ```\n\n- b', 'fuot')).toEqual([]);
    // The editor is ahead of or behind the source.
    expect(texts('een fuot', 'fuot', 0, editorDoc('een heel ander fuot'))).toEqual([]);
    expect(texts('een fuot', 'fuot', 0, editorDoc('nieuw\n\neen fuot'))).toEqual([]);
    expect(texts('een <Kapot fuot', 'fuot', 0, editorDoc('een fuot'))).toEqual([]);
  });

  it('puts every word of the real lessons in the right place', () => {
    for (const name of ['python-lesson', 'algorithm-lesson']) {
      const lesson = readFileSync(`tests/fixtures/${name}.mdx`, 'utf8').replace(/^---\n[\s\S]*?\n---\n/, '');
      let checked = 0;
      for (const block of parseLesson(lesson, 'python').blocks) {
        if (block.kind !== 'markdown') continue;
        const source = lesson.slice(block.from, block.to);
        const doc = editorDoc(source);
        const find = createPlaceFinder(source, doc)!;
        for (const word of source.matchAll(/\p{L}{3,}/gu))
          for (const place of find({ from: word.index, to: word.index + word[0].length })) {
            expect(doc.textBetween(place.from, place.to)).toBe(word[0]);
            checked++;
          }
      }
      expect(checked).toBeGreaterThan(20);
    }
  });
});
