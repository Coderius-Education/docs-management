export interface Treffer {
  index: number;
  lengte?: number;
  bericht: string;
}
export interface Regel {
  naam: string;
  niveau: 'fout' | 'waarschuwing';
  metLinkdoelen?: boolean;
  nietIn?: RegExp;
  zoek: (tekst: string) => Iterable<Treffer>;
}
export const REGELS: Regel[];
export const REGELNAMEN: Set<string>;
export function alleenProza(tekst: string, opties?: { linkdoelen?: boolean }): string;
export function controleer(
  tekst: string,
  opties?: { bestand?: string },
): { regel: number; eind: number; naam: string; niveau: string; bericht: string }[];
