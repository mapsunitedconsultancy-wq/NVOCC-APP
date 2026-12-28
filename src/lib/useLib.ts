import { useEffect, useState } from 'react';

const ready = new Map<() => Promise<unknown>, unknown>();
/**
 * Fix 13 R10: logic that loads the first time a screen needs it, so the app itself still opens as fast as before.
 * null until it is there (a moment). `load` must be a constant outside the component.
 */
export function useLib<T>(load: () => Promise<T>): T | null {
  const [lib, setLib] = useState<T | null>(() => (ready.get(load) as T) || null);
  useEffect(() => {
    if (lib) return;
    let on = true;
    load().then(m => { ready.set(load, m); if (on) setLib(m); }, e => console.warn('A part of the app did not load; refresh the page.', e));
    return () => { on = false; };
  }, [lib, load]);
  return lib;
}
