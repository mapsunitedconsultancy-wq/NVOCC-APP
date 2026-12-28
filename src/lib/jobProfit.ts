/**
 * Fix 14 N2: job profit. The strip on the job page and the Profit report read the ONE job P&L (computeJobPnl) through the
 * ONE grouping (computeKpiRows): nothing is calculated a second time here, only named and laid out.
 */
import type { Invoice, Shipment, VendorBill } from '../types';
import { computeJobPnl, type JobPnlResult } from './jobPnl';
import { computeKpiRows, countsForProfit, jobCustomer, jobLane, type KpiGroupBy } from './kpiReport';
import { marginBasis, type MarginBasis } from './jobMarginView';
import { billableInvoicesOfJob, type RateFor } from './moneyFacts';
import { formatINR } from '../utils/formatters';
import { formatDateStandard, getSystemDateISO } from '../utils/systemClock';
import { buildXlsxBytes, type XlsxCell } from '../utils/xlsxExporter';

export type { KpiGroupBy };

/** "12.5%"; no sell means no percentage (never 0% for a job that has nothing billed or planned). */
export const pctText = (profit: number, sell: number): string => (sell > 0 ? `${Math.round((profit / sell) * 1000) / 10}%` : '—');

export const BASIS_LABEL: Record<MarginBasis, string> = { Actual: 'Actual', Mixed: 'Part estimate', Estimate: 'Estimate' };

export interface ProfitStrip {
  empty: boolean;
  sell: string; buy: string; profit: string; pct: string;
  tag: string; tagHint: string;
  tone: 'good' | 'loss' | 'wait';
  note: string;
}

/** The four figures on top of a job. The same P&L object as the "Charges & P&L" tab, so the two can never differ. */
export function buildProfitStrip(pnl: JobPnlResult, invoiceCount: number): ProfitStrip {
  const basis = marginBasis(pnl, invoiceCount);
  const empty = pnl.totalRevenueINR === 0 && pnl.effectiveCostINR === 0;
  const loss = !pnl.awaitingRebill && pnl.marginINR < 0;
  const top = [...pnl.heads].sort((a, b) => b.effectiveCostINR - a.effectiveCostINR)[0];
  const note = pnl.awaitingRebill ? 'The invoice was credited. Raise the new one to see the profit.'
    : pnl.rateMissing ? `Rate not set${pnl.missingRateCurrencies.length ? ` for ${pnl.missingRateCurrencies.join(', ')}` : ''}: add it in Settings > Exchange Rates.`
    : empty ? 'No charges or vendor bills on this job yet.'
    : loss && top && top.effectiveCostINR > 0 ? `Loss. Biggest cost: ${top.head} ${formatINR(top.effectiveCostINR)}` : loss ? 'Loss' : '';
  return {
    empty, note,
    sell: empty ? '—' : formatINR(pnl.totalRevenueINR), buy: empty ? '—' : formatINR(pnl.effectiveCostINR),
    profit: empty || pnl.awaitingRebill ? '—' : formatINR(pnl.marginINR), pct: empty || pnl.awaitingRebill || pnl.totalRevenueINR <= 0 ? '—' : `${pnl.marginPercent}%`,
    tag: BASIS_LABEL[basis],
    tagHint: basis === 'Actual' ? 'Every charge is invoiced and every vendor bill is approved' : basis === 'Mixed' ? 'Some charges are not invoiced yet, or some vendor bills are not approved yet' : 'No invoice and no approved vendor bill yet: these are the planned figures',
    tone: pnl.awaitingRebill || pnl.rateMissing ? 'wait' : loss ? 'loss' : 'good',
  };
}

export interface ProfitInput { shipments?: Shipment[]; invoices?: Invoice[]; vendorBills?: VendorBill[]; agentTransactions?: any[] }
export interface ProfitOptions {
  groupBy: KpiGroupBy;
  from?: string; to?: string;
  jobType?: 'All' | 'Export' | 'Import';
  carrier?: string;
  carrierOf?: (s: Shipment) => string;
  rateFor: RateFor;
}
export interface ProfitRow { key: string; label: string; jobs: number; teu: number; sellINR: number; buyINR: number; profitINR: number; pct: string; rebillJobs: number; estimateJobs: number; rateMissing: boolean; jobIds: string[] }

const wantedJobs = (st: ProfitInput, o: ProfitOptions): Shipment[] => (st.shipments || []).filter(s => countsForProfit(s)
  && (!o.jobType || o.jobType === 'All' || (o.jobType === 'Import' ? s.jobType === 'Import' : s.jobType !== 'Import'))
  && (!o.carrier || o.carrierOf?.(s) === o.carrier));

/** Jobs grouped by month / salesperson / customer / lane, best profit first (months in order), with the total line. */
export function buildProfitReport(st: ProfitInput, o: ProfitOptions): { rows: ProfitRow[]; total: ProfitRow } {
  const kpi = computeKpiRows(wantedJobs(st, o), st.invoices || [], [], st.vendorBills || [], { groupBy: o.groupBy, from: o.from || undefined, to: o.to || undefined, rateFor: o.rateFor, agentTx: st.agentTransactions });
  const rows: ProfitRow[] = kpi.filter(r => r.jobs > 0).map(r => ({ key: r.key, label: r.label, jobs: r.jobs, teu: r.teu, sellINR: r.sellINR, buyINR: r.buyINR, profitINR: r.grossMarginINR, pct: pctText(r.grossMarginINR, r.sellINR), rebillJobs: r.rebillJobs, estimateJobs: r.estimateJobs, rateMissing: r.rateMissing, jobIds: r.jobIds }));
  if (o.groupBy !== 'month') rows.sort((a, b) => b.profitINR - a.profitINR || a.label.localeCompare(b.label));
  const total = rows.reduce<ProfitRow>((t, r) => ({ ...t, jobs: t.jobs + r.jobs, teu: t.teu + r.teu, sellINR: t.sellINR + r.sellINR, buyINR: t.buyINR + r.buyINR, profitINR: t.profitINR + r.profitINR, rebillJobs: t.rebillJobs + r.rebillJobs, estimateJobs: t.estimateJobs + r.estimateJobs, rateMissing: t.rateMissing || r.rateMissing, jobIds: t.jobIds }),
    { key: 'total', label: 'Total', jobs: 0, teu: 0, sellINR: 0, buyINR: 0, profitINR: 0, pct: '—', rebillJobs: 0, estimateJobs: 0, rateMissing: false, jobIds: [] });
  total.pct = pctText(total.profitINR, total.sellINR);
  return { rows, total };
}

export interface ProfitJobLine { id: string; customer: string; lane: string; date: string; sellINR: number; buyINR: number; profitINR: number; pct: string; basis: string; rebill: boolean }
/** The jobs behind one line of the report, worst profit first (that is where the question usually is). */
export function profitJobLines(jobIds: string[], st: ProfitInput, rateFor: RateFor): ProfitJobLine[] {
  const want = new Set(jobIds);
  return (st.shipments || []).filter(s => want.has(s.id)).map(s => {
    const p = computeJobPnl(s, st.invoices || [], st.vendorBills || [], rateFor, { agentTx: st.agentTransactions });
    return { id: s.id, customer: jobCustomer(s), lane: jobLane(s), date: formatDateStandard(s.createdDate || (s as any).bookingDate) || '—', sellINR: p.totalRevenueINR, buyINR: p.effectiveCostINR, profitINR: p.marginINR, pct: p.awaitingRebill || p.totalRevenueINR <= 0 ? '—' : `${p.marginPercent}%`, basis: BASIS_LABEL[marginBasis(p, billableInvoicesOfJob(s as any, (st.invoices || []) as any[]).length)], rebill: p.awaitingRebill };
  }).sort((a, b) => a.profitINR - b.profitINR || a.id.localeCompare(b.id));
}

export const GROUP_LABEL: Record<KpiGroupBy, string> = { month: 'Month', customer: 'Customer', salesperson: 'Salesperson', lane: 'Lane' };
export const PROFIT_COLUMNS = ['Jobs', 'TEU', 'Sell', 'Buy', 'Profit', 'Margin %'] as const;

export function profitFilterText(o: Pick<ProfitOptions, 'from' | 'to' | 'jobType' | 'carrier'>): string {
  const when = o.from && o.to ? `Booked ${formatDateStandard(o.from)} to ${formatDateStandard(o.to)}` : o.from ? `Booked from ${formatDateStandard(o.from)}` : o.to ? `Booked up to ${formatDateStandard(o.to)}` : 'All bookings';
  return [when, o.jobType && o.jobType !== 'All' ? `${o.jobType} jobs` : 'Export and import', o.carrier || 'All lines'].join(' · ');
}

/** What the reader must know about the figures; empty when there is nothing to say. */
export function profitNotes(total: ProfitRow): string[] {
  const n = (c: number, one: string, many: string) => `${c} ${c === 1 ? one : many}`;
  return [
    total.estimateJobs > 0 ? `${n(total.estimateJobs, 'job still uses', 'jobs still use')} planned figures (not every invoice or vendor bill is in).` : '',
    total.rebillJobs > 0 ? `${n(total.rebillJobs, 'job waits', 'jobs wait')} for a new invoice after a credit note: counted, but not in Sell, Buy or Profit.` : '',
    total.rateMissing ? 'Some amounts have no exchange rate: add it in Settings > Exchange Rates.' : '',
  ].filter(Boolean);
}

export function buildProfitWorkbook(report: { rows: ProfitRow[]; total: ProfitRow }, o: ProfitOptions, firmName: string, now: Date): Uint8Array {
  const cells: XlsxCell[] = [
    { row: 1, col: 1, value: firmName || '—', style: 'title' },
    { row: 2, col: 1, value: `Profit by ${GROUP_LABEL[o.groupBy].toLowerCase()} · ${formatDateStandard(now)}`, style: 'bold' },
    { row: 3, col: 1, value: `${profitFilterText(o)}. Amounts in INR, before GST.` },
  ];
  [GROUP_LABEL[o.groupBy], 'Jobs', 'TEU', 'Sell (INR)', 'Buy (INR)', 'Profit (INR)', 'Margin %'].forEach((h, i) => cells.push({ row: 4, col: i + 1, value: h, style: 'header' }));
  const line = (r: ProfitRow, row: number, last: boolean) => {
    const plain = last ? 'total' as const : 'default' as const; const money = last ? 'inrTotal' as const : 'inr' as const;
    ([[r.label, plain], [r.jobs, plain], [r.teu, plain], [r.sellINR, money], [r.buyINR, money], [r.profitINR, money], [r.pct, plain]] as Array<[string | number, XlsxCell['style']]>).forEach(([value, style], i) => cells.push({ row, col: i + 1, value, style }));
  };
  report.rows.forEach((r, i) => line(r, 5 + i, false));
  line(report.total, 5 + report.rows.length, true);
  profitNotes(report.total).forEach((t, i) => cells.push({ row: 7 + report.rows.length + i, col: 1, value: t }));
  return buildXlsxBytes({ sheetName: 'Profit', cells, merges: ['A1:G1', 'A2:G2', 'A3:G3'], colWidths: { 1: 38, 2: 8, 3: 8, 4: 18, 5: 18, 6: 18, 7: 11 }, freezeRow: 4, fitWidth: true });
}
export const profitFileName = (g: KpiGroupBy, now: Date): string => `Profit_by_${g}_${getSystemDateISO(now)}.xlsx`;
