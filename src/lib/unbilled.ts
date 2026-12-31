/**
 * Fix 15b F2: money not billed. One list, every line from a rule the app already has:
 *  (a) D&D days past free time with no D&D invoice: ddInvoice.ddBoxesToBill (Container Control > Boxes to bill)
 *  (b) sell charges no billable invoice carries (jobChargeBilling.chargeIsBilled) on a job that sailed (export) or
 *      arrived (import)
 *  (c) approved vendor bills on a job with no sales invoice at all (myTasks.isActiveJobInvoice), when (b) does not
 *      already list the job
 *  (d) jobs whose cost is above their sell (jobPnl.computeJobPnl), only when margins may be shown
 *  (e) DOs released while the job's invoices are not all paid (moneyFacts.jobChargesPaid)
 * Amounts in INR: USD at the job's own rate (getEffectiveJobRoe), other currencies at the company rate (rateFor); a
 * line with no rate is named, never guessed. "To bill" = (a) + (b) + (c); (d) and (e) are money at risk.
 * Pure: no React, no network. Computed when the screen opens, never stored.
 */
import { ddBoxesToBill } from './ddInvoice';
import { chargeBillingIndex } from './jobChargeBilling';
import { isActiveJobInvoice } from './myTasks';
import { billableInvoicesOfJob, jobChargesPaid, type RateFor } from './moneyFacts';
import { computeJobPnl, getEffectiveJobRoe, getVendorBillBaseINR } from './jobPnl';
import { parseManifestDate } from './manifestDocs';

type Rec = Record<string, any>;
const s = (v: unknown) => String(v ?? '').trim();
const n = (v: unknown) => { const x = Number(v); return Number.isFinite(x) ? x : 0; };
const live = (r: Rec) => Boolean(r) && !r.deleted_at && !r.deletedAt;

export type UnbilledKind = 'dd' | 'charges' | 'vendor_bill' | 'loss' | 'do_unpaid';
export const UNBILLED_KIND_LABEL: Record<UnbilledKind, string> = {
  dd: 'D&D not invoiced', charges: 'Charges not invoiced', vendor_bill: 'Vendor bill, no sales invoice', loss: 'Cost above sell', do_unpaid: 'DO released, not paid',
};
export interface UnbilledLine {
  key: string; kind: UnbilledKind; jobId: string; party: string; amountINR: number; ageDays: number | null;
  what: string; action: string; containerNumber?: string;
}
export interface UnbilledSummary { lines: UnbilledLine[]; toBillINR: number; atRiskINR: number }

const EXPORT_SAILED = new Set(['sailed', 'transhipment', 'discharged', 'destination_cfs', 'delivered', 'on_vessel']);
const IMPORT_ARRIVED = new Set(['discharged', 'destination_cfs', 'delivered']);
const DAY = 86400000;
function ageFrom(raw: unknown, now: Date): number | null {
  const d = parseManifestDate(s(raw));
  if (!d) return null;
  return Math.max(0, Math.floor((Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()) - Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())) / DAY));
}
const partyOf = (job: Rec | undefined) => s(job?.jobType === 'Import' ? job?.consigneeName : job?.shipperName) || '—';

export function unbilledLines(st: {
  shipments: Rec[]; invoices: Rec[]; vendorBills: Rec[]; deliveryOrders: Rec[]; fleet: Rec[]; ddTariffs: any; sailings: Rec[];
  rateFor: RateFor; withMargins: boolean; statusOf?: (job: Rec) => string; agentTx?: Rec[];
  /** X3: only what is still to bill (a, b, c): Today, the morning summary and the Owner screen show that total */
  toBillOnly?: boolean;
}, now: Date): UnbilledSummary {
  const invoices = (st.invoices || []).filter(live);
  const jobs = (st.shipments || []).filter(j => live(j) && s(j.status) !== 'cancelled');
  const jobById = new Map(jobs.map(j => [s(j.id), j]));
  const statusOf = (j: Rec) => s(st.statusOf ? st.statusOf(j) : j.status);
  const lines: UnbilledLine[] = [];

  // (a) D&D: the Container Control list, as it is
  for (const b of ddBoxesToBill(st.fleet || [], st.shipments || [], st.ddTariffs, st.invoices || [], { sailings: st.sailings || [], today: now })) {
    const job = jobById.get(s(b.shipmentId));
    if (!job) continue;
    const days = b.lines.reduce((t, l) => t + n(l.days), 0);
    lines.push({ key: `dd:${b.containerNumber}`, kind: 'dd', jobId: s(b.shipmentId), party: partyOf(job), amountINR: Math.round(n(b.toBill)), ageDays: ageFrom(b.lines[0]?.fromIso, now),
      what: `${b.containerNumber}: ${days} D&D day${days === 1 ? '' : 's'} not invoiced`, action: 'Make D&D invoice draft', containerNumber: b.containerNumber });
  }

  // (b) sell charges not on a billable invoice, once the job sailed / arrived
  const inB = new Set<string>();
  const billedBy = chargeBillingIndex(st.invoices || []); // X3: the invoices are read once, not once per charge
  for (const job of jobs) {
    const imp = job.jobType === 'Import';
    const st0 = statusOf(job);
    if (!(imp ? IMPORT_ARRIVED.has(st0) : EXPORT_SAILED.has(st0))) continue;
    const open = ((job.charges || []) as Rec[]).filter(c => c && !c.isCost && !c.deletedAt && n(c.amount) > 0 && !billedBy(c));
    if (!open.length) continue;
    const roe = getEffectiveJobRoe(job as any, st.rateFor('USD'));
    let inr = 0; const noRate = new Set<string>();
    for (const c of open) {
      const ccy = s(c.currency).toUpperCase() || 'INR';
      const r = ccy === 'INR' ? 1 : ccy === 'USD' ? roe : st.rateFor(ccy);
      if (r > 0) inr += n(c.amount) * r; else noRate.add(ccy);
    }
    inB.add(s(job.id));
    lines.push({ key: `charges:${job.id}`, kind: 'charges', jobId: s(job.id), party: partyOf(job), amountINR: Math.round(inr),
      ageDays: ageFrom(imp ? job.actualArrival || job.ata || job.eta : job.atd || job.etd, now),
      what: `${open.length} charge${open.length === 1 ? '' : 's'} not invoiced${noRate.size ? ` (no company rate for ${[...noRate].join(', ')})` : ''}`, action: 'Make invoice draft' });
  }

  // (c) approved vendor bills on a job with no sales invoice, when (b) does not list the job already
  const billsByJob = new Map<string, Rec[]>();
  for (const vb of (st.vendorBills || [])) {
    if (!live(vb) || ['Cancelled', 'Draft', 'Disputed'].includes(s(vb.status))) continue;
    const id = s(vb.shipmentId); if (!jobById.has(id)) continue;
    billsByJob.set(id, [...(billsByJob.get(id) || []), vb]);
  }
  for (const [id, bills] of billsByJob) {
    if (inB.has(id) || invoices.some(i => isActiveJobInvoice(i as any, id))) continue;
    const job = jobById.get(id)!;
    const roe = getEffectiveJobRoe(job as any, st.rateFor('USD'));
    const amt = bills.reduce((t, b) => t + getVendorBillBaseINR(b as any, roe, st.rateFor), 0);
    const first = bills.map(b => parseManifestDate(s(b.billDate))).filter(Boolean).sort((a, b) => a!.getTime() - b!.getTime())[0];
    lines.push({ key: `vendor_bill:${id}`, kind: 'vendor_bill', jobId: id, party: partyOf(job), amountINR: Math.round(amt), ageDays: first ? ageFrom(first.toISOString().slice(0, 10), now) : null,
      what: `${bills.length} vendor bill${bills.length === 1 ? '' : 's'}, no sales invoice`, action: 'Make invoice draft' });
  }

  // (d) cost above sell, only for roles that see margins
  if (st.withMargins && !st.toBillOnly) {
    for (const job of jobs) {
      const hasCost = (job.charges || []).some((c: Rec) => c?.isCost) || billsByJob.has(s(job.id));
      if (!hasCost) continue;
      let p;
      try { p = computeJobPnl(job as any, st.invoices as any, st.vendorBills as any, st.rateFor, { agentTx: st.agentTx as any }); } catch { continue; }
      if (p.rateMissing || p.awaitingRebill || !(p.effectiveCostINR > p.totalRevenueINR)) continue;
      lines.push({ key: `loss:${job.id}`, kind: 'loss', jobId: s(job.id), party: partyOf(job), amountINR: Math.round(p.effectiveCostINR - p.totalRevenueINR), ageDays: ageFrom(job.createdDate, now),
        what: 'Cost is above sell', action: 'Check the charges' });
    }
  }

  // (e) DOs released while the job is not fully paid
  for (const d of (st.toBillOnly ? [] : st.deliveryOrders || [])) {
    if (!live(d) || !['Issued', 'Delivered'].includes(s(d.status))) continue;
    const id = s(d.shipmentId); const job = jobById.get(id);
    if (!job || jobChargesPaid(id, invoices)) continue;
    const open = billableInvoicesOfJob(job, invoices).reduce((t, i) => t + Math.max(0, n(i.balanceDue)), 0);
    lines.push({ key: `do_unpaid:${d.id}`, kind: 'do_unpaid', jobId: id, party: partyOf(job), amountINR: Math.round(open), ageDays: ageFrom(d.doDate, now),
      what: `DO ${s(d.doNumber) || '—'} released${open > 0 ? ', invoices not paid' : ', no invoice'}`, action: open > 0 ? 'Follow up the payment' : 'Make invoice draft' });
  }

  lines.sort((a, b) => (b.amountINR - a.amountINR) || ((b.ageDays ?? -1) - (a.ageDays ?? -1)));
  const toBillINR = lines.filter(l => l.kind === 'dd' || l.kind === 'charges' || l.kind === 'vendor_bill').reduce((t, l) => t + l.amountINR, 0);
  const atRiskINR = lines.filter(l => l.kind === 'loss' || l.kind === 'do_unpaid').reduce((t, l) => t + l.amountINR, 0);
  return { lines, toBillINR, atRiskINR };
}
