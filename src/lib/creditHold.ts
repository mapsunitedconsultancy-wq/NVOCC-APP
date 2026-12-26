/**
 * Round 11c fix 4 (G1): the credit position of a party, worked out from its real open invoices.
 * The party record's stored "outstanding balance" is never updated by the app, so a customer who owed more than its
 * limit was never held. The hold itself is unchanged: a credit limit is set and (outstanding + this booking) is over it.
 * Overdue invoices are shown as a warning next to it (never a block).
 */
import type { Invoice } from '../types';
import { getInvoiceDaysOverdue, isInvoiceOverdue, isOpenReceivable } from './invoiceOverdue';

type PartyLike = { id?: string; name?: string; creditLimitINR?: number | string; outstandingBalanceINR?: number | string } | undefined | null;

const sameParty = (inv: Invoice, party: NonNullable<PartyLike>): boolean => {
  if (party.id && inv.billToPartyId === party.id) return true;
  const a = String(inv.billToPartyName || '').trim().toLowerCase();
  const b = String(party.name || '').trim().toLowerCase();
  return Boolean(a) && a === b;
};

export function partyOpenInvoices(party: PartyLike, invoices: Invoice[] | undefined | null): Invoice[] {
  if (!party) return [];
  return (invoices || []).filter(inv => isOpenReceivable(inv) && sameParty(inv, party));
}

/**
 * What the party owes: its open invoices' balances, worked out from the invoices only (Fix 11 C8: the party's stored
 * "outstanding balance" is never used; it is not kept up to date).
 */
export function partyOutstandingINR(party: PartyLike, invoices: Invoice[] | undefined | null): number {
  if (!party) return 0;
  const fromInvoices = partyOpenInvoices(party, invoices).reduce((s, i) => s + Math.max(0, Number(i.balanceDue || 0)), 0);
  return Math.round((fromInvoices + Number.EPSILON) * 100) / 100;
}

export interface CreditPosition {
  limitSet: boolean;
  limit: number;
  outstanding: number;
  available: number;
  overLimit: boolean;
  overdueCount: number;
  overdueDays: number;
}

export function creditPosition(party: PartyLike, invoices: Invoice[] | undefined | null, bookingEstINR = 0, today?: Date): CreditPosition {
  const limit = Number(party?.creditLimitINR) > 0 ? Number(party?.creditLimitINR) : 0;
  const limitSet = limit > 0;
  const outstanding = partyOutstandingINR(party, invoices);
  const available = limitSet ? limit - outstanding : 0;
  const overdue = partyOpenInvoices(party, invoices).filter(i => (today ? isInvoiceOverdue(i, today) : isInvoiceOverdue(i)));
  const overdueDays = overdue.reduce((m, i) => Math.max(m, today ? getInvoiceDaysOverdue(i, today) : getInvoiceDaysOverdue(i)), 0);
  return {
    limitSet,
    limit,
    outstanding,
    available,
    overLimit: limitSet && (available < 0 || outstanding + bookingEstINR > limit),
    overdueCount: overdue.length,
    overdueDays,
  };
}

/** Fix 11 F5 / G2: who may release a credit hold comes from can(user, 'credit.release') (rbac); no role names here. */

/**
 * Fix 11 D13: is the job's bill-to on credit hold? ('' = no). Used for HBL issue / release and DO release.
 * The job's own credit-hold mark, or its bill-to party over the credit limit (from the real open invoices).
 */
export function jobCreditProblem(
  job: { creditCheckStatus?: string; jobType?: string; direction?: string; shipperId?: string; consigneeId?: string } | undefined | null,
  billTo: PartyLike,
  invoices: Invoice[] | undefined | null,
  fmt: (n: number) => string = n => String(n),
): string {
  if (!job) return '';
  if (job.creditCheckStatus === 'Credit Hold') return 'the job is on credit hold';
  if (!billTo) return '';
  const pos = creditPosition(billTo, invoices);
  return pos.limitSet && pos.available < 0 ? `${billTo.name || 'the bill-to'} owes ${fmt(pos.outstanding)} against a credit limit of ${fmt(pos.limit)}` : '';
}
