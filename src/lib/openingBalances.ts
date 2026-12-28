/**
 * Fix 14 S8: an opening balance (an old bill typed in from the previous software) is a bill like any other: it is
 * outstanding, it ages, it counts against the credit limit and a receipt can be recorded against it. ONE place turns the
 * imported row into the invoice shape every money rule already understands, so the statement, the Party page, credit hold,
 * the Dashboard card, Invoicing, Ctrl+K and Ask can not leave it out one by one.
 *
 * Before this, only the statement and Ask counted opening balances, and nothing could ever mark one as paid.
 */
import { withPayments, type InvoicePayment } from './invoicePayments';

type Rec = Record<string, any>;

export interface OpeningEntry {
  id?: string;
  partyName: string;
  invoiceNo: string;
  date: string;
  /** INR, positive = the customer owes us */
  amount: number;
  dueDate?: string;
  /** receipts recorded against it in this software (same record as an invoice's receipts) */
  payments?: InvoicePayment[];
  deletedAt?: string | null;
  deleted_at?: string | null;
}

const PREFIX = 'opening:';
/** The id the money screens know this old bill by (never the id of a real invoice). */
export const openingInvoiceId = (e: OpeningEntry): string => `${PREFIX}${e.id || e.invoiceNo}`;
export const isOpeningInvoice = (inv: { id?: string } | null | undefined): boolean => String(inv?.id || '').startsWith(PREFIX);

const live = (e: OpeningEntry | null | undefined): e is OpeningEntry =>
  Boolean(e) && !e!.deletedAt && !e!.deleted_at && Number.isFinite(Number(e!.amount)) && Number(e!.amount) !== 0;

/** The old bill in the shape of an issued invoice, with its receipts and its balance worked out by the invoice rules. */
export function openingInvoice(e: OpeningEntry): Rec {
  const amount = Math.round(Number(e.amount) * 100) / 100;
  const inv: Rec = {
    id: openingInvoiceId(e), invoiceNumber: e.invoiceNo, invoiceType: 'Tax Invoice', status: 'Issued',
    billToPartyId: '', billToPartyName: e.partyName, invoiceDate: e.date, dueDate: e.dueDate || e.date,
    grandTotal: amount, balanceDue: Math.max(0, amount), amountPaid: 0, payments: [], shipmentId: '', openingBalance: true,
  };
  return e.payments?.length ? withPayments(inv, e.payments, []) : inv;
}

/** Every live opening balance as a bill. */
export const openingInvoices = (entries: OpeningEntry[] | null | undefined): Rec[] => (entries || []).filter(live).map(openingInvoice);
