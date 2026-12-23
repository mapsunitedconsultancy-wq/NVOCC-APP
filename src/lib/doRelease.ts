import { can } from '../utils/rbac';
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

export function isPaymentProven(doItem: DoLike, invoices: InvoiceLike[]): boolean {
  const jobInvoices = (invoices || []).filter(
    i => doItem.shipmentId && i.shipmentId === doItem.shipmentId && i.invoiceType !== 'Credit Note' && i.invoiceType !== 'Proforma'
  );
  return jobInvoices.length > 0 && jobInvoices.every(i => (Number(i.balanceDue) || 0) <= 0);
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
}): DoReleaseCheck {
  const { doItem, previous } = input;
  const releasingNow = doItem.status === 'Issued';
  const alreadyReleased = Boolean(previous && previous.status === 'Issued' && previous.paymentCleared === true);
  if (!releasingNow || alreadyReleased) return { isRelease: false, waivedGates: [], allowed: true };

  const waivedGates: string[] = [];
  if (!isHblSurrenderProven(doItem, input.hbls)) waivedGates.push('HBL surrender');
  if (!isPaymentProven(doItem, input.invoices)) waivedGates.push('Payment clearance');
  if (waivedGates.length === 0) return { isRelease: true, waivedGates, allowed: true };

  const allowed = canWaiveDoGate(input.role) || Boolean(input.approvedByRequest);
  return {
    isRelease: true,
    waivedGates,
    allowed,
    reason: allowed ? undefined : `No record proves: ${waivedGates.join(' and ')}. Only Finance or a Super Admin can waive this.`,
  };
}
