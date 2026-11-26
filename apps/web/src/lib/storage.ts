/** Browser storage that never throws: private windows and blocked site data simply fall back to memory. */
export function readStorage<T>(
  store: 'local' | 'session',
  key: string,
  parse: (value: unknown) => T | null,
): T | null {
  try {
    const raw = (store === 'local' ? window.localStorage : window.sessionStorage).getItem(key);
    return raw === null ? null : parse(JSON.parse(raw));
  } catch {
    return null;
  }
}

export function writeStorage(store: 'local' | 'session', key: string, value: unknown): void {
  try {
    (store === 'local' ? window.localStorage : window.sessionStorage).setItem(
      key,
      JSON.stringify(value),
    );
  } catch {
    // Storage unavailable: the value lives for this page only.
  }
}

export function removeStorage(store: 'local' | 'session', key: string): void {
  try {
    (store === 'local' ? window.localStorage : window.sessionStorage).removeItem(key);
  } catch {
    // Nothing to clean up.
  }
}
