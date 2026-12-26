import { findImageProblems } from './assets';
import { sectionPathAt } from './homepage';
import { propertySchema } from './properties';

/** Something that stops saving, with the place where the teacher can fix it. */
export interface StudioProblem {
  id: string;
  message: string;
  /** Name of the place, for the list in the toolbar. */
  place: string;
  /** Section on the page, numbered like the homepage editor does. */
  section?: string;
  panel?: 'navbar' | 'footer' | 'announcement' | 'style' | 'site';
  /** Fold of the Site panel. */
  part?: string;
  /** `data-field` of the control to focus. */
  field?: string;
  colorMode?: 'light' | 'dark';
}

const STYLE_TOKENS = new Set([
  '--ifm-color-primary',
  '--ifm-background-color',
  '--ifm-font-color-base',
  '--ifm-font-family-base',
  '--ifm-font-size-base',
  '--ifm-font-family-monospace',
  '--ifm-container-width',
  '--ifm-global-radius',
]);

/** Panel and field that edit a course setting; settings without a control go to Broncode. */
export function settingPlace(path: string): Omit<StudioProblem, 'id' | 'message'> {
  const token = /^tokens\.(light|dark)\.(.+)$/.exec(path);
  if (token && STYLE_TOKENS.has(token[2]))
    return { place: 'Stijl', panel: 'style', field: path, colorMode: token[1] as 'light' | 'dark' };
  for (const [prefix, place, panel] of [
    ['themeConfig.navbar', 'Koptekst', 'navbar'],
    ['themeConfig.footer', 'Voettekst', 'footer'],
    ['themeConfig.announcementBar', 'Mededeling', 'announcement'],
  ] as const)
    if (path.startsWith(prefix)) return { place, panel, field: path };
  if (path.startsWith('themeConfig.tableOfContents'))
    return { place: 'Site, Lesnavigatie', panel: 'site', part: 'docs', field: path };
  if (path.startsWith('themeConfig.colorMode'))
    return { place: 'Site, Licht en donker', panel: 'site', part: 'colorMode', field: path };
  return { place: 'Site, Broncode', panel: 'site', part: 'source', field: 'source' };
}

export function settingProblems(errors: Record<string, string>): StudioProblem[] {
  return Object.entries(errors).map(([path, message]) => ({
    id: `instelling:${path}`,
    message,
    ...settingPlace(path),
  }));
}

export function imageSectionProblems(body: string): StudioProblem[] {
  return findImageProblems(body).map(({ from: offset }) => ({
    id: `afbeelding:${offset}`,
    message:
      'Deze afbeelding heeft een tijdelijk of ongeldig adres. Kies een afbeelding van de cursus of een https-adres.',
    place: 'Afbeelding op de pagina',
    section: sectionPathAt(body, offset),
    field: 'src',
  }));
}

/** Problems in the settings of the page file itself, shown under Site → Deze pagina. */
export function pageProblems(
  frontmatter: Record<string, unknown>,
  errors: Record<string, string>,
): StudioProblem[] {
  const at = (key: string, message: string): StudioProblem => ({
    id: `pagina:${key}`,
    message,
    place: 'Site, Deze pagina',
    panel: 'site',
    part: 'page',
    field: `pagina:${key}`,
  });
  const label = (key: string) =>
    propertySchema('pages').find((entry) => entry.key === key.split('.')[0])?.label;
  return [
    ...(['draft', 'unlisted'] as const)
      .filter((key) => frontmatter[key] === true)
      .map((key) =>
        at(
          key,
          key === 'draft'
            ? 'De startpagina kan niet als kladversie worden gemarkeerd. Gebruik daarvoor een concept.'
            : 'De startpagina kan niet worden verborgen in menu en zoekmachines.',
        ),
      ),
    ...(frontmatter.slug !== undefined && frontmatter.slug !== '/'
      ? [at('slug', 'De startpagina gebruikt altijd het adres /.')]
      : []),
    ...Object.entries(errors).map(([key, message]) =>
      at(key, label(key) ? `${label(key)}: ${message}` : message),
    ),
  ];
}
