import type { TreeItem } from '../api/types';
import { friendlyName } from './authoring/folders';

export interface TreeNode {
  name: string;
  path: string;
  children: TreeNode[];
  isFile: boolean;
}

export function buildTree(items: TreeItem[]): TreeNode[] {
  const root: TreeNode = { name: '', path: '', children: [], isFile: false };
  const dirs = new Map<string, TreeNode>([['', root]]);

  for (const item of [...items].sort((a, b) => a.path.localeCompare(b.path))) {
    const parts = item.path.split('/');
    const name = parts[parts.length - 1];
    const parentPath = parts.slice(0, -1).join('/');
    const parent = dirs.get(parentPath) ?? root;
    const node: TreeNode = {
      name,
      path: item.path,
      children: [],
      isFile: item.type === 'blob',
    };
    parent.children.push(node);
    if (item.type === 'tree') dirs.set(item.path, node);
  }
  return root.children;
}

/** Files the tree can open: lessons and pages, or the settings files under Geavanceerd. */
export const isTreeFile = (name: string, metadata: boolean) =>
  metadata ? /\.(json|ya?ml)$/.test(name) : /\.(md|mdx)$/.test(name);

const normalize = (text: string) =>
  text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();

/** Nodes whose name matches, with the folders above them; a matching folder keeps its content. */
export function filterTree(nodes: TreeNode[], query: string, metadata = false): TreeNode[] {
  const needle = normalize(query.trim());
  const visible = (node: TreeNode): TreeNode[] => {
    if (node.isFile && !isTreeFile(node.name, metadata)) return [];
    if ([node.name, friendlyName(node.name)].some((name) => normalize(name).includes(needle)))
      return [node];
    const children = node.children.flatMap(visible);
    return children.length ? [{ ...node, children }] : [];
  };
  return needle ? nodes.flatMap(visible) : nodes;
}
