/**
 * Round 11c fix 4 (G1): the credit position of a party, worked out from its real open invoices.
 * The party record's stored "outstanding balance" is never updated by the app, so a customer who owed more than its
 * limit was never held. The hold itself is unchanged: a credit limit is set and (outstanding + this booking) is over it.
 * Overdue invoices are shown as a warning next to it (never a block).
 */
import type { Invoice } from '../types';
import { getInvoiceDaysOverdue, isInvoiceOverdue, isOpenReceivable } from './invoiceOverdue';
import { partyOutstanding, partyInvoices, type OpeningEntry } from './customerStatement';
import { getToday } from './time';

type PartyLike = { id?: string; name?: string; creditLimitINR?: number | string; outstandingBalanceINR?: number | string } | undefined | null;

const sameParty = (inv: Invoice, party: NonNullable<PartyLike>): boolean => {
  if (party.id && inv.billToPartyId === party.id) return true;
  const a = String(inv.billToPartyName || '').trim().toLowerCase();
  const b = String(party.name || '').trim().toLowerCase();
  return Boolean(a) && a === b;
};

export function partyOpenInvoices(party: PartyLike, invoices: Invoice[] | undefined | null): Invoice[] {
  if (!party || !party.name) return [];
  // Fix 14 S8: the same "whose bill is this" rule as the statement, Ask and the Outstanding report (partyInvoices),
  // so the overdue count next to a credit hold matches the ageing shown on the Party page. The old private matcher
  // also claimed a bill addressed to ANOTHER customer's id when the name happened to match.
  return partyInvoices((invoices || []) as any, { id: party.id, name: String(party.name) })
    .filter(inv => isOpenReceivable(inv as any)) as unknown as Invoice[];
}

/**
 * What the party owes: its open invoices' balances, worked out from the invoices only (Fix 11 C8: the party's stored
 * "outstanding balance" is never used; it is not kept up to date).
 *
 * Fix 14 S8: this now calls the ONE outstanding rule (partyOutstanding in customerStatement.ts), the same one the
 * statement, the Outstanding report, the Party page, Ctrl+K, the dashboard card and Ask use, so no screen can show a
 * different number. Two small differences from the old private copy, both corrections:
 *   - an invoice addressed to ANOTHER customer's id is no longer counted just because the name matches (the statement
 *     and Ask never counted it);
 *   - imported opening balances are included when they are passed in.
 */
export function partyOutstandingINR(
  party: PartyLike,
  invoices: Invoice[] | undefined | null,
  openingEntries?: OpeningEntry[],
  today: Date = getToday(),
): number {
  if (!party || !party.name) return 0;
  return partyOutstanding((invoices || []) as any, { id: party.id, name: String(party.name) }, today, openingEntries).buckets.total;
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
