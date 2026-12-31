/** Fix 15b F2: money not billed. Run: npx tsx src/lib/fix15b-f2.test.ts */
import { unbilledLines } from './unbilled';
import { buildActiveFleetContainers } from './containerFleet';
import { getFleetShipments } from './jobPnl';
import { ddBoxesToBill } from './ddInvoice';
import { setTestNow } from '../utils/systemClock';

let pass = 0, fail = 0; const ok = (n: string, c: boolean, d?: unknown) => { if (c) pass++; else { fail++; console.log('FAIL', n, d === undefined ? '' : JSON.stringify(d)); } };

const now = new Date('2027-01-10T06:00:00Z');
const rateFor = (c: string) => (c === 'USD' ? 90 : c === 'EUR' ? 100 : 0);
const sellLine = (id: string, amount: number, currency = 'INR', over: Record<string, unknown> = {}) => ({ id, chargeCode: id, chargeName: id, currency, amount, amountInINR: 0, status: 'pending', paymentTerm: 'Prepaid', ...over });
const job = (id: string, over: Record<string, unknown> = {}) => ({ id, jobType: 'Export', status: 'sailed', etd: '05-Jan-2027', atd: '05-Jan-2027', createdDate: '01-Dec-2026', shipperId: 'P1', shipperName: 'Made-up Exports', consigneeName: 'Made-up Buyer', containers: [], charges: [], ...over });
const inv = (id: string, jobId: string, over: Record<string, unknown> = {}) => ({ id, invoiceNumber: id, shipmentId: jobId, status: 'Issued', invoiceType: 'Tax Invoice', grandTotal: 1000, balanceDue: 1000, lineItems: [], ...over });

const shipments: any[] = [
  job('E1', { charges: [sellLine('OFT', 1000, 'USD'), sellLine('THC', 15000)] }),            // (b) both unbilled: 90,000 + 15,000
  job('E2', { status: 'booked', charges: [sellLine('OFT', 1000, 'USD')] }),                  // not sailed: not yet
  job('E3', { charges: [sellLine('OFT', 500, 'USD', { id: 'E3-OFT' })] }),                     // billed by invoice line: gone
  job('I1', { jobType: 'Import', status: 'discharged', eta: '06-Jan-2027', actualArrival: '06-Jan-2027', consigneeName: 'Made-up Imports', charges: [sellLine('DO', 4000)] }),
  job('I2', { jobType: 'Import', status: 'sailed', eta: '20-Jan-2027', charges: [sellLine('DO', 4000)] }),                // not arrived
  job('V1', { charges: [] }),                                                                // (c) vendor bill, no sales invoice
  job('D1', { deleted_at: '2027-01-02', charges: [sellLine('OFT', 999)] }),                   // deleted: never
  job('C1', { status: 'cancelled', charges: [sellLine('OFT', 999)] }),                        // cancelled: never
  job('R1', { jobType: 'Import', status: 'discharged', eta: '01-Jan-2027', consigneeName: 'Made-up Imports', charges: [] }), // DO released unpaid
  job('X1', { charges: [sellLine('EUR1', 10, 'EUR'), sellLine('JPY1', 10, 'JPY')] }),         // one line without a rate
];
const invoices: any[] = [
  inv('INV-E3', 'E3', { lineItems: [{ sourceChargeId: 'E3-OFT' }] }),
  inv('INV-R1', 'R1', { balanceDue: 2500 }),
  inv('INV-CX', 'E1', { status: 'Cancelled', lineItems: [{ sourceChargeId: 'OFT' }] }),       // a cancelled invoice does not bill
];
const vendorBills: any[] = [
  { id: 'VB1', shipmentId: 'V1', status: 'Approved', currency: 'INR', amount: 12000, billDate: '03-Jan-2027' },
  { id: 'VB2', shipmentId: 'V1', status: 'Cancelled', currency: 'INR', amount: 99999, billDate: '03-Jan-2027' },
  { id: 'VB3', shipmentId: 'E1', status: 'Approved', currency: 'INR', amount: 5000, billDate: '06-Jan-2027' },        // E1 already a (b) line
];
const deliveryOrders: any[] = [
  { id: 'DO1', doNumber: 'DO-1', shipmentId: 'R1', status: 'Issued', paymentCleared: true, doDate: '02-Jan-2027' },
  { id: 'DO2', doNumber: 'DO-2', shipmentId: 'I1', status: 'Pending Charges', paymentCleared: false },
];
const base = { shipments, invoices, vendorBills, deliveryOrders, fleet: [], ddTariffs: [], sailings: [], rateFor, withMargins: false };
const r = unbilledLines(base, now);
const of = (kind: string, jobId: string) => r.lines.filter(l => l.kind === kind && l.jobId === jobId);

ok('(b) unbilled sell charges after sailing, in INR (USD at the job rate)', of('charges', 'E1')[0]?.amountINR === 105000, of('charges', 'E1'));
ok('(b) a cancelled invoice does not count as billing a charge', of('charges', 'E1').length === 1);
ok('(b) not sailed yet = not listed', of('charges', 'E2').length === 0);
ok('(b) a charge already on an invoice is gone', of('charges', 'E3').length === 0);
ok('(b) an import after arrival', of('charges', 'I1')[0]?.amountINR === 4000 && of('charges', 'I1')[0]?.ageDays === 4, of('charges', 'I1'));
ok('(b) an import not arrived = not listed', of('charges', 'I2').length === 0);
ok('(b) a line with no company rate is named, not guessed', of('charges', 'X1')[0]?.amountINR === 1000 && /JPY/.test(of('charges', 'X1')[0]?.what || ''), of('charges', 'X1'));
ok('(c) a vendor bill on a job with no sales invoice', of('vendor_bill', 'V1')[0]?.amountINR === 12000, of('vendor_bill', 'V1'));
ok('(c) a cancelled vendor bill does not count', !r.lines.some(l => l.amountINR === 99999));
ok('nothing counted twice: E1 is a charges line, not also a vendor-bill line', of('vendor_bill', 'E1').length === 0);
ok('(e) a DO released while the job has unpaid invoices', of('do_unpaid', 'R1')[0]?.amountINR === 2500, of('do_unpaid', 'R1'));
ok('(e) a DO not released is not listed', of('do_unpaid', 'I1').length === 0);
ok('deleted and cancelled jobs never appear', !r.lines.some(l => l.jobId === 'D1' || l.jobId === 'C1'));
ok('(d) margins hidden unless allowed', !r.lines.some(l => l.kind === 'loss'));
ok('total to bill = D&D + charges + vendor bills (not the DO risk)', r.toBillINR === 105000 + 4000 + 1000 + 12000, r.toBillINR);
ok('each line names the party and the next action', r.lines.every(l => l.party && l.action));
// a line disappears once its invoice exists
const billedE1 = unbilledLines({ ...base, invoices: [...invoices, inv('INV-E1', 'E1', { lineItems: [{ sourceChargeId: 'OFT' }, { sourceChargeId: 'THC' }] })] }, now);
ok('a line disappears once its invoice exists', !billedE1.lines.some(l => l.kind === 'charges' && l.jobId === 'E1'));
ok('a credit note does not bill a charge', unbilledLines({ ...base, invoices: [...invoices, inv('CN-E1', 'E1', { invoiceType: 'Credit Note', lineItems: [{ sourceChargeId: 'OFT' }] })] }, now).lines.some(l => l.kind === 'charges' && l.jobId === 'E1'));
// (d) cost above sell
const loss = unbilledLines({ ...base, withMargins: true, shipments: [job('L1', { charges: [sellLine('OFT', 1000), { ...sellLine('OFT-B', 1500), isCost: true }] })] }, now);
ok('(d) a job whose cost is above its sell', loss.lines.some(l => l.kind === 'loss' && l.jobId === 'L1' && l.amountINR === 500), loss.lines);
ok('(d) is not money to bill', loss.toBillINR === 1000);
// (a) D&D: the same list as Container Control > Boxes to bill (fixture as fix14-n6)
{
  setTestNow(now);
  const ddJob = job('DD1', { jobType: 'Import', actualArrival: '01-Dec-2026', vesselName: 'MV IN', carrierName: 'Maersk', carrierScac: 'MAEU', status: 'discharged', consigneeName: 'Made-up Imports', consigneeId: 'P2', hblNo: 'H5', mblNo: 'M5', podCode: 'AEJEA', containers: [{ id: 'c5', containerNumber: 'MSKU1234565', equipmentType: '40HC' }], charges: [] });
  const tariffs: any[] = [{ id: 'T1', line: 'MAEU', port: 'AEJEA', size: '40', direction: 'Import Demurrage', freeDays: 5, currency: 'INR', slabs: [{ fromDay: 1, toDay: null, ratePerDay: 1000 }] }];
  const fleet = buildActiveFleetContainers(getFleetShipments([ddJob] as any, []), [] as any, tariffs, [], [], []);
  const dd = unbilledLines({ ...base, shipments: [ddJob], invoices: [], vendorBills: [], deliveryOrders: [], fleet, ddTariffs: tariffs }, now);
  const want = ddBoxesToBill(fleet as any[], [ddJob], tariffs, [], { sailings: [], today: now })[0];
  ok('(a) D&D past free time with no D&D invoice = the Boxes to bill list', dd.lines.length === 1 && dd.lines[0].kind === 'dd' && want && dd.lines[0].amountINR === Math.round(want.toBill) && dd.lines[0].containerNumber === 'MSKU1234565', [dd.lines, want?.toBill]);
  ok('(a) counts in the total to bill', dd.toBillINR === Math.round(want?.toBill || 0));
}

// empty company
const empty = unbilledLines({ ...base, shipments: [], invoices: [], vendorBills: [], deliveryOrders: [] }, now);
ok('an empty company: no lines, total 0', empty.lines.length === 0 && empty.toBillINR === 0);
// sorted: biggest first
ok('biggest amount first', r.lines[0].amountINR === Math.max(...r.lines.map(l => l.amountINR)));

{
  // X3: Today, the morning summary and the Owner screen read only what is to bill; the total is the same
  const all = unbilledLines({ ...base, withMargins: true }, now);
  const few = unbilledLines({ ...base, withMargins: true, toBillOnly: true }, now);
  ok('to-bill only: the same "to bill" total and the same to-bill lines', few.toBillINR === all.toBillINR && JSON.stringify(few.lines) === JSON.stringify(all.lines.filter(l => ['dd', 'charges', 'vendor_bill'].includes(l.kind))), { all: all.lines.map(l => l.kind), few: few.lines.map(l => l.kind) });
  ok('to-bill only: no loss or DO lines', few.atRiskINR === 0 && few.lines.every(l => l.kind !== 'loss' && l.kind !== 'do_unpaid'));
}
console.log(`\nFix 15b F2: ${pass} passed, ${fail} failed`);
if (fail > 0) process.exit(1);
