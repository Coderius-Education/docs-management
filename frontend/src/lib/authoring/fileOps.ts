import type { TreeItem } from '../../api/types';

export interface FileTarget {
  kind: 'page' | 'folder';
  path: string;
}

function slugify(name: string) {
  return name
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export function parentFolder(path: string) {
  return path.split('/').slice(0, -1).join('/');
}

// The number prefix orders lessons in the course menu, so a new name keeps it.
export function moveDetails(
  target: FileTarget,
  name: string,
  parent: string,
  tree: TreeItem[],
): { path: string; error: string } {
  const base = target.path.split('/').at(-1) ?? '';
  const prefix = base.match(/^\d+[-_]/)?.[0] ?? '';
  const extension =
    target.kind === 'page' ? (base.match(/\.mdx?$/i)?.[0] ?? '.md') : '';
  const slug = slugify(name);
  const path = [parent, `${prefix}${slug}${extension}`]
    .filter(Boolean)
    .join('/');
  const taken = (candidate: string) =>
    tree.some(
      (item) =>
        item.path === candidate || item.path.startsWith(`${candidate}/`),
    );
  const error = !slug
    ? 'Vul een naam met letters of cijfers in.'
    : parent &&
        !tree.some((item) => item.type === 'tree' && item.path === parent)
      ? 'Kies een bestaande map.'
      : target.kind === 'folder' &&
          (parent === target.path || parent.startsWith(`${target.path}/`))
        ? 'Een map kan niet in zichzelf staan.'
        : path === target.path
          ? 'Kies een andere naam of map.'
          : taken(path)
            ? 'Er bestaat al een les of map met deze naam.'
            : '';
  return { path, error };
}

export function lessonsInside(folder: string, tree: TreeItem[]) {
  return tree.filter(
    (item) =>
      item.type === 'blob' &&
      item.path.startsWith(`${folder}/`) &&
      /\.mdx?$/i.test(item.path),
  ).length;
}
