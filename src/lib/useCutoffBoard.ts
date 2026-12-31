/** Fix 13 C: React glue for cutoffBoard. The Sailing Hub, dashboard, My tasks, DSR and job page all read the same board. */
import { useEffect, useMemo, useState } from 'react';
import { useApp } from '../context/AppContext';
import type { CutoffState, CutoffVessel } from './cutoffBoard';
import { useLib } from './useLib';
import { getNow } from './time';

export function useCutoffState(): CutoffState {
  const { shipments, sailings, hbls, shippingInstructions, vgmDeclarations, chaJobs, dgShipments, managedContainers, communications, cutoffSettings } = useApp();
  return useMemo(() => ({
    shipments, sailings, hbls, shippingInstructions, vgms: vgmDeclarations as any[], chaJobs: chaJobs as any[], dgShipments: dgShipments as any[],
    managedContainers: managedContainers as any[], communications, cutoffSettings,
  }), [shipments, sailings, hbls, shippingInstructions, vgmDeclarations, chaJobs, dgShipments, managedContainers, communications, cutoffSettings]);
}

/** The clock of the countdowns: ticks once a minute. */
export function useMinute(): Date {
  const [now, setNow] = useState(() => getNow());
  useEffect(() => { const t = setInterval(() => setNow(getNow()), 60_000); return () => clearInterval(t); }, []);
  return now;
}

export const loadBoard = () => import('./cutoffBoard');
const NONE: CutoffVessel[] = [];

export function useCutoffBoard() {
  const state = useCutoffState();
  const now = useMinute();
  const lib = useLib(loadBoard);
  const board = useMemo(() => (lib ? lib.buildCutoffBoard(state, now) : NONE), [lib, state, now]);
  return { board, state, now, lib };
}
