/**
 * Fix 9 D23: an overseas agent's ledger. The settlement currency is the agent's ledger currency (the currency its
 * entries are booked in), not guessed from the agent code. Running balance = credits (received) - debits (owed),
 * entry by entry, in the order shown.
 */
export type LedgerTx = { type: 'Debit' | 'Credit'; amount: number; currency?: string };

/** The currency most of the agent's entries use; '' when the agent has no entries yet. */
export function ledgerCurrency(tx: LedgerTx[]): string {
  const counts = new Map<string, number>();
  for (const t of tx || []) {
    const c = String(t.currency || '').trim().toUpperCase();
    if (c) counts.set(c, (counts.get(c) || 0) + 1);
  }
  let best = '';
  let n = 0;
  for (const [c, k] of counts) if (k > n) { best = c; n = k; }
  return best;
}

/**
 * Fix 11 F6: the running balance of each entry IN ITS OWN CURRENCY (USD and EUR entries are never added together).
 */
export function runningBalances(tx: LedgerTx[]): number[] {
  const bal = new Map<string, number>();
  return (tx || []).map(t => {
    const c = String(t.currency || '').trim().toUpperCase();
    const next = (bal.get(c) || 0) + (t.type === 'Credit' ? 1 : -1) * (Number(t.amount) || 0);
    bal.set(c, next);
    return Math.round(next * 100) / 100;
  });
}

export interface LedgerCurrencyTotal {
  currency: string;
  debits: number;
  credits: number;
  /** credits - debits, in this currency */
  net: number;
  /** the same in INR, each entry at its own booked rate; null when an entry of this currency has no rate */
  netINR: number | null;
  /** the booked rates seen for this currency (one line per rate, never only the first entry's) */
  rates: number[];
}

/** Fix 11 F6: debits, credits and net per currency, each converted with its own entries' rates. */
export function ledgerTotalsByCurrency(tx: Array<LedgerTx & { fxRate?: number }>): LedgerCurrencyTotal[] {
  const map = new Map<string, LedgerCurrencyTotal & { missing: boolean }>();
  for (const t of tx || []) {
    const c = String(t.currency || '').trim().toUpperCase() || '—';
    const cur = map.get(c) || { currency: c, debits: 0, credits: 0, net: 0, netINR: 0, rates: [], missing: false };
    const amt = Number(t.amount) || 0;
    const sign = t.type === 'Credit' ? 1 : -1;
    if (t.type === 'Credit') cur.credits += amt; else cur.debits += amt;
    cur.net += sign * amt;
    const rate = c === 'INR' ? 1 : Number(t.fxRate) || 0;
    if (rate > 0) { cur.netINR = (cur.netINR || 0) + sign * amt * rate; if (c !== 'INR' && !cur.rates.includes(rate)) cur.rates.push(rate); }
    else cur.missing = true;
    map.set(c, cur);
  }
  const r2 = (n: number) => Math.round(n * 100) / 100;
  return [...map.values()].map(({ missing, ...v }) => ({ ...v, debits: r2(v.debits), credits: r2(v.credits), net: r2(v.net), netINR: missing ? null : r2(v.netINR || 0) }));
}

/** Direction of a recorded wire: received from the agent = Credit; paid to the agent = Debit. */
export function wireType(direction: 'received' | 'paid'): 'Credit' | 'Debit' {
  return direction === 'paid' ? 'Debit' : 'Credit';
}
