/**
 * Fix 10 — D13 bank statement matching. Run: npx tsx src/lib/fix10-d13.test.ts
 */
import { guessColumnMap, parseBankTxns, suggestMatches, type OpenInvoiceLite } from './bankMatch';
import { csvToAoa } from './excelImport';
import { readFileSync } from 'fs';
import { join } from 'path';

let passed = 0, failed = 0;
function ok(name: string, cond: boolean) {
  if (cond) { passed++; console.log(`  ✓ ${name}`); }
  else { failed++; console.log(`  ✗ ${name}`); }
}
const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');

const open: OpenInvoiceLite[] = [
  { id: 'i1', invoiceNumber: 'MT/26-27/0001', billToPartyName: 'Tapi Chem Industries', balanceDue: 118000 },
  { id: 'i2', invoiceNumber: 'MT/26-27/0002', billToPartyName: 'Navlakhi Foods', balanceDue: 59000 },
  { id: 'i3', invoiceNumber: 'MT/26-27/0003', billToPartyName: 'Sohar Metal', balanceDue: 118000 }, // same amount as i1
];

console.log('D13 — column map guess');
const header = ['Txn Date', 'Narration', 'Debit', 'Credit', 'Ref No'];
const map = guessColumnMap(header);
ok('date column found', map.date === 0);
ok('narration column found', map.narration === 1);
ok('credit column found (not debit)', map.credit === 3);
ok('UTR/ref column found', map.utr === 4);

console.log('D13 — parse keeps only credits');
const csv = [
  'Txn Date,Narration,Debit,Credit,Ref No',
  '01-12-2026,NEFT TAPI CHEM INDUSTRIES,,118000,UTR111',
  '02-12-2026,ATM WITHDRAWAL,5000,,',           // debit only -> skipped
  '03-12-2026,IMPS NAVLAKHI FOODS,,59000,UTR222',
  '04-12-2026,RTGS MT/26-27/0003 SOHAR,,118000,UTR333',
].join('\n');
const txns = parseBankTxns(csvToAoa(csv), map);
ok('only 3 credit lines kept', txns.length === 3);
ok('amount parsed', txns[0].amount === 118000 && txns[1].amount === 59000);
ok('utr carried', txns[0].utr === 'UTR111');

console.log('D13 — suggestions');
const m = suggestMatches(txns, open);
ok('amount + party in narration matches Tapi Chem', m[0].invoiceId === 'i1' && m[0].confidence === 'amount_party');
ok('unique amount + party matches Navlakhi', m[1].invoiceId === 'i2');
ok('invoice number quoted in narration wins (Sohar)', m[2].invoiceId === 'i3' && m[2].confidence === 'utr');

console.log('D13 — ambiguous amount stays unmatched');
const amб = suggestMatches(parseBankTxns(csvToAoa('Txn Date,Narration,Credit\n05-12-2026,SOME RANDOM CREDIT,118000'), { date: 0, narration: 1, credit: 2, utr: -1 }), open);
ok('two invoices share the amount, no party named → unmatched', amб[0].invoiceId === null && amб[0].confidence === 'none');

console.log('D13 — nothing recorded automatically / wiring');
ok('modal confirms each match (no auto-record)', /data-bank-confirm/.test(read('src/components/invoicing/BankMatchModal.tsx')) && /recordPayment\(/.test(read('src/components/invoicing/BankMatchModal.tsx')));
ok('TDS box present', /data-bank-tds/.test(read('src/components/invoicing/BankMatchModal.tsx')));
ok('opened from the Payment Ledger', /data-bank-match-open/.test(read('src/pages/invoicing/InvoicingPage.tsx')));

console.log(`\nfix10-d13: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
