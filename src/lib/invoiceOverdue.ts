/**
 * ONE overdue rule for the whole app (Dashboard, Pending Invoices card, Invoicing, Intelligence, mobile badge, AI answers).
 *
 *  - Counts only real receivables: not Cancelled, not Draft, not Credit Note, still has a balance due.
 *  - Overdue = the due date is before today (Asia/Kolkata). The stored status word is NOT trusted on its own,
 *    so a "Paid" or fully-settled invoice can never show as overdue and a late "Issued" one always does.
 */
import type { Invoice } from '../types';
import { daysBetween, getToday } from './time';
import { isBillableInvoice } from './moneyFacts';
import { openingInvoices, type OpeningEntry } from './openingBalances';

/**
 * Fix 11 C8: a real bill (isBillableInvoice: not Draft, Proforma, Cancelled, deleted or a credit note) with a balance
 * still open, not paid and not fully credited.
 */
export function isOpenReceivable(inv: Invoice): boolean {
  if (!inv || !isBillableInvoice(inv as any)) return false;
  if (inv.status === 'Paid' || inv.status === 'Credited') return false;
  return Number(inv.balanceDue || 0) > 0.005;
}

export function getInvoiceDaysOverdue(inv: Invoice, today: Date = getToday()): number {
  if (!inv || !inv.dueDate) return 0;
  return Math.max(0, daysBetween(inv.dueDate, today));
}

/**
 * Fix 14 S8: is this bill not due yet (its due date is still ahead)? ONE rule, so the Party page's "Current Not Due"
 * tab and the Outstanding report agree. getInvoiceDaysOverdue above stops at 0, on purpose, because the statement
 * print counts a not-yet-due bill inside "0-30 days"; this answers the other question without changing that.
 * A bill with no due date is treated as due now (the same as getInvoiceDaysOverdue returning 0).
 */
export function isInvoiceNotYetDue(inv: Invoice, today: Date = getToday()): boolean {
  if (!inv || !inv.dueDate) return false;
  return daysBetween(inv.dueDate, today) < 0;
}

export function isInvoiceOverdue(inv: Invoice, today: Date = getToday()): boolean {
  return isOpenReceivable(inv) && getInvoiceDaysOverdue(inv, today) > 0;
}

export function getOpenReceivables(invoices: Invoice[]): Invoice[] {
  return (invoices || []).filter(isOpenReceivable);
}

export function getOverdueInvoices(invoices: Invoice[], today: Date = getToday(), openingEntries?: OpeningEntry[]): Invoice[] {
  return summarizeReceivables(invoices, today, openingEntries).overdueInvoices;
}

/**
 * The company's receivables card. Fix 14 S8: pass the imported opening balances too, so the card equals the sum of the
 * customers' own outstanding (Party page, Outstanding report, Ask).
 */
export function summarizeReceivables(invoices: Invoice[], today: Date = getToday(), openingEntries?: OpeningEntry[]) {
  const open = getOpenReceivables(openingEntries?.length ? [...(invoices || []), ...(openingInvoices(openingEntries) as unknown as Invoice[])] : invoices);
  const overdue = open.filter(inv => getInvoiceDaysOverdue(inv, today) > 0);
  const sum = (list: Invoice[]) => list.reduce((s, i) => s + Math.max(0, Number(i.balanceDue || 0)), 0);
  return {
    openInvoices: open,
    overdueInvoices: overdue,
    openCount: open.length,
    openTotal: sum(open),
    overdueCount: overdue.length,
    overdueTotal: sum(overdue),
    overdueAccountCount: new Set(overdue.map(i => i.billToPartyName)).size,
  };
}
