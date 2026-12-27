/**
 * Fix 9 D19: an invoice's due date = invoice date + credit days. Credit days come from the bill-to party
 * (Party Master "Credit days"), else the company default (Settings), else 0. A typed due date wins; old invoices keep theirs.
 */
import { formatDateStandard, parseStandardDate } from '../utils/systemClock';

const days = (v: unknown): number | null => {
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : null;
};

/** Party credit days when set (> 0), else the company default, else 0. */
export function creditDaysFor(party?: { creditTermsDays?: number } | null, firm?: { defaultCreditDays?: number } | null): number {
  const p = days(party?.creditTermsDays);
  if (p !== null && p > 0) return p;
  return days(firm?.defaultCreditDays) ?? 0;
}

/** Invoice date + n days, in the invoice form's date format ("05 Jan 2027"); '' when the invoice date can't be read. */
export function dueDateFor(invoiceDate: string, creditDays: number): string {
  const d = parseStandardDate(String(invoiceDate || '').trim());
  if (isNaN(d.getTime())) return '';
  const due = new Date(d.getFullYear(), d.getMonth(), d.getDate() + Math.max(0, Math.floor(creditDays || 0)));
  return formatDateStandard(due).replace(/-/g, ' ');
}

/** The terms text: "30 days credit" (or "Due on receipt" for 0 days). */
export function creditTermsText(creditDays: number): string {
  const n = Math.max(0, Math.floor(creditDays || 0));
  return n === 0 ? 'Due on receipt' : `${n} days credit`;
}

// Fix 11 F2: the terms are built from what the invoice really uses: the credit days worked out for the bill-to and the
// exchange rate on the invoice (no made-up "14 days", no interest clause and no "RBI reference rate" claim).
export function invoiceDefaultTerms(opts: { creditDays: number; usdRate?: number; rateDate?: string }): string[] {
  const days = Math.max(0, Math.floor(Number(opts.creditDays) || 0));
  const terms = [days === 0 ? 'Payment due on receipt.' : `Payment due within ${days} days of the invoice date.`];
  terms.push('All disputes subject to the jurisdiction of the seller\'s registered office.');
  if (Number(opts.usdRate) > 0) terms.push(`USD amounts converted at ₹${Number(opts.usdRate).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 4 })} per USD (company exchange rate${opts.rateDate ? ` of ${opts.rateDate}` : ''}).`);
  terms.push('Cargo released only upon full payment and valid BL.');
  return terms;
}
