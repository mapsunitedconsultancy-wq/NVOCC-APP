/**
 * Dashboard numbers worked out ONLY from the tenant's own records.
 * Every function returns `null` when there is not enough data, and the screen then shows a dash ("—").
 * "Today" always comes from getToday() (Asia/Kolkata).
 */
import type { Shipment, Invoice, VendorBill } from '../types';
import { computeJobPnl } from './jobPnl';
import { getToday, daysBetween, parseCutoffDateTime } from './time';
import { parseStandardDate } from '../utils/systemClock';

const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function validDate(raw?: string): Date | null {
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

function teuOf(s: Shipment): number {
  return (s.containers || []).reduce((acc, c) => acc + ((c.equipmentType || '').includes('40') ? 2 : 1), 0);
}

/** TEU of jobs created in ONE calendar month (month 0-11), split into FCL and LCL. Same rule for the card and the MoM %. */
export function teuInMonth(shipments: Shipment[], year: number, month: number): { total: number; fcl: number; lcl: number } {
  let total = 0;
  let fcl = 0;
  for (const s of shipments) {
    const created = validDate(s.createdDate);
    if (!created || created.getMonth() !== month || created.getFullYear() !== year) continue;
    const t = teuOf(s);
    total += t;
    if (s.serviceType !== 'LCL') fcl += t;
  }
  return { total, fcl, lcl: Math.max(0, total - fcl) };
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
  limit = 5
): TradeLane[] {
  const lanes = new Map<string, TradeLane>();
  for (const s of shipments) {
    if (s.status === 'cancelled') continue;
    const created = validDate(s.createdDate);
    if (!created || created.getMonth() !== today.getMonth() || created.getFullYear() !== today.getFullYear()) continue;
    const polCode = s.polCode || '';
    const podCode = s.podCode || '';
    const key = `${polCode} → ${podCode}`;
    const cur = lanes.get(key) || { key, polCode, podCode, polName: s.polName, podName: s.podName, teu: 0, revenue: 0 };
    cur.teu += teuOf(s);
    cur.revenue += computeJobPnl(s, invoices, vendorBills).totalRevenueINR;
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

/** Revenue per month for the last 6 months, using the same job P&L function the rest of the app uses. */
export function monthlyRevenueTrend(
  shipments: Shipment[],
  invoices: Invoice[],
  vendorBills: VendorBill[],
  today: Date = getToday(),
  months = 6
): RevenueMonth[] {
  const buckets: RevenueMonth[] = [];
  const keys: string[] = [];
  for (let i = months - 1; i >= 0; i--) {
    const d = new Date(today.getFullYear(), today.getMonth() - i, 1);
    keys.push(`${d.getFullYear()}-${d.getMonth()}`);
    buckets.push({ label: MONTH_SHORT[d.getMonth()], valueINR: 0 });
  }
  for (const s of shipments) {
    const created = validDate(s.createdDate);
    if (!created) continue;
    const idx = keys.indexOf(`${created.getFullYear()}-${created.getMonth()}`);
    if (idx >= 0) buckets[idx].valueINR += computeJobPnl(s, invoices, vendorBills).totalRevenueINR || 0;
  }
  return buckets;
}

/** Revenue of the CURRENT calendar month (IST): the last bar of the trend chart. The revenue card uses this too. */
export function currentMonthRevenue(
  shipments: Shipment[],
  invoices: Invoice[],
  vendorBills: VendorBill[],
  today: Date = getToday()
): number {
  const months = monthlyRevenueTrend(shipments, invoices, vendorBills, today, 6);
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
