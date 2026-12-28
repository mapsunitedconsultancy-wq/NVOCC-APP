/**
 * Round 11c fix 4 (C5): an import job moves to "DO Issued" when its Delivery Order is issued and to "Delivered" when the DO is
 * marked delivered. The DO is matched to the job by job id, then by the HBL / MBL number, so a DO saved without a job link
 * (or issued before this rule existed) still moves the job. Nothing is deleted; a job only moves forward.
 */
import { isRealLodgmentRef } from './manifestDocs';

type Rec = Record<string, any>;

/**
 * Fix 11 C2: what an import job's status means. No new values: the existing ones, in this order.
 * IGM and BoE are checklist badges on the job (importChecklistBadges), not steps.
 */
export const IMPORT_STATUS_FLOW = [
  { status: 'booked', label: 'Booked' },
  { status: 'sailed', label: 'Sailed' },
  { status: 'discharged', label: 'Arrived' },
  { status: 'destination_cfs', label: 'DO issued' },
  { status: 'delivered', label: 'Delivered' },
] as const;

const STATUS_RANK_IMPORT: Record<string, number> = { draft: 0, booked: 1, sailed: 8, transhipment: 9, discharged: 10, destination_cfs: 11, delivered: 12 };
const ISSUED_DO = (d: Rec) => d.status === 'Issued' || d.status === 'Expired' || d.status === 'Delivered';

/**
 * Fix 11 C2: an import job saved in the older meanings is READ in the new one (the stored value is never rewritten):
 * at_port ("IGM filed") and at_cfs ("BoE") -> discharged (Arrived); loaded ("DO issued") -> destination_cfs only when a
 * live issued DO exists, else discharged. Every other value is read as it is.
 */
export function readImportStoredStatus(job: Rec, deliveryOrders: Rec[] = []): string {
  const st = String(job?.status || 'booked');
  if (st === 'at_port' || st === 'at_cfs') return 'discharged';
  if (st === 'loaded') return deliveryOrdersForJob(job, deliveryOrders).some(ISSUED_DO) ? 'destination_cfs' : 'discharged';
  return st;
}

/**
 * Fix 11 C2: the IGM and BoE checklist badges of an import job. Fix 14 T3: "filed" needs the line's IGM number; a job that
 * is only on our own IGM list is `igmListed` (it said "IGM filed" beside "Pending Review").
 */
export function importChecklistBadges(job: Rec, igmRecords: Rec[] = []): { igm: boolean; igmListed: boolean; igmNumber: string; boe: boolean } {
  const id = String(job?.id || '');
  const mine: Rec[] = (igmRecords || []).filter(r => !r?.deletedAt).flatMap(r => {
    const lines = (r?.consignments || []).filter((c: Rec) => c?.shipmentId === id);
    const whole = r?.shipmentId === id || (Array.isArray(r?.sourceJobIds) && r.sourceJobIds.includes(id));
    return lines.length ? [...lines, { lineIgmNumber: r?.lodgmentRef }] : whole ? [{ lineIgmNumber: r?.lodgmentRef }, ...(r?.consignments || []).filter((c: Rec) => !c?.shipmentId)] : [];
  });
  const igmNumber = String([job?.igmNumber, job?.igmNo, ...mine.map(l => l.lineIgmNumber)].find(n => isRealLodgmentRef(n)) || '').trim();
  const igm = Boolean(igmNumber) || String(job?.status) === 'at_port';
  const boe = Boolean(String(job?.boeNumber || job?.billOfEntryNo || job?.beNumber || '').trim()) || String(job?.status) === 'at_cfs';
  return { igm, igmListed: mine.length > 0, igmNumber, boe };
}

const up = (v: unknown) => String(v ?? '').trim().toUpperCase();

/** The live Delivery Orders that belong to a job. */
/** Every DO of the job, cancelled ones included (Fix 11 E4: to know a DO was cancelled). */
export function deliveryOrdersForJobAll(job: Rec, deliveryOrders: Rec[]): Rec[] {
  const hbl = up(job.hblNo);
  const mbl = up(job.mblNo);
  return (deliveryOrders || []).filter(d => !d?.deletedAt &&
    ((d.shipmentId && d.shipmentId === job.id) ||
      (!d.shipmentId && hbl && up(d.blNumber) === hbl) ||
      (mbl && up(d.mblNumber) === mbl && !d.shipmentId)));
}

export function deliveryOrdersForJob(job: Rec, deliveryOrders: Rec[]): Rec[] {
  // Fix 11: a DO linked to ANOTHER job never counts for this one, even with the same B/L number
  return deliveryOrdersForJobAll(job, deliveryOrders).filter(d => d.status !== 'Cancelled');
}

/**
 * What to change on an import job, or null when it already agrees with its Delivery Orders.
 * Fix 11 C2 / E4: an issued DO = "DO issued" (destination_cfs). A delivered DO does NOT make the job delivered: that
 * needs every box returned empty (until then the screens say "Delivered – empty pending"). When the job's only DO is
 * cancelled, the DO number and status are cleared and the job goes back to Arrived: the one automatic backward move
 * (`reverted: true`, the caller writes an audit line).
 */
export function reconcileImportJobStatus(job: Rec, deliveryOrders: Rec[]): (Rec & { reverted?: boolean }) | null {
  const isImport = job.jobType === 'Import' || up(job.direction) === 'IMPORT';
  if (!isImport || job.deleted_at || job.deletedAt || job.status === 'cancelled') return null;
  const all = deliveryOrdersForJobAll(job, deliveryOrders);
  if (all.length === 0) return null;
  const live = all.filter(ISSUED_DO);
  const shown = readImportStoredStatus(job, deliveryOrders);
  if (live.length === 0) {
    if (!all.some(d => d.status === 'Cancelled')) return null; // a DO still pending approval: nothing to change
    const hadDo = Boolean(String(job.doNumber || '').trim()) || job.doStatus === 'Issued' || shown === 'destination_cfs';
    if (!hadDo || job.status === 'delivered') return null;
    return {
      doNumber: '', doStatus: '',
      ...(shown === 'destination_cfs' || job.status === 'destination_cfs' ? { status: 'discharged', statusLabel: 'Arrived' } : {}),
      reverted: true,
    };
  }
  const first = live[0];
  const needStatus = (STATUS_RANK_IMPORT[shown] ?? 0) < STATUS_RANK_IMPORT.destination_cfs;
  const needNumber = !String(job.doNumber || '').trim() || job.doStatus !== 'Issued';
  if (!needStatus && !needNumber) return null;
  return {
    ...(needNumber ? { doNumber: job.doNumber || first.doNumber, doStatus: 'Issued', doIssuedAt: job.doIssuedAt || first.issuedAt || first.doDate || '' } : {}),
    ...(needStatus ? { status: 'destination_cfs', statusLabel: 'DO issued' } : {}),
  };
}

/**
 * Fix 11 E1: the DO status of an IGM line, read from the Delivery Orders themselves (the stored `doStatus` was set
 * only by sample data, so the line kept "Issue DO" after a DO was issued). The line's job is found by its HBL record
 * first, then the job's HBL / MBL number. With no DO record at all, the stored value is shown (older records).
 */
export function igmLineDoStatus(
  line: Rec,
  ctx: { shipments?: Rec[]; hbls?: Rec[]; deliveryOrders?: Rec[] },
): 'Not Requested' | 'Requested' | 'Issued' {
  const hblNo = up(line?.hblNumber);
  const mblNo = up(line?.mblNumber);
  const box = up(line?.containerNumber);
  const jobs = (ctx.shipments || []).filter(j => !j.deletedAt && !j.deleted_at);
  const hblRec = hblNo ? (ctx.hbls || []).find(h => up(h.hblNumber) === hblNo && !h.deletedAt) : undefined;
  const job = (hblRec?.shipmentId ? jobs.find(j => j.id === hblRec.shipmentId) : undefined)
    || (hblNo ? jobs.find(j => up(j.hblNo) === hblNo) : undefined)
    || (mblNo ? jobs.find(j => up(j.mblNo) === mblNo) : undefined);
  const live = (job ? deliveryOrdersForJob(job, ctx.deliveryOrders || []) : (ctx.deliveryOrders || []).filter(d => !d?.deletedAt && d.status !== 'Cancelled' && hblNo && up(d.blNumber) === hblNo))
    .filter(d => !box || !Array.isArray(d.containers) || d.containers.length === 0 || d.containers.some((c: Rec) => up(c?.containerNumber) === box));
  if (live.some(d => d.status === 'Issued' || d.status === 'Delivered')) return 'Issued';
  if (live.some(d => d.status === 'Pending Charges')) return 'Requested';
  const anyDo = job ? deliveryOrdersForJobAll(job, ctx.deliveryOrders || []).length > 0 : false;
  if (anyDo) return 'Not Requested';
  const stored = String(line?.doStatus || '');
  return stored === 'Issued' || stored === 'Requested' ? (stored as 'Issued' | 'Requested') : 'Not Requested';
}

/** Fix 11 E1: the import job of an IGM line (HBL record first, then the job's HBL / MBL number). */
export function igmLineJob(line: Rec, shipments: Rec[] = [], hbls: Rec[] = []): Rec | undefined {
  const hblNo = up(line?.hblNumber);
  const mblNo = up(line?.mblNumber);
  const jobs = (shipments || []).filter(j => !j.deletedAt && !j.deleted_at);
  const hblRec = hblNo ? (hbls || []).find(h => up(h.hblNumber) === hblNo && !h.deletedAt) : undefined;
  return (hblRec?.shipmentId ? jobs.find(j => j.id === hblRec.shipmentId) : undefined)
    || (hblNo ? jobs.find(j => up(j.hblNo) === hblNo) : undefined)
    || (mblNo ? jobs.find(j => up(j.mblNo) === mblNo) : undefined);
}
