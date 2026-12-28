/**
 * Fix 13 F: customer daily status report. Run: npx tsx src/lib/fix13-f.test.ts
 */
import { readFileSync } from 'node:fs';
import { badDsrEmails, buildDsrPack, buildDsrRows, buildDsrWorkbook, dsrCustomers, dsrDueToday, dsrFileName, dsrShortText } from './customerDsr';
import { buildCustomerPortalSlice } from './portalDsr';
import { customerWorkspaceFromSlice } from './customerPortalScope';
import { buildJobTracking } from './trackingMilestones';
import { computeDnD } from './ddTariffs';
import { istDayOf } from './dsrFacts';
import { buildZipBlob } from '../utils/xlsxExporter';
import { WORKSPACE_COLLECTION_KEYS } from './workspaceSync';
import { formatDateStandard } from '../utils/systemClock';

let passed = 0; let failed = 0;
const ok = (name: string, cond: unknown, extra?: unknown) => { if (cond) { passed++; console.log(`ok - ${name}`); } else { failed++; console.log(`not ok - ${name}${extra !== undefined ? ` :: ${JSON.stringify(extra)}` : ''}`); } };
const same = (name: string, a: unknown, b: unknown) => ok(name, JSON.stringify(a) === JSON.stringify(b), { got: a, want: b });
const now = new Date('2026-12-28T04:30:00.000Z'); // Monday 10:00 IST
const box = (n: string, extra = {}) => ({ id: `c-${n}`, containerNumber: n, equipmentType: "40'HC", ...extra });
const job = (id: string, x: any): any => ({ id, jobNumber: id, status: 'booked', jobType: 'Export', direction: 'Export', shipperId: 'P1', shipperName: 'Demo Exports', consigneeId: 'P9', polName: 'Mundra', polCode: 'INMUN', podName: 'Jebel Ali', podCode: 'AEJEA', vesselName: 'SAMPLE STAR', voyageNumber: '012W', carrierName: 'Sample Line', containers: [], charges: [], events: [], ...x });
const state: any = {
  shipments: [
    job('J-DEL', { status: 'delivered', etd: '2026-11-01', eta: '2026-11-08' }),
    job('J-IMP', { jobType: 'Import', direction: 'Import', status: 'at_port', shipperId: 'P9', consigneeId: 'P1', polName: 'Jebel Ali', polCode: 'AEJEA', podName: 'Mundra', podCode: 'INMUN', vesselName: 'SAMPLE SUN', voyageNumber: '9E', etd: '2026-12-10', eta: '2026-12-20', actualArrival: '2026-12-20', carrierName: 'MSC', carrierScac: 'MSCU', referenceNo: 'PO-7', containers: [box('MSCU1234566')] }),
    job('J-EXP', { etd: '2026-12-30', eta: '2027-01-05', bookingNo: 'BKG1', shipperInvoiceNo: 'INV-22', containers: [box('CSQU3054383')], buyRateUSD: 700, notes: 'secret margin note', hblNo: 'HBL-1' }),
    job('J-SEA', { status: 'sailed', etd: '2026-12-15', atd: '2026-12-15', eta: '2027-01-10', vesselName: 'SAMPLE MOON', voyageNumber: '1' }),
    job('J-OTHER', { shipperId: 'P2', shipperName: 'Someone else' }), job('J-CAN', { status: 'cancelled' }),
  ],
  sailings: [{ id: 'S1', vesselName: 'SAMPLE STAR', voyageNo: '012W', carrierName: 'Sample Line', polCode: 'INMUN', podCode: 'AEJEA', etd: '2026-12-30', docCutoff: '2026-12-28 17:00', vgmCutoff: '2026-12-29 12:00', cyCutoff: '2026-12-29 18:00', customsCutoff: '2026-12-29 18:00', status: 'SCHEDULED' }],
  hbls: [{ id: 'h1', hblNumber: 'HBL-1', mblNumber: 'MBL-1', shipmentId: 'J-EXP', status: 'Draft', containers: [] }], mbls: [{ id: 'm1', mblNumber: 'MBL-1', linkedHbls: ['HBL-1'], buyRate: 5 }],
  managedContainers: [{ id: 'mc1', containerNumber: 'MSCU1234566', shipmentId: 'J-IMP', currentStage: 'DISCHARGED', stageHistory: [{ stage: 'DISCHARGED', timestamp: '2026-12-20' }], equipmentType: "40'HC" }],
  deliveryOrders: [], arrivalNotices: [], shippingInstructions: [], vgmDeclarations: [], chaJobs: [], dgShipments: [],
  ddTariffs: [{ id: 't', line: 'MSCU', port: 'INMUN', size: '40', direction: 'Import', freeDays: 10, currency: 'INR', slabs: [{ fromDay: 1, toDay: null, ratePerDay: 1000 }] }],
  invoices: [{ id: 'i1', invoiceNumber: 'A1', shipmentId: 'J-IMP', billToPartyId: 'P1', billToPartyName: 'Demo Exports', status: 'Sent', invoiceType: 'Tax Invoice', grandTotal: 5000, balanceDue: 5000, invoiceDate: '2026-12-21', dueDate: '2026-12-31' }, { id: 'i2', invoiceNumber: 'A2', shipmentId: 'J-IMP', billToPartyId: 'P2', billToPartyName: 'Someone else', status: 'Sent', invoiceType: 'Tax Invoice', grandTotal: 9000, balanceDue: 9000, invoiceDate: '2026-12-21' }],
};
const parties = [{ id: 'P1', name: 'Demo Exports Pvt Ltd', dsrFrequency: 'daily', dsrEmails: 'a@example.com, b@example.com', phone: '+91 90000 00001', primaryContactName: 'Desk' }, { id: 'P2', name: 'Someone else', dsrFrequency: 'weekly' }, { id: 'P9', name: 'Buyer' }, { id: 'SELF', name: 'Us', isSelf: true }];
const P1 = { id: 'P1', name: 'Demo Exports' };
const rows = buildDsrRows(P1, state, now);
same('live jobs of this party only, action needed first (delivered, cancelled and other parties are out)', rows.map(r => r.jobId), ['J-EXP', 'J-IMP', 'J-SEA']);
const [exp, imp, sea] = rows;
ok('export before sailing: the SI is pending with today\'s cut-off', exp.pending.some(p => p.key === 'si') && /SI not received \(cut-off 28-Dec-2026 17:00 IST\)/.test(exp.pendingText), exp.pendingText);
same('references and numbers', [exp.customerRef, exp.bookingNo, exp.hblNo, exp.mblNo, exp.vesselVoyage, exp.etd, exp.boxCount, exp.containers], ['INV-22', 'BKG1', 'HBL-1', 'MBL-1', 'SAMPLE STAR 012W', '30-Dec-2026', 1, 'CSQU3054383']);
same('import arrived: 2 free days left, no delivery order yet, this party\'s invoice only', [imp.freeDaysLeft, imp.freeText, imp.doStatus, imp.openInvoiceINR, imp.eta], [2, '2 days left', 'Not issued', 5000, 'Arrived 20-Dec-2026']);
ok('... pending names the delivery order', /Delivery order not issued yet/.test(imp.pendingText), imp.pendingText);
same('sailed job shows the real sailing date', [sea.etd, sea.sailed, sea.pendingText], ['Sailed 15-Dec-2026', true, 'Nothing']);
for (const r of rows) { const j = state.shipments.find((x: any) => x.id === r.jobId); ok(`${r.jobId}: status is the tracking status`, r.statusLabel === buildJobTracking(j, { hbls: state.hbls, vgms: [], sailings: state.sailings, containers: state.managedContainers, deliveryOrders: [], today: now }).statusLabel); }
{
  const later = new Date('2027-01-05T04:30:00.000Z'); const r = buildDsrRows(P1, state, later).find(x => x.jobId === 'J-IMP')!;
  const dd = computeDnD('J-IMP', { shipments: state.shipments, managedContainers: state.managedContainers, companyTariffs: state.ddTariffs, sailings: state.sailings, containerNumber: 'MSCU1234566', today: istDayOf(later) });
  ok('free days and D&D are Container Control\'s own numbers', r.freeDaysLeft === -dd.chargeableDays && dd.chargeableDays > 0 && r.accruedINR === Math.round(dd.accruedChargesINR) && dd.accruedChargesINR > 0 && r.urgent === 0, { r: [r.freeDaysLeft, r.accruedINR], dd: [dd.chargeableDays, dd.accruedChargesINR] });
  const noRate = buildDsrRows(P1, { ...state, ddTariffs: [], shipments: state.shipments.map((j: any) => ({ ...j, carrierScac: 'ZZZZ', carrierName: 'Unknown' })) }, now).find(x => x.jobId === 'J-IMP')!;
  same('no D&D rate set: "—", not "0 days left"', [noRate.freeText, noRate.freeDaysLeft, noRate.accruedINR], ['—', null, null]);
  ok('... "over by" in words', /^Free time over by \d+ days$/.test(r.freeText), r.freeText);
}
{
  const shared = { ...state, hbls: [{ ...state.hbls[0], shipperName: 'DEMO EXPORTS PVT. LTD.' }, { id: 'h2', hblNumber: 'HBL-OTHER', shipmentId: 'J-EXP', shipperName: 'Rival Traders', status: 'Draft', containers: [] }] };
  same('a shared (LCL) job shows only this customer\'s own HBL', [buildDsrRows({ id: 'P1', name: 'Demo Exports Pvt Ltd' }, shared, now)[0].hblNo, buildDsrRows({ id: 'P1', name: 'Nobody' }, shared, now)[0].hblNo], ['HBL-1', 'HBL-1']);
}
// ── the portal ──
{
  const slice: any = buildCustomerPortalSlice(state, 'P1', { today: now });
  const ws: any = customerWorkspaceFromSlice(slice, WORKSPACE_COLLECTION_KEYS);
  const mine = buildDsrRows(P1, { ...ws, facts: slice.dsr, forCustomer: true }, now);
  const plain = (r: any) => ({ ...r, accruedINR: null });
  same('the portal builds the same rows from the customer\'s own data (without the staff-only amount)', mine.map(plain), rows.map(plain));
  ok('the slice carries no records behind the facts and no amounts', !('vgmDeclarations' in slice) && !('chaJobs' in slice) && !('ddTariffs' in slice) && Object.values(slice.dsr).every((f: any) => Object.keys(f).sort().join() === 'freeDaysLeft,freeText,pending') && !/700|secret margin|"rate|INR|₹|P2|Someone/.test(JSON.stringify(slice.dsr)) && !/secret margin|buyRate/.test(JSON.stringify(slice.shipments)));
  ok('no facts from an older server: "—", never a guess', buildDsrRows(P1, { ...ws, facts: {}, forCustomer: true }, now).every(r => r.pendingText === '—' && r.freeText === '—'));
  const fn = readFileSync('supabase/functions/customer-portal/index.ts', 'utf8');
  ok('the portal function sends the whole slice (the facts too)', /const slice = buildCustomerPortalSlice\(snap, partyId\);[\s\S]{0,40}return json\(\{\s*\.\.\.slice/.test(fn));
  const customerFile = new TextDecoder().decode(buildDsrWorkbook(mine, { name: 'Sample NVOCC' }, P1, now, { forCustomer: true }));
  ok('the portal file has no D&D amount column', !customerFile.includes('D&amp;D so far') && customerFile.includes('Open invoices (INR)'));
}
// ── Excel ──
{
  const bytes = buildDsrWorkbook(rows, { name: 'Sample NVOCC' }, P1, now); const text = new TextDecoder().decode(bytes);
  ok('a real .xlsx: zip signature, sheet inside, header frozen', bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 3 && bytes[3] === 4 && text.includes('xl/worksheets/sheet1.xml') && /ySplit="4"[^>]*state="frozen"/.test(text));
  ok('title, date and one line per job', text.includes('DSR Demo Exports 28-Dec-2026') && ['J-EXP', 'J-IMP', 'J-SEA'].every(x => text.includes(x)) && !text.includes('J-DEL'));
  same('file name', dsrFileName('Demo Exports Pvt. Ltd', now), 'DSR_Demo_Exports_Pvt_Ltd_2026-12-28.xlsx');
  ok('the zip of all files', buildZipBlob([{ name: 'a.xlsx', data: bytes }, { name: 'b.xlsx', data: bytes }]).size > bytes.length * 2);
}
// ── messages and "Prepare all" ──
{
  const pack = buildDsrPack(parties[0], state, now, { name: 'Sample NVOCC' });
  ok('WhatsApp text: counts, the cut-off, and the Excel by email', /3 jobs: 1 sailed, 1 SI pending \(cut-off today 17:00\)/.test(pack.waText) && /1 arrived/.test(pack.waText) && /Excel sent by email/.test(pack.waText), pack.waText);
  ok('email: DSR addresses, subject, key points', pack.to === 'a@example.com,b@example.com' && pack.subject === 'Daily status report 28-Dec-2026 – Sample NVOCC' && /SI not received/.test(pack.emailBody) && /sailed on 15-Dec-2026/.test(pack.emailBody) && pack.mailLink.startsWith('mailto:'), pack.emailBody);
  ok('nothing to say is said plainly', dsrShortText([], now) === '0 jobs: all on schedule');
  same('daily every day, weekly on Monday only, off by default', [parties.map(p => dsrDueToday(p, now)), parties.map(p => dsrDueToday(p, new Date('2026-12-29T04:30:00Z')))], [[true, true, false, false], [true, false, false, false]]);
  ok('Monday starts at midnight India time', dsrDueToday(parties[1], new Date('2026-12-27T19:00:00Z')) && !dsrDueToday(parties[1], new Date('2026-12-28T19:00:00Z')));
  same('customers with live jobs and how many', dsrCustomers(parties, state, now).map(c => [c.party.id, c.jobs]), [['P9', 5 - 1], ['P1', 3], ['P2', 1]]);
  same('a wrong address is named', badDsrEmails('a@b.com, wrong, c@d.in'), ['wrong']);
}
{
  const many = { ...state, shipments: Array.from({ length: 500 }, (_, i) => ({ ...state.shipments[2], id: `B${i}`, jobNumber: `B${i}`, shipperId: `Q${i % 50}` })) };
  const t0 = performance.now(); const cs = dsrCustomers(Array.from({ length: 50 }, (_, i) => ({ id: `Q${i}`, name: `Q${i}` })), many, now); const t1 = performance.now(); buildDsrRows({ id: 'Q1' }, many, now); const t2 = performance.now();
  ok(`500 jobs: the list in ${Math.round(t1 - t0)} ms, one customer in ${Math.round(t2 - t1)} ms (under 1 s)`, cs.length === 50 && t2 - t0 < 1000);
}
ok('today is India\'s day', formatDateStandard(istDayOf(new Date('2026-12-28T19:00:00Z'))) === '29-Dec-2026');
console.log(`\n${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
