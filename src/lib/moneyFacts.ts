/**
 * Fix 11 C8: ONE set of money facts for every screen, PDF, export and the customer portal.
 *
 *  - isBillableInvoice: a real bill to a customer (not Draft, not Proforma, not Cancelled, not deleted, not a credit note).
 *  - revenueForPeriod: taxable value of billable invoices and debit notes, minus credit notes, by the document's own date.
 *  - lineTaxableINR: the line's saved INR taxable value, else amount x the rate of THAT line's currency. A line in a
 *    currency with no rate gives null ("Rate not set"), never the foreign amount read as rupees.
 *  - jobChargesPaid: every billable invoice of the job is settled (Cancelled, Draft, Proforma and credit notes left out).
 *  - makeRateFor: the company rate function (Settings > Exchange Rates, fix 10) that every converter is given.
 *
 * Invoice balance and status come from invoiceMoney (invoicePayments.ts); the open receivables test and summary from
 * invoiceOverdue.ts; a party's outstanding from creditHold.ts. All of them read isBillableInvoice.
 */
import { companyRateFor } from './companyFx';
import type { ExchangeRate } from './exchangeRates';
import { parseManifestDate } from './manifestDocs';

type Rec = Record<string, any>;

/** INR per 1 unit of the currency on the date (ISO), or 0 when the company has no rate for it. */
export type RateFor = (currency: string, onDateISO?: string) => number;

const num = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const r2 = (n: number) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;

/** The company rate function: the Exchange Rates table for the date, else (USD) the rate of the latest issued invoice. */
export function makeRateFor(invoices: Rec[] | null | undefined, exchangeRates?: ExchangeRate[] | null): RateFor {
  return (currency: string, onDateISO?: string) => {
    const ccy = String(currency || 'INR').toUpperCase();
    if (ccy === 'INR' || !ccy) return 1;
    return companyRateFor(ccy, invoices || [], exchangeRates || [], onDateISO).rate || 0;
  };
}

export const isDeletedRecord = (r: Rec | null | undefined): boolean => Boolean(r && (r.deletedAt || r.deleted_at));

export const isCreditNote = (inv: Rec | null | undefined): boolean => String(inv?.invoiceType || '') === 'Credit Note';
export const isDebitNote = (inv: Rec | null | undefined): boolean => String(inv?.invoiceType || '') === 'Debit Note';
export const isProforma = (inv: Rec | null | undefined): boolean => String(inv?.invoiceType || '') === 'Proforma';

/** A real bill: not Draft, not Proforma, not Cancelled, not deleted, not a credit note. Debit notes are bills. */
export function isBillableInvoice(inv: Rec | null | undefined): boolean {
  if (!inv || isDeletedRecord(inv)) return false;
  const st = String(inv.status || '');
  if (st === 'Draft' || st === 'Cancelled') return false;
  if (isProforma(inv) || isCreditNote(inv)) return false;
  return true;
}

/** A credit note that counts (issued, not cancelled, not deleted). */
export function isLiveCreditNote(inv: Rec | null | undefined): boolean {
  return Boolean(inv) && isCreditNote(inv) && !isDeletedRecord(inv) && inv!.status !== 'Cancelled' && inv!.status !== 'Draft';
}

/** Fix 11 F3: a document that goes into GSTR-1 / the HSN and document summaries: a billable invoice or debit note, or a
 * live credit note. Drafts, Proformas, cancelled and deleted documents never do. */
export function isGstReportable(inv: Rec | null | undefined): boolean {
  return isBillableInvoice(inv) || isLiveCreditNote(inv);
}

const isoOf = (v: unknown): string => {
  const d = parseManifestDate(String(v || ''));
  if (!d) return '';
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/**
 * Fix 11 F3: the GST of one invoice line in INR, from the figure SAVED on the line (what was printed). The invoice form
 * saves a foreign-currency line's GST in that currency, so it is converted at the invoice's own rate. A line saved
 * without its GST amount falls back to its INR taxable value x its rate.
 */
export function lineGstINR(line: Rec, inv: Rec, rateFor?: RateFor): number {
  const rate = num(line?.gstRate);
  const saved = Number(line?.gstAmount);
  const hasSaved = Number.isFinite(saved) && (saved > 0 || rate === 0);
  const ccy = String(line?.currency || 'INR').toUpperCase();
  if (hasSaved && (ccy === 'INR' || !ccy)) return r2(saved);
  if (hasSaved && ccy === 'USD' && num(inv?.exchangeRate) > 0) return r2(saved * num(inv.exchangeRate));
  const taxable = lineTaxableINR(line, inv, rateFor) ?? 0;
  return r2((taxable * rate) / 100);
}

/** Taxable value in INR of one invoice line, or null when its currency has no rate. */
export function lineTaxableINR(line: Rec, inv: Rec, rateFor?: RateFor): number | null {
  const saved = Number(line?.taxableAmountINR);
  if (Number.isFinite(saved) && saved > 0) return r2(saved);
  const ccy = String(line?.currency || 'INR').toUpperCase();
  const amount = num(line?.amount);
  if (ccy === 'INR' || !ccy) return r2(amount);
  // the invoice's own saved rate is its USD rate (a saved document keeps its own rate)
  if (ccy === 'USD' && num(inv?.exchangeRate) > 0) return r2(amount * num(inv.exchangeRate));
  const rate = rateFor ? rateFor(ccy, isoOf(inv?.invoiceDate)) : 0;
  if (!(rate > 0)) return null;
  return r2(amount * rate);
}

/** Taxable value (INR) of a whole invoice: the saved subtotal (what was printed), else the sum of its lines. */
export function invoiceTaxableINR(inv: Rec, rateFor?: RateFor): number | null {
  if (num(inv?.subtotal) > 0) return r2(num(inv.subtotal));
  const lines: Rec[] = inv?.lineItems || [];
  if (lines.length === 0) {
    // an old invoice saved with only its total: the total less the tax saved on it
    const tax = num(inv?.cgstAmount) + num(inv?.sgstAmount) + num(inv?.igstAmount) || num(inv?.totalTax);
    return r2(Math.max(0, num(inv?.grandTotal) - tax));
  }
  let sum = 0;
  for (const li of lines) {
    const v = lineTaxableINR(li, inv, rateFor);
    if (v === null) return null;
    sum += v;
  }
  return r2(sum);
}

export interface PeriodRevenue {
  /** taxable value of invoices + debit notes − credit notes in the period (INR, excluding GST) */
  revenueINR: number;
  invoicedINR: number;
  debitNotesINR: number;
  creditNotesINR: number;
  /** invoices whose value could not be converted (no rate) */
  rateMissing: number;
}

/** Revenue of a period (ISO dates, inclusive) by the document's own date. */
export function revenueForPeriod(invoices: Rec[] | null | undefined, fromIso: string, toIso: string, rateFor?: RateFor): PeriodRevenue {
  let invoicedINR = 0;
  let debitNotesINR = 0;
  let creditNotesINR = 0;
  let rateMissing = 0;
  const seen = new Set<string>();
  for (const inv of invoices || []) {
    const key = String(inv?.id || inv?.invoiceNumber || '');
    if (key && seen.has(key)) continue;
    if (key) seen.add(key);
    const d = isoOf(inv?.invoiceDate);
    if (!d || (fromIso && d < fromIso) || (toIso && d > toIso)) continue;
    const credit = isLiveCreditNote(inv);
    if (!credit && !isBillableInvoice(inv)) continue;
    const v = invoiceTaxableINR(inv, rateFor);
    if (v === null) { rateMissing++; continue; }
    if (credit) creditNotesINR += v;
    else if (isDebitNote(inv)) debitNotesINR += v;
    else invoicedINR += v;
  }
  return {
    revenueINR: r2(invoicedINR + debitNotesINR - creditNotesINR),
    invoicedINR: r2(invoicedINR),
    debitNotesINR: r2(debitNotesINR),
    creditNotesINR: r2(creditNotesINR),
    rateMissing,
  };
}

/** The month range (ISO) of a date: ['2026-12-01', '2026-12-31']. */
export function monthRangeIso(year: number, monthIndex0: number): [string, string] {
  const last = new Date(year, monthIndex0 + 1, 0).getDate();
  const m = String(monthIndex0 + 1).padStart(2, '0');
  return [`${year}-${m}-01`, `${year}-${m}-${String(last).padStart(2, '0')}`];
}

/** The billable invoices of a job (by shipmentId; the HBL number only for an invoice with no job link). */
export function billableInvoicesOfJob(job: Rec | string | null | undefined, invoices: Rec[] | null | undefined): Rec[] {
  const id = typeof job === 'string' ? job : String(job?.id || '');
  const hbl = typeof job === 'string' ? '' : String(job?.hblNo || '').trim().toUpperCase();
  if (!id) return [];
  return (invoices || []).filter(inv => {
    if (!isBillableInvoice(inv)) return false;
    if (inv.shipmentId) return String(inv.shipmentId) === id;
    return Boolean(hbl) && String(inv.houseBlNo || inv.hblId || '').trim().toUpperCase() === hbl;
  });
}

const settled = (inv: Rec) => {
  const st = String(inv?.status || '');
  if (st === 'Paid' || st === 'Credited') return true;
  // a saved balance of zero is settled (a record with no balance field at all is not proven paid)
  return inv?.balanceDue !== undefined && inv?.balanceDue !== null && inv?.balanceDue !== '' && num(inv.balanceDue) <= 0.005;
};

/** True when the job has billable invoices and every one of them is settled (paid or fully credited). */
export function jobChargesPaid(job: Rec | string | null | undefined, invoices: Rec[] | null | undefined): boolean {
  const list = billableInvoicesOfJob(job, invoices);
  return list.length > 0 && list.every(settled);
}
