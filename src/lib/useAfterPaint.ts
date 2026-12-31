/**
 * Fix 15b X3/X6: true once the screen has been drawn and the browser has a quiet moment (at most ~1.5 s later). A new
 * line that needs a heavy calculation waits for this, so the page a person opened appears as fast as before and the
 * line fills in a moment later.
 */
import { useEffect, useState } from 'react';

export function useAfterPaint(): boolean {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const w = window as any;
    if (typeof w.requestIdleCallback === 'function') {
      const id = w.requestIdleCallback(() => setReady(true), { timeout: 1500 });
      return () => w.cancelIdleCallback?.(id);
    }
    const id = setTimeout(() => setReady(true), 200);
    return () => clearTimeout(id);
  }, []);
  return ready;
}
