/**
 * Fix 10 — D3 Tally export. Run: npx tsx src/lib/fix10-d3.test.ts
 */
import { buildTallyVouchersXml, buildTallyLedgerMastersXml, tallySalesTotal, tallyDate, x, mergeTallyLedgers, DEFAULT_TALLY_LEDGERS } from './tallyExport';
import { Invoice, VendorBill } from '../types';
import { readFileSync } from 'fs';
import { join } from 'path';

let passed = 0, failed = 0;
function ok(name: string, cond: boolean) {
  if (cond) { passed++; console.log(`  ✓ ${name}`); }
  else { failed++; console.log(`  ✗ ${name}`); }
}
const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');

/** A tiny well-formedness check: tags balance and the declaration is present. */
function wellFormed(xml: string): boolean {
  if (!xml.startsWith('<?xml')) return false;
  const stack: string[] = [];
  const re = /<(\/?)([A-Za-z0-9._]+)(\s[^>]*?)?(\/?)>/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(xml))) {
    const [, close, name, , selfClose] = m;
    if (m[0].startsWith('<?')) continue;
    if (selfClose) continue;
    if (close) { if (stack.pop() !== name) return false; }
    else stack.push(name);
  }
  return stack.length === 0;
}

const inv = (o: Partial<Invoice>): Invoice => ({
  id: 'I1', invoiceNumber: 'MT/26-27/0001', invoiceType: 'Tax Invoice', invoiceDate: '10-Dec-2026', dueDate: '25-Dec-2026',
  billToPartyId: 'p1', billToPartyName: 'Tapi Chem & Co', billToAddress: 'A', billToGstin: '24ABCDE1234F1Z5', billToState: 'Gujarat', billToStateCode: '24',
  placeOfSupply: '24', isExport: false, isReverseCharge: false, lineItems: [], subtotal: 100000, cgstAmount: 9000, sgstAmount: 9000, igstAmount: 0,
  totalTax: 18000, roundOff: 0, grandTotal: 118000, amountInWords: '', amountPaid: 0, balanceDue: 118000, status: 'Issued', paymentTerms: '',
  ...o,
} as Invoice);

const vb = (o: Partial<VendorBill>): VendorBill => ({
  id: 'V1', billNumber: 'MSC/26-27/MT001', vendorName: 'MSC Line', costCategory: 'Ocean Freight', shipmentId: 'J1',
  billDate: '08-Dec-2026', dueDate: '20-Dec-2026', currency: 'INR', amount: 50000, fxRate: 1, gstRate: 18, gstAmountINR: 9000,
  totalAmountINR: 59000, amountINR: 50000, tdsSection: '194C', tdsAmountINR: 500, netPayableINR: 58500, status: 'Approved', paidAmountINR: 0,
  ...o,
} as VendorBill);

console.log('D3 — helpers');
ok('tallyDate → YYYYMMDD', tallyDate('10-Dec-2026') === '20261210');
ok('tallyDate blank → empty', tallyDate('') === '');
ok('x escapes ampersand', x('Tapi & Co') === 'Tapi &amp; Co');
ok('merge fills defaults', mergeTallyLedgers({ salesLedger: 'My Sales' }).cgstLedger === DEFAULT_TALLY_LEDGERS.cgstLedger);
ok('merge keeps override', mergeTallyLedgers({ salesLedger: 'My Sales' }).salesLedger === 'My Sales');

console.log('D3 — vouchers XML');
const invoices = [inv({}), inv({ id: 'I2', invoiceNumber: 'MT/26-27/0002', invoiceDate: '15-Dec-2026', grandTotal: 59000, subtotal: 50000, cgstAmount: 0, sgstAmount: 0, igstAmount: 9000, amountPaid: 59000, receiptDate: '15-Dec-2026', status: 'Paid' })];
const bills = [vb({}), vb({ id: 'V2', billNumber: 'B2', paidAmountINR: 58500 })];
const xml = buildTallyVouchersXml(invoices, bills, { companyName: 'Mapstesting', ledgers: { salesLedger: 'Freight Income' } });
ok('vouchers XML is well-formed', wellFormed(xml));
ok('has a Sales voucher', xml.includes('VCHTYPE="Sales"'));
ok('has a Purchase voucher', xml.includes('VCHTYPE="Purchase"'));
ok('has a Receipt voucher', xml.includes('VCHTYPE="Receipt"'));
ok('has a Payment voucher', xml.includes('VCHTYPE="Payment"'));
ok('uses the mapped sales ledger', xml.includes('Freight Income'));
ok('IGST invoice writes IGST ledger', xml.includes(DEFAULT_TALLY_LEDGERS.igstLedger));
ok('TDS line uses 194C ledger', xml.includes(DEFAULT_TALLY_LEDGERS.tds194C));
ok('party GSTIN present', xml.includes('24ABCDE1234F1Z5'));

console.log('D3 — ledger masters XML');
const masters = buildTallyLedgerMastersXml(invoices, bills, {});
ok('masters XML well-formed', wellFormed(masters));
ok('debtor party ledger present', masters.includes('Tapi Chem &amp; Co') && masters.includes('Sundry Debtors'));
ok('creditor party ledger present', masters.includes('MSC Line') && masters.includes('Sundry Creditors'));

console.log('D3 — totals match');
ok('sales total sums grand totals', tallySalesTotal(invoices) === 118000 + 59000);
ok('date range filters out earlier', tallySalesTotal(invoices, { fromIso: '2026-12-12' }) === 59000);

console.log('D3 — ledger balance (double entry sums to zero)');
// extract AMOUNT values inside the first Sales voucher and confirm they net to 0
const sales1 = xml.slice(xml.indexOf('VCHTYPE="Sales"'));
const block = sales1.slice(0, sales1.indexOf('</VOUCHER>'));
const amounts = Array.from(block.matchAll(/<AMOUNT>(-?[\d.]+)<\/AMOUNT>/g)).map(a => Number(a[1]));
ok('sales voucher entries net to zero', Math.abs(amounts.reduce((s, n) => s + n, 0)) < 0.01);

console.log('D3 — wiring');
ok('Invoicing has Export for Tally + modal', /data-tally-export/.test(read('src/pages/invoicing/InvoicingPage.tsx')) && /data-tally-dl-vouchers/.test(read('src/pages/invoicing/InvoicingPage.tsx')));
ok('Payables has Export for Tally', /data-tally-export/.test(read('src/pages/payables/PayablesPage.tsx')));
ok('Settings has Tally ledger panel', /data-tally-panel/.test(read('src/pages/settings/TallyLedgerPanel.tsx')) && /data-tally-save/.test(read('src/pages/settings/TallyLedgerPanel.tsx')));

console.log(`\nfix10-d3: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
