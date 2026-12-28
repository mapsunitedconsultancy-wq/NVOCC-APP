/**
 * Fix 11 J5: what the self-review of the whole round found (screens that still worked out money themselves), and the
 * whole-source checks the review ran.
 * Run: npx tsx src/lib/fix11-j.test.ts   (prints one line per case, exits non-zero on a failure)
 */
import { readFileSync } from 'node:fs';
import { jobChargesPaid } from './moneyFacts';
import { partyOutstandingINR } from './creditHold';
import { setTestNow } from './time';

setTestNow(new Date('2026-12-20T10:00:00+05:30'));

let passed = 0;
let failed = 0;
const ok = (name: string, cond: unknown, extra?: unknown) => {
  if (cond) { passed++; console.log(`ok - ${name}`); }
  else { failed++; console.log(`not ok - ${name}${extra !== undefined ? ` :: ${JSON.stringify(extra)}` : ''}`); }
};
const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');

const party = { id: 'P1', name: 'Ravi Exports' };
const invs: any[] = [
  { id: 'a', invoiceNumber: 'MT/26-27/0001', status: 'Issued', invoiceType: 'Tax Invoice', billToPartyId: 'P1', billToPartyName: 'Ravi Exports', grandTotal: 1000, balanceDue: 1000, shipmentId: 'J1' },
  { id: 'b', invoiceNumber: '', status: 'Draft', invoiceType: 'Tax Invoice', billToPartyId: 'P1', billToPartyName: 'Ravi Exports', grandTotal: 500, balanceDue: 500, shipmentId: 'J1' },
  { id: 'c', invoiceNumber: 'MT/PF/26-27/0001', status: 'Issued', invoiceType: 'Proforma', billToPartyId: 'P1', billToPartyName: 'Ravi Exports', grandTotal: 300, balanceDue: 300, shipmentId: 'J1' },
  { id: 'd', invoiceNumber: 'MT/26-27/0002', status: 'Cancelled', invoiceType: 'Tax Invoice', billToPartyId: 'P1', billToPartyName: 'Ravi Exports', grandTotal: 200, balanceDue: 200, shipmentId: 'J2' },
  { id: 'e', invoiceNumber: 'MT/26-27/0003', status: 'Paid', invoiceType: 'Tax Invoice', billToPartyId: 'P1', billToPartyName: 'Ravi Exports', grandTotal: 900, balanceDue: 0, shipmentId: 'J2' },
];

{
  const pm = read('../pages/parties/PartyMasterPage.tsx');
  ok('J5: Party Master outstanding = partyOutstandingINR (the Draft and the Proforma are not owed)', /const outstandingINR = partyOutstandingINR\(detailParty as any, invoices as any, openingBalances\)/.test(pm) && partyOutstandingINR(party as any, invs) === 1000);
  // Fix 14 S8: the page no longer filters or counts days itself; it reads the ONE ageing rule, which applies
  // isOpenReceivable inside. The check follows it there, and still refuses the old hand-written filter.
  ok('J5: Party Master open invoices / ageing come from the one ageing rule (which uses isOpenReceivable)',
    /partyOutstanding\(invoices as any/.test(pm)
    && /isOpenReceivable/.test(read('./customerStatement.ts'))
    && !/\(inv\.balanceDue \|\| 0\) > 0 && inv\.status !== 'Cancelled'/.test(pm));
  const dom = read('../pages/delivery-orders/CreateDeliveryOrderModal.tsx');
  ok('J5: the DO form\'s "charges paid" check is jobChargesPaid (a cancelled invoice never blocks)', /jobChargesPaid\(gateJobId, invoices as any\[\]\)/.test(dom) && jobChargesPaid('J2', invs) === true && jobChargesPaid('J1', invs) === false);
  const sd = read('../pages/shipments/ShipmentDetailPage.tsx');
  ok('J5: adding a charge no longer stores revenue / margin on the job', !/totalRevenueINR: nextRev/.test(sd) && !/marginINR: nextRev/.test(sd));
  const sp = read('../pages/shipments/ShipmentsPage.tsx');
  ok('J5: the Shipments CSV revenue is computeJobPnl\'s invoiced revenue (as Reports), not a stored figure', /computeJobPnl\(s, invoices, vendorBills, rateFor\)\.invoicedRevenueINR/.test(sp) && !/s\.totalRevenueINR/.test(sp));
  const ch = read('../pages/communication/CommunicationHubPage.tsx');
  ok('J5: the message preview picks a real open bill (never a Draft or Proforma)', /isOpenReceivable\(i\)/.test(ch) && !/i\.balanceDue > 0\) \|\| invoices\[0\]/.test(ch));
}

setTestNow(null);
console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
