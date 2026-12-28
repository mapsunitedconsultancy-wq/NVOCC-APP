/**
 * Fix 13 D: Booking confirmation and CSN print. Run: npx tsx src/lib/fix13-d.test.ts
 */
import { DEFAULT_BOOKING_NOTES, bookingConfirmationView, bookingEmailContext, bookingFreeDays, bookingWhatsAppNumber, bookingWhatsAppText, cutoffsLine } from './bookingConfirmation';
import { CSN_PRINT_MARK, csnPrintModel } from './csnPrintModel';
import { csnRecordFor } from './csnPack';
import { buildCutoffBoard, cutoffText } from './cutoffBoard';
import { computeDnD } from './ddTariffs';
import { buildEmailDraft } from './messagingAdapter';
import { missingFirmFieldsFor } from './tenantPrintGate';

let passed = 0; let failed = 0;
const ok = (name: string, cond: unknown, extra?: unknown) => { if (cond) { passed++; console.log(`ok - ${name}`); } else { failed++; console.log(`not ok - ${name}${extra !== undefined ? ` :: ${JSON.stringify(extra)}` : ''}`); } };
const same = (name: string, a: unknown, b: unknown) => ok(name, JSON.stringify(a) === JSON.stringify(b), { got: a, want: b });

const NOW = new Date('2027-01-18T10:00:00+05:30');
const job: any = {
  id: 'DEMO-J1', referenceNo: 'DEMO-1', jobType: 'Export', direction: 'EXPORT', status: 'booked', bookingNo: 'SMPL1', bookingDate: '15-Jan-2027', createdDate: '14-Jan-2027', carrierName: 'Sample Line', transitDays: 30,
  shipperId: 'P1', shipperName: 'DEMO EXPORTS PVT LTD', shipperAddress: 'Plot 1, Sample Estate', polCode: 'INMUN', polName: 'Mundra', podCode: 'AEJEA', podName: 'Jebel Ali', placeOfReceipt: 'Mundra',
  vesselName: 'SAMPLE STAR', voyageNumber: '012W', etd: '22-Jan-2027', eta: '27-Jan-2027', cargoDescription: 'CERAMIC TILES', hsCode: '690721', emptyPickupDepot: 'Sample Depot', emptyPickupValidTill: '2027-01-19',
  siCutoff: '19-Jan-2027 10:00', containers: [{ equipmentType: "40'HC", containerNumber: 'DEMU1002003' }, { equipmentType: "40'HC" }, { equipmentType: "20'GP" }],
};
const sailing: any = { id: 'S1', vesselName: 'SAMPLE STAR', voyageNo: '012W', carrierName: 'Sample Line', polCode: 'INMUN', podCode: 'AEJEA', etd: '22-Jan-2027', eta: '27-Jan-2027', docCutoff: '20-Jan-2027 18:00', vgmCutoff: '2027-01-20T21:00', cyCutoff: '20-Jan-2027 23:00', customsCutoff: '', status: 'OPEN', hblIds: [] };
const parties: any[] = [{ id: 'P1', name: 'Demo Exports Pvt Ltd', type: 'Shipper', email: 'docs@example.com', phone: '9000000001', whatsapp: '9000000002' }];
const st = { sailings: [sailing], managedContainers: [], ddTariffs: [], parties, firm: {}, userName: 'Asha Demo', now: NOW };
const m = bookingConfirmationView(job, st);
const cut = (x: typeof m) => Object.fromEntries(x.cutoffs.map(c => [c.label, c.text]));

// ── cut-offs ──
same('cut-offs come from the vessel, in India time; one that is not set prints a dash', cut(m), { SI: '20-Jan-2027 18:00 IST', VGM: '20-Jan-2027 21:00 IST', 'Gate-in': '20-Jan-2027 23:00 IST', Customs: '—' });
const boardJob = buildCutoffBoard({ shipments: [job], sailings: [sailing], hbls: [], shippingInstructions: [], vgms: [], chaJobs: [], dgShipments: [], managedContainers: [], communications: [], cutoffSettings: {} } as any, NOW)[0];
ok('... the same words as the cut-off board', boardJob.cutoffs.every(c => c.text === (cut(m)[c.label] === '—' ? 'Cut-off not set' : cut(m)[c.label])), boardJob.cutoffs);
same('a job with no vessel record uses its own SI cut-off', cut(bookingConfirmationView(job, { ...st, sailings: [] })).SI, cutoffText(job.siCutoff));
// ── the rest ──
same('containers are counted by size', m.equipment, [{ type: "40'HC", count: 2, boxes: 'DEMU1002003' }, { type: "20'GP", count: 1, boxes: '' }]);
same('transit days come from the two dates, not the fixed 30', m.transit, '5 days');
same('dates print DD-MMM-YYYY', [m.etd, m.eta, m.bookingDate, m.emptyValidTill], ['22-Jan-2027', '27-Jan-2027', '15-Jan-2027', '19-Jan-2027']);
const bare = bookingConfirmationView({ id: 'DEMO-J2', jobType: 'Export', containers: [] } as any, { ...st, sailings: [], parties: [] });
ok('missing values print a dash, never a guess', [bare.bookingNo, bare.bookingDate, bare.vesselVoyage, bare.etd, bare.eta, bare.transit, bare.pol, bare.pod, bare.fpod, bare.commodity, bare.hsCode, bare.emptyDepot, bare.emptyValidTill, bare.gateInTerminal, bare.freeDaysPod, bare.remarks, ...bare.cutoffs.map(c => c.text)].every(v => v === '—'), bare);
ok('no "undefined" anywhere', !/undefined|null|NaN/.test(JSON.stringify(bare)));
ok('hazardous cargo is written with its UN number', bookingConfirmationView({ ...job, isHazardous: true, unNumber: 'UN 1263', dgClass: '3' }, st).hazardous === 'Hazardous · UN 1263 · Class 3');
same('the standard note prints until the company writes its own', [m.notes, bookingConfirmationView(job, { ...st, firm: { bookingConfirmationNotes: ' Our words. ' } }).notes], [DEFAULT_BOOKING_NOTES, 'Our words.']);
ok('the foot says when and by whom', m.generatedLine === 'Generated on 18 Jan 2027 10:00 IST by Asha Demo', m.generatedLine);
// ── free days: Container Control's own figure ──
{
  const tariff: any = { id: 'T', line: 'Sample Line', port: 'INMUN', equipment: 'ALL', direction: 'Export Detention', freeDays: 9, slabs: [{ fromDay: 1, toDay: null, ratePerDay: 1000 }], currency: 'INR' };
  const cc = (j: any, extra: any = {}) => computeDnD(j.id, { shipments: [j], managedContainers: [], companyTariffs: [tariff], sailings: [sailing], today: NOW, ...extra });
  const s2 = { ...st, ddTariffs: [tariff] };
  const plain = cc(job); ok('export, nothing typed: loading-port days are Container Control\'s', bookingFreeDays(job, s2).pol === (plain.freeDaysSource === 'none' ? '—' : `${plain.freeDays} days`), { got: bookingFreeDays(job, s2), plain: plain.freeDaysText });
  const line = { ...job, freeDaysPol: 6, freeDaysQty: 14, freeDaysType: 'DETENTION_AT_DESTINATION' };
  same('days written on the line\'s booking print at each end', bookingFreeDays(line, s2), { pol: '6 days', pod: '14 days' });
  ok('... and Container Control now uses the same loading-port days for that job', cc(line).freeDays === 6 && cc(line).freeDaysSource === 'booking');
  const old = { ...job, freeDaysQty: 14 };
  ok('a job without them is worked out exactly as before', cc(old).freeDays === 14);
  const imp = { ...job, id: 'DEMO-J3', jobType: 'Import', direction: 'IMPORT', freeDaysQty: 7, polCode: 'CNSHA', podCode: 'INMUN' };
  ok('import: discharge-port days are Container Control\'s', bookingFreeDays(imp, s2).pod === `${cc(imp).freeDays} days` && cc(imp).freeDays === 7);
  const box: any = { id: 'M', shipmentId: 'DEMO-J3', containerNumber: 'DEMU1002003', freeTimeDays: 11, freeTimeDaysManual: true };
  ok('... also when the days were typed on the container', bookingFreeDays(imp, { ...s2, managedContainers: [box] }).pod === '11 days' && cc(imp, { managedContainers: [box] }).freeDays === 11);
}
// ── email and WhatsApp ──
{
  const mail = buildEmailDraft('booking_confirmation', { ...bookingEmailContext(job, m, parties), fromName: 'Demo Freight', signature: '' });
  same('email subject', mail.subject, 'Booking confirmation SMPL1 / SAMPLE STAR 012W');
  ok('email to the shipper with every cut-off', mail.to === 'docs@example.com' && mail.body.includes('- SI: 20-Jan-2027 18:00 IST') && mail.body.includes('- Customs: —') && mail.body.includes('2 x 40\'HC'), mail);
  const wa = bookingWhatsAppText(job, m, []);
  ok('WhatsApp uses the company\'s booking template with the cut-offs added', wa.startsWith('Dear DEMO EXPORTS PVT LTD, your shipment DEMO-J1 has been booked with Sample Line on vessel SAMPLE STAR 012W.') && wa.includes('Cut-offs: SI 20-Jan-2027 18:00 IST; VGM 20-Jan-2027 21:00 IST; Gate-in 20-Jan-2027 23:00 IST') && !/\[missing|\{/.test(wa), wa);
  ok('no cut-off known: no empty "Cut-offs:" line', !bookingWhatsAppText(job, bare, []).includes('Cut-offs') && cutoffsLine(bare) === '');
  ok('a template that places {cutoffs} itself is not given a second line', (t => (t.match(/18:00/g) || []).length === 1)(bookingWhatsAppText(job, m, [{ id: 't1', title: 'B', cat: 'Status', language: 'English', text: 'Hi {party}: {cutoffs}' } as any])));
  same('the WhatsApp number is the party\'s, else blank', [bookingWhatsAppNumber(job, parties), bookingWhatsAppNumber(job, [])], ['9000000002', '']);
  ok('a firm without name, GSTIN or address cannot send one', missingFirmFieldsFor('BOOKING_CONFIRMATION', {} as any).length === 3);
}
// ── CSN ──
{
  const hbl = (n: string, extra: any = {}): any => ({ id: n, hblNumber: n, mblNumber: 'SMPLMBL1', shipmentId: 'DEMO-J3', consigneeText: 'DEMO IMPORTS\nSample Road', containerAndSeals: 'MSKU1234565', grossWeightKg: 25000, hsCodes: ['690721'], csn: { consigneeIec: '', mblDate: '2027-01-10' }, ...extra });
  const hbls = [hbl('DEMO-H1'), hbl('DEMO-H2', { csn: { consigneeIec: 'SAMPLEIEC' } }), hbl('DEMO-H3', { deletedAt: '2027-01-01' })];
  const c = csnPrintModel(hbls, [], { voyage: 'SAMPLE STAR 012W' });
  same('one page per live House B/L', c.pages.map(p => p.hblNumber), ['DEMO-H1', 'DEMO-H2']);
  ok('every value is csnRecordFor\'s', c.pages.every((p, i) => JSON.stringify(p.record) === JSON.stringify(csnRecordFor(hbls[i]))) && c.pages[0].rows.find(r => r.label === 'Gross weight (kg)')!.value === '25,000');
  ok('a blank field prints a dash; a date DD-MMM-YYYY', c.pages[0].rows.find(r => r.label === 'Consignee IEC')!.value === '—' && c.pages[0].rows.find(r => r.label === 'Master B/L date')!.value === '10-Jan-2027');
  ok('the missing IEC is listed to fix', c.pages[0].toFix.some(t => /IEC/.test(t)) && c.pages[1].toFix.length === 0);
  ok('the total and the DRAFT mark', c.totalKg === 50000 && CSN_PRINT_MARK === 'DRAFT reference copy: not a filing. Confirm the field list with your customs broker.');
}
console.log(`\n${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
