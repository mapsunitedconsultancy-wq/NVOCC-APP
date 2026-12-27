import React, { Suspense, lazy, useEffect, useState } from 'react';

const AskPanel = lazy(() => import('./AskPanel'));
/** Any "Ask" button opens the panel with this. */
export const openAsk = () => window.dispatchEvent(new Event('nvocc:ask'));

/** Fix 13 G5: keeps the Ask panel (loaded on first use). Closing hides it; signing out removes it with its chat. */
export const AskHost: React.FC = () => {
  const [open, setOpen] = useState<boolean | null>(null);
  useEffect(() => { const show = () => setOpen(true); window.addEventListener('nvocc:ask', show); return () => window.removeEventListener('nvocc:ask', show); }, []);
  return open === null ? null : <Suspense fallback={null}><AskPanel hidden={!open} onClose={() => setOpen(false)} /></Suspense>;
};
