/**
 * Round 11c fix 5 (A1/A2/A3): React glue for trackingMilestones. Every screen that shows a job's status or milestones
 * calls this, so they all read the same facts (HBLs, VGMs, sailings, containers, delivery orders) the same way.
 */
import { useMemo, useCallback } from 'react';
import { useApp } from '../context/AppContext';
import { buildJobTracking, jobCarrierName, jobCarrierScac, type JobTrackingView, type MilestoneContext } from './trackingMilestones';

export function useJobTracking() {
  const { hbls, mbls, vgmDeclarations, sailings, managedContainers, deliveryOrders } = useApp();
  const ctx = useMemo<MilestoneContext>(() => ({
    hbls: hbls as any[], vgms: vgmDeclarations as any[], sailings: sailings as any[],
    containers: managedContainers as any[], deliveryOrders: deliveryOrders as any[],
  }), [hbls, vgmDeclarations, sailings, managedContainers, deliveryOrders]);
  const trackingOf = useCallback((job: any): JobTrackingView => buildJobTracking(job, { ...ctx, today: new Date() }), [ctx]);
  const carrierOf = useCallback((job: any): string => jobCarrierName(job, mbls as any[], hbls as any[], sailings as any[]), [mbls, hbls, sailings]);
  const carrierScacOf = useCallback((job: any): string => jobCarrierScac(job, mbls as any[], hbls as any[], sailings as any[]), [mbls, hbls, sailings]);
  return { trackingOf, carrierOf, carrierScacOf, ctx };
}
