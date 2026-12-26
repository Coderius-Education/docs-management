import type { CiMelding } from '../api/git';
import { friendlyName } from './authoring/folders';
import { checkLabel } from './concepts';

/** Teacher language for the rule names of the docs checks (docs/packages/shared/stijl.js). */
export const REGEL_TITEL: Record<string, string> = {
  spelling: 'Onbekend woord',
  emoji: 'Emoji in de tekst',
  'u-vorm': 'Spreek de leerling aan met je',
  uitroepteken: 'Uitroepteken',
  'all-caps': 'Woord in hoofdletters',
  'alt-tekst': 'Beschrijving bij de afbeelding',
  vulwoord: 'Vulwoord',
  superlatief: 'Overdreven woord',
  'formulaire-opener': 'Standaardzin aan het begin',
  'lege-overgang': 'Overgang zonder inhoud',
  'engels-opvulling': 'Engelse opvulling',
  passief: 'Lijdende vorm',
  'em-dash': 'Veel gedachtestreepjes',
  'vet-overdaad': 'Veel vetgedrukte tekst',
  'lange-zin': 'Lange zin',
  'herhaalde-opening': 'Regels beginnen hetzelfde',
  samenvatting: 'Samenvatting aan het eind',
  'leerling-vorm': 'Spreek de leerling direct aan',
};

/** An unknown rule id falls back to the name of the check, so ids never reach the page. */
export function meldingTitel(melding: Pick<CiMelding, 'title' | 'check'>): string {
  const title = melding.title.trim();
  if (Object.hasOwn(REGEL_TITEL, title)) return REGEL_TITEL[title];
  if (!title || /^[a-z0-9]+([-_][a-z0-9]+)*$/.test(title)) return checkLabel(melding.check);
  return title.charAt(0).toUpperCase() + title.slice(1);
}

/**
 * The failed jobs the server names as the reason it refuses to publish
 * (publish_block_reason in backend/app/github/pulls.py).
 */
export function blokkerendeChecks(publishBlocked: string | null): string[] {
  const match = /^Controle mislukt: (.+?)\.?$/.exec(publishBlocked ?? '');
  return match ? match[1].split(', ') : [];
}

export interface TodoItem {
  title: string;
  message: string;
  /** Only true when the server refuses to publish because of this check. */
  blocking: boolean;
  line: number | null;
  link: string | null;
}

export interface TodoGroup {
  key: string;
  title: string;
  detail: string | null;
  link: string | null;
  items: TodoItem[];
}

export function editorLink(
  melding: Pick<CiMelding, 'file' | 'line'>,
  branch: string,
): string | null {
  if (!melding.file) return null;
  const { site, scope, path } = melding.file;
  return `/sites/${site}/edit?${new URLSearchParams({
    path,
    ref: branch,
    scope,
    ...(melding.line ? { regel: String(melding.line) } : {}),
  })}`;
}

const GENERAL = 'algemeen';

/** Everything the check found, grouped by page; pages with a blocker come first. */
export function todoGroups(
  meldingen: CiMelding[],
  branch: string,
  publishBlocked: string | null,
): TodoGroup[] {
  const blocking = blokkerendeChecks(publishBlocked);
  const groups = new Map<string, TodoGroup>();
  const add = (group: Omit<TodoGroup, 'items'>, item: TodoItem) => {
    const existing = groups.get(group.key);
    if (existing) existing.items.push(item);
    else groups.set(group.key, { ...group, items: [item] });
  };
  const general = { key: GENERAL, title: 'Hele concept', detail: null, link: null };

  for (const melding of meldingen) {
    const { file, page } = melding;
    add(
      file
        ? {
            key: `${file.site}:${file.scope}:${file.path}`,
            title: friendlyName(file.path),
            detail: `${file.site} / ${file.path}`,
            link: editorLink({ file, line: null }, branch),
          }
        : page
          ? { key: `pagina:${page}`, title: friendlyName(page), detail: page, link: null }
          : general,
      {
        title: meldingTitel(melding),
        message: melding.message,
        blocking: melding.level === 'error' && blocking.includes(melding.check),
        line: melding.line,
        link: editorLink(melding, branch),
      },
    );
  }

  // `build` only sums up the other jobs, so it says nothing new next to them.
  const unexplained = blocking.filter(
    (check) =>
      (check !== 'build' || blocking.length === 1) &&
      !meldingen.some((m) => m.check === check && m.level === 'error'),
  );
  for (const check of unexplained)
    add(general, {
      title: `Niet gelukt: ${checkLabel(check)}`,
      message:
        'De controle geeft hier geen uitleg bij. Sla opnieuw op om de controle nog eens te laten lopen, of vraag een beheerder om mee te kijken.',
      blocking: true,
      line: null,
      link: null,
    });

  const blockersFirst = <T>(list: T[], blocks: (value: T) => boolean) => [
    ...list.filter(blocks),
    ...list.filter((value) => !blocks(value)),
  ];
  return blockersFirst(
    [...groups.values()].map((group) => ({
      ...group,
      items: blockersFirst(group.items, (item) => item.blocking),
    })),
    (group) => group.items.some((item) => item.blocking),
  );
}
