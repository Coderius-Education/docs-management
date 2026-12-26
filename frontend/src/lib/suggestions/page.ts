// Checks that read the page as a document: syntax, settings, images and links.
import YAML, { isMap, isScalar } from 'yaml';
import type { ContentScope } from '../../api/types';
import type { LinkIndex, LinkPage } from '../../api/links';
import { findImageProblems } from '../authoring/assets';
import { propertySchema, validateProperties } from '../authoring/properties';
import { describeSiteUrl, formatSiteUrl, parseSiteUrl } from '../authoring/siteLinks';
import { parseTree, range, type LessonNode } from '../authoring/syntax';
import { extractFrontmatterYaml, splitFrontmatter } from '../frontmatter';
import { lineRange } from './edits';
import type { Draft } from './ids';
import type { SuggestionFix, TextRange } from './types';

export interface PageContext {
  site: string;
  scope: ContentScope;
  path: string;
  /** Undefined while loading or when it is not available: then links stay quiet. */
  links?: LinkIndex;
  /** Files of this course in the open concept, relative to docs/. */
  files?: string[];
}

const CANNOT_PUBLISH = 'Zolang dit er staat, kan het concept niet worden gepubliceerd.';
const CANNOT_SAVE = 'Zolang dit er staat, kun je niet opslaan.';

/** The visible part of a line, for something that only has a starting point. */
function restOfLine(content: string, offset: number): TextRange {
  let from = Math.min(offset, content.length);
  // At the end of a line or of the file the cause is in the text before it.
  while (from > 0 && /^\s*$/.test(content.slice(from, content.indexOf('\n', from) + 1 || undefined)))
    from--;
  let to = content.indexOf('\n', from);
  if (to < 0) to = content.length;
  while (from < to && /\s/.test(content[from])) from++;
  while (to > from && /\s/.test(content[to - 1])) to--;
  return { from, to };
}

function syntaxMessage(reason: string): string {
  const open = reason.match(/closing tag for `<([^>\s`]*)/)?.[1];
  if (open !== undefined)
    return `Het onderdeel <${open}> wordt niet afgesloten. Zet er </${open}> achter.`;
  const closing = reason.match(/Unexpected closing (?:tag|slash) `<\/([^>\s`]*)/)?.[1];
  if (closing !== undefined) return `Hier staat </${closing}>, maar <${closing}> begint nergens.`;
  if (/import|export/i.test(reason)) return 'Deze importregel klopt niet.';
  if (/expression|acorn|\}/i.test(reason))
    return 'Tussen { en } staat iets wat de site niet kan lezen. Bedoel je de tekens zelf, schrijf dan \\{ en \\}.';
  if (/Unexpected (character|end of file)|before name|in name/i.test(reason))
    return 'Na < verwacht de site een onderdeel. Bedoel je het teken zelf, schrijf dan &lt;.';
  return 'Hier staat iets wat de site niet kan lezen.';
}

function syntaxProblem(error: unknown, body: string, offset: number): Draft {
  const { reason = String(error), place } = error as {
    reason?: string;
    place?: { line: number; column: number } | { start: { line: number; column: number } };
  };
  // "Expected a closing tag for `<Tabs>` (3:1-3:7)" points at the end of the
  // text; the opening tag between the brackets is what the editor looks for.
  const tag = reason.match(/\((\d+):(\d+)-\d+:\d+\)/);
  const point = tag
    ? { line: Number(tag[1]), column: Number(tag[2]) }
    : place && ('start' in place ? place.start : place);
  const line = point && lineRange(body, point.line);
  const at = line ? restOfLine(body, Math.min(line.from + point.column - 1, line.to)) : undefined;
  return {
    source: 'syntax',
    severity: 'blocking',
    rule: 'mdx',
    title: 'De site kan deze tekst niet lezen',
    message: `${syntaxMessage(reason)} ${CANNOT_PUBLISH}`,
    ...(at && at.to > at.from && { range: { from: at.from + offset, to: at.to + offset } }),
  };
}

function settingRange(content: string, yaml: string, field: string): TextRange | undefined {
  const start = content.indexOf('\n') + 1;
  const document = YAML.parseDocument(yaml);
  if (!isMap(document.contents)) return undefined;
  const key = field.split('.')[0];
  const pair = document.contents.items.find((item) => isScalar(item.key) && item.key.value === key);
  const place = isScalar(pair?.key) ? pair.key.range : undefined;
  return place ? restOfLine(content, start + place[0]) : undefined;
}

function checkSettings(content: string, scope: ContentScope): Draft[] {
  const split = splitFrontmatter(content);
  if (split.error) {
    const yaml = extractFrontmatterYaml(content) ?? '';
    const start = content.indexOf('\n') + 1;
    const position = YAML.parseDocument(yaml).errors[0]?.pos[0] ?? 0;
    return [
      {
        source: 'syntax',
        severity: 'blocking',
        rule: 'yaml',
        title: 'De pagina-instellingen zijn niet te lezen',
        message: `Bovenaan in de broncode staat een regel die niet klopt. ${CANNOT_SAVE}`,
        range: restOfLine(content, start + position),
      },
    ];
  }
  const kind = scope === 'docs' ? 'docs' : 'pages';
  const labels = new Map(propertySchema(kind).map((field) => [field.key, field.label]));
  const yaml = extractFrontmatterYaml(split.rawFrontmatter) ?? '';
  return Object.entries(validateProperties(split.frontmatter, kind)).map(([field, message]) => {
    const place = settingRange(content, yaml, field);
    return {
      source: 'instelling',
      severity: 'blocking',
      rule: `instelling:${field}`,
      title: labels.get(field) ?? labels.get(field.split('.')[0]) ?? 'Pagina-instelling',
      message: `${message} ${CANNOT_SAVE}`,
      field,
      ...(place && { range: place }),
    };
  });
}

function visit(node: LessonNode, use: (node: LessonNode) => void) {
  use(node);
  node.children?.forEach((child) => visit(child, use));
}

const segments = (route: string) => route.split('/').filter(Boolean);

/** Compares a route with a file name the way Docusaurus derives one from the other. */
function routeOfFile(file: string): string {
  const parts = segments(file.replace(/\.mdx?$/i, '').toLowerCase()).map((part) =>
    part.replace(/^\d+[-_. ]+(?=\S)/, ''),
  );
  const last = parts.at(-1);
  if (last === 'index' || last === 'readme' || (parts.length > 1 && last === parts.at(-2))) parts.pop();
  return parts.join('/');
}

/** A page with the same last part in the same course: usually a moved lesson. */
function samePlaceElsewhere(pages: LinkPage[], route: string): LinkPage[] {
  const last = segments(route).at(-1);
  return pages.filter((page) => last && segments(page.path).at(-1) === last).slice(0, 3);
}

function checkLink(url: string, node: TextRange, urlRange: TextRange | null, context: PageContext): Draft | null {
  const { links, site, files } = context;
  const base = { source: 'link', severity: 'suggestion', range: node } as const;
  if (url.startsWith('site:') && !parseSiteUrl(url))
    return {
      ...base,
      severity: 'blocking',
      rule: 'link:vorm',
      title: 'Deze link klopt niet',
      message: `Een link naar een pagina heeft een cursus en een pad nodig, zoals site:python/docs/lussen. Kies de pagina opnieuw met Link naar pagina. ${CANNOT_PUBLISH}`,
    };
  if (!links) return null;
  // `/docs/x` and `/python/docs/x` both point inside this course.
  let target = parseSiteUrl(url);
  if (!target && /^\/(?!\/)/.test(url)) {
    const [path, anchor] = url.replace(/\?[^#]*/, '').split('#');
    if (/\.[a-z\d]{2,5}$/i.test(path)) return null;
    const own = links.sites.find((s) => s.site === site);
    const inside = path.startsWith(`/${site}/`) ? path.slice(site.length + 1) : path;
    if (!own || !/^\/docs(\/|$)/.test(inside)) return null;
    target = { site, route: inside, ...(anchor && { anchor }) };
  }
  if (!target) return null;
  const known = links.sites.find((s) => s.site === target.site);
  const status = describeSiteUrl(links, formatSiteUrl(target))?.status;
  if (!status || status === 'ok' || status === 'unindexed' || known?.stale) return null;
  // The index is the published version. A page or heading that is new in a
  // concept is not in it, so this never says that a link is broken.
  if (status === 'unknown-site')
    return {
      ...base,
      rule: 'link:cursus',
      title: 'Link nog niet te controleren',
      message: `Er is geen gepubliceerde cursus "${target.site}". Bij een nieuwe cursus klopt dat; controleer anders de link.`,
    };
  if (status === 'missing-anchor')
    return {
      ...base,
      rule: 'link:kop',
      title: 'Kopje nog niet te controleren',
      message: `Het kopje "${target.anchor}" staat niet in de gepubliceerde versie van de pagina. Is het nieuw of een kleiner kopje, dan kan de link kloppen.`,
    };
  const route = segments(target.route.toLowerCase()).slice(1).join('/');
  if (target.site === site && files?.some((file) => routeOfFile(file) === route)) return null;
  const fixes: SuggestionFix[] = urlRange
    ? samePlaceElsewhere(known!.pages, target.route).map((page) => ({
        label: page.title,
        replacement: formatSiteUrl({ site: target.site, route: page.path }),
        range: urlRange,
      }))
    : [];
  return {
    ...base,
    rule: 'link:pagina',
    title: 'Link nog niet te controleren',
    message: `De pagina ${target.route} staat niet in de gepubliceerde versie van ${known!.label}. Is de pagina nieuw, dan klopt de link.${
      fixes.length ? ' Bedoelde je een van deze pagina’s?' : ''
    }`,
    ...(fixes.length > 0 && { fixes }),
  };
}

function checkMetadata(content: string, path: string): Draft[] {
  try {
    const value: unknown = path.endsWith('.json') ? JSON.parse(content) : YAML.parse(content);
    if (value && typeof value === 'object' && !Array.isArray(value)) return [];
  } catch {
    // Reported below.
  }
  return [
    {
      source: 'syntax',
      severity: 'blocking',
      rule: 'metadata',
      title: 'De instellingen zijn niet te lezen',
      message: `Er staat een fout in de broncode van dit bestand. ${CANNOT_SAVE}`,
    },
  ];
}

export function checkPage(content: string, context: PageContext): Draft[] {
  if (context.scope === 'metadata') return checkMetadata(content, context.path);
  const drafts = checkSettings(content, context.scope);
  const split = splitFrontmatter(content);
  if (split.error) return drafts;
  const offset = content.length - split.body.length;
  const place = (r: TextRange) => ({ from: r.from + offset, to: r.to + offset });
  let tree: LessonNode;
  try {
    tree = parseTree(split.body);
  } catch (error) {
    return [...drafts, syntaxProblem(error, split.body, offset)];
  }
  for (const problem of findImageProblems(split.body, tree))
    drafts.push({
      source: 'afbeelding',
      severity: 'blocking',
      rule: 'afbeelding:adres',
      title: 'Deze afbeelding is niet opgeslagen',
      message: `De afbeelding heeft een tijdelijk of ongeldig adres. Upload hem opnieuw, of gebruik een adres dat begint met https:// of /img/. ${CANNOT_SAVE}`,
      range: place(problem),
    });
  visit(tree, (node) => {
    if ((node.type !== 'link' && node.type !== 'definition') || !node.url) return;
    const r = range(node);
    const at = split.body.slice(r.from, r.to).lastIndexOf(node.url);
    const draft = checkLink(
      node.url,
      place(r),
      at < 0 ? null : place({ from: r.from + at, to: r.from + at + node.url.length }),
      context,
    );
    if (draft) drafts.push(draft);
  });
  return drafts;
}
