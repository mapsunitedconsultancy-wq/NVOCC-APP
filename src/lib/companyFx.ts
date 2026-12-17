/**
 * Round 11c fix 5 (B5): ONE exchange rate for the whole app.
 * The company has no separate rate setting, so the rate its own invoices use is the company rate: the rate on the newest
 * issued invoice that was billed with a rate. When there is no such invoice the built-in default (DEFAULT_SYSTEM_ROE) is used
 * and is labelled as a default. D&D and Agent Accounting both read this, and show the rate and its date next to any converted amount.
 */
import { DEFAULT_SYSTEM_ROE, DEFAULT_FX_RATES } from './jobPnl';
import { parseManifestDate, formatDocDate } from './manifestDocs';

type Rec = Record<string, any>;

export interface CompanyFx {
  rate: number;
  /** DD-MMM-YYYY the rate refers to, or '' for the built-in default */
  date: string;
  source: 'invoice' | 'default';
}

export function resolveCompanyUsdRate(invoices: Rec[] | undefined | null): CompanyFx {
  let best: { rate: number; when: Date; label: Date | null } | null = null;
  for (const inv of invoices || []) {
    if (!inv || inv.status === 'Cancelled' || inv.status === 'Draft') continue;
    if (inv.invoiceType === 'Credit Note' || inv.invoiceType === 'Proforma') continue;
    const rate = Number(inv.exchangeRate);
    if (!(rate > 1)) continue;
    const label = parseManifestDate(inv.exchangeRateRefDate) || parseManifestDate(inv.invoiceDate);
    const when = parseManifestDate(inv.invoiceDate) || label || new Date(0);
    if (!best || when.getTime() > best.when.getTime()) best = { rate, when, label };
  }
  if (best) return { rate: best.rate, date: best.label ? formatDocDate(best.label) : '', source: 'invoice' };
  return { rate: DEFAULT_SYSTEM_ROE, date: '', source: 'default' };
}

/** Rate to INR for an agent's ledger currency: USD uses the company rate; other currencies use their built-in default. */
export function companyRateFor(currency: string, invoices: Rec[] | undefined | null): CompanyFx {
  const ccy = String(currency || 'USD').toUpperCase();
  if (ccy === 'USD') return resolveCompanyUsdRate(invoices);
  const rate = (DEFAULT_FX_RATES as Record<string, number>)[ccy] || 1;
  return { rate, date: '', source: 'default' };
}

export function fxNote(fx: CompanyFx): string {
  return fx.source === 'invoice'
    ? `USD 1 = ₹${fx.rate.toFixed(2)}${fx.date ? ` (${fx.date})` : ''}, the rate on your latest invoice`
    : `USD 1 = ₹${fx.rate.toFixed(2)} (default rate, no invoice rate yet)`;
}
