/**
 * Fix 15b F3: what a bulk action on one vessel would do, before anything is done. Pure.
 *  - "Release paid DOs": only DOs whose job's bills are all settled (doRelease.isPaymentProven = moneyFacts.jobChargesPaid)
 *    and whose HBL is surrendered / telex released (isHblSurrenderProven). A DO that would need a waiver is never in a
 *    bulk release; the release itself still goes through the one DO rule (arrival, credit, one DO per HBL).
 *  - "Make arrival notice drafts": the same builder as the IGM screen (arrivalNoticeView.missingNotices), only for this
 *    vessel's HBLs; drafts only, nothing is sent.
 * Every job left out is named with its reason.
 */
import { dosToRelease } from './myTasks';
import { isHblSurrenderProven, isPaymentProven } from './doRelease';
import { missingNotices } from './arrivalNoticeView';

type Rec = Record<string, any>;
const s = (v: unknown) => String(v ?? '').trim();
const up = (v: unknown) => s(v).toUpperCase();
const live = (r: Rec | null | undefined) => Boolean(r) && !r!.deletedAt && !r!.deleted_at && !r!.deleted;

export interface BulkSkip { jobId: string; reason: string }

/** "6 jobs: MF-0007, MF-0008, …" */
export const bulkJobsText = (ids: string[]): string => `${ids.length} job${ids.length === 1 ? '' : 's'}: ${ids.join(', ')}`;

export function paidDosForJobs(jobIds: string[], st: { deliveryOrders: Rec[]; invoices: Rec[]; hbls: Rec[] }): { eligible: Array<{ doId: string; doNumber: string; jobId: string }>; skipped: BulkSkip[] } {
  const eligible: Array<{ doId: string; doNumber: string; jobId: string }> = [];
  const skipped: BulkSkip[] = [];
  const hbls = (st.hbls || []).filter(live);
  const invoices = (st.invoices || []).filter(live);
  for (const jobId of jobIds) {
    const mine = (st.deliveryOrders || []).filter(d => live(d) && s(d.shipmentId) === jobId && s(d.status) !== 'Cancelled');
    if (!mine.length) { skipped.push({ jobId, reason: 'No DO yet' }); continue; }
    const waiting = dosToRelease(mine as any[]);
    if (!waiting.length) { skipped.push({ jobId, reason: 'DO already released' }); continue; }
    for (const d of waiting as Rec[]) {
      if (!isPaymentProven(d, invoices as any[])) skipped.push({ jobId, reason: `DO ${s(d.doNumber)}: the job's invoices are not fully paid` });
      else if (!isHblSurrenderProven(d, hbls as any[])) skipped.push({ jobId, reason: `DO ${s(d.doNumber)}: the HBL is not surrendered / telex released` });
      else eligible.push({ doId: s(d.id), doNumber: s(d.doNumber), jobId });
    }
  }
  return { eligible, skipped };
}

export function noticeDraftsForJobs(jobIds: string[], ctx: Parameters<typeof missingNotices>[1] & { igmRecords: Rec[] }): { notices: Rec[]; skipped: BulkSkip[] } {
  const wanted = new Set(jobIds.map(s));
  const hblsOf = new Map<string, string[]>();
  for (const h of (ctx.hbls || []).filter(live)) {
    if (!wanted.has(s(h.shipmentId)) || s(h.status) === 'Cancelled') continue;
    const a = hblsOf.get(s(h.shipmentId)) || []; a.push(up(h.hblNumber)); hblsOf.set(s(h.shipmentId), a);
  }
  const mine = new Set([...hblsOf.values()].flat().filter(Boolean));
  const have = new Set((ctx.arrivalNotices || []).filter(live).map(a => up(a.hblNumber)));
  const onIgm = new Set((ctx.igmRecords || []).flatMap(r => (r.consignments || []).map((c: Rec) => up(c.hblNumber))));
  const all = missingNotices(ctx.igmRecords || [], ctx).notices;
  const notices = all.filter(n => mine.has(up(n.hblNumber)));
  const skipped: BulkSkip[] = [];
  for (const jobId of jobIds) {
    const list = hblsOf.get(jobId) || [];
    if (!list.length) { skipped.push({ jobId, reason: 'No HBL yet' }); continue; }
    for (const h of list) {
      if (have.has(h)) skipped.push({ jobId, reason: `HBL ${h} already has an arrival notice` });
      else if (!onIgm.has(h)) skipped.push({ jobId, reason: `HBL ${h} is not on an IGM yet` });
    }
  }
  return { notices, skipped };
}
