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

/**
 * Fix 15b X: start loading now, so the screen that needs it finds the code ready in its first pass (no extra redraw
 * of a big screen a moment later). `load` must be the same constant the screen passes to useLib.
 */
export function preloadLib<T>(load: () => Promise<T>): void {
  if (ready.has(load)) return;
  load().then(m => { ready.set(load, m); }, () => undefined);
}
