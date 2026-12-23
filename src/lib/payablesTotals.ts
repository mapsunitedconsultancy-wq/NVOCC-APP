/**
 * Fix 9 D20: the Payables cards on ONE basis. Gross = bill total with GST; TDS = tax deducted; Net = Gross - TDS
 * (what is actually paid to the vendor). "Unpaid" and "Settled" are on the Net basis, so Settled + Unpaid = Net
 * for bills that are not over-paid.
 */
export interface PayablesTotals { grossINR: number; tdsINR: number; netINR: number; paidINR: number; unpaidINR: number; count: number }

type Bill = { totalAmountINR?: number; tdsAmountINR?: number; paidAmountINR?: number; deleted_at?: string | null; status?: string };

const num = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);

export function payablesTotals(bills: Bill[]): PayablesTotals {
  const live = (bills || []).filter(b => b && !b.deleted_at);
  let grossINR = 0, tdsINR = 0, paidINR = 0, unpaidINR = 0;
  for (const b of live) {
    const gross = num(b.totalAmountINR);
    const tds = num(b.tdsAmountINR);
    const net = gross - tds;
    const paid = num(b.paidAmountINR);
    grossINR += gross;
    tdsINR += tds;
    paidINR += paid;
    unpaidINR += Math.max(0, net - paid);
  }
  const r = (n: number) => Math.round(n * 100) / 100;
  return { grossINR: r(grossINR), tdsINR: r(tdsINR), netINR: r(grossINR - tdsINR), paidINR: r(paidINR), unpaidINR: r(unpaidINR), count: live.length };
}
