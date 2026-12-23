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

export function runningBalances(tx: LedgerTx[]): number[] {
  let bal = 0;
  return (tx || []).map(t => {
    bal += (t.type === 'Credit' ? 1 : -1) * (Number(t.amount) || 0);
    return Math.round(bal * 100) / 100;
  });
}

/** Direction of a recorded wire: received from the agent = Credit; paid to the agent = Debit. */
export function wireType(direction: 'received' | 'paid'): 'Credit' | 'Debit' {
  return direction === 'paid' ? 'Debit' : 'Credit';
}
