/**
 * Fix 11 D13: is a job's sell charge already billed? One rule for the invoice modal and the job page.
 * A charge is billed when an issued (not Draft / Proforma / Cancelled / fully credited, not deleted) invoice carries a
 * line made from it (line.sourceChargeId), or the charge is marked invoiced with that invoice's id. A charge marked
 * invoiced with no invoice id (an older record) stays billed. Cancelling the invoice or crediting it in full makes the
 * charge billable again, read from the invoices themselves (so a colleague's cancel counts at once).
 */
import { invoiceMoney } from './invoicePayments';

type Rec = Record<string, any>;

const billableInvoice = (inv: Rec | undefined, all: Rec[]): boolean => {
  if (!inv || inv.deletedAt) return false;
  if (inv.status === 'Draft' || inv.status === 'Cancelled') return false;
  if (inv.invoiceType === 'Proforma' || inv.invoiceType === 'Credit Note') return false;
  try {
    const m = invoiceMoney(inv as any, all as any);
    if (m.status === 'Credited') return false;
  } catch { /* an old invoice the money rule cannot read stays billable */ }
  return true;
};

/** The live invoice that billed this charge ('' = not billed). */
export function chargeBilledBy(charge: Rec, invoices: Rec[] = []): string {
  if (!charge) return '';
  const all = invoices || [];
  const byLine = all.find(inv => billableInvoice(inv, all) && (inv.lineItems || []).some((l: Rec) => l && l.sourceChargeId && l.sourceChargeId === charge.id));
  if (byLine) return String(byLine.invoiceNumber || byLine.id);
  if (charge.status === 'invoiced' || charge.status === 'paid') {
    if (!charge.invoiceId) return 'an earlier invoice';
    const inv = all.find(i => i.id === charge.invoiceId || i.invoiceNumber === charge.invoiceId);
    if (billableInvoice(inv, all)) return String(inv!.invoiceNumber || inv!.id);
  }
  return '';
}

export const chargeIsBilled = (charge: Rec, invoices: Rec[] = []): boolean => Boolean(chargeBilledBy(charge, invoices));

/** The job's sell charges an invoice may pull: not billed yet (or all of them with showBilled, for a supplementary bill). */
export function pullableJobCharges<T extends Rec>(charges: T[] | undefined | null, invoices: Rec[] = [], showBilled = false): T[] {
  return (charges || []).filter(c => c && !c.isCost && (showBilled || !chargeIsBilled(c, invoices)));
}

/** The charges an issued invoice billed: the job's charges marked invoiced with this invoice's id. */
export function markChargesInvoiced<T extends Rec>(charges: T[] | undefined | null, invoice: Rec): T[] {
  const ids = new Set((invoice?.lineItems || []).map((l: Rec) => l?.sourceChargeId).filter(Boolean));
  if (ids.size === 0) return (charges || []) as T[];
  return (charges || []).map(c => (ids.has(c.id) ? { ...c, status: 'invoiced', invoiceId: invoice.id } : c));
}

/** After a cancel or a full credit note: this invoice's charges are pending again. */
export function releaseChargesOf<T extends Rec>(charges: T[] | undefined | null, invoiceId: string): T[] {
  return (charges || []).map(c => (c.invoiceId === invoiceId && c.status === 'invoiced' ? { ...c, status: 'pending', invoiceId: undefined } : c));
}
