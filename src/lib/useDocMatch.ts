/** Fix 13 B: React glue for docMatch. Every screen that shows "2 differences" reads this one matcher. */
import { useMemo } from 'react';
import { useApp } from '../context/AppContext';
import type { DocMatchState, DocumentMatch } from './docMatch';
import { useLib } from './useLib';
import { getNow } from './time';

export function useDocMatchState(): DocMatchState {
  const { shipments, hbls, mbls, shippingInstructions, vgmDeclarations, chaJobs, managedContainers, aiReads } = useApp();
  return useMemo(() => ({ shipments: shipments as any[], hbls: hbls as any[], mbls: mbls as any[], shippingInstructions: shippingInstructions as any[], vgmDeclarations: vgmDeclarations as any[], chaJobs: chaJobs as any[], managedContainers: managedContainers as any[], aiReads }),
    [shipments, hbls, mbls, shippingInstructions, vgmDeclarations, chaJobs, managedContainers, aiReads]);
}
const loadDocMatch = () => import('./docMatch');
const noMatch = (_jobId: string): DocumentMatch | null => null;

export function useDocMatch() {
  const state = useDocMatchState();
  const lib = useLib(loadDocMatch);
  const match = useMemo(() => (lib ? lib.documentMatcher(state, getNow()) : noMatch), [lib, state]);
  return { state, match, lib };
}
