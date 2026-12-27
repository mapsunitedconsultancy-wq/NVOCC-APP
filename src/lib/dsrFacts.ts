/**
 * Fix 13 F1: what is still pending on a job and how much free time is left, for the customer's daily report. The staff
 * screen and the customer-portal function both call this, so both reports say the same. It only calls the existing rules:
 * the cut-off board's items, Container Control's box clocks. Never a rate or an amount goes to the portal.
 */
import type { Shipment } from '../types';
import { pendingItemsReader, isCutoffJob } from './cutoffBoard';
import { jobBoxClocks } from './containerFleet';
import { isImportJob } from './importRoute';
import { buildJobTracking, type JobTrackingView } from './trackingMilestones';
import { getSystemDateISO } from '../utils/systemClock';

type Rec = Record<string, any>;
const id = (v: unknown) => String(v ?? '').trim();
const up = (v: unknown) => id(v).toUpperCase();
const live = (r: Rec) => Boolean(r) && !r.deleted_at && !r.deletedAt && !(r.deleted && typeof r.deleted === 'object');

export interface DsrPending { key: string; label: string; text: string; late: boolean; cutoffAt: number | null }
export interface DsrFacts {
  pending: DsrPending[];
  /** the box with the least free time: days left (negative = days over); null = no clock is running */
  freeDaysLeft: number | null;
  freeText: string;
}
/** The company's lists, with the names they have in the company snapshot. */
export interface DsrState {
  shipments: any[]; hbls?: any[]; mbls?: any[]; sailings?: any[]; managedContainers?: any[]; deliveryOrders?: any[]; vgmDeclarations?: any[]; chaJobs?: any[]; dgShipments?: any[];
  shippingInstructions?: any[]; arrivalNotices?: any[]; ddTariffs?: any[]; invoices?: any[];
}
/** India's calendar day of a moment, as the local midnight the free-time rules count with. */
export function istDayOf(now: Date): Date {
  const [y, m, d] = getSystemDateISO(now).split('-').map(Number);
  return new Date(y, m - 1, d);
}
export const trackingContext = (st: DsrState, now: Date) => ({ hbls: st.hbls, vgms: st.vgmDeclarations, sailings: st.sailings, containers: st.managedContainers, deliveryOrders: st.deliveryOrders, today: now });

export const jobHbls = (job: Rec, hbls: Rec[] | undefined): Rec[] => (hbls || []).filter(h => live(h) && h.status !== 'Cancelled' && (id(h.shipmentId) === id(job.id) || (id(job.hblNo) && up(h.hblNumber) === up(job.hblNo))));
export const jobDos = (job: Rec, st: DsrState): Rec[] => {
  const nos = new Set([up(job.hblNo), ...jobHbls(job, st.hbls).map(h => up(h.hblNumber))].filter(Boolean));
  return (st.deliveryOrders || []).filter(d => live(d) && d.status !== 'Cancelled' && (id(d.shipmentId) === id(job.id) || nos.has(up(d.blNumber))));
};

export type FactsReader = (job: any, tracking?: JobTrackingView) => DsrFacts & { /** staff only: D&D so far, all boxes, INR */ accruedINR: number; hasRate: boolean };

export function dsrFactsReader(st: DsrState, now: Date): FactsReader {
  const itemsOf = pendingItemsReader({
    shipments: st.shipments || [], sailings: st.sailings || [], hbls: st.hbls || [], shippingInstructions: st.shippingInstructions || [], vgms: st.vgmDeclarations || [],
    chaJobs: st.chaJobs || [], dgShipments: st.dgShipments || [], managedContainers: st.managedContainers || [],
  }, now);
  const today = istDayOf(now);
  return (job, given) => {
    const tracking = given || buildJobTracking(job, trackingContext(st, now));
    const pending: DsrPending[] = [];
    if (isCutoffJob(job)) {
      for (const i of itemsOf(job as Shipment)) pending.push({ key: i.key, label: i.label, late: i.state === 'late', cutoffAt: i.cutoffAt, text: `${i.detail}${i.cutoffAt !== null ? ` (cut-off ${i.cutoffText}${i.state === 'late' ? ', passed' : ''})` : ''}` });
    } else if (isImportJob(job) && tracking.status !== 'delivered') {
      const nos = new Set([up(job.hblNo), ...jobHbls(job, st.hbls).map(h => up(h.hblNumber))].filter(Boolean));
      const an = (st.arrivalNotices || []).some(a => live(a) && nos.has(up(a.hblNumber)));
      if (tracking.arrived && !an) pending.push({ key: 'an', label: 'Arrival notice', text: 'Arrival notice not made yet', late: false, cutoffAt: null });
      if (tracking.arrived && !jobDos(job, st).length) pending.push({ key: 'do', label: 'Delivery order', text: 'Delivery order not issued yet', late: false, cutoffAt: null });
    }
    const clocks = jobBoxClocks(job, (st.managedContainers || []) as any, st.ddTariffs as any, st.mbls || [], st.hbls || [], st.sailings || [], { today });
    let worst: { left: number; box: string } | null = null;
    for (const { dd, group } of clocks.boxes) {
      // without a rate Container Control shows no days either, so nothing is said here
      if (!dd.clockStarted || dd.isClosed || group === 'Closed' || !dd.hasRate) continue;
      const left = dd.chargeableDays > 0 ? -dd.chargeableDays : dd.daysLeft;
      if (!worst || left < worst.left) worst = { left, box: dd.containerNumber };
    }
    const day = (n: number) => `${n} day${n === 1 ? '' : 's'}`;
    const freeText = !worst ? '' : `${worst.left < 0 ? `Free time over by ${day(-worst.left)}` : worst.left === 0 ? 'Free time over' : `${day(worst.left)} left`}${clocks.boxes.length > 1 && worst.box ? ` (${worst.box})` : ''}`;
    return { pending, freeDaysLeft: worst ? worst.left : null, freeText, accruedINR: Math.round(clocks.liveINR), hasRate: clocks.boxes.some(b => b.dd.hasRate) };
  };
}
