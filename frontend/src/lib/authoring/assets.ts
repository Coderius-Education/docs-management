import {
  escapeText,
  parseTree,
  range,
  replaceRange,
  type LessonNode,
  type Range,
} from './syntax';
import { sectionBindings } from './homepage';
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
  if (
    context.scope === 'homepage' &&
    context.site &&
    url.startsWith('/managed/')
  )
    return `/api/sites/${encodeURIComponent(context.site)}/assets?${new URLSearchParams({ scope: 'homepage', path: url.slice('/managed/'.length), ref: context.branch ?? 'main' })}`;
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
            ...(context.scope && context.scope !== 'docs'
              ? { scope: context.scope }
              : {}),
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
  alt: string;
  /** Set for <img> and <Picture>, whose other attributes must survive a replacement. */
  attributes?: { src: Range; alt?: Range };
}

/** Images that would break after saving, with their place in the source. */
export function findImageProblems(source: string): ImageProblem[] {
  try {
    const tree = parseTree(source);
    const bindings = sectionBindings(source);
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
      let alt = node.alt ?? '';
      let found: ImageProblem['attributes'];
      if (node.name === 'img' || bindings[node.name ?? ''] === 'Picture') {
        const read = (name: string) => {
          const attribute = attributes(node).find((a) => a.name === name);
          const value = attribute?.value;
          return {
            attribute,
            value:
              value && typeof value === 'object' ? literal(value.value) : value,
          };
        };
        const src = read('src');
        const altText = read('alt');
        url = src.value;
        if (typeof altText.value === 'string') alt = altText.value;
        if (src.attribute)
          found = {
            src: range(src.attribute),
            alt: altText.attribute && range(altText.attribute),
          };
      }
      if (typeof url === 'string' && !persistentImage(url))
        issues.push({ ...range(node), url, alt, attributes: found });
      node.children?.forEach(visit);
    }
    visit(tree);
    return issues;
  } catch {
    return [];
  }
}

export function imageProblems(source: string): string[] {
  return findImageProblems(source).map((problem) => problem.url);
}

export function markdownImage(url: string, alt: string): string {
  return `![${escapeText(alt)}](<${url.replace(/[<>]/g, encodeURIComponent)}>)`;
}

export function replaceImage(
  source: string,
  problem: ImageProblem,
  url: string,
  alt: string,
): string {
  if (!problem.attributes)
    return replaceRange(source, problem, markdownImage(url, alt));
  const { src, alt: altRange } = problem.attributes;
  const srcText = `src={${JSON.stringify(url)}}`;
  const altText = `alt={${JSON.stringify(alt)}}`;
  if (!altRange) return replaceRange(source, src, `${srcText} ${altText}`);
  const [first, second] =
    src.from < altRange.from
      ? ([
          [src, srcText],
          [altRange, altText],
        ] as const)
      : ([
          [altRange, altText],
          [src, srcText],
        ] as const);
  return replaceRange(
    replaceRange(source, second[0], second[1]),
    first[0],
    first[1],
  );
}
