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

/**
 * Fix 15b X3: the same rule for many charges at once. The invoices are read once (which ones are billable, which
 * charge each line came from, which invoice an id or number names) and each charge is then one lookup, so a list of
 * 2,000 charges against 2,320 invoices takes milliseconds instead of a second. chargeBilledBy below is this rule for
 * one charge; the answers are the same by construction (first invoice in list order, as Array.find gives).
 */
export function chargeBillingIndex(invoices: Rec[] = []): (charge: Rec) => string {
  const all = invoices || [];
  const isBillable = new Map<Rec, boolean>();
  const billable = (inv: Rec | undefined): boolean => {
    if (!inv) return false;
    let v = isBillable.get(inv);
    if (v === undefined) { v = billableInvoice(inv, all); isBillable.set(inv, v); }
    return v;
  };
  const byCharge = new Map<string, Rec>(); // charge id -> the first billable invoice carrying a line made from it
  const byRef = new Map<string, Rec>();    // invoice id or number -> the first invoice with that id or number
  for (const inv of all) {
    if (!inv) continue;
    for (const ref of [inv.id, inv.invoiceNumber]) if (ref && !byRef.has(ref)) byRef.set(ref, inv);
    for (const l of (inv.lineItems || []) as Rec[]) {
      const id = l && l.sourceChargeId;
      if (id && !byCharge.has(id) && billable(inv)) byCharge.set(id, inv);
    }
  }
  return (charge: Rec): string => {
    if (!charge) return '';
    const byLine = charge.id ? byCharge.get(charge.id) : undefined;
    if (byLine) return String(byLine.invoiceNumber || byLine.id);
    if (charge.status === 'invoiced' || charge.status === 'paid') {
      if (!charge.invoiceId) return 'an earlier invoice';
      const inv = byRef.get(charge.invoiceId);
      if (billable(inv)) return String(inv!.invoiceNumber || inv!.id);
    }
    return '';
  };
}

/** The live invoice that billed this charge ('' = not billed). One rule: chargeBillingIndex, for one charge. */
export function chargeBilledBy(charge: Rec, invoices: Rec[] = []): string {
  if (!charge) return '';
  return chargeBillingIndex(invoices)(charge);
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
