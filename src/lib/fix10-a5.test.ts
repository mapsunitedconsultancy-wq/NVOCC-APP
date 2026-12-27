/**
 * Fix 10 A5 + D1: the USD rate comes from the company Exchange Rates table (Settings > Exchange Rates), not a
 * hard-coded 84.25. A document uses the Company rate for its date (or the latest earlier one); when none exists the
 * box is empty and the save is blocked. Saved documents keep their own rate.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');

const { companyRateOn, resolveExchangeRate, copyRatesForward, validateExchangeRate, noRateMessage } = await import('./exchangeRates.ts');
const { resolveCompanyUsdRate, companyRateFor, fxNote } = await import('./companyFx.ts');
const { quoteUsdRate } = await import('./quoteAnalytics.ts');
const { syncProblems } = await import('./syncProof.ts');

type Row = { id: string; date: string; currency: string; rate: number; type: 'Customs' | 'Bank' | 'Company' };
const rows: Row[] = [
  { id: 'r1', date: '2026-12-20', currency: 'USD', rate: 90.5, type: 'Company' },
  { id: 'r2', date: '2026-12-25', currency: 'USD', rate: 91.2, type: 'Company' },
  { id: 'r3', date: '2026-12-25', currency: 'USD', rate: 83.0, type: 'Customs' },
  { id: 'r4', date: '2026-12-22', currency: 'EUR', rate: 99.0, type: 'Company' },
];

// ───────────────────────────── resolver: company rate for a date ─────────────────────────────
test('A5: company rate uses the exact date when present', () => {
  assert.equal(companyRateOn(rows, 'USD', '2026-12-25'), 91.2);
});

test('A5: company rate falls back to the latest earlier date', () => {
  assert.equal(companyRateOn(rows, 'USD', '2026-12-23'), 90.5);
});

test('A5: a future rate never applies to an earlier document', () => {
  assert.equal(companyRateOn(rows, 'USD', '2026-12-19'), null);
});

test('A5: Company type is used, not Customs, even on the same date', () => {
  const row = resolveExchangeRate(rows, 'USD', '2026-12-25', 'Company');
  assert.equal(row?.rate, 91.2);
  assert.equal(row?.type, 'Company');
});

test('A5: no row for a currency returns null (never a built-in default)', () => {
  assert.equal(companyRateOn(rows, 'GBP', '2026-12-25'), null);
});

// ───────────────────────────── companyFx: table > invoice > none (no silent 84.25) ─────────────────────────────
test('A5: resolveCompanyUsdRate prefers the Exchange Rates table', () => {
  const invoices = [{ status: 'Issued', exchangeRate: 85, invoiceDate: '2026-12-24', invoiceType: 'Tax Invoice' }];
  const fx = resolveCompanyUsdRate(invoices, rows, '2026-12-25');
  assert.equal(fx.source, 'table');
  assert.equal(fx.rate, 91.2);
});

test('A5: with no table, it uses the latest issued invoice rate', () => {
  const invoices = [{ status: 'Issued', exchangeRate: 88.4, invoiceDate: '2026-12-24', invoiceType: 'Tax Invoice' }];
  const fx = resolveCompanyUsdRate(invoices, [], '2026-12-25');
  assert.equal(fx.source, 'invoice');
  assert.equal(fx.rate, 88.4);
});

test('A5: with neither, the rate is 0 and the source is "none" (no 84.25)', () => {
  const fx = resolveCompanyUsdRate([], [], '2026-12-25');
  assert.equal(fx.rate, 0);
  assert.equal(fx.source, 'none');
  assert.match(fxNote(fx), /add today's rate/i);
});

test('A5: companyRateFor returns 1 for INR and 0/none for an unset foreign currency', () => {
  assert.equal(companyRateFor('INR', [], []).rate, 1);
  const eur = companyRateFor('EUR', [], []);
  assert.equal(eur.rate, 0);
  assert.equal(eur.source, 'none');
  // but it reads the table when a row exists
  assert.equal(companyRateFor('EUR', [], rows, '2026-12-25').rate, 99.0);
});

// ───────────────────────────── quote margin: "set FX rate" when none ─────────────────────────────
test('A5: quoteUsdRate accepts the table rate and rejects the built-in default', () => {
  const builtIn = 84.25;
  assert.equal(quoteUsdRate({ USD: 0 }, { rate: 91.2, source: 'table' }, builtIn), 91.2);
  assert.equal(quoteUsdRate({ USD: 84.25 }, { rate: 91.2, source: 'table' }, builtIn), 91.2, 'a USD equal to the old default is ignored, company rate used');
  assert.equal(quoteUsdRate({ USD: 0 }, { rate: 0, source: 'none' }, builtIn), null, 'no rate -> null -> screen says set FX rate');
});

// ───────────────────────────── copy-forward + validation ─────────────────────────────
test('A5: copyRatesForward carries the latest earlier rows to a new date, skipping ones already there', () => {
  const copied = copyRatesForward(rows, '2026-12-26', (ccy, ty) => `${ccy}-${ty}-26`);
  // most recent earlier date is 2026-12-25 -> its USD Company + USD Customs rows
  const usdCompany = copied.find(r => r.currency === 'USD' && r.type === 'Company');
  assert.equal(usdCompany?.rate, 91.2);
  assert.equal(usdCompany?.date, '2026-12-26');
});

test('A5: validateExchangeRate rejects a missing or non-positive rate', () => {
  assert.ok(validateExchangeRate({ date: '', currency: 'USD', rate: 91, type: 'Company' }).length > 0);
  assert.ok(validateExchangeRate({ date: '2026-12-25', currency: 'USD', rate: 0, type: 'Company' }).length > 0);
  assert.deepEqual(validateExchangeRate({ date: '2026-12-25', currency: 'USD', rate: 91, type: 'Company' }), []);
});

// ───────────────────────────── D1: exchangeRates really syncs (R-j) ─────────────────────────────
test('A5/D1: exchangeRates reaches Supabase through the snapshot', () => {
  assert.deepEqual(syncProblems({ storageKey: 'maps_exchange_rates_v1', snapshotKey: 'exchangeRates', list: true }), []);
});

// ───────────────────────────── the screens block a USD save with no rate ─────────────────────────────
test('A5: CreateInvoiceModal blocks a USD invoice when no rate is set', () => {
  const src = read('../pages/invoicing/CreateInvoiceModal.tsx');
  assert.match(src, /hasUsdLine && !\(Number\(exchangeRate\) > 0\)/);
  assert.match(src, /noRateMessage\('USD'\)/);
});

test('A5: PayablesPage blocks a foreign-currency bill when no rate is set', () => {
  const src = read('../pages/payables/PayablesPage.tsx');
  assert.match(src, /fxMissing/);
  assert.match(src, /noRateMessage\(currency\)/);
});

test('A5: CreateShipmentModal blocks a USD job when no company rate is set', () => {
  const src = read('../pages/shipments/CreateShipmentModal.tsx');
  assert.match(src, /FX_USD_INR > 0/);
  assert.match(src, /noRateMessage\('USD'\)/);
});

test('A5: the 84.25 silent default is gone from the invoice, booking and FX helpers', () => {
  assert.doesNotMatch(read('./companyFx.ts'), /DEFAULT_SYSTEM_ROE/);
  assert.doesNotMatch(read('../pages/invoicing/CreateInvoiceModal.tsx'), /exchangeRate.*\|\|.*DEFAULT_SYSTEM_ROE/);
  // ddTariffs no longer seeds an 84.25 registry
  assert.doesNotMatch(read('./ddTariffs.ts'), /ddFxRegistry = \{ rate: 84\.25/);
});

test('A5: noRateMessage names Settings > Exchange Rates', () => {
  assert.match(noRateMessage('USD'), /Settings > Exchange Rates/);
});
