/**
 * Quote analytics worked out ONLY from the company's own quotes. No sample numbers.
 * Every list is empty when there is no data, and the screen then says "No data yet".
 */
import type { SalesQuotation } from '../types/v4Types';

const avg = (nums: number[]) => (nums.length ? Math.round(nums.reduce((a, b) => a + b, 0) / nums.length) : 0);

export interface CorridorRow { lane: string; quotes: number; containers: number; avgMarginINR: number }

/** Quotes grouped by POL → POD lane. */
export function corridorStats(quotes: SalesQuotation[], limit = 6): CorridorRow[] {
  const map = new Map<string, SalesQuotation[]>();
  for (const q of quotes) {
    const lane = `${q.pol || q.polCode || '?'} → ${q.pod || q.podCode || '?'}`;
    map.set(lane, [...(map.get(lane) || []), q]);
  }
  return Array.from(map.entries())
    .map(([lane, list]) => ({
      lane,
      quotes: list.length,
      containers: list.reduce((a, q) => a + (q.containerCount || 0), 0),
      avgMarginINR: avg(list.map(q => Number(q.marginINR) || 0)),
    }))
    .sort((a, b) => b.quotes - a.quotes)
    .slice(0, limit);
}

export interface SalesRow { name: string; won: number; lost: number; winRatePct: number | null; wonValueUSD: number }

export function salespersonStats(quotes: SalesQuotation[]): SalesRow[] {
  const map = new Map<string, SalesQuotation[]>();
  for (const q of quotes) {
    const name = (q.salesPerson || '').trim();
    if (!name) continue;
    map.set(name, [...(map.get(name) || []), q]);
  }
  return Array.from(map.entries()).map(([name, list]) => {
    const won = list.filter(q => q.stage === 'Won');
    const lost = list.filter(q => q.stage === 'Lost').length;
    return {
      name,
      won: won.length,
      lost,
      winRatePct: won.length + lost > 0 ? Math.round((won.length / (won.length + lost)) * 100) : null,
      wonValueUSD: won.reduce((a, q) => a + (q.offeredRateUSD || 0) * (q.containerCount || 0), 0),
    };
  }).sort((a, b) => b.wonValueUSD - a.wonValueUSD);
}

export function lostReasonBreakdown(quotes: SalesQuotation[]): { reason: string; count: number; pct: number }[] {
  const lost = quotes.filter(q => q.stage === 'Lost');
  if (!lost.length) return [];
  const map = new Map<string, number>();
  for (const q of lost) map.set(q.lossReason || 'Not recorded', (map.get(q.lossReason || 'Not recorded') || 0) + 1);
  return Array.from(map.entries())
    .map(([reason, count]) => ({ reason, count, pct: Math.round((count / lost.length) * 100) }))
    .sort((a, b) => b.count - a.count);
}

const dayOf = (v: unknown): Date | null => {
  const t = String(v ?? '').trim();
  if (!t) return null;
  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(t);
  if (iso) return new Date(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3]));
  const dmy = /^(\d{1,2})[-\s/]([A-Za-z]{3}|\d{1,2})[-\s/](\d{4})/.exec(t);
  if (dmy) {
    const months = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
    const m = /^\d+$/.test(dmy[2]) ? Number(dmy[2]) - 1 : months.indexOf(dmy[2].toLowerCase());
    if (m >= 0) return new Date(Number(dmy[3]), m, Number(dmy[1]));
  }
  return null;
};
const wholeDays = (a: Date, b: Date) => Math.round((b.getTime() - a.getTime()) / 86_400_000);

/** Fix 9 E6: a quote's age = whole days from its issue date to today (null when it has no issue date). */
export function quoteAgeDays(q: Pick<SalesQuotation, 'issueDate'> & { createdAt?: string }, today: Date): number | null {
  const from = dayOf(q.issueDate) || dayOf((q as any).createdAt);
  if (!from) return null;
  return Math.max(0, wholeDays(from, new Date(today.getFullYear(), today.getMonth(), today.getDate())));
}

/** Fix 9 E6: quote-to-close = whole days from the issue date to the booking date of the job made from it. */
export function quoteCloseDays(q: Pick<SalesQuotation, 'issueDate' | 'bookingCreatedId'> & { createdAt?: string }, shipments: Array<{ id: string; bookingDate?: string; createdDate?: string }>): number | null {
  if (!q.bookingCreatedId) return null;
  const job = (shipments || []).find(s => s.id === q.bookingCreatedId);
  const from = dayOf(q.issueDate) || dayOf((q as any).createdAt);
  const to = dayOf(job?.bookingDate) || dayOf(job?.createdDate);
  if (!from || !to) return null;
  return Math.max(0, wholeDays(from, to));
}

/** Average quote-to-close days of the won quotes that became a booking. null when there is none. */
export function avgQuoteToCloseDays(quotes: SalesQuotation[], shipments: Array<{ id: string; bookingDate?: string; createdDate?: string }> = []): number | null {
  const days = quotes.filter(q => q.stage === 'Won').map(q => quoteCloseDays(q as any, shipments)).filter((d): d is number => d !== null);
  if (!days.length) return null;
  return Math.round((days.reduce((a, d) => a + d, 0) / days.length) * 10) / 10;
}

export function carrierMarginStats(quotes: SalesQuotation[]): { carrier: string; quotes: number; avgMarginINR: number }[] {
  const map = new Map<string, number[]>();
  for (const q of quotes) {
    const c = (q.selectedCarrier || '').trim();
    if (!c) continue;
    map.set(c, [...(map.get(c) || []), Number(q.marginINR) || 0]);
  }
  return Array.from(map.entries()).map(([carrier, m]) => ({ carrier, quotes: m.length, avgMarginINR: avg(m) }))
    .sort((a, b) => b.quotes - a.quotes);
}

export function containerMixStats(quotes: SalesQuotation[]): { type: string; quotes: number; avgMarginINR: number }[] {
  const map = new Map<string, number[]>();
  for (const q of quotes) {
    const t = (q.containerType || '').trim();
    if (!t) continue;
    map.set(t, [...(map.get(t) || []), Number(q.marginINR) || 0]);
  }
  return Array.from(map.entries()).map(([type, m]) => ({ type, quotes: m.length, avgMarginINR: avg(m) }))
    .sort((a, b) => b.quotes - a.quotes);
}

/**
 * Fix 9 E15: win rate over the last 30 days: quotes won or lost (by their decision date, else their issue date) in the
 * 30 days up to today. pct is null when none were decided in that window.
 */
export function winRateLast30Days(quotes: SalesQuotation[], today: Date): { won: number; lost: number; pct: number | null } {
  const end = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  let won = 0;
  let lost = 0;
  for (const q of quotes || []) {
    if (q.stage !== 'Won' && q.stage !== 'Lost') continue;
    const when = dayOf((q as any).decidedAt) || dayOf(q.issueDate) || dayOf((q as any).createdAt);
    if (!when) continue;
    const age = wholeDays(when, end);
    if (age < 0 || age > 30) continue;
    if (q.stage === 'Won') won += 1; else lost += 1;
  }
  return { won, lost, pct: won + lost > 0 ? Math.round((won / (won + lost)) * 100) : null };
}

/**
 * Fix 9 E15: the USD rate for a quote's INR figures: the rate typed on the quote, else the company rate (from its own
 * invoices); null when neither exists, so the screen says "set FX rate" (no built-in 84.25).
 */
/**
 * Fix 10 A5 (kept): old quotes saved the old built-in USD figure when nobody typed a rate. That figure is recognised here
 * ONLY to ignore it (it was never a rate the user chose); it is never used to convert anything.
 */
export const OLD_UNTYPED_QUOTE_USD = 84.25;

export function quoteUsdRate(quoteFx: { USD?: number } | undefined, companyFx: { rate: number; source: string }, untypedMarker: number = OLD_UNTYPED_QUOTE_USD): number | null {
  const typed = Number(quoteFx?.USD);
  if (typed > 1 && typed !== untypedMarker) return typed;
  // A5/D1: the company Exchange Rates table (or the latest invoice) — never the built-in 84.25 default.
  if ((companyFx.source === 'table' || companyFx.source === 'invoice') && companyFx.rate > 1) return companyFx.rate;
  return null;
}
