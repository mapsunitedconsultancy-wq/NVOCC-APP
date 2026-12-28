/**
 * Round 11c (C3, E6): how a job margin is labelled.
 *
 *  - The margin is built from the company's real saved invoices (revenue) and approved vendor bills (cost).
 *  - "Estimate" is shown only when there is nothing real behind a side of the figure: no invoice for revenue, or no
 *    approved vendor bill for cost. A job with both real invoices and real bills is plain "Actual".
 *  - A margin above 40% or below 0% is flagged "check margin": it is more likely a missing bill or a wrong rate than real.
 */

export type MarginBasis = 'Actual' | 'Mixed' | 'Estimate';

export interface MarginInput {
  totalRevenueINR: number;
  marginINR: number;
  marginPercent: number;
  /** 'Actual' | 'Mixed' | 'Estimate' from the cost side (approved vendor bills per head). */
  costSourceSummary: MarginBasis;
}

type BasisHeads = { heads?: Array<{ plannedSellINR: number; sellSource: string }>; billSummaries?: Array<{ status: string }> };
/** Bills of the job that still wait for approval (a cancelled bill is nothing to wait for). */
const billsWaiting = (p: BasisHeads): boolean => (p.billSummaries || []).some(b => ['Draft', 'Pending Approval', 'Disputed'].includes(b.status));
/** Charges planned on the job that no invoice covers yet. */
const sellsWaiting = (p: BasisHeads): boolean => (p.heads || []).some(h => h.plannedSellINR > 0 && h.sellSource !== 'Actual');

export function marginBasis(pnl: Pick<MarginInput, 'costSourceSummary'> & BasisHeads, invoiceCount: number): MarginBasis {
  const revenueReal = invoiceCount > 0;
  // Fix 14 N2: "Actual" only when every charge is invoiced and every bill of the job is approved
  const cost = pnl.costSourceSummary === 'Actual' && (billsWaiting(pnl) || (revenueReal && sellsWaiting(pnl))) ? 'Mixed' : pnl.costSourceSummary;
  if (!revenueReal && cost === 'Estimate') return 'Estimate';
  if (revenueReal && cost === 'Actual') return 'Actual';
  return 'Mixed';
}

export const MARGIN_CHECK_ABOVE_PCT = 40;

/** True when a margin should be double-checked: above 40% of revenue, or below 0. */
export function marginNeedsCheck(pnl: Pick<MarginInput, 'totalRevenueINR' | 'marginINR' | 'marginPercent'>): boolean {
  if (pnl.totalRevenueINR <= 0) return pnl.marginINR < 0;
  return pnl.marginPercent > MARGIN_CHECK_ABOVE_PCT || pnl.marginPercent < 0;
}

export function marginBasisLabel(b: MarginBasis): string {
  return b === 'Actual' ? 'Actual (invoices + bills)' : b === 'Mixed' ? 'Part actual, part estimate' : 'Estimate';
}
