/**
 * Fix 10 A6: a credit note is no longer one click for the full amount. The dialog asks for an amount (at most what is
 * still open to credit), a required reason and a date; a second full credit note on the same invoice is blocked; and
 * the invoice reads "Credited" / "Partly credited" everywhere, the Customer Portal included.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');
const cn = await import('./creditNotes.ts');
const pm = await import('./portalMoney.ts');

const inv = (over: Record<string, any> = {}): any => ({ id: 'MT/0001', invoiceNumber: 'MT/0001', invoiceType: 'Tax Invoice', grandTotal: 10000, balanceDue: 10000, status: 'Issued', ...over });
const note = (amount: number, over: Record<string, any> = {}): any => ({ id: `CN-${amount}`, invoiceNumber: `CN-${amount}`, invoiceType: 'Credit Note', creditNoteForInvoiceId: 'MT/0001', grandTotal: amount, status: 'Issued', ...over });

// ───────────────────────────── open-to-credit and standing ─────────────────────────────
test('A6: open to credit is grand total less what is already credited', () => {
  assert.equal(cn.openToCreditINR(inv(), []), 10000);
  assert.equal(cn.openToCreditINR(inv(), [note(4000)]), 6000);
  assert.equal(cn.openToCreditINR(inv(), [note(10000)]), 0);
});

test('A6: partial credit reads "Partly credited", full reads "Credited"', () => {
  assert.equal(cn.creditStandingLabel(inv(), []), null);
  assert.equal(cn.creditStandingLabel(inv(), [note(4000)]), 'Partly credited');
  assert.equal(cn.creditStandingLabel(inv({ balanceDue: 0 }), [note(10000)]), 'Credited');
  // money received then fully credited -> refund due
  assert.equal(cn.creditStandingLabel(inv({ amountPaid: 5000 }), [note(10000)]), 'Credited — refund due');
});

test('A6: a fully credited invoice is never counted as fully credited twice (cap reached)', () => {
  const all = [note(10000)];
  assert.equal(cn.isFullyCredited(inv({ balanceDue: 0 }), all), true);
  assert.equal(cn.openToCreditINR(inv({ balanceDue: 0 }), all), 0, 'nothing left to credit -> dialog cannot submit');
});

test('A6: the status word prefers the credited wording over a stored "Paid"', () => {
  assert.equal(cn.invoiceStatusWord(inv({ status: 'Paid', balanceDue: 0 }), [note(10000)]), 'Credited');
  assert.equal(cn.invoiceStatusWord(inv({ status: 'Paid' }), [note(4000)]), 'Partly credited');
});

// ───────────────────────────── Customer Portal ─────────────────────────────
test('A6: the portal shows "Credited" (not PAID) for a fully credited invoice', () => {
  const invoices = [inv({ balanceDue: 0 }), note(10000)];
  const rows = pm.portalInvoiceRows(invoices as any, (i: any) => Number(i.balanceDue) || 0, (n: number) => `₹${n}`);
  const row = rows.find(r => r.inv.invoiceNumber === 'MT/0001')!;
  assert.equal(row.badge, 'Credited');
  assert.notEqual(row.badge, 'PAID');
  assert.equal(row.balance, 0, 'a credited invoice shows no Pay button');
});

test('A6: the portal shows "Partly credited" with the remaining due', () => {
  const invoices = [inv({ balanceDue: 6000 }), note(4000)];
  const rows = pm.portalInvoiceRows(invoices as any, (i: any) => Number(i.balanceDue) || 0, (n: number) => `₹${n}`);
  const row = rows.find(r => r.inv.invoiceNumber === 'MT/0001')!;
  assert.match(row.badge, /Partly credited/);
  assert.match(row.badge, /Due ₹6000/);
});

// ───────────────────────────── the dialog and the guard ─────────────────────────────
test('A6: InvoicingPage opens a dialog (amount / reason / date) instead of one-click full credit', () => {
  const src = read('../pages/invoicing/InvoicingPage.tsx');
  assert.doesNotMatch(src, /createCreditNote\(inv\.id, inv\.grandTotal,/);
  assert.match(src, /setCnTarget\(inv\)/);
  assert.match(src, /openToCreditINR\(inv, invoices\)/);
  assert.match(src, /Issue Credit Note/);
});

test('A6: createCreditNote requires a reason, caps the amount and blocks a fully-credited invoice', () => {
  const app = read('../context/AppContext.tsx');
  assert.match(app, /if \(!reason\.trim\(\)\) \{/);
  assert.match(app, /isFullyCredited\(orig as any, invoices as any\)/);
  assert.match(app, /creditAmountINR > openToCredit \+ 1\.01/);
  assert.match(app, /creditDateIso\?: string/);
});
