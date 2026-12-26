/**
 * Fix 10 D18: KPI dashboard (Reports > KPIs). Per month / salesperson / customer:
 * TEU, jobs, revenue, gross margin, D&D billed & collected, overdue receivables, average days to collect,
 * quote win rate. Reuses the module functions (computeJobPnl for margin, the same TEU rule as the volume report,
 * the same active-invoice rule). Pure — the screen feeds it collections and a date range.
 */
import { Shipment, Invoice, Quotation, VendorBill } from '../types';
import { computeJobPnl } from './jobPnl';
import { jobTeuUsed } from './slotPurchases';
import { parseStandardDate, getSystemDate } from '../utils/systemClock';

/** An invoice that counts as real revenue — the same rule the statement and dashboard use (not draft/cancelled/proforma). */
const isActiveInvoice = (inv: Invoice): boolean =>
  inv.status !== 'Cancelled' && inv.status !== 'Draft' && inv.invoiceType !== 'Proforma' && inv.invoiceType !== 'Credit Note';

export type KpiGroupBy = 'month' | 'salesperson' | 'customer';

export interface KpiRow {
  key: string;            // group key (sortable)
  label: string;          // display label
  jobs: number;
  teu: number;
  revenueINR: number;
  grossMarginINR: number;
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

const isDdInvoice = (inv: Invoice) => Boolean(inv.ddContainerNumber);

interface Opts {
  groupBy: KpiGroupBy;
  from?: string;   // ISO or display date; inclusive
  to?: string;     // inclusive (end of that day)
  tenantRoe: number;
}

export function computeKpiRows(
  shipments: Shipment[],
  invoices: Invoice[],
  quotes: Quotation[],
  vendorBills: VendorBill[],
  opts: Opts,
): KpiRow[] {
  const { groupBy, tenantRoe } = opts;
  const fromTime = opts.from ? parseStandardDate(opts.from).setHours(0, 0, 0, 0) : NaN;
  const toTimeEnd = opts.to ? parseStandardDate(opts.to).setHours(23, 59, 59, 999) : NaN;
  const now = getSystemDate().getTime();

  const jobsById = new Map<string, Shipment>();
  for (const s of shipments) jobsById.set(s.id, s);

  const rows = new Map<string, KpiRow>();
  const collectDaysByKey = new Map<string, number[]>();

  const ensure = (key: string, label: string): KpiRow => {
    let r = rows.get(key);
    if (!r) {
      r = { key, label, jobs: 0, teu: 0, revenueINR: 0, grossMarginINR: 0, ddBilledINR: 0, ddCollectedINR: 0, overdueReceivableINR: 0, avgDaysToCollect: null, quoteWinRate: null, quotesTotal: 0, quotesWon: 0 };
      rows.set(key, r);
    }
    return r;
  };

  // key extractors per entity
  const jobKey = (s: Shipment): { key: string; label: string } | null => {
    if (groupBy === 'month') return monthKeyOf(s.createdDate || s.bookingDate);
    if (groupBy === 'salesperson') { const v = s.assignedTo || '—'; return { key: v, label: v }; }
    const c = jobCustomer(s); return { key: c, label: c };
  };
  const invKey = (inv: Invoice): { key: string; label: string } | null => {
    if (groupBy === 'month') return monthKeyOf(inv.invoiceDate);
    if (groupBy === 'salesperson') { const job = inv.shipmentId ? jobsById.get(inv.shipmentId) : undefined; const v = job?.assignedTo || '—'; return { key: v, label: v }; }
    const c = inv.billToPartyName || '—'; return { key: c, label: c };
  };
  const quoteKey = (q: Quotation): { key: string; label: string } | null => {
    if (groupBy === 'month') return monthKeyOf(q.createdDate);
    if (groupBy === 'salesperson') return null; // quotes carry no salesperson
    const c = q.customerName || '—'; return { key: c, label: c };
  };

  // Jobs: count, TEU, gross margin
  for (const s of shipments) {
    if (!inRange(s.createdDate || s.bookingDate, fromTime, toTimeEnd)) continue;
    const k = jobKey(s); if (!k) continue;
    const r = ensure(k.key, k.label);
    r.jobs += 1;
    r.teu += jobTeuUsed(s as any);
    const pnl = computeJobPnl(s, invoices, vendorBills, tenantRoe);
    r.grossMarginINR += pnl.marginINR;
  }

  // Invoices: revenue, D&D billed/collected, overdue, days-to-collect
  for (const inv of invoices) {
    if (inv.invoiceType === 'Credit Note' || inv.invoiceType === 'Debit Note') continue;
    if (!inRange(inv.invoiceDate, fromTime, toTimeEnd)) continue;
    const k = invKey(inv); if (!k) continue;
    const r = ensure(k.key, k.label);
    if (isActiveInvoice(inv)) r.revenueINR += Number(inv.grandTotal || 0);
    const collected = Number(inv.amountPaid || 0) + Number(inv.tdsDeductedINR || 0);
    if (isDdInvoice(inv)) {
      if (isActiveInvoice(inv)) r.ddBilledINR += Number(inv.grandTotal || 0);
      r.ddCollectedINR += collected;
    }
    // overdue: still open and past due
    const bal = Number(inv.balanceDue || 0);
    const dueT = toTime(inv.dueDate);
    if (isActiveInvoice(inv) && bal > 0 && (inv.status === 'Overdue' || (!isNaN(dueT) && dueT < now))) {
      r.overdueReceivableINR += bal;
    }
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
