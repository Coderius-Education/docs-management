import type { SiteInfo, SubjectInfo } from '../api/types';

export interface SiteGroup {
  key: string;
  title: string;
  domain?: string;
  sites: SiteInfo[];
}

/** Group key for the main site and sites without a known Vak. */
export const OTHER_GROUP = '__overig';

export const SIDEBAR_CLOSED_KEY = 'beheer:sidebar:gesloten-vakken';
export const SIDEBAR_OPENED_KEY = 'beheer:sidebar:open-vakken';
export const SIDEBAR_EDITING_KEY = 'beheer:sidebar:tijdens-bewerken';
export const DASHBOARD_CLOSED_KEY = 'beheer:dashboard:gesloten-vakken';

/** One group per Vak in registry order; the main site (no Vak) comes last. Empty groups are dropped. */
export function groupSitesBySubject(
  sites: SiteInfo[] | undefined,
  subjects: SubjectInfo[] | undefined,
): SiteGroup[] {
  const allSites = sites ?? [];
  const known = new Set((subjects ?? []).map((s) => s.slug));
  return [
    ...(subjects ?? []).map((subject) => ({
      key: subject.slug,
      title: subject.display_name,
      domain: subject.domain,
      sites: allSites.filter((site) => site.subject === subject.slug),
    })),
    {
      key: OTHER_GROUP,
      title: 'Hoofdsite en overig',
      sites: allSites.filter((site) => !site.subject || !known.has(site.subject)),
    },
  ].filter((group) => group.sites.length > 0);
}

function normalize(text: string) {
  return text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
}

/** Sites whose name, slug or address contains the query (case- and accent-insensitive). */
export function filterSites(sites: SiteInfo[], query: string): SiteInfo[] {
  const needle = normalize(query.trim());
  if (!needle) return sites;
  return sites.filter((site) =>
    [site.display_name, site.slug, site.url].some((field) =>
      normalize(field).includes(needle),
    ),
  );
}

/** Keys of the closed Vakken as stored; anything unreadable means "all open". */
export function parseClosed(raw: string | null | undefined): string[] {
  try {
    const parsed = JSON.parse(raw ?? '[]');
    return Array.isArray(parsed) ? parsed.filter((k): k is string => typeof k === 'string') : [];
  } catch {
    return [];
  }
}

/** The Vak of the course or Vakpagina this address belongs to. */
export function subjectOfPath(pathname: string, groups: SiteGroup[]): string | undefined {
  const [, kind, slug] = pathname.split('/');
  if (kind === 'vakken') return slug;
  if (kind !== 'sites') return undefined;
  return groups.find((group) => group.sites.some((site) => site.slug === slug))?.key;
}

/** What the teacher opened or closed wins; otherwise only the current Vak is open. */
export function isSidebarOpen(
  key: string,
  current: string | undefined,
  opened: string[],
  closed: string[],
): boolean {
  if (opened.includes(key)) return true;
  if (closed.includes(key)) return false;
  return key === current;
}
