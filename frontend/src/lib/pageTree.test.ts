import { describe, expect, it } from 'vitest';

import { buildTree, filterTree, type TreeNode } from './pageTree';

const tree = buildTree(
  [
    ['01-basis', 'tree'],
    ['01-basis/01-variabelen.mdx', 'blob'],
    ['01-basis/plaatje.png', 'blob'],
    ['02-verdieping', 'tree'],
    ['02-verdieping/een-stap-verder.md', 'blob'],
    ['02-verdieping/03-reeksen.md', 'blob'],
  ].map(([path, type]) => ({ path, type: type as 'blob' | 'tree', sha: 's' })),
);
const paths = (nodes: TreeNode[]): string[] =>
  nodes.flatMap((node) => [node.path, ...paths(node.children)]);

describe('filterTree', () => {
  it('keeps the folders above a match and drops the rest', () => {
    expect(paths(filterTree(tree, 'VARIABÉL'))).toEqual(['01-basis', '01-basis/01-variabelen.mdx']);
  });

  it('matches the readable name and keeps everything in a matching folder', () => {
    expect(paths(filterTree(tree, 'een stap'))).toEqual([
      '02-verdieping',
      '02-verdieping/een-stap-verder.md',
    ]);
    expect(paths(filterTree(tree, 'verdieping'))).toHaveLength(3);
  });

  it('does not match files the tree never shows', () => {
    expect(filterTree(tree, 'plaatje')).toEqual([]);
  });

  it('shows everything without a query', () => {
    expect(filterTree(tree, '  ')).toBe(tree);
  });
});
