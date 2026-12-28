/**
 * Fix 10 D18: KPI dashboard (Reports > KPIs). Per month / salesperson / customer:
 * TEU, jobs, revenue, gross margin, D&D billed & collected, overdue receivables, average days to collect,
 * quote win rate. Reuses the module functions (computeJobPnl for margin, the same TEU rule as the volume report,
 * the same active-invoice rule). Pure — the screen feeds it collections and a date range.
 */
import { marginBasis } from './jobMarginView';
import { getPortDisplayName } from '../utils/portUtils';
import { Shipment, Invoice, Quotation, VendorBill } from '../types';
import { computeJobPnl } from './jobPnl';
import { billableInvoicesOfJob, invoiceTaxableINR, isBillableInvoice, isLiveCreditNote, type RateFor } from './moneyFacts';
import { isInvoiceOverdue } from './invoiceOverdue';
import { jobTeuUsed } from './slotPurchases';
import { parseStandardDate, getSystemDate } from '../utils/systemClock';

/** An invoice that counts as real revenue — the same rule the statement and dashboard use (not draft/cancelled/proforma). */
const isActiveInvoice = (inv: Invoice): boolean => isBillableInvoice(inv as any);

export type KpiGroupBy = 'month' | 'salesperson' | 'customer' | 'lane';

export interface KpiRow {
  key: string;            // group key (sortable)
  label: string;          // display label
  jobs: number;
  teu: number;
  revenueINR: number;
  grossMarginINR: number;
  /** Fix 14 N2: sell and buy of the same jobs as the margin (sell - buy = margin), from the one job P&L */
  sellINR: number;
  buyINR: number;
  jobIds: string[];
  /** jobs whose invoices are all credited and not billed again: counted, but kept out of sell / buy / margin (D7) */
  rebillJobs: number;
  /** jobs whose figures are still (partly) an estimate */
  estimateJobs: number;
  /** a currency amount had no rate set */
  rateMissing: boolean;
  ddBilledINR: number;
  ddCollectedINR: number;
  overdueReceivableINR: number;
  avgDaysToCollect: number | null;   // null when no collected invoice in the group
  quoteWinRate: number | null;       // 0..100, null when no quotes in the group
  quotesTotal: number;
  quotesWon: number;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const toTime = (d?: string) => { if (!d) return NaN; const t = parseStandardDate(d).getTime(); return isNaN(t) ? NaN : t; };
const inRange = (d: string | undefined, fromTime: number, toTimeEnd: number): boolean => {
  const t = toTime(d);
  if (isNaN(t)) return false;
  if (!isNaN(fromTime) && t < fromTime) return false;
  if (!isNaN(toTimeEnd) && t > toTimeEnd) return false;
  return true;
};

function monthKeyOf(d?: string): { key: string; label: string } | null {
  const t = toTime(d);
  if (isNaN(t)) return null;
  const dt = new Date(t);
  const y = dt.getFullYear(), m = dt.getMonth();
  return { key: `${y}-${String(m + 1).padStart(2, '0')}`, label: `${MONTHS[m]} ${y}` };
}

/** The customer of a job: the client counterparty — shipper for an export, consignee for an import. */
export function jobCustomer(s: Shipment): string {
  return (s.jobType === 'Export' ? s.shipperName : s.consigneeName) || s.shipperName || s.consigneeName || '—';
}

/** Fix 14 N2: the lane of a job, port of loading to port of discharge (an import loads at its origin port abroad). */
export function jobLane(s: Shipment): string {
  const x = s as any;
  const fromOrigin = s.jobType === 'Import' && (x.originPortName || x.originPortCode);
  const pol = fromOrigin ? getPortDisplayName(x.originPortName, x.originPortCode) : getPortDisplayName(s.polName, s.polCode);
  return `${pol} → ${getPortDisplayName(s.podName, s.podCode)}`;
}

/** Fix 14 N2: a cancelled or deleted job is not part of any profit figure (the same rule as Shipment Margin P&L). */
export const countsForProfit = (s: Shipment): boolean => !s.deleted_at && !(s as any).deletedAt && s.status !== 'cancelled';

const isDdInvoice = (inv: Invoice) => Boolean(inv.ddContainerNumber);

interface Opts {
  groupBy: KpiGroupBy;
  from?: string;   // ISO or display date; inclusive
  to?: string;     // inclusive (end of that day)
  /** Fix 11 F1: the company rate function (no built-in rate) */
  rateFor: RateFor;
  /** Fix 11 F6: agent entries go into the job margin */
  agentTx?: any[];
}

export function computeKpiRows(
  shipments: Shipment[],
  invoices: Invoice[],
  quotes: Quotation[],
  vendorBills: VendorBill[],
  opts: Opts,
): KpiRow[] {
  const { groupBy, rateFor } = opts;
  const fromTime = opts.from ? parseStandardDate(opts.from).setHours(0, 0, 0, 0) : NaN;
  const toTimeEnd = opts.to ? parseStandardDate(opts.to).setHours(23, 59, 59, 999) : NaN;

  const jobsById = new Map<string, Shipment>();
  for (const s of shipments) jobsById.set(s.id, s);

  const rows = new Map<string, KpiRow>();
  const collectDaysByKey = new Map<string, number[]>();

  const ensure = (key: string, label: string): KpiRow => {
    let r = rows.get(key);
    if (!r) {
      r = { key, label, jobs: 0, teu: 0, revenueINR: 0, grossMarginINR: 0, sellINR: 0, buyINR: 0, jobIds: [], rebillJobs: 0, estimateJobs: 0, rateMissing: false, ddBilledINR: 0, ddCollectedINR: 0, overdueReceivableINR: 0, avgDaysToCollect: null, quoteWinRate: null, quotesTotal: 0, quotesWon: 0 };
      rows.set(key, r);
    }
    return r;
  };

  // key extractors per entity
  const jobKey = (s: Shipment): { key: string; label: string } | null => {
    if (groupBy === 'month') return monthKeyOf(s.createdDate || s.bookingDate);
    if (groupBy === 'salesperson') { const v = s.assignedTo || '—'; return { key: v, label: v }; }
    if (groupBy === 'lane') { const v = jobLane(s); return { key: v.toUpperCase(), label: v }; }
    const c = jobCustomer(s); return { key: c, label: c };
  };
  const invKey = (inv: Invoice): { key: string; label: string } | null => {
    if (groupBy === 'month') return monthKeyOf(inv.invoiceDate);
    if (groupBy === 'salesperson') { const job = inv.shipmentId ? jobsById.get(inv.shipmentId) : undefined; const v = job?.assignedTo || '—'; return { key: v, label: v }; }
    if (groupBy === 'lane') { const job = inv.shipmentId ? jobsById.get(inv.shipmentId) : undefined; if (!job) return null; const v = jobLane(job); return { key: v.toUpperCase(), label: v }; }
    const c = inv.billToPartyName || '—'; return { key: c, label: c };
  };
  const quoteKey = (q: Quotation): { key: string; label: string } | null => {
    if (groupBy === 'month') return monthKeyOf(q.createdDate);
    if (groupBy === 'salesperson' || groupBy === 'lane') return null; // quotes carry no salesperson, and are not a sailing yet
    const c = q.customerName || '—'; return { key: c, label: c };
  };

  // Jobs: count, TEU, gross margin
  for (const s of shipments) {
    if (!countsForProfit(s)) continue;
    if (!inRange(s.createdDate || s.bookingDate, fromTime, toTimeEnd)) continue;
    const k = jobKey(s); if (!k) continue;
    const r = ensure(k.key, k.label);
    r.jobs += 1;
    r.teu += jobTeuUsed(s as any);
    const pnl = computeJobPnl(s, invoices, vendorBills, rateFor, { agentTx: opts.agentTx });
    r.jobIds.push(s.id);
    if (marginBasis(pnl, billableInvoicesOfJob(s as any, invoices as any[]).length) !== 'Actual') r.estimateJobs += 1;
    if (pnl.rateMissing) r.rateMissing = true;
    // D7: a fully credited job waiting for its new bill has no meaningful margin
    if (pnl.awaitingRebill) { r.rebillJobs += 1; continue; }
    r.sellINR += pnl.totalRevenueINR;
    r.buyINR += pnl.effectiveCostINR;
    r.grossMarginINR += pnl.marginINR;
  }

  // Invoices: revenue, D&D billed/collected, overdue, days-to-collect
  for (const inv of invoices) {
    if (!inRange(inv.invoiceDate, fromTime, toTimeEnd)) continue;
    // Fix 11 C8: revenue = taxable value (no GST) of billable invoices and debit notes, minus credit notes: the same
    // rule as the Dashboard and Reports (revenueForPeriod). A Draft or Proforma is not revenue.
    if (isLiveCreditNote(inv as any)) {
      const k = invKey(inv); if (!k) continue;
      ensure(k.key, k.label).revenueINR -= invoiceTaxableINR(inv as any, rateFor) ?? 0;
      continue;
    }
    if (!isBillableInvoice(inv as any)) continue;
    const k = invKey(inv); if (!k) continue;
    const r = ensure(k.key, k.label);
    r.revenueINR += invoiceTaxableINR(inv as any, rateFor) ?? 0;
    const collected = Number(inv.amountPaid || 0) + Number(inv.tdsDeductedINR || 0);
    if (isDdInvoice(inv)) {
      if (isActiveInvoice(inv)) r.ddBilledINR += Number(inv.grandTotal || 0);
      r.ddCollectedINR += collected;
    }
    // overdue: still open and past due
    // Fix 11 C8: the one overdue rule (isInvoiceOverdue), the same as Invoicing and the Dashboard
    if (isInvoiceOverdue(inv)) r.overdueReceivableINR += Number(inv.balanceDue || 0);
    // days to collect: fully/partly paid invoices with a receipt date
    if (inv.receiptDate && collected > 0) {
      const days = Math.round((toTime(inv.receiptDate) - toTime(inv.invoiceDate)) / 86400000);
      if (!isNaN(days) && days >= 0) {
        const arr = collectDaysByKey.get(k.key) || [];
        arr.push(days);
        collectDaysByKey.set(k.key, arr);
      }
    }
  }

  // Quotes: win rate (Accepted or Converted count as won)
  for (const q of quotes) {
    if (!inRange(q.createdDate, fromTime, toTimeEnd)) continue;
    const k = quoteKey(q); if (!k) continue;
    const r = ensure(k.key, k.label);
    r.quotesTotal += 1;
    if (q.status === 'Accepted' || q.status === 'Converted') r.quotesWon += 1;
  }

  // finalise averages / rates
  for (const r of rows.values()) {
    const days = collectDaysByKey.get(r.key);
    r.avgDaysToCollect = days && days.length > 0 ? Math.round(days.reduce((a, b) => a + b, 0) / days.length) : null;
    r.quoteWinRate = r.quotesTotal > 0 ? Math.round((r.quotesWon / r.quotesTotal) * 1000) / 10 : null;
  }

  const out = Array.from(rows.values());
  out.sort((a, b) => (groupBy === 'month' ? a.key.localeCompare(b.key) : b.revenueINR - a.revenueINR));
  return out;
}

export const KPI_CSV_HEADERS = [
  'Group', 'Jobs', 'TEU', 'Revenue (INR)', 'Gross Margin (INR)', 'D&D Billed (INR)', 'D&D Collected (INR)',
  'Overdue Receivable (INR)', 'Avg Days to Collect', 'Quote Win Rate (%)', 'Quotes', 'Quotes Won',
];

export function kpiCsvRows(rows: KpiRow[]): unknown[][] {
  return rows.map(r => [
    r.label, r.jobs, r.teu, Math.round(r.revenueINR), Math.round(r.grossMarginINR), Math.round(r.ddBilledINR),
    Math.round(r.ddCollectedINR), Math.round(r.overdueReceivableINR),
    r.avgDaysToCollect === null ? '' : r.avgDaysToCollect,
    r.quoteWinRate === null ? '' : r.quoteWinRate, r.quotesTotal, r.quotesWon,
  ]);
}
