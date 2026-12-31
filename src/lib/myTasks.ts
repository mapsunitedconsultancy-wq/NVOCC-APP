/**
 * Fix 10 D7: auto status + "My tasks today". One place that works out which jobs can be marked sailed / arrived, and
 * the list of things due today. Every count reuses the module rule (same functions as the screens) and invents nothing.
 */
import { Shipment, Invoice, HBL, ShippingInstruction, DeliveryOrderItem } from '../types';
import type { ManagedContainer } from '../data/container-control/types';
import { parseStandardDate } from '../utils/systemClock';
import { csnDueBadge, type CsnDueBadge } from './csnPack';
import { ddBoxesToBill } from './ddInvoice';
import { getOverdueInvoices } from './invoiceOverdue';
import type { OpeningEntry } from './openingBalances';
import { istDayOf } from './time';
import { can, canAccessModule } from '../utils/rbac';
import { buildEmptyStock } from './emptyStock';

const toTime = (d?: string) => { const s = String(d || '').trim(); if (!s) return NaN; const t = parseStandardDate(s).getTime(); return isNaN(t) ? NaN : t; };
const past = (d: string | undefined, now: Date) => { const t = toTime(d); return !isNaN(t) && t <= now.getTime(); };

const SAILED_OR_LATER: Shipment['status'][] = ['sailed', 'transhipment', 'discharged', 'destination_cfs', 'delivered', 'on_vessel'];
export const ARRIVED_OR_LATER: Shipment['status'][] = ['at_port', 'discharged', 'destination_cfs', 'delivered'];

/** Can this job be marked "Sailed"? Its ETD/ATD has passed and it is not already sailed or beyond. */
export function canMarkSailed(job: Shipment, now: Date): boolean {
  if (!job || job.status === 'cancelled') return false;
  if (SAILED_OR_LATER.includes(job.status)) return false;
  return past(job.atd || job.etd, now);
}
// Fix 11 C1: the callers pass the job with its SHOWN status ({ ...job, status: trackingOf(job).status }), so an old
// import saved as at_port ("IGM filed") is read as Arrived here too.

/** Can this (import) job be marked "Arrived"? Its ETA has passed and it is not already arrived or beyond. */
export function canMarkArrived(job: Shipment, now: Date): boolean {
  if (!job || job.status === 'cancelled') return false;
  if (job.jobType !== 'Import') return false;
  if (ARRIVED_OR_LATER.includes(job.status)) return false;
  return past(job.eta, now);
}

export interface MyTaskLine {
  key: string;
  label: string;
  count: number;
  view: string;      // the AppContext view this line opens
  param?: string;    // Fix 13: the filter the view opens with
  hint?: string;
}

export interface MyTasksContext {
  shipments: Shipment[];
  invoices: Invoice[];
  hbls: HBL[];
  shippingInstructions: ShippingInstruction[];
  deliveryOrders: DeliveryOrderItem[];
  vgmDeclarations: Array<{ shipmentId?: string }>;
  egmFilings: Array<{ vesselVoyage?: string; voyageNo?: string; vessel?: string }>;
  fleet: ManagedContainer[];
  ddTariffs?: any[];
  /** Fix 14 N6: so the D&D clocks and the overdue bills are the ones Container Control and Invoicing show */
  sailings?: any[];
  openingBalances?: OpeningEntry[];
  now: Date;
  idleDays?: number;
  /** Fix 13 B3: jobs with document differences sailing in 7 days (docMatch.jobsWithDifferencesSailing) */
  docDifferenceJobs?: string[];
  /** Fix 13 C2: jobs with a cut-off in the next 24 hours and something still missing (cutoffBoard.jobsDueWithin) */
  cutoffsDue24?: number;
  /** Fix 13 E5: shipping lines' rates that end in 7 days (from the rate library; undefined = not known) */
  ratesExpiring?: number;
}

const live = (r: any) => Boolean(r) && !r.deleted_at && !r.deletedAt; // Fix 14 X4: a deleted record is never a task
const activeJob = (s: Shipment) => live(s) && s.status !== 'cancelled';
/** Fix 15b S1: the one rule for "this invoice counts as raised for the job" (not deleted, not cancelled, not a credit note). */
export const isActiveJobInvoice = (i: Invoice, jobId: string): boolean =>
  live(i) && i.shipmentId === jobId && i.status !== 'Cancelled' && i.invoiceType !== 'Credit Note';
const hasActiveInvoice = (invoices: Invoice[], jobId: string) => invoices.some(i => isActiveJobInvoice(i, jobId));

// Fix 13 G2: the lists behind three of the lines, so "Ask" shows exactly the records My tasks counts.
/** Jobs that have sailed and have no (non-cancelled) invoice yet. */
export const jobsToInvoice = (shipments: Shipment[], invoices: Invoice[]): Shipment[] =>
  (shipments || []).filter(s => activeJob(s) && SAILED_OR_LATER.includes(s.status) && !hasActiveInvoice(invoices || [], s.id));
/** Import HBLs whose CSN deadline is overdue or within 24 h. */
export function csnDueHbls(shipments: Shipment[], hbls: HBL[], now: Date): Array<{ hbl: HBL; job?: Shipment; badge: CsnDueBadge }> {
  const jobById = new Map((shipments || []).map(s => [s.id, s]));
  return (hbls || []).filter(live).flatMap(hbl => {
    const job = jobById.get(hbl.shipmentId); if (job && !activeJob(job)) return [];
    const badge = csnDueBadge(job?.eta || '', job?.jobType === 'Import', now);
    return badge && (badge.state === 'overdue' || badge.state === 'soon') ? [{ hbl, job, badge }] : [];
  });
}
/** Delivery orders not yet cleared for release. */
export const dosToRelease = (deliveryOrders: DeliveryOrderItem[]): DeliveryOrderItem[] =>
  (deliveryOrders || []).filter(d => live(d) && d.status !== 'Cancelled' && d.status !== 'Delivered' && (d.status === 'Pending Charges' || !d.paymentCleared));

/** The task list for "My tasks today"; only lines with a count > 0 are shown by the card/page. */
export function computeMyTasks(ctx: MyTasksContext): MyTaskLine[] {
  const { shipments, invoices, hbls, shippingInstructions, deliveryOrders, vgmDeclarations, fleet, ddTariffs, now } = ctx;
  const idleDays = ctx.idleDays ?? 14;
  const lines: MyTaskLine[] = [];

  // Fix 11 D4: jobs whose voyage sailed but the app could not move them (no LEO, no accepted VGM or a box number missing)
  const sailedWithout = (shipments || []).filter(s => activeJob(s) && (s as any).statusFlag === 'Sailed without LEO/VGM');
  lines.push({ key: 'sailed_without', label: 'Sailed without LEO/VGM', count: sailedWithout.length, view: 'shipments', param: `filter:ids:${sailedWithout.map(s => s.id).join(',')}`, hint: 'Record the LEO / VGM, then mark the job sailed' });

  // SIs to check: received, not yet converted or rejected.
  const siOpen = (shippingInstructions || []).filter(si => live(si) && (si.status === 'New' || si.status === 'Unparsed' || si.status === 'Parsed')).length;
  lines.push({ key: 'si', label: 'Shipping instructions to check', count: siOpen, view: 'shipping_instructions' });

  // VGM due: active export jobs, not yet sailed, with a VGM cutoff, and no VGM declaration linked.
  const vgmByJob = new Set((vgmDeclarations || []).filter(live).map(v => String(v.shipmentId || '')));
  const vgmDue = shipments.filter(s => activeJob(s) && s.jobType === 'Export' && !SAILED_OR_LATER.includes(s.status) && String(s.vgmCutoff || '').trim() && !vgmByJob.has(s.id)).length;
  lines.push({ key: 'vgm', label: 'VGM declarations due', count: vgmDue, view: 'vgm' });

  // CSN due (import): HBLs whose import CSN deadline is overdue or within 24 h.
  const csnDue = csnDueHbls(shipments, hbls, now).length;
  lines.push({ key: 'csn', label: 'CSN filings due (ETA − 72h)', count: csnDue, view: 'import_manifest' });

  // EGM / SDM due: export jobs that have sailed but have no EGM filing for their voyage.
  const egmVoyages = new Set((ctx.egmFilings || []).filter(live).map(e => String(e.vesselVoyage || e.voyageNo || '').trim().toUpperCase()).filter(Boolean));
  const egmDue = shipments.filter(s => activeJob(s) && s.jobType === 'Export' && SAILED_OR_LATER.includes(s.status) &&
    !egmVoyages.has(String(s.voyageNumber || '').trim().toUpperCase())).length;
  lines.push({ key: 'egm', label: 'EGM / SDM filings due', count: egmDue, view: 'export_manifest' });

  // B/Ls to issue: HBLs still in Draft.
  const blDraft = (hbls || []).filter(h => live(h) && h.status === 'Draft').length;
  lines.push({ key: 'bl', label: 'Bills of Lading to issue', count: blDraft, view: 'hbl' });

  // Invoices to raise: active jobs that have sailed and have no (non-cancelled) invoice yet.
  const toInvoice = jobsToInvoice(shipments, invoices).length;
  lines.push({ key: 'invoice', label: 'Invoices to raise', count: toInvoice, view: 'invoicing' });

  // DOs to release: delivery orders not yet cleared for release.
  const doRelease = dosToRelease(deliveryOrders).length;
  lines.push({ key: 'do', label: 'Delivery Orders to release', count: doRelease, view: 'delivery_orders' });

  // Fix 14 N6: overdue bills by the one overdue rule (old opening bills included), the number the Today card and Invoicing show.
  lines.push({ key: 'pay', label: 'Payments overdue', count: getOverdueInvoices(invoices, istDayOf(now), ctx.openingBalances).length, view: 'invoicing', param: 'tab:outstanding' });

  // Fix 14 N6: the same list as Container Control > D&D rates and billing ("Boxes to bill")
  const ddToBill = ddBoxesToBill((fleet || []) as any[], shipments as any[], ddTariffs as any, invoices as any[], { sailings: ctx.sailings }).length;
  lines.push({ key: 'dd', label: 'D&D boxes to bill', count: ddToBill, view: 'container_control', param: 'tab:dd_billing' });

  // Containers idle more than X days: empties in stock whose days-idle exceeds the threshold (same empty-stock rule).
  const idleCount = buildEmptyStock(fleet as any[], now).filter(r => (r.daysIdle ?? 0) > idleDays).length;
  lines.push({ key: 'idle', label: `Containers idle over ${idleDays} days`, count: idleCount, view: 'container_control', hint: 'Empty stock' });

  // Fix 13 B3: document differences on jobs about to sail
  const docJobs = ctx.docDifferenceJobs || [];
  if (ctx.docDifferenceJobs) lines.push({ key: 'doc_check', label: 'Jobs with document differences sailing in 7 days', count: docJobs.length, view: 'shipments', param: `filter:ids:${docJobs.join(',')}` });

  // Fix 13 C2: the same board as Sailing Hub > Cut-off board
  if (ctx.cutoffsDue24 !== undefined) lines.push({ key: 'cutoffs_24h', label: 'Cut-offs in the next 24 h with something missing', count: ctx.cutoffsDue24, view: 'sailing_hub', param: 'tab:cutoffs:due24' });

  // Fix 13 E5: the same count as Quotations > Rates
  if (ctx.ratesExpiring !== undefined) lines.push({ key: 'rates_expiring', label: 'Shipping line rates expiring in 7 days', count: ctx.ratesExpiring, view: 'quotation_pipeline', param: 'tab:rates' });

  return lines;
}

/** Only the lines worth showing (count > 0), most urgent first by count. */
export function openTaskLines(lines: MyTaskLine[]): MyTaskLine[] {
  return lines.filter(l => l.count > 0).sort((a, b) => b.count - a.count);
}

/** Fix 14 N6: only the lines this login can open; money lines need the right to see money. */
export function tasksForUser(lines: MyTaskLine[], user: { role?: string }): MyTaskLine[] {
  return lines.filter(l => canAccessModule(user?.role, l.view) && (!['pay', 'dd'].includes(l.key) || can(user as any, 'finance.view') || (l.key === 'dd' && can(user as any, 'dd.createInvoice'))));
}
