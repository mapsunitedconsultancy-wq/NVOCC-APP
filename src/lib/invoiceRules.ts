import { can } from '../utils/rbac';
/**
 * Round 11c fix 4 (A3): who may cancel an invoice and when.
 *
 *  - Only a Super Admin or Finance user may cancel.
 *  - Only an UNPAID invoice can be cancelled (nothing received yet). A paid or part-paid invoice is corrected with a credit note.
 *  - A cancelled invoice keeps its number, shows CANCELLED, and is left out of GSTR-1 sales tables, outstanding and margin totals.
 */
export function canCancelInvoiceRole(role?: string | null): boolean {
  // Fix 9 (A7): the one permission helper decides (same people as before: Super Admin and Finance)
  return can(role, 'invoice.cancel');
}

type CancelInv = { status?: string; amountPaid?: number; tdsDeductedINR?: number; invoiceType?: string } | undefined | null;

export function cancelBlockReason(inv: CancelInv, role?: string | null): string | null {
  if (!inv) return 'Invoice not found.';
  if (!canCancelInvoiceRole(role)) return 'Only a Super Admin or Finance user can cancel an invoice.';
  return invoiceCancelProblem(inv);
}

/** Fix 11 G2: the invoice's own state only (no role): may this invoice be cancelled at all? null = yes. */
export function invoiceCancelProblem(inv: CancelInv): string | null {
  if (!inv) return 'Invoice not found.';
  if (inv.status === 'Cancelled') return 'This invoice is already cancelled.';
  if (inv.invoiceType === 'Credit Note') return 'A credit note cannot be cancelled.';
  // Fix 11 C8: a balance cleared by a credit note is now 'Credited' / 'Partly credited' (it used to be saved as 'Paid',
  // which this rule refused); still refused, so a cancelled invoice never leaves a live credit note against nothing
  if (inv.status === 'Credited' || inv.status === 'Partly credited') return 'A credit note is linked to this invoice. Correct it with another credit note instead.';
  if (inv.status === 'Paid' || inv.status === 'Partially Paid' || Number(inv.amountPaid) > 0 || Number(inv.tdsDeductedINR) > 0) {
    return 'Only an unpaid invoice can be cancelled. This one has a payment recorded: issue a credit note instead.';
  }
  return null;
}
