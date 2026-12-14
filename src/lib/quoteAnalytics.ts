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

/** Average age (days) of the quotes that were won. null when nothing has been won yet. */
export function avgQuoteToCloseDays(quotes: SalesQuotation[]): number | null {
  const won = quotes.filter(q => q.stage === 'Won' && Number.isFinite(q.ageDays));
  if (!won.length) return null;
  return Math.round((won.reduce((a, q) => a + q.ageDays, 0) / won.length) * 10) / 10;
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
