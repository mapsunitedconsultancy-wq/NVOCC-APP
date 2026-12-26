/**
 * Fix 9 C13 (INV4): payment receipts on an invoice. Every receipt is one entry in `invoice.payments` (date, amount, TDS,
 * mode, UTR / cheque no., the company bank account it came into, receipt number from the company series). A reversed
 * receipt stays in the list, marked Reversed, and no longer counts. Nothing is ever deleted.
 *
 * ONE function, `invoiceMoney`, gives paid, TDS, credited, balance and status. Every screen (Invoicing, Payment Ledger,
 * Outstanding, portal, statement, dashboard) reads the invoice fields this function writes, or calls it directly.
 *
 * Old invoices (no `payments` list) keep their saved figures; their single old receipt shows as one payment. The first
 * new receipt on such an invoice copies the old one in as the first entry (the user's own save, R-g).
 */
import { creditedTotalINR } from './creditNotes';
import { formatDateStandard } from '../utils/systemClock';
import { toDate } from './portalMoney';
import { isBillableInvoice } from './moneyFacts';

type Rec = Record<string, any>;

export const PAYMENT_MODES = ['NEFT', 'RTGS', 'IMPS', 'UPI', 'Cheque', 'Cash', 'SWIFT / Wire', 'Other'] as const;
export type PaymentMode = (typeof PAYMENT_MODES)[number] | string;

export interface InvoicePayment {
  id: string;
  /** receipt number from the company series (RCPT); '' on an old receipt copied in */
  receiptNo: string;
  /** ISO date yyyy-mm-dd (old receipts keep their saved text) */
  date: string;
  amount: number;
  tds: number;
  mode: PaymentMode;
  /** UTR / cheque number / reference */
  utr: string;
  bankAccountId?: string;
  /** "HDFC Bank ••1234", kept so the receipt still reads right if the account is edited later */
  bankLabel?: string;
  note?: string;
  recordedBy: string;
  recordedAt: string;
  /** an old single receipt shown as a payment */
  legacy?: boolean;
  reversed?: { at: string; by: string; reason: string };
}

const r2 = (n: number) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
const num = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);

/** "HDFC Bank ••1234" for a bank account from Settings. */
export function bankLabelOf(acc: Rec | null | undefined): string {
  if (!acc) return '';
  const tail = String(acc.accountNumber || '').replace(/\s/g, '').slice(-4);
  return [String(acc.bankName || '').trim(), tail ? `••${tail}` : ''].filter(Boolean).join(' ');
}

/** The payments of an invoice. An old invoice with a saved receipt (no list yet) shows it as one payment. */
export function paymentsOf(inv: Rec | null | undefined): InvoicePayment[] {
  if (!inv) return [];
  if (Array.isArray(inv.payments)) return inv.payments as InvoicePayment[];
  const paid = num(inv.amountPaid);
  const tds = num(inv.tdsDeductedINR);
  if (paid <= 0 && tds <= 0) return [];
  return [{
    id: `legacy-${inv.id || inv.invoiceNumber}`,
    receiptNo: '',
    date: String(inv.receiptDate || ''),
    amount: paid,
    tds,
    mode: String(inv.receiptMode || ''),
    utr: String(inv.receiptUtr || ''),
    bankLabel: String(inv.receiptBank || ''),
    recordedBy: '',
    recordedAt: '',
    legacy: true,
  }];
}

export const isLivePayment = (p: InvoicePayment) => !p.reversed;

export interface InvoiceMoney {
  paid: number;
  tds: number;
  credited: number;
  balance: number;
  status: string;
  payments: InvoicePayment[];
}

/**
 * The money of one invoice. With a payments list: computed from it (reversed receipts left out) and from the credit
 * notes against the invoice. An old invoice without a list keeps its saved figures (shown as saved).
 */
export function invoiceMoney(inv: Rec, all: Rec[] = []): InvoiceMoney {
  const payments = paymentsOf(inv);
  const isCn = inv?.invoiceType === 'Credit Note';
  const stored = String(inv?.status || 'Issued');
  if (!Array.isArray(inv?.payments) || isCn) {
    const credited = isCn ? 0 : creditedTotalINR(inv as any, all as any);
    const paid = num(inv?.amountPaid);
    const tds = num(inv?.tdsDeductedINR);
    const balance = Math.max(0, num(inv?.balanceDue));
    // Fix 11 C8: an old invoice cleared by a credit note was saved as 'Paid'; it is READ as Credited (nothing rewritten)
    let status = stored;
    if (!isCn && credited > 0.005 && stored !== 'Cancelled' && stored !== 'Draft') {
      if (balance <= 0.005 && paid + tds <= 0.005) status = 'Credited';
      else if (balance > 0.005 && paid + tds <= 0.005) status = 'Partly credited';
    }
    return { paid, tds, credited, balance, status, payments };
  }
  const live = payments.filter(isLivePayment);
  const paid = r2(live.reduce((s, p) => s + num(p.amount), 0));
  const tds = r2(live.reduce((s, p) => s + num(p.tds), 0));
  const credited = r2(creditedTotalINR(inv as any, all as any));
  const balance = Math.max(0, r2(num(inv.grandTotal) - paid - tds - credited));
  let status = stored;
  // Fix 11 C8: a balance cleared only by credit notes is 'Credited' (not 'Paid'); part-credited with no receipt is
  // 'Partly credited'.
  if (stored === 'Cancelled' || stored === 'Draft') status = stored;
  else if (balance <= 0.005) status = credited > 0.005 && paid + tds <= 0.005 ? 'Credited' : 'Paid';
  else if (paid + tds > 0.005) status = 'Partially Paid';
  else if (credited > 0.005) status = 'Partly credited';
  else if (['Paid', 'Partially Paid', 'Credited', 'Partly credited'].includes(stored)) status = 'Issued';
  return { paid, tds, credited, balance, status, payments };
}

/** The invoice record with a new payments list and the figures `invoiceMoney` gives for it (what is saved). */
export function withPayments<T extends Rec>(inv: T, payments: InvoicePayment[], all: Rec[] = []): T {
  const next: Rec = { ...inv, payments };
  const m = invoiceMoney(next, all.map(x => (x.id === inv.id ? next : x)));
  const lastLive = [...payments].filter(isLivePayment).pop();
  return {
    ...next,
    amountPaid: m.paid,
    tdsDeductedINR: m.tds,
    balanceDue: m.balance,
    status: m.status,
    // the old single-receipt fields follow the latest receipt, so older screens still read right
    receiptDate: lastLive ? displayDate(lastLive.date) : inv.receiptDate,
    receiptUtr: lastLive ? lastLive.utr : inv.receiptUtr,
    receiptBank: lastLive ? (lastLive.bankLabel || '') : inv.receiptBank,
    receiptMode: lastLive ? String(lastLive.mode) : inv.receiptMode,
  } as unknown as T;
}

/** The list to save when a new receipt is added: an old invoice's saved receipt is copied in first. */
export function paymentsWithNew(inv: Rec, p: InvoicePayment): InvoicePayment[] {
  return [...paymentsOf(inv), p];
}

export function displayDate(v?: string): string {
  const d = toDate(v);
  return d ? formatDateStandard(d) : (v ? String(v) : '—');
}

/** Fix 11 F2: TDS is normally 1%, 2% or 10% of the taxable value; more than 10% is probably a typing mistake. */
export function tdsWarning(tds: number, inv: Rec): string {
  const taxable = num(inv?.subtotal);
  const t = num(tds);
  if (!(t > 0) || !(taxable > 0)) return '';
  if (t <= taxable * 0.1 + 0.005) return '';
  return `TDS: ₹${t.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} is more than 10% of the taxable value (₹${taxable.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}).`;
}

/** Another receipt in the company with the same UTR / cheque number (not reversed). */
export function duplicateUtrOf(invoices: Rec[], utr: string, exceptPaymentId?: string): { invoiceNumber: string; receiptNo: string } | null {
  const key = String(utr || '').replace(/\s/g, '').toUpperCase();
  if (key.length < 4) return null;
  for (const inv of invoices || []) {
    for (const p of paymentsOf(inv)) {
      if (p.reversed || p.id === exceptPaymentId) continue;
      if (String(p.utr || '').replace(/\s/g, '').toUpperCase() === key) return { invoiceNumber: String(inv.invoiceNumber || ''), receiptNo: p.receiptNo || '' };
    }
  }
  return null;
}

/** Problems with a receipt before it is saved (one line each, with the field to fix). */
export function paymentProblems(input: {
  amount: number; tds: number; open: number; date: string; mode: string; todayIso: string;
  /** Fix 11 F2: the invoice the receipt is for; a Draft, Proforma, cancelled or deleted one takes no receipt */
  invoice?: Rec | null;
  /** Fix 11 F4: another live receipt with the same UTR / cheque number (the same payment is never recorded twice) */
  duplicate?: { invoiceNumber: string; receiptNo: string } | null;
  /** Fix 11 F2: TDS above 10% of the taxable value needs the user's confirmation */
  tdsConfirmed?: boolean;
}): string[] {
  const out: string[] = [];
  const amount = num(input.amount);
  const tds = num(input.tds);
  if (input.invoice && !isBillableInvoice(input.invoice as any)) {
    const t = String(input.invoice.invoiceType || '');
    const what = input.invoice.status === 'Draft' ? 'a Draft' : t === 'Proforma' ? 'a Proforma' : t === 'Credit Note' ? 'a credit note' : 'a cancelled or deleted invoice';
    out.push(`Invoice: this is ${what}. A payment can be recorded only on an issued tax invoice or debit note.`);
  }
  if (input.duplicate) out.push(`UTR / ref: already recorded on ${input.duplicate.invoiceNumber || 'another invoice'}${input.duplicate.receiptNo ? ` (receipt ${input.duplicate.receiptNo})` : ''}. The same payment is not recorded twice.`);
  const tw = input.invoice ? tdsWarning(tds, input.invoice) : '';
  if (tw && !input.tdsConfirmed) out.push(`${tw} Tick "TDS amount is correct" to record it.`);
  if (amount < 0 || tds < 0) out.push('Amount / TDS: cannot be negative.');
  if (!(amount > 0) && !(tds > 0)) out.push('Amount: enter the amount received (or the TDS amount).');
  if (amount + tds > num(input.open) + 0.005) out.push(`Amount: ₹${(amount + tds).toLocaleString('en-IN', { maximumFractionDigits: 2 })} is more than the open balance of ₹${num(input.open).toLocaleString('en-IN', { maximumFractionDigits: 2 })}.`);
  if (!input.date) out.push('Payment date: pick the date the money came in.');
  else if (input.todayIso && input.date > input.todayIso) out.push('Payment date: cannot be in the future.');
  if (!String(input.mode || '').trim()) out.push('Mode: pick how the money came in.');
  return out;
}

export interface LedgerRow {
  invoice: Rec;
  payment: InvoicePayment;
  /** yyyy-mm-dd or '' */
  isoDate: string;
  partyName: string;
}

/** Payment Ledger: one row per receipt (reversed ones included, marked), newest first. */
export function paymentLedgerRows(invoices: Rec[], f: { from?: string; to?: string; mode?: string; bank?: string; party?: string; includeReversed?: boolean } = {}): LedgerRow[] {
  const rows: LedgerRow[] = [];
  for (const inv of invoices || []) {
    if (inv.invoiceType === 'Credit Note') continue;
    for (const p of paymentsOf(inv)) {
      const d = toDate(p.date);
      const isoDate = d ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` : '';
      rows.push({ invoice: inv, payment: p, isoDate, partyName: String(inv.billToPartyName || '') });
    }
  }
  const norm = (s: unknown) => String(s || '').trim().toLowerCase();
  return rows
    .filter(r => f.includeReversed !== false || !r.payment.reversed)
    .filter(r => !f.from || (r.isoDate && r.isoDate >= f.from))
    .filter(r => !f.to || (r.isoDate && r.isoDate <= f.to))
    .filter(r => !f.mode || norm(r.payment.mode) === norm(f.mode))
    .filter(r => !f.bank || norm(r.payment.bankLabel) === norm(f.bank) || r.payment.bankAccountId === f.bank)
    .filter(r => !f.party || norm(r.partyName) === norm(f.party))
    .sort((a, b) => (b.isoDate || '').localeCompare(a.isoDate || ''));
}

const csvCell = (v: unknown) => {
  const s = String(v ?? '');
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export function paymentLedgerCsv(rows: LedgerRow[]): string {
  const head = ['Receipt No', 'Date', 'Invoice', 'Party', 'Amount (INR)', 'TDS (INR)', 'Mode', 'UTR / Cheque', 'Bank', 'Recorded by', 'Status', 'Reversal reason'];
  const lines = rows.map(r => [
    r.payment.receiptNo || (r.payment.legacy ? 'Old receipt' : ''),
    displayDate(r.payment.date),
    r.invoice.invoiceNumber,
    r.partyName,
    num(r.payment.amount).toFixed(2),
    num(r.payment.tds).toFixed(2),
    r.payment.mode,
    r.payment.utr,
    r.payment.bankLabel || '',
    r.payment.recordedBy,
    r.payment.reversed ? 'Reversed' : 'Received',
    r.payment.reversed?.reason || '',
  ].map(csvCell).join(','));
  return [head.join(','), ...lines].join('\n');
}

export interface ReceiptPrintModel {
  receiptNo: string;
  date: string;
  partyName: string;
  partyGstin: string;
  invoiceNumber: string;
  invoiceDate: string;
  invoiceTotal: number;
  amount: number;
  tds: number;
  mode: string;
  utr: string;
  bank: string;
  note: string;
  recordedBy: string;
  balanceAfter: number;
  reversed: string;
}

export function buildReceiptPrintModel(inv: Rec, p: InvoicePayment, all: Rec[] = []): ReceiptPrintModel {
  const m = invoiceMoney(inv, all);
  return {
    receiptNo: p.receiptNo || '—',
    date: displayDate(p.date),
    partyName: String(inv.billToPartyName || '—'),
    partyGstin: String(inv.billToGstin || ''),
    invoiceNumber: String(inv.invoiceNumber || '—'),
    invoiceDate: displayDate(inv.invoiceDate),
    invoiceTotal: num(inv.grandTotal),
    amount: num(p.amount),
    tds: num(p.tds),
    mode: String(p.mode || '—'),
    utr: String(p.utr || '—'),
    bank: String(p.bankLabel || '—'),
    note: String(p.note || ''),
    recordedBy: String(p.recordedBy || ''),
    balanceAfter: m.balance,
    reversed: p.reversed ? `REVERSED on ${displayDate(p.reversed.at)} by ${p.reversed.by}: ${p.reversed.reason}` : '',
  };
}
