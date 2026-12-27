/**
 * Round 11c fix 5 (B5) + Fix 10 A5/D1: ONE exchange rate for the whole app.
 * The authoritative source is now the company Exchange Rates table (Settings > Exchange Rates): the Company rate for
 * the document's date (or the latest earlier one). When the table has no rate, the app falls back to the rate on the
 * newest issued invoice that was billed with a rate, and only then to the built-in default (labelled as a default).
 * D&D and Agent Accounting both read this, and show the rate and its date next to any converted amount.
 */
import { parseManifestDate, formatDocDate } from './manifestDocs';
import { resolveExchangeRate, type ExchangeRate } from './exchangeRates';

type Rec = Record<string, any>;

export interface CompanyFx {
  rate: number;
  /** DD-MMM-YYYY the rate refers to, or '' when none */
  date: string;
  /** 'none' = no company rate yet; the UI must ask for one instead of inventing a figure (A5/R-c). */
  source: 'table' | 'invoice' | 'none';
}

function fromTable(rates: ExchangeRate[] | undefined | null, currency: string, onDateISO?: string): CompanyFx | null {
  if (!rates || rates.length === 0) return null;
  const row = resolveExchangeRate(rates, currency, onDateISO || '9999-12-31', 'Company');
  if (!row || !(Number(row.rate) > 0)) return null;
  const d = parseManifestDate(row.date);
  return { rate: Number(row.rate), date: d ? formatDocDate(d) : '', source: 'table' };
}

export function resolveCompanyUsdRate(invoices: Rec[] | undefined | null, exchangeRates?: ExchangeRate[] | null, onDateISO?: string): CompanyFx {
  const table = fromTable(exchangeRates, 'USD', onDateISO);
  if (table) return table;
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
  // A5: no silent 84.25 default — the caller shows "add today's rate" / blocks the save instead of inventing a figure.
  return { rate: 0, date: '', source: 'none' };
}

/** Rate to INR for an agent's ledger currency: the company Exchange Rates table first, then (USD) invoices, then default. */
export function companyRateFor(currency: string, invoices: Rec[] | undefined | null, exchangeRates?: ExchangeRate[] | null, onDateISO?: string): CompanyFx {
  const ccy = String(currency || 'USD').toUpperCase();
  if (ccy === 'INR') return { rate: 1, date: '', source: 'table' };
  const table = fromTable(exchangeRates, ccy, onDateISO);
  if (table) return table;
  if (ccy === 'USD') return resolveCompanyUsdRate(invoices, exchangeRates, onDateISO);
  // A5/R-c: no table rate for this currency yet — ask for one rather than invent a figure.
  return { rate: 0, date: '', source: 'none' };
}

export function fxNote(fx: CompanyFx): string {
  if (fx.source === 'table') return `USD 1 = ₹${fx.rate.toFixed(2)}${fx.date ? ` (${fx.date})` : ''}, your company rate`;
  if (fx.source === 'invoice') return `USD 1 = ₹${fx.rate.toFixed(2)}${fx.date ? ` (${fx.date})` : ''}, the rate on your latest invoice`;
  return `No USD rate set — add today's rate in Settings > Exchange Rates`;
}
