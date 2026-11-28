import { useQuery } from '@tanstack/react-query';

import { api } from './client';

/** Een kop op een gebouwde pagina: [id, tekst, niveau]. */
export type LinkHeading = [id: string, text: string, level: number];

export interface LinkPage {
  /** Route binnen de site, zonder basispad: '/docs/lussen'. */
  path: string;
  title: string;
  kind: 'docs' | 'category' | 'page' | 'blog';
  headings: LinkHeading[];
}

export interface LinkSite {
  site: string;
  label: string;
  /** Vak van de cursus (informatica, wo, …); null voor de homepage. */
  subject: string | null;
  build_id: number;
  built_at: string | null;
  /** De nieuwste build was onleesbaar; deze index komt van een oudere. */
  stale: boolean;
  pages: LinkPage[];
}

export interface LinkIndex {
  sites: LinkSite[];
  /** Sites zonder leesbare main-build. */
  missing: string[];
}

/** Alle pagina's en koppen van alle sites, uit de gepubliceerde builds. */
export function useLinkIndex(enabled = true) {
  return useQuery({
    queryKey: ['links-index'],
    queryFn: async (): Promise<LinkIndex> => {
      const data = await api<Partial<LinkIndex>>('/api/links/index');
      return { sites: data?.sites ?? [], missing: data?.missing ?? [] };
    },
    staleTime: 10 * 60 * 1000,
    enabled,
  });
}

export interface InboundLink {
  site: string;
  label: string;
  /** Route van de pagina met de link, binnen zijn site. */
  path: string;
  title: string;
  /** De bron ligt zelf in de map die verplaatst of verwijderd wordt. */
  inside: boolean;
}

export type InboundLinks =
  | { checked: true; stale: boolean; links: InboundLink[] }
  | { checked: false; reason: 'geen_build' | 'niet_gepubliceerd'; links: [] };

/** Gepubliceerde pagina's die naar een les of map linken. */
export function useInboundLinks(
  site: string,
  target: { kind: 'page' | 'folder'; path: string } | null,
  scope: 'docs' | 'pages',
) {
  return useQuery({
    queryKey: ['inbound-links', site, scope, target?.kind, target?.path],
    queryFn: () =>
      api<InboundLinks>(`/api/sites/${site}/inbound-links`, {
        params: { scope, kind: target!.kind, path: target!.path },
      }),
    enabled: target !== null,
    staleTime: 5 * 60 * 1000,
  });
}
