/** Fix 14 R1: the total and the exchange rates printed on a quotation. A currency without a rate is never counted as ₹0. */
import { formatINR } from '../utils/formatters';

interface QuoteLike { totalPriceINR?: number; chargeLines?: Array<{ currency?: string; amount?: number }>; fxRates?: Record<string, number | undefined> | null }
const used = (q: QuoteLike): Map<string, number> => {
  const m = new Map<string, number>();
  for (const l of q.chargeLines || []) { const n = Number(l.amount) || 0; const c = String(l.currency || 'INR').toUpperCase(); if (n > 0) m.set(c, (m.get(c) || 0) + n); }
  return m;
};

/** In rupees when every currency on the quote has a rate; else one figure per currency ("USD 1,800 + INR 9,500"). */
export function quoteTotal(q: QuoteLike): { inINR: boolean; text: string } {
  const by = used(q); const total = Number(q.totalPriceINR) || 0;
  const missing = [...by.keys()].some(c => c !== 'INR' && q.fxRates && !(Number(q.fxRates[c]) > 0));
  if (total > 0 && !missing) return { inINR: true, text: formatINR(total) };
  if (by.size === 0) return { inINR: false, text: '—' };
  return { inINR: false, text: [...by].map(([c, n]) => (c === 'INR' ? formatINR(n) : `${c} ${n.toLocaleString('en-IN')}`)).join(' + ') };
}

export function quoteRatesText(fx: Record<string, number | undefined> | null | undefined): string {
  const set = Object.entries(fx || {}).filter(([c, r]) => c !== 'INR' && Number(r) > 0).map(([c, r]) => `1 ${c} = ₹${r}`);
  return set.length ? `Exchange rate: ${set.join(' · ')}` : '';
}
