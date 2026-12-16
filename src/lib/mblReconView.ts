/**
 * Round 11c (F8): the reconciliation figure on the MBL screens is worked out from the HBLs actually linked to each MBL.
 * It is never a fixed "100% RECONCILED".
 */
import type { MblReconciliationResult } from './iso6346';

export interface MblReconSummary {
  linked: number;
  matching: number;
  /** whole percent of linked HBLs that match the MBL (found, same route and vessel); 0 when none are linked */
  percent: number;
  /** linked HBL weight as a whole percent of the MBL weight; null when the MBL has no weight */
  weightCoveragePercent: number | null;
}

export function summariseMblReconciliation(
  rec: Pick<MblReconciliationResult, 'hblBreakdowns' | 'totalLinkedHblWeightKg'>,
  mblTotalWeightKg: number
): MblReconSummary {
  const linked = rec.hblBreakdowns.length;
  const matching = rec.hblBreakdowns.filter(b => b.linkedFound && b.issues.length === 0).length;
  const w = Number(mblTotalWeightKg) || 0;
  return {
    linked,
    matching,
    percent: linked > 0 ? Math.round((matching / linked) * 100) : 0,
    weightCoveragePercent: w > 0 ? Math.round((rec.totalLinkedHblWeightKg / w) * 100) : null,
  };
}

/** Header badge text: the share of MBLs that are fully reconciled, with the count. */
export function reconciledBadgeText(reconciled: number, total: number): string {
  if (total === 0) return 'NO MBLs YET';
  const pct = Math.round((reconciled / total) * 100);
  return reconciled === total ? `${pct}% RECONCILED (${reconciled}/${total})` : `${pct}% RECONCILED (${reconciled}/${total}) · CHECK ISSUES`;
}
