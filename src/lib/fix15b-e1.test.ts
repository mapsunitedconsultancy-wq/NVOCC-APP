/** Fix 15b E1: repeat a job. Run: npx tsx src/lib/fix15b-e1.test.ts */
import { repeatJobDraft, lastJobOfParty, repeatAuditText } from './repeatJob';

let pass = 0, fail = 0; const ok = (n: string, c: boolean, d?: unknown) => { if (c) pass++; else { fail++; console.log('FAIL', n, d === undefined ? '' : JSON.stringify(d)); } };

const job: any = {
  id: 'MF-0007', jobNumber: 'MF-0007', referenceNo: 'REF-7', bookingNo: 'BKG-77', jobType: 'Export', mode: 'Ocean', serviceType: 'FCL', incoterm: 'FOB',
  shipperId: 'P1', shipperName: 'Made-up Exports', consigneeId: 'P2', consigneeName: 'Made-up Buyer', notifyPartyName: 'Made-up Notify', notifyPartyId: 'P3',
  agentId: 'A1', carrierId: 'L1', carrierName: 'Made-up Line', slotOperatorName: 'Slot Co', coloadFromPartyName: '',
  placeOfReceipt: 'Morbi', polCode: 'INMUN', podCode: 'AEJEA', fpodCode: 'AEJEA', placeOfDelivery: 'Dubai',
  vesselName: 'MSC ANNA', voyageNumber: '451W', sailingId: 'S1', etd: '02-Jan-2027', eta: '12-Jan-2027', atd: '02-Jan-2027',
  cyCutoff: '01-Jan-2027 18:00', siCutoff: 'x', vgmCutoff: 'x', docCutoff: 'x',
  cargoDescription: 'Ceramic tiles', hsCode: '690721', packagesCount: 1200, packageType: 'BOXES', grossWeight: 24000, netWeight: 23000, volumeCbm: 50,
  isHazardous: false, marksAndNumbers: 'M&N',
  containers: [
    { containerNumber: 'MSKU1234565', equipmentType: "40'HC", sealNumber: 'S1', grossWeight: 12000, vgmWeight: 15000 },
    { containerNumber: 'MSKU7654321', equipmentType: "40'HC", sealNumber: 'S2' },
    { containerNumber: 'TGHU1234567', equipmentType: "20'GP", sealNumber: 'S3' },
  ],
  charges: [
    { id: 'c1', chargeCode: 'OFT', chargeName: 'Ocean Freight', category: 'Ocean Freight', currency: 'USD', amount: 2000, rate: 84, amountInINR: 168000, billedTo: 'shipper', paymentTerm: 'Prepaid', status: 'invoiced', invoiceId: 'INV-1', basis: 'Per container', quantity: 2, unitRate: 1000 },
    { id: 'c2', chargeCode: 'THC', chargeName: 'THC', category: 'THC', currency: 'INR', amount: 15000, rate: 1, amountInINR: 15000, billedTo: 'shipper', paymentTerm: 'Prepaid', status: 'paid', basis: 'Per shipment', quantity: 1, unitRate: 15000 },
    { id: 'c3', chargeCode: 'OFT', chargeName: 'Ocean Freight (buy)', category: 'Ocean Freight', currency: 'USD', amount: 1700, rate: 84, amountInINR: 142800, billedTo: 'carrier', paymentTerm: 'Prepaid', status: 'pending', isCost: true, basis: 'Per container', quantity: 2, unitRate: 850 },
    { id: 'c4', chargeCode: 'EUR1', chargeName: 'Euro fee', category: 'Misc', currency: 'EUR', amount: 100, rate: 90, amountInINR: 9000, billedTo: 'shipper', paymentTerm: 'Prepaid', status: 'pending', quantity: 1, unitRate: 100 },
  ],
  hblNumber: 'HB-1', mblNumber: 'MB-1', documents: [{ id: 'd' }], events: [{ id: 'e' }], invoices: ['x'], status: 'sailed', statusLabel: 'Sailed', siReceived: true,
};

const d = repeatJobDraft(job, { rateFor: c => (c === 'EUR' ? 92 : 0) });
ok('parties copied', d.shipperId === 'P1' && d.consigneeId === 'P2' && d.notifyPartyName === 'Made-up Notify' && d.carrierId === 'L1' && d.agentId === 'A1');
ok('route copied', d.polCode === 'INMUN' && d.podCode === 'AEJEA' && d.fpodCode === 'AEJEA' && d.placeOfReceipt === 'Morbi' && d.placeOfDelivery === 'Dubai');
ok('cargo, HS and package kind copied', d.cargoDescription === 'Ceramic tiles' && d.hsCode === '690721' && d.packageType === 'BOXES');
ok('job type, mode, service, incoterm copied', d.jobType === 'Export' && d.mode === 'Ocean' && d.serviceType === 'FCL' && d.incoterm === 'FOB');
ok('equipment rows copied as type and count', JSON.stringify(d.equipment) === JSON.stringify([{ type: "40'HC", count: 2 }, { type: "20'GP", count: 1 }]), d.equipment);
ok('freight terms kept on each line', d.charges.every(c => c.paymentTerm === 'Prepaid'));
const keys = Object.keys(d);
for (const k of ['bookingNo', 'referenceNo', 'vesselName', 'voyageNumber', 'sailingId', 'etd', 'eta', 'atd', 'cyCutoff', 'siCutoff', 'vgmCutoff', 'docCutoff', 'grossWeight', 'netWeight', 'volumeCbm', 'packagesCount', 'containers', 'hblNumber', 'mblNumber', 'documents', 'events', 'invoices', 'status', 'statusLabel', 'siReceived', 'marksAndNumbers', 'id', 'jobNumber'])
  ok(`left empty: ${k}`, !keys.includes(k), keys);
ok('no container number or seal anywhere in the draft', !JSON.stringify(d).includes('MSKU') && !JSON.stringify(d).includes('"S1"'));
// charges: sell lines as planned lines, buy from the matching cost line, never an invoice link
ok('sell lines copied (cost lines not added as sell)', d.charges.length === 3 && d.charges.map(c => c.code).join(',') === 'OFT,THC,EUR1', d.charges);
const oft = d.charges[0];
ok('rate, basis and quantity kept', oft.sellRate === 1000 && oft.basis === 'Per container' && oft.quantity === 2 && oft.currency === 'USD');
ok('buy rate taken from the job\'s cost line of the same head', oft.buyRate === 850, oft);
ok('no invoice / status carried', !JSON.stringify(d.charges).includes('INV-1') && !JSON.stringify(d.charges).includes('invoiced'));
const eur = d.charges[2];
ok('a line in another currency is turned into INR at today\'s company rate', eur.currency === 'INR' && eur.sellRate === 9200, eur);
const noRate = repeatJobDraft(job).charges[2];
ok('with no company rate for it, the line keeps its booked INR value', noRate.currency === 'INR' && noRate.sellRate === 9000, noRate);
ok('the draft names where it came from', d.fromJobId === 'MF-0007' && d.fromJobLabel === 'MF-0007');

// last job of a shipper: newest, never a deleted or cancelled one
const jobs: any[] = [
  { id: 'MF-0001', shipperId: 'P1', createdDate: '01-Dec-2026', podName: 'Hamburg' },
  { id: 'MF-0005', shipperId: 'P1', createdDate: '20-Dec-2026', podName: 'Jebel Ali' },
  { id: 'MF-0009', shipperId: 'P1', createdDate: '28-Dec-2026', deletedAt: '2026-12-29', podName: 'X' },
  { id: 'MF-0010', shipperId: 'P1', createdDate: '29-Dec-2026', status: 'cancelled', podName: 'Y' },
  { id: 'MF-0011', shipperId: 'P2', createdDate: '30-Dec-2026' },
];
ok('the newest live job of the shipper is offered', lastJobOfParty('P1', jobs)?.id === 'MF-0005');
ok('a soft-deleted or cancelled job is never offered', !['MF-0009', 'MF-0010'].includes(lastJobOfParty('P1', jobs)?.id));
ok('a party with no job gets nothing', lastJobOfParty('P9', jobs) === null);
ok('the consignee of an import counts too', lastJobOfParty('P2', [{ id: 'I1', consigneeId: 'P2', jobType: 'Import', createdDate: '01-Dec-2026' }])?.id === 'I1');
ok('audit text in plain words', repeatAuditText('MF-0012', 'MF-0007') === 'Job MF-0012 repeated from MF-0007');

console.log(`\nFix 15b E1: ${pass} passed, ${fail} failed`);
if (fail > 0) process.exit(1);
