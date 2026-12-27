/**
 * Dashboard numbers worked out ONLY from the tenant's own records.
 * Every function returns `null` when there is not enough data, and the screen then shows a dash ("—").
 * "Today" always comes from getToday() (Asia/Kolkata).
 */
import { jobTeu, jobTeuInfo } from '../utils/equipmentMaster';
import type { Shipment, Invoice, VendorBill } from '../types';
import { computeJobPnl, isActiveShipment } from './jobPnl';
import { revenueForPeriod, monthRangeIso, type RateFor } from './moneyFacts';
import { getToday, daysBetween, parseCutoffDateTime } from './time';
import { parseStandardDate } from '../utils/systemClock';
import { canonicalCarrierName } from './carrierLabel';

const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function validDate(raw?: string): Date | null {
  if (!raw || !String(raw).trim()) return null;
  const d = parseStandardDate(raw);
  if (!isNaN(d.getTime())) return d;
  // Dates saved with a time and "IST" (e.g. "04 Dec 2026 10:15 IST") are still real dates
  const withTime = parseCutoffDateTime(String(raw));
  return withTime && !isNaN(withTime.getTime()) ? withTime : null;
}

/** % change from previous to current; null when there is no previous figure to compare with. */
export function percentChange(current: number, previous: number): number | null {
  if (!previous || previous <= 0) return null;
  return Math.round(((current - previous) / previous) * 100);
}

export function formatPercentChange(pct: number | null): string {
  if (pct === null) return '—';
  return `${pct >= 0 ? '+' : ''}${pct}%`;
}

/** Jobs created in the last 7 days compared with the 7 days before that. */
export function bookingsGrowth7d(shipments: Shipment[], today: Date = getToday()): number | null {
  let recent = 0;
  let before = 0;
  for (const s of shipments) {
    const created = validDate(s.createdDate);
    if (!created) continue;
    const age = daysBetween(created, today);
    if (age >= 0 && age < 7) recent++;
    else if (age >= 7 && age < 14) before++;
  }
  return percentChange(recent, before);
}

// Fix 11 C5: the one TEU count (20' = 1, 40' / 45' = 2, unknown size = 0)
function teuOf(s: Shipment): number {
  return jobTeu(s as any);
}

/** TEU of jobs created in ONE calendar month (month 0-11), split into FCL and LCL. Same rule for the card and the MoM %. */
export function teuInMonth(shipments: Shipment[], year: number, month: number): { total: number; fcl: number; lcl: number; unknownBoxes: number } {
  let total = 0;
  let fcl = 0;
  let unknownBoxes = 0;
  for (const s of shipments) {
    if ((s.status as string) === 'cancelled' || (s as any).deletedAt) continue; // Fix 11 C8: live jobs only
    const created = validDate(s.createdDate);
    if (!created || created.getMonth() !== month || created.getFullYear() !== year) continue;
    const info = jobTeuInfo(s as any);
    total += info.teu;
    unknownBoxes += info.unknownBoxes;
    if (s.serviceType !== 'LCL') fcl += info.teu;
  }
  return { total, fcl, lcl: Math.max(0, total - fcl), unknownBoxes };
}

/** TEU of the CURRENT calendar month (IST) - used by the "TEU This Month" card. */
export function teuThisMonth(shipments: Shipment[], today: Date = getToday()) {
  return teuInMonth(shipments, today.getFullYear(), today.getMonth());
}

export interface TradeLane {
  key: string;
  polCode: string;
  podCode: string;
  polName?: string;
  podName?: string;
  teu: number;
  revenue: number;
}

/**
 * Busiest trade lanes of the CURRENT calendar month (IST).
 * Same month rule as the "TEU This Month" card (job created date), so both cards always agree.
 */
export function topLanesThisMonth(
  shipments: Shipment[],
  invoices: Invoice[],
  vendorBills: VendorBill[],
  today: Date = getToday(),
  limit = 5,
  rateFor: RateFor = () => 0
): TradeLane[] {
  const lanes = new Map<string, TradeLane>();
  for (const s of shipments) {
    if (s.status === 'cancelled' || (s as any).deletedAt || s.deleted_at) continue;
    const created = validDate(s.createdDate);
    if (!created || created.getMonth() !== today.getMonth() || created.getFullYear() !== today.getFullYear()) continue;
    const polCode = s.polCode || '';
    const podCode = s.podCode || '';
    const key = `${polCode} → ${podCode}`;
    const cur = lanes.get(key) || { key, polCode, podCode, polName: s.polName, podName: s.podName, teu: 0, revenue: 0 };
    cur.teu += teuOf(s);
    // Fix 11 C8: the lane's revenue is what was really invoiced on its jobs (not the planned figure)
    cur.revenue += computeJobPnl(s, invoices, vendorBills, rateFor).invoicedRevenueINR;
    lanes.set(key, cur);
  }
  return Array.from(lanes.values()).sort((a, b) => b.teu - a.teu).slice(0, limit);
}

/** TEU of jobs created this calendar month compared with last calendar month. */
export function teuGrowthMonthOnMonth(shipments: Shipment[], today: Date = getToday()): number | null {
  const cm = today.getMonth();
  const cy = today.getFullYear();
  const pm = (cm + 11) % 12;
  const py = cm === 0 ? cy - 1 : cy;
  return percentChange(teuInMonth(shipments, cy, cm).total, teuInMonth(shipments, py, pm).total);
}

export interface RevenueMonth {
  label: string;
  valueINR: number;
}

/**
 * Revenue per month for the last 6 months. Fix 11 C8: the one revenue rule (revenueForPeriod): taxable value of the
 * month's billable invoices and debit notes minus its credit notes, by the document's own date (the same figure as
 * Reports and the KPI report). Planned job figures are never revenue.
 */
export function monthlyRevenueTrend(
  _shipments: Shipment[],
  invoices: Invoice[],
  _vendorBills: VendorBill[],
  today: Date = getToday(),
  months = 6,
  rateFor?: RateFor
): RevenueMonth[] {
  const buckets: RevenueMonth[] = [];
  for (let i = months - 1; i >= 0; i--) {
    const d = new Date(today.getFullYear(), today.getMonth() - i, 1);
    const [from, to] = monthRangeIso(d.getFullYear(), d.getMonth());
    buckets.push({ label: MONTH_SHORT[d.getMonth()], valueINR: revenueForPeriod(invoices as any[], from, to, rateFor).revenueINR });
  }
  return buckets;
}

/** Revenue of the CURRENT calendar month (IST): the last bar of the trend chart. The revenue card uses this too. */
export function currentMonthRevenue(
  shipments: Shipment[],
  invoices: Invoice[],
  vendorBills: VendorBill[],
  today: Date = getToday(),
  rateFor?: RateFor
): number {
  const months = monthlyRevenueTrend(shipments, invoices, vendorBills, today, 6, rateFor);
  return months[months.length - 1]?.valueINR || 0;
}

/** Short Indian money label, e.g. 5,50,000 -> "5.5L". */
export function formatLakhShort(valueINR: number): string {
  if (!valueINR) return '—';
  if (valueINR >= 10000000) return `${(valueINR / 10000000).toFixed(1)}Cr`;
  if (valueINR >= 100000) return `${(valueINR / 100000).toFixed(1)}L`;
  return `${Math.round(valueINR / 1000)}K`;
}

/**
 * Share of a carrier's arrived jobs that arrived on or before ETA.
 * null when the carrier has no arrived job with both dates.
 */
export function carrierOnTimePercent(shipments: Shipment[], carrierName: string): number | null {
  const key = (carrierName || '').trim().toLowerCase();
  if (!key) return null;
  let total = 0;
  let onTime = 0;
  for (const s of shipments) {
    if ((s.carrierName || '').trim().toLowerCase() !== key) continue;
    const arrived = validDate(s.actualArrival);
    const eta = validDate(s.eta);
    if (!arrived || !eta) continue;
    total++;
    if (daysBetween(eta, arrived) <= 0) onTime++;
  }
  return total === 0 ? null : Math.round((onTime / total) * 100);
}

/**
 * Cut-offs met: of the jobs whose CY cut-off has already passed AND that have a recorded gate-in date,
 * the share where gate-in happened before the cut-off. null when no job has both.
 */
export function cutoffsMetPercent(shipments: Shipment[], now: Date = new Date()): number | null {
  let eligible = 0;
  let met = 0;
  for (const s of shipments) {
    const cutoff = parseCutoffDateTime(s.cyCutoff);
    const gateIn = s.cfsGateInDate ? (parseCutoffDateTime(s.cfsGateInDate) || validDate(s.cfsGateInDate)) : null;
    if (!cutoff || !gateIn || cutoff.getTime() > now.getTime()) continue;
    eligible++;
    if (gateIn.getTime() <= cutoff.getTime()) met++;
  }
  return eligible === 0 ? null : Math.round((met / eligible) * 100);
}

/** Jobs created today (Asia/Kolkata). null when the tenant has no jobs at all. */
export function newBookingsToday(shipments: Shipment[], today: Date = getToday()): number | null {
  if (shipments.length === 0) return null;
  return shipments.filter(s => {
    const created = validDate(s.createdDate);
    return created ? daysBetween(created, today) === 0 : false;
  }).length;
}

export interface StatusSlice {
  key: 'on_vessel' | 'delivered' | 'at_port' | 'delayed' | 'other';
  label: string;
  count: number;
  pct: number;
}

/** Live split of the company's own jobs by status (cancelled jobs are left out). Empty list when there are no jobs. */
export function shipmentStatusMix(shipments: Shipment[], statusOf: (s: Shipment) => string = s => String(s.status)): StatusSlice[] {
  // Fix 9 D10: active jobs only (isActiveShipment) with the status the register shows; a delivered job is not in the mix
  const live = shipments.filter(s => isActiveShipment(s) && statusOf(s) !== 'delivered' && statusOf(s) !== 'cancelled');
  if (live.length === 0) return [];
  const bucketOf = (st: string): StatusSlice['key'] => {
    if (st === 'on_vessel' || st === 'sailed' || st === 'transhipment') return 'on_vessel';
    if (st === 'delivered') return 'delivered';
    if (st === 'at_cfs' || st === 'at_port' || st === 'loaded' || st === 'customs_cleared' || st === 'discharged' || st === 'destination_cfs' || st === 'pickup_scheduled') return 'at_port';
    if (st === 'delayed') return 'delayed';
    return 'other';
  };
  const labels: Record<StatusSlice['key'], string> = {
    on_vessel: 'On Vessel', delivered: 'Delivered', at_port: 'At Port/CFS', delayed: 'Delayed', other: 'Booked / Draft',
  };
  const counts: Record<string, number> = {};
  for (const s of live) counts[bucketOf(statusOf(s))] = (counts[bucketOf(statusOf(s))] || 0) + 1;
  return (['on_vessel', 'delivered', 'at_port', 'delayed', 'other'] as StatusSlice['key'][])
    .filter(k => counts[k])
    .map(k => ({ key: k, label: labels[k], count: counts[k], pct: Math.round((counts[k] / live.length) * 100) }));
}

export interface TopShipper {
  name: string;
  revenueINR: number;
  pct: number;
}

/** Biggest shippers by job revenue, from the company's own jobs only (same job P&L function as everywhere else). */
export function topShippersByRevenue(shipments: Shipment[], invoices: Invoice[], vendorBills: VendorBill[], limit = 5, rateFor: RateFor = () => 0): TopShipper[] {
  const map = new Map<string, number>();
  for (const s of shipments) {
    if (s.status === 'cancelled' || (s as any).deletedAt || s.deleted_at || !s.shipperName) continue;
    // Fix 11 C8: invoiced revenue (billable invoices minus credit notes), not the planned figure
    map.set(s.shipperName, (map.get(s.shipperName) || 0) + computeJobPnl(s, invoices, vendorBills, rateFor).invoicedRevenueINR);
  }
  const rows = Array.from(map.entries()).map(([name, revenueINR]) => ({ name, revenueINR }))
    .filter(r => r.revenueINR > 0)
    .sort((a, b) => b.revenueINR - a.revenueINR)
    .slice(0, limit);
  const max = rows[0]?.revenueINR || 0;
  return rows.map(r => ({ ...r, pct: max > 0 ? Math.max(4, Math.round((r.revenueINR / max) * 100)) : 0 }));
}

export interface PortThroughputRow {
  portCode: string;
  port: string;
  jobs: number;
  teu: number;
  carriers: string[];
}

/** Destination ports of the company's own jobs (cancelled jobs left out), busiest first. */
export function portThroughput(shipments: Shipment[]): PortThroughputRow[] {
  const map = new Map<string, PortThroughputRow>();
  for (const s of shipments) {
    if (s.status === 'cancelled') continue;
    const code = s.podCode || '';
    if (!code) continue;
    const row = map.get(code) || { portCode: code, port: `${s.podName || code} (${code})`, jobs: 0, teu: 0, carriers: [] };
    row.jobs += 1;
    row.teu += teuOf(s);
    // B19: one carrier name per entry — aliases ("Maersk" / "Maersk Line") count once (display only).
    const c = canonicalCarrierName(s.carrierName || '');
    if (c && !row.carriers.includes(c)) row.carriers.push(c);
    map.set(code, row);
  }
  return Array.from(map.values()).sort((a, b) => b.jobs - a.jobs || b.teu - a.teu);
}

export interface TradeLaneRow {
  /** "INMUN>AEJEA" (codes; a job without a code uses its port name). */
  key: string;
  polCode: string;
  podCode: string;
  polName: string;
  podName: string;
  direction: 'Export' | 'Import' | 'Cross-trade';
  jobs: number;
  teu: number;
  carriers: string[];
  jobIds: string[];
  /** Earliest ETD / ETA from today on among the lane's jobs; '' when none is dated. */
  nextEtd: string;
  nextEta: string;
}

const laneCode = (code: unknown, name: unknown) => {
  const c = String(code || '').trim().toUpperCase();
  if (c) return c;
  return String(name || '').trim().toLowerCase().replace(/\bport\b/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
};

/**
 * Fix 9 C1: the company's active trade lanes (POL -> POD), one row per lane, grouped by port CODE (so "Mundra" and
 * "Mundra Port" are one lane). Used by the lane cards AND the world map, so both always agree.
 * Only active jobs count (isActiveShipment: no delivered, closed, cancelled or sample jobs).
 */
export function tradeLanes(
  shipments: Shipment[],
  opts: { today?: Date; portName?: (code: string) => string | null | undefined } = {},
): TradeLaneRow[] {
  const today = opts.today || getToday();
  const t0 = new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime();
  const map = new Map<string, TradeLaneRow & { etdT: number; etaT: number }>();
  for (const s of shipments || []) {
    if (!isActiveShipment(s)) continue;
    const pol = laneCode(s.polCode, s.polName);
    const pod = laneCode(s.podCode, s.podName);
    if (!pol || !pod) continue;
    const direction = (s.jobType === 'Import' || s.jobType === 'Cross-trade' ? s.jobType : 'Export') as TradeLaneRow['direction'];
    const key = `${pol}>${pod}`;
    const nameOf = (code: string, fallback: unknown) =>
      (/^[A-Z]{2}[A-Z0-9]{3}$/.test(code) && opts.portName?.(code)) || String(fallback || code).trim() || code;
    const row = map.get(key) || {
      key, polCode: /^[A-Z]{2}[A-Z0-9]{3}$/.test(pol) ? pol : '', podCode: /^[A-Z]{2}[A-Z0-9]{3}$/.test(pod) ? pod : '',
      polName: nameOf(pol, s.polName), podName: nameOf(pod, s.podName), direction,
      jobs: 0, teu: 0, carriers: [], jobIds: [], nextEtd: '', nextEta: '', etdT: Infinity, etaT: Infinity,
    };
    row.jobs += 1;
    row.teu += teuOf(s);
    row.jobIds.push(s.id);
    // B19: one carrier name per entry — aliases ("Maersk" / "Maersk Line") count once (display only).
    const c = canonicalCarrierName(s.carrierName || '');
    if (c && !row.carriers.includes(c)) row.carriers.push(c);
    const etd = validDate(s.etd);
    if (etd && etd.getTime() >= t0 && etd.getTime() < row.etdT) { row.etdT = etd.getTime(); row.nextEtd = String(s.etd); }
    const eta = validDate(s.eta);
    if (eta && eta.getTime() >= t0 && eta.getTime() < row.etaT) { row.etaT = eta.getTime(); row.nextEta = String(s.eta); }
    map.set(key, row);
  }
  return Array.from(map.values())
    .map(({ etdT, etaT, ...r }) => r)
    .sort((a, b) => b.teu - a.teu || b.jobs - a.jobs || a.key.localeCompare(b.key));
}

/** Fix 9 C1: does a job belong to a lane (same grouping rule as tradeLanes)? */
export function shipmentOnLane(s: Shipment, laneKey: string): boolean {
  return `${laneCode(s.polCode, s.polName)}>${laneCode(s.podCode, s.podName)}` === laneKey;
}

/** "Oct 2026 - Nov 2026" from the real ETD/ETA of the jobs shown; "" when no job has a valid date. */
export function voyageRangeLabel(shipments: Shipment[]): string {
  const times: number[] = [];
  for (const s of shipments) {
    for (const raw of [s.etd, s.eta]) {
      const d = validDate(raw);
      if (d) times.push(d.getTime());
    }
  }
  if (!times.length) return '';
  const a = new Date(Math.min(...times));
  const b = new Date(Math.max(...times));
  const fmt = (d: Date) => `${MONTH_SHORT[d.getMonth()]} ${d.getFullYear()}`;
  return fmt(a) === fmt(b) ? fmt(a) : `${fmt(a)} - ${fmt(b)}`;
}

/**
 * Round 11 fix 1 (item 4): the "Portfolio Pulse" card on the dashboard. Money (open invoices, revenue) is shown to
 * Finance and Super Admin only. Everyone else (Operations, Sales, Customer) gets the same card with shipment and
 * container counts and no rupee amount at all.
 */
export function buildPortfolioPulse(input: {
  canViewFinance: boolean;
  activeShipments: number;
  activeBoxes: number;
  activeSailings: number;
  openInvoices: number;
  openInvoicesTotalText: string;
  revenueText: string;
  /** Round 11c fix 2 (Part 1.12): Sailing Hub's own saved sailings; when 0, say "vessel voyages" (built from jobs). */
  savedSailings?: number;
}): { text: string; impact: string } {
  const sailingLabel = (input.savedSailings && input.savedSailings > 0)
    ? `${input.activeSailings} active sailings`
    : `${input.activeSailings} vessel voyages`;
  if (input.canViewFinance) {
    return {
      text: `${input.openInvoices} issued/overdue invoices totaling ${input.openInvoicesTotalText} receivable across ${sailingLabel}.`,
      impact: `${input.revenueText} revenue this month`,
    };
  }
  return {
    text: `${input.activeShipments} active shipments and ${input.activeBoxes} live containers across ${sailingLabel}.`,
    impact: `${input.activeBoxes} live containers`,
  };
}
