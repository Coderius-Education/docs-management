import YAML from 'yaml';
import { extractFrontmatterYaml, type SplitDoc } from '../frontmatter';
import { friendlyName } from './folders';
import { textContent, type LessonNode } from './syntax';

export interface PageProblem {
  message: string;
  /** The parser's own words, for whoever wants them. */
  detail: string;
  /** 1-based line in the full file. */
  line?: number;
}

const lineCount = (text: string) => text.split('\n').length - 1;

/** Why the visual editor cannot open a page, in the terms of the full file. */
export function pageProblem(
  content: string,
  split: SplitDoc,
  bodyError: string | undefined,
): PageProblem | undefined {
  if (split.error) {
    const yaml = extractFrontmatterYaml(content) ?? '';
    const error = YAML.parseDocument(yaml).errors[0];
    return {
      message:
        'De instellingen bovenaan deze pagina zijn niet te lezen. Vaak ontbreekt er een aanhalingsteken of een spatie na de dubbele punt.',
      detail: error?.message ?? split.error,
      line: 1 + (error?.linePos?.[0].line ?? 1),
    };
  }
  if (!bodyError) return undefined;
  const line = bodyError.match(/(\d+):\d+/)?.[1];
  return {
    message:
      'Hier staat code die de editor niet begrijpt. Vaak is dat een los < of { in gewone tekst, of een onderdeel dat niet is afgesloten.',
    detail: bodyError,
    line: line ? lineCount(split.rawFrontmatter) + Number(line) : undefined,
  };
}

export function pageTitle(
  frontmatter: Record<string, unknown>,
  tree: LessonNode | undefined,
  path: string,
): string {
  if (typeof frontmatter.title === 'string' && frontmatter.title.trim())
    return frontmatter.title.trim();
  const heading = tree?.children?.find(
    (node) => node.type === 'heading' && node.depth === 1,
  );
  return (heading && textContent(heading).trim()) || friendlyName(path);
}

/** The page setting that the text at `offset`, somewhere in the frontmatter, belongs to. */
export function settingAt(content: string, offset: number): string | undefined {
  const end = content.indexOf('\n', offset);
  return content
    .slice(0, end < 0 ? undefined : end)
    .split('\n')
    .reverse()
    .map((line) => line.match(/^([\w-]+)\s*:/)?.[1])
    .find(Boolean);
}
