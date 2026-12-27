/**
 * Fix 9 C11 (CP2): how the customer portal shows money. A credit note is shown as "Credit Note" with a negative amount
 * (never as PAID), cancelled invoices are not shown, and "YTD" means this Indian financial year (1 April to 31 March).
 */
import { parseStandardDate } from '../utils/systemClock';
import { creditStandingLabel } from './creditNotes';
import { isBillableInvoice, isLiveCreditNote } from './moneyFacts';

type Rec = Record<string, any>;

export const isCreditNote = (inv: Rec | null | undefined) => String(inv?.invoiceType || '') === 'Credit Note';
export const isDebitNote = (inv: Rec | null | undefined) => String(inv?.invoiceType || '') === 'Debit Note';
export const isCancelledInvoice = (inv: Rec | null | undefined) => /^cancel/i.test(String(inv?.status || ''));

export interface PortalInvoiceRow<T extends Rec = Rec> {
  inv: T;
  kind: 'Tax Invoice' | 'Debit Note' | 'Credit Note';
  /** the amount as the customer reads it: negative for a credit note */
  signedTotal: number;
  /** 'credit' | 'paid' | 'due' */
  state: 'credit' | 'paid' | 'due';
  badge: string;
  /** what is still to pay (0 for a credit note) */
  balance: number;
}

/**
 * The portal's invoice list: no cancelled invoices, credit notes negative and labelled. Drafts are not shown to a customer.
 * Fix 10 A6: a credited invoice reads "Credited" / "Partly credited" here too — never "PAID" (it matches Invoicing).
 * `all` is the full invoice list (credit notes included) used to work out the credit standing; it defaults to `invoices`.
 */
export function portalInvoiceRows<T extends Rec>(invoices: T[], balanceOf: (inv: T) => number = inv => Number(inv.balanceDue) || 0, fmt: (n: number) => string = n => String(n), all?: T[]): PortalInvoiceRow<T>[] {
  const everything = all || invoices || [];
  // Fix 11 C8: a customer sees real bills (isBillableInvoice) and credit notes: never a Draft or a Proforma (no
  // Pay / UPI button on a document that is not a bill)
  return (invoices || [])
    .filter(inv => inv && (isBillableInvoice(inv) || isLiveCreditNote(inv)))
    .map(inv => {
      const total = Math.round(Number(inv.grandTotal) || 0);
      if (isCreditNote(inv)) {
        return { inv, kind: 'Credit Note' as const, signedTotal: -Math.abs(total), state: 'credit' as const, badge: 'Credit Note', balance: 0 };
      }
      const standing = creditStandingLabel(inv as any, everything as any);
      const balance = Math.max(0, balanceOf(inv));
      // A fully-credited invoice is never "PAID": it reads with its credit standing and shows no Pay button.
      if (standing === 'Credited' || standing === 'Credited — refund due') {
        return { inv, kind: isDebitNote(inv) ? 'Debit Note' as const : 'Tax Invoice' as const, signedTotal: total, state: 'credit' as const, badge: standing, balance: 0 };
      }
      const paid = balance <= 0;
      const dueText = paid ? 'PAID' : `Due ${fmt(balance)}`;
      return {
        inv,
        kind: isDebitNote(inv) ? 'Debit Note' as const : 'Tax Invoice' as const,
        signedTotal: total,
        state: paid ? 'paid' as const : 'due' as const,
        badge: standing === 'Partly credited' ? `Partly credited${paid ? '' : ` · ${dueText}`}` : dueText,
        balance,
      };
    });
}

/** Start and end of the Indian financial year that holds `today`. */
export function financialYearRange(today: Date): { from: Date; to: Date; label: string } {
  const y = today.getMonth() < 3 ? today.getFullYear() - 1 : today.getFullYear();
  return {
    from: new Date(y, 3, 1, 0, 0, 0, 0),
    to: new Date(y + 1, 2, 31, 23, 59, 59, 999),
    label: `FY ${String(y).slice(-2)}-${String(y + 1).slice(-2)}`,
  };
}

/** A shown date ("10-Dec-2026", ISO, ...) as a Date, or null when there is none. */
export function toDate(v: unknown): Date | null {
  const s = String(v ?? '').trim();
  if (!s || s === '—') return null;
  const d = /^\d{4}-\d{2}-\d{2}/.test(s) ? new Date(s.length === 10 ? `${s}T00:00:00` : s) : parseStandardDate(s);
  return d && !isNaN(d.getTime()) ? d : null;
}

/** Jobs delivered in this financial year (by the delivered milestone's date). A delivered job with no date is counted apart. */
export function deliveredThisFy(views: Array<{ milestones?: Array<{ key: string; date?: string; done?: boolean }> }>, today: Date): { count: number; undated: number } {
  const { from, to } = financialYearRange(today);
  let count = 0;
  let undated = 0;
  for (const v of views) {
    const m = (v?.milestones || []).find(x => x.key === 'delivered' && x.done !== false);
    if (!m) continue;
    const d = toDate(m.date);
    if (!d) { undated += 1; continue; }
    if (d >= from && d <= to) count += 1;
  }
  return { count, undated };
}
