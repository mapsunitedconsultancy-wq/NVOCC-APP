import { can } from '../utils/rbac';
import { jobChargesPaid } from './moneyFacts';
/**
 * Round 10: Delivery Order release rules, kept in ONE place so every screen (and the data layer) obeys them.
 *
 * A Delivery Order can only be released when both gates are proven by the company's own records:
 *   Gate 1: the House BL is surrendered or telex-released
 *   Gate 2: the job's invoices are fully paid
 * Without proof the release is a WAIVER (Settings > Approval Chains: "Delivery Order (DO) Release Waiver").
 * Only Finance or a Super Admin may waive (or a waiver already approved through the approval screen).
 * Every waiver must be written to the audit log with the user's name and role.
 */
export const DO_WAIVER_ROLES = ['super_admin', 'finance'] as const;

export function canWaiveDoGate(role?: string | null): boolean {
  // Fix 9 (A7): the one permission helper decides (Finance and Super Admin, as before; DO_WAIVER_ROLES lists the same)
  return can(role, 'do.waiveGate');
}

/**
 * Round 11 fix 1 (item 3): the three DO override buttons (Mark Released, Mark Paid, Pass All Gates) are waivers.
 * Only Finance or a Super Admin may press them. The screen greys them out for everyone else, and the data layer
 * (AppContext.requestDoGateOverride) refuses the press with the same rule, so a hidden or re-enabled button is no help.
 */
export function evaluateDoGateOverride(role?: string | null): { allowed: boolean; reason?: string } {
  if (canWaiveDoGate(role)) return { allowed: true };
  return { allowed: false, reason: 'Only Finance or a Super Admin can mark a DO gate released or paid.' };
}

interface HblLike { shipmentId?: string; hblNumber?: string; status?: string }
interface InvoiceLike { shipmentId?: string; invoiceType?: string; balanceDue?: number }
interface DoLike { blNumber?: string; shipmentId?: string; status?: string; paymentCleared?: boolean }

export function isHblSurrenderProven(doItem: DoLike, hbls: HblLike[]): boolean {
  return (hbls || []).some(
    h =>
      ((doItem.shipmentId && h.shipmentId === doItem.shipmentId) ||
        (doItem.blNumber && h.hblNumber && h.hblNumber === doItem.blNumber)) &&
      (h.status === 'Surrendered' || h.status === 'Telex Released')
  );
}

/** Fix 11 C8: the one "charges paid" rule (jobChargesPaid): every billable invoice of the job settled. */
export function isPaymentProven(doItem: DoLike, invoices: InvoiceLike[]): boolean {
  if (!doItem.shipmentId) return false;
  return jobChargesPaid(String(doItem.shipmentId), invoices as any[]);
}

/** Fix 11 E4: another live DO (not cancelled, not deleted) already on the same House BL. */
export function duplicateDoFor(doItem: DoLike & { id?: string }, allDos: Array<DoLike & { id?: string; deletedAt?: string; doNumber?: string }>): (DoLike & { doNumber?: string }) | null {
  const bl = String(doItem.blNumber || '').trim().toUpperCase();
  if (!bl) return null;
  return (allDos || []).find(d =>
    d && d.id !== doItem.id && !d.deletedAt && d.status !== 'Cancelled' && String(d.blNumber || '').trim().toUpperCase() === bl
  ) || null;
}

/**
 * Fix 11 E4: has the vessel arrived? A real arrival date (jobArrivalDate) proves it. Without one, a pre-arrival DO is
 * possible only when the ETA is at most 2 days away (Finance waiver); further out, no DO.
 */
export function arrivalCheck(realArrivalIso: string, etaIso: string, todayIso: string): 'proven' | 'pre_arrival' | 'too_early' {
  if (realArrivalIso) return 'proven';
  if (!etaIso || !todayIso) return 'too_early';
  const days = Math.round((Date.parse(`${etaIso}T00:00:00Z`) - Date.parse(`${todayIso}T00:00:00Z`)) / 86400000);
  return days <= 2 ? 'pre_arrival' : 'too_early';
}

export interface DoReleaseCheck {
  /** true when this change releases the DO (it was not released before) */
  isRelease: boolean;
  /** gates that are NOT proven by records, i.e. the release is a waiver */
  waivedGates: string[];
  allowed: boolean;
  reason?: string;
}

export function evaluateDoRelease(input: {
  role?: string | null;
  doItem: DoLike;
  previous?: DoLike | null;
  hbls: HblLike[];
  invoices: InvoiceLike[];
  /** a waiver already approved on the approval screen */
  approvedByRequest?: boolean;
  /** Fix 11 E4: from jobArrivalDate / the job ETA (left out = not checked, for old callers and tests) */
  arrival?: 'proven' | 'pre_arrival' | 'too_early';
  /** Fix 11 E4: the bill-to's credit (outstanding against its limit, or the job on credit hold); left out = not checked */
  creditProblem?: string;
  /** Fix 11 E4: every DO of the company, for the one-DO-per-House-BL rule; left out = not checked */
  allDos?: Array<DoLike & { id?: string; deletedAt?: string; doNumber?: string }>;
}): DoReleaseCheck {
  const { doItem, previous } = input;
  const releasingNow = doItem.status === 'Issued';
  const alreadyReleased = Boolean(previous && previous.status === 'Issued' && previous.paymentCleared === true);
  if (!releasingNow || alreadyReleased) return { isRelease: false, waivedGates: [], allowed: true };

  const dup = input.allDos ? duplicateDoFor(doItem as any, input.allDos) : null;
  if (dup) {
    return { isRelease: true, waivedGates: [], allowed: false, reason: `House BL ${doItem.blNumber} already has a live Delivery Order (${dup.doNumber || 'saved'}). Cancel that one first; one House BL gets one DO.` };
  }
  if (input.arrival === 'too_early') {
    return { isRelease: true, waivedGates: [], allowed: false, reason: 'The vessel has not arrived (no arrival date recorded) and its ETA is more than 2 days away. Record the arrival first.' };
  }

  const waivedGates: string[] = [];
  if (!isHblSurrenderProven(doItem, input.hbls)) waivedGates.push('HBL surrender');
  if (!isPaymentProven(doItem, input.invoices)) waivedGates.push('Payment clearance');
  if (input.arrival === 'pre_arrival') waivedGates.push('Arrival (pre-arrival DO, ETA within 2 days)');
  if (input.creditProblem) waivedGates.push(`Credit (${input.creditProblem})`);
  if (waivedGates.length === 0) return { isRelease: true, waivedGates, allowed: true };

  const allowed = canWaiveDoGate(input.role) || Boolean(input.approvedByRequest);
  return {
    isRelease: true,
    waivedGates,
    allowed,
    reason: allowed ? undefined : `No record proves: ${waivedGates.join(' and ')}. Only Finance or a Super Admin can waive this.`,
  };
}
