/**
 * Fix 10 D1: the company exchange-rate table (Settings > Exchange Rates). One row per date + currency + type.
 * No API fetch (R-f) — rates are typed by Finance or a Super Admin.
 *
 * "Use for" rule (A5): a document uses the COMPANY rate of the document's date; if there is no row for that exact
 * date, the latest earlier Company row is used. When no Company rate exists at all the resolver returns null and the
 * screen blocks the save with "Add today's USD rate in Settings > Exchange Rates". A saved document keeps its own
 * rate, so these helpers are only for NEW documents and for showing which rate a document used.
 */
export type FxRateType = 'Customs' | 'Bank' | 'Company';
export const FX_RATE_TYPES: FxRateType[] = ['Customs', 'Bank', 'Company'];
export const FX_CURRENCIES = ['USD', 'EUR', 'AED', 'GBP', 'SGD', 'CNY'] as const;
export type FxCurrency = (typeof FX_CURRENCIES)[number];

export interface ExchangeRate {
  id: string;
  date: string;      // YYYY-MM-DD
  currency: string;  // one of FX_CURRENCIES
  rate: number;      // units of INR per 1 unit of the currency
  type: FxRateType;
  createdBy?: string;
  createdAt?: string;
}

function dateKey(d: string): string {
  return String(d || '').slice(0, 10);
}

/**
 * The rate for a currency on (or most recently before) a date, for a given type (default Company).
 * Returns the matching row, or null when nothing on/before that date exists.
 */
export function resolveExchangeRate(
  rates: ExchangeRate[] | undefined | null,
  currency: string,
  onDateISO: string,
  type: FxRateType = 'Company',
): ExchangeRate | null {
  const ccy = String(currency || '').toUpperCase();
  const on = dateKey(onDateISO) || '9999-12-31';
  let best: ExchangeRate | null = null;
  for (const r of rates || []) {
    if (!r || String(r.currency || '').toUpperCase() !== ccy) continue;
    if (r.type !== type) continue;
    if (!(Number(r.rate) > 0)) continue;
    const k = dateKey(r.date);
    if (k > on) continue; // a future rate never applies to an earlier document
    if (!best || k > dateKey(best.date)) best = r;
  }
  return best;
}

/** The numeric company rate for a currency on a date, or null when none exists yet. */
export function companyRateOn(
  rates: ExchangeRate[] | undefined | null,
  currency: string,
  onDateISO: string,
): number | null {
  const row = resolveExchangeRate(rates, currency, onDateISO, 'Company');
  return row ? Number(row.rate) : null;
}

export const noRateMessage = (currency = 'USD') =>
  `Add today's ${currency} rate in Settings > Exchange Rates (Finance: Invoicing > Rates, Tally & Import)`;

/** The most recent date for which ANY rate exists (YYYY-MM-DD), or '' when the table is empty. */
export function latestRateDate(rates: ExchangeRate[] | undefined | null): string {
  let latest = '';
  for (const r of rates || []) {
    const k = dateKey(r?.date);
    if (k && k > latest) latest = k;
  }
  return latest;
}

/**
 * "Copy yesterday's rates": build new rows for `toDate` from the most recent earlier date's rows (one per
 * currency+type), skipping any currency+type that already has a row on toDate. Pure — the caller assigns ids.
 */
export function copyRatesForward(
  rates: ExchangeRate[] | undefined | null,
  toDateISO: string,
  makeId: (currency: string, type: FxRateType) => string,
): ExchangeRate[] {
  const to = dateKey(toDateISO);
  if (!to) return [];
  // most recent date strictly before `to`
  let source = '';
  for (const r of rates || []) {
    const k = dateKey(r?.date);
    if (k && k < to && k > source) source = k;
  }
  if (!source) return [];
  const existing = new Set((rates || []).filter(r => dateKey(r.date) === to).map(r => `${String(r.currency).toUpperCase()}|${r.type}`));
  const out: ExchangeRate[] = [];
  for (const r of rates || []) {
    if (dateKey(r.date) !== source) continue;
    const key = `${String(r.currency).toUpperCase()}|${r.type}`;
    if (existing.has(key)) continue;
    existing.add(key);
    out.push({ id: makeId(String(r.currency).toUpperCase(), r.type), date: to, currency: String(r.currency).toUpperCase(), rate: Number(r.rate), type: r.type });
  }
  return out;
}

/** Validate a typed rate row before it is saved. */
export function validateExchangeRate(row: { date?: string; currency?: string; rate?: any; type?: string }): string[] {
  const errors: string[] = [];
  if (!dateKey(row.date || '')) errors.push('Pick a date.');
  if (!String(row.currency || '').trim()) errors.push('Pick a currency.');
  const n = Number(row.rate);
  if (!(n > 0)) errors.push('Enter a rate greater than 0.');
  if (n > 100000) errors.push('That rate looks too large — check it.');
  if (!FX_RATE_TYPES.includes(row.type as FxRateType)) errors.push('Pick a rate type.');
  return errors;
}
