/**
 * Fix 10 — C8 (numberToWordsINR: negatives and 100 crore+).
 * Run: npx tsx src/lib/fix10-c.test.ts
 */
import { numberToWordsINR } from '../utils/formatters';
import { getCurrentFinancialYear } from '../utils/systemClock';
import { buildSeriesNumber } from '../lib/invoiceNumbering';
import { readFileSync } from 'fs';
import { join } from 'path';

let passed = 0, failed = 0;
function check(name: string, got: string, want: string) {
  if (got === want) { passed++; console.log(`  ✓ ${name}`); }
  else { failed++; console.log(`  ✗ ${name}\n      got:  "${got}"\n      want: "${want}"`); }
}
function ok(name: string, cond: boolean) {
  if (cond) { passed++; console.log(`  ✓ ${name}`); }
  else { failed++; console.log(`  ✗ ${name}`); }
}
const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');

console.log('C8 — numberToWordsINR');
check('zero', numberToWordsINR(0), 'Zero Rupees Only');
check('simple', numberToWordsINR(500), 'Five Hundred Rupees Only');
check('lakh + thousand', numberToWordsINR(102965), 'One Lakh Two Thousand Nine Hundred and Sixty Five Rupees Only');
// 100 crore+ : 1,00,00,00,000 = One Hundred Crore
check('one hundred crore', numberToWordsINR(1000000000), 'One Hundred Crore Rupees Only');
// 123,45,67,890 -> 123 crore 45 lakh 67 thousand 8 hundred and 90
check('123 crore', numberToWordsINR(1234567890), 'One Hundred and Twenty Three Crore Forty Five Lakh Sixty Seven Thousand Eight Hundred and Ninety Rupees Only');
// negatives (credit notes / adjustments)
check('negative', numberToWordsINR(-500), 'Minus Five Hundred Rupees Only');
check('negative lakh', numberToWordsINR(-102965), 'Minus One Lakh Two Thousand Nine Hundred and Sixty Five Rupees Only');

console.log('C11 — invoice series follows the invoice date financial year');
// Apr starts a new Indian FY; Jan–Mar belong to the previous FY.
check('FY of 05-Apr-2027', getCurrentFinancialYear('05-Apr-2027'), '27-28');
check('FY of a backdated 20-Mar-2027', getCurrentFinancialYear('20-Mar-2027'), '26-27');
check('series number uses the date FY', buildSeriesNumber('MT', getCurrentFinancialYear('20-Mar-2027'), 1, false), 'MT/26-27/0001');
check('next FY invoice jumps to the new year series', buildSeriesNumber('MT', getCurrentFinancialYear('05-Apr-2027'), 1, false), 'MT/27-28/0001');
const ctx = read('src/context/AppContext.tsx');
// Fix 11 B6: numbers come from the server; the FY still comes from the document's own date
ok('addInvoice asks the server for a number in the invoice date FY', /requestDocNumber\(invoiceDocType\(normalized\), normalized\.invoiceDate\)/.test(ctx));
ok('requestDocNumber takes the document date', /const requestDocNumber = async \(\s*docType: DocType,\s*docDate\?: string \| null/.test(ctx));
const modal = read('src/pages/invoicing/CreateInvoiceModal.tsx');
ok('CreateInvoiceModal previews with the invoice date', /previewDocNumber\(invoiceSeries, invoiceDate\)/.test(modal));
ok('CreateInvoiceModal lets addInvoice take the number', /addInvoice\(newInvoice, \{ allocateNumber: useServerNumber \}\)/.test(modal));

console.log(`\nfix10-c: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
