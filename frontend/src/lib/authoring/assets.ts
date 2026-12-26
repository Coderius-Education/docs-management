import { parseTree, range, type LessonNode, type Range } from './syntax';
import { sectionBindings, sectionModule } from './homepage';
import { attributes, literal } from './components';
export interface AssetContext {
  scope?: 'docs' | 'pages' | 'homepage' | 'metadata';
  site?: string;
  domain?: string;
  path?: string;
  branch?: string;
  previewOrigin?: string;
}
export function persistentImage(url: string): boolean {
  const value = url.trim();
  return (
    !!value &&
    !/[\u0000-\u0020\\]/.test(value) &&
    !value.startsWith('//') &&
    (!/^[a-z][a-z\d+.-]*:/i.test(value) || /^https?:\/\//i.test(value))
  );
}
export function resolveAsset(
  url: string,
  context: AssetContext,
): string | undefined {
  if (!persistentImage(url)) return undefined;
  if (/^https?:\/\//i.test(url)) return url;
  if (context.scope === 'homepage' && context.site && url.startsWith('/managed/')) return `/api/sites/${encodeURIComponent(context.site)}/assets?${new URLSearchParams({scope:'homepage',path:url.slice('/managed/'.length),ref:context.branch??'main'})}`;
  if (
    context.site &&
    context.path &&
    !url.startsWith('/') &&
    !url.startsWith('@')
  ) {
    try {
      // Source-relative raster images can be read directly from the selected branch.
      const base = new URL(
        context.path.split('/').map(encodeURIComponent).join('/'),
        'https://lesson.invalid/',
      );
      const target = new URL(url, base);
      if (
        target.origin === base.origin &&
        /\.(png|jpe?g|gif|webp)$/i.test(target.pathname)
      ) {
        return `/api/sites/${encodeURIComponent(context.site)}/assets?${new URLSearchParams(
          {
            path: decodeURIComponent(target.pathname.slice(1)),
            ref: context.branch ?? 'main',
            ...(context.scope && context.scope !== 'docs' ? { scope: context.scope } : {}),
          },
        )}`;
      }
    } catch {
      return undefined;
    }
  }
  const origin =
    context.branch && context.branch !== 'main'
      ? context.previewOrigin
      : context.domain
        ? `https://${context.domain}`
        : undefined;
  if (!origin) return undefined;
  // Sites live under a path on their subject host (informatica.coderius.nl/python/),
  // so `/img/a.png` resolves against that base, like Docusaurus' baseUrl does.
  const base = origin.replace(/\/+$/, '');
  if (url.startsWith('@site/static/'))
    return new URL(base + url.slice('@site/static'.length)).href;
  if (url.startsWith('/')) return new URL(base + url).href;
  // Relative source assets are transformed by Docusaurus; guessing a build URL is misleading.
  return undefined;
}

export interface ImageProblem extends Range {
  url: string;
}

export function imageProblems(source: string): string[] {
  return findImageProblems(source).map((problem) => problem.url);
}

/** The same images with their place; `parsed` saves parsing the source again. */
export function findImageProblems(source: string, parsed?: LessonNode): ImageProblem[] {
  try {
    const tree = parsed ?? parseTree(source);
    const bindings = source.includes(sectionModule) ? sectionBindings(source) : {};
    const issues: ImageProblem[] = [];
    const definitions = new Map(
      (tree.children ?? [])
        .filter((n) => n.type === 'definition')
        .map((n) => [n.identifier, n.url]),
    );
    function visit(node: LessonNode) {
      let url: unknown =
        node.type === 'image'
          ? node.url
          : node.type === 'imageReference'
            ? definitions.get(node.identifier)
            : undefined;
      if (node.name === 'img' || bindings[node.name ?? ''] === 'Picture') {
        const value = attributes(node).find((a) => a.name === 'src')?.value;
        url =
          typeof value === 'string'
            ? value
            : value && typeof value === 'object'
              ? literal(value.value)
              : undefined;
      }
      if (typeof url === 'string' && !persistentImage(url))
        issues.push({ url, ...range(node) });
      node.children?.forEach(visit);
    }
    visit(tree);
    return issues;
  } catch {
    return [];
  }
}
