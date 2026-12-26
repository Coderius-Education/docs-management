const MAX = 500;
type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

/** Not per concept: the same page keeps its choices in the next concept. */
export function ignoredStorageKey(user: string, site: string, page: string): string {
  return `docs-genegeerd:${JSON.stringify([user, site, page])}`;
}

export function readIgnored(storage: Store, key: string): string[] {
  try {
    const value: unknown = JSON.parse(storage.getItem(key) ?? '[]');
    return Array.isArray(value) ? value.filter((entry) => typeof entry === 'string') : [];
  } catch {
    return [];
  }
}

/** Without storage a choice still holds until the page is closed. */
export function writeIgnored(storage: Store, key: string, ignored: string[]): void {
  try {
    if (ignored.length) storage.setItem(key, JSON.stringify(ignored.slice(-MAX)));
    else storage.removeItem(key);
  } catch {
    // Vol of geblokkeerd.
  }
}
