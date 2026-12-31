/** Fix 15b S1: the ONE next step of a job, and its green / amber / red dot. Run: npx tsx src/lib/fix15b-s1.test.ts */
import { nextStepFor, nextStepReader, jobStatusDot, nextStepLine, type NextStepState } from './nextStep';

let pass = 0, fail = 0; const ok = (n: string, c: boolean, d?: unknown) => { if (c) pass++; else { fail++; console.log('FAIL', n, d === undefined ? '' : JSON.stringify(d)); } };

// 02-Jan-2027 12:00 IST
const NOW = new Date('2027-01-02T06:30:00Z');
const HOUR = 3600000;
const sailing = { id: 'SL1', vesselName: 'MSC ANNA', voyageNo: '451W', etd: '2027-01-05', docCutoff: '2027-01-03 17:00', vgmCutoff: '2027-01-04 12:00', cyCutoff: '2027-01-04 18:00', customsCutoff: '2027-01-04 16:00', status: 'OPEN' };
const box = { containerNumber: 'MSCU7712343', equipmentType: "40'HC", sealNumber: '' };
const exportJob = (o: Record<string, any> = {}) => ({
  id: 'MF-0001', jobType: 'Export', status: 'booked', bookingNo: 'BK1', sailingId: 'SL1', vesselName: 'MSC ANNA', voyageNumber: '451W',
  etd: '2027-01-05', eta: '2027-01-20', siCutoff: '2027-01-09 17:00', containers: [box], shipperId: 'P1', shipperName: 'Made-up Exports', ...o,
});
const base = (o: Partial<NextStepState> = {}): NextStepState => ({ shipments: [], sailings: [sailing as any], hbls: [], mbls: [], shippingInstructions: [], vgms: [], chaJobs: [], managedContainers: [], invoices: [], deliveryOrders: [], arrivalNotices: [], ...o });
const step = (job: any, st: NextStepState, now = NOW) => nextStepFor(job, { ...st, shipments: [job, ...(st.shipments || [])] }, now);

// ── Export: every step, in order ──
let job: any = exportJob({ bookingNo: '' });
let st = base();
ok('E booking number first', step(job, st)?.key === 'booking', step(job, st));
job = exportJob({ sailingId: '', vesselName: '' });
ok('E then the sailing link', step(job, st)?.key === 'sailing', step(job, st));
job = exportJob();
let s1 = step(job, st)!;
ok('E then the SI', s1.key === 'si' && /SI/.test(s1.label), s1);
ok('E cut-offs come from the sailing (03-Jan 17:00), not the job copy (09-Jan)', s1.dueAt === new Date('2027-01-03T11:30:00Z').getTime(), s1.dueAt && new Date(s1.dueAt));
ok('E SI due in about a day: not late, amber dot', !s1.late && jobStatusDot(s1, NOW) === 'amber');
ok('E the SI step opens the SI screen', s1.openView === 'shipping_instructions');
ok('E the line reads "Get the SI — due 03-Jan-2027 17:00 IST (in 1 d 5 h)"', /due 03-Jan-2027 17:00 IST \(in 1 d 5 h\)/.test(nextStepLine(s1, NOW)), nextStepLine(s1, NOW));
const late = step(job, st, new Date('2027-01-03T13:00:00Z'))!;
ok('E past the SI cut-off: late, red dot, "late by"', late.key === 'si' && late.late && jobStatusDot(late, new Date('2027-01-03T13:00:00Z')) === 'red' && /late by/.test(nextStepLine(late, new Date('2027-01-03T13:00:00Z'))), nextStepLine(late, new Date('2027-01-03T13:00:00Z')));
st = base({ shippingInstructions: [{ id: 'SI1', matchedShipmentId: 'MF-0001', status: 'Parsed' } as any] });
s1 = step(job, st)!;
ok('E then the VGM', s1.key === 'vgm' && s1.openView === 'vgm' && s1.openParam === 'MF-0001', s1);
st = { ...st, vgms: [{ id: 'V1', shipmentId: 'MF-0001', containerNumber: 'MSCU7712343', status: 'Acknowledged' }] };
s1 = step(job, st)!;
ok('E then shipping bill + LEO', s1.key === 'sb', s1);
job = exportJob({ shippingBillNo: '1234567', shippingBillDate: '2027-01-01', leoDate: '2027-01-02' });
s1 = step(job, st)!;
ok('E then the gate-in', s1.key === 'gate' && s1.openView === 'container_control', s1);
job = exportJob({ shippingBillNo: '1234567', leoDate: '2027-01-02', portGateInDate: '2027-01-02' });
ok('E then the HBL draft', step(job, st)?.key === 'hbl_draft', step(job, st));
ok('E document differences come before the draft goes to the line', (() => { const x = step(job, { ...st, docDifferences: { 'MF-0001': 2 } }); return x?.key === 'doc_check' && x.label === 'Fix 2 differences before the draft goes to the line' && x.openTab === 'doccheck'; })(), step(job, { ...st, docDifferences: { 'MF-0001': 2 } }));
st = { ...st, hbls: [{ id: 'H1', hblNumber: 'MFHBL001', shipmentId: 'MF-0001', status: 'Draft' } as any] };
s1 = step(job, st)!;
ok('E then issue the HBL (opens that HBL)', s1.key === 'hbl_issue' && s1.openView === 'hbl' && s1.openParam === 'H1' && s1.recordId === 'H1', s1);
st = { ...st, hbls: [{ id: 'H1', hblNumber: 'MFHBL001', shipmentId: 'MF-0001', status: 'Issued' } as any] };
s1 = step(job, st)!;
ok('E before ETD: "mark sailed" waits for the ETD, not late', s1.key === 'mark_sailed' && !s1.late && s1.action === undefined, s1);
const afterEtd = new Date('2027-01-06T06:30:00Z');
s1 = step(job, st, afterEtd)!;
ok('E ETD passed: Mark sailed with the one-tap action', s1.key === 'mark_sailed' && s1.action === 'mark_sailed', s1);
job = exportJob({ status: 'sailed', shippingBillNo: '1234567', leoDate: '2027-01-02', portGateInDate: '2027-01-02', atd: '2027-01-05' });
ok('E sailed: then the MBL', step(job, st, afterEtd)?.key === 'mbl', step(job, st, afterEtd));
ok('E a sailed job is never asked for the SI / VGM / cut-offs again', !['si', 'vgm', 'sb', 'gate'].includes(String(step(job, base(), afterEtd)?.key)));
job = { ...job, mblNo: 'MEDU1234567' };
s1 = step(job, st, afterEtd)!;
ok('E then the sales invoice (opens the invoice form for this job)', s1.key === 'invoice' && s1.action === 'invoice_draft' && s1.recordId === 'MF-0001', s1);
const inv = { id: 'I1', invoiceNumber: 'MF/INV/001', shipmentId: 'MF-0001', status: 'Issued', invoiceType: 'Tax Invoice', balanceDue: 1000, totalAmount: 1000, dueDate: '2027-01-20' };
st = { ...st, invoices: [inv as any] };
s1 = step(job, st, afterEtd)!;
ok('E then the payment, not late before the due date', s1.key === 'payment' && !s1.late && s1.openView === 'invoicing' && s1.openParam === 'I1', s1);
s1 = step(job, st, new Date('2027-01-25T06:30:00Z'))!;
ok('E an overdue payment is late', s1.key === 'payment' && s1.late, s1);
ok('E a Draft invoice is not "raised"', step(job, { ...st, invoices: [{ ...inv, status: 'Draft' } as any] }, afterEtd)?.key === 'invoice');
ok('E a cancelled invoice is not "raised"', step(job, { ...st, invoices: [{ ...inv, status: 'Cancelled' } as any] }, afterEtd)?.key === 'invoice');
ok('E paid: the job is done (null)', step(job, { ...st, invoices: [{ ...inv, status: 'Paid', balanceDue: 0 } as any] }, afterEtd) === null);

// ── Closed, cancelled, deleted ──
ok('cancelled job: null', step(exportJob({ status: 'cancelled' }), base()) === null);
ok('deleted job: null', step(exportJob({ deletedAt: '2027-01-01' }), base()) === null);
ok('no job: null', nextStepFor(null as any, base(), NOW) === null);

// ── Import: every step, in order ──
const impJob = (o: Record<string, any> = {}) => ({ id: 'MF-0100', jobType: 'Import', status: 'sailed', bookingNo: 'BK9', vesselName: 'MAERSK ONE', voyageNumber: '012E', etd: '2026-12-20', eta: '2027-01-04', containers: [{ containerNumber: 'MSKU1234565', equipmentType: "20'GP" }], consigneeId: 'P2', consigneeName: 'Made-up Imports', ...o });
let ij: any = impJob();
let ist = base({ hbls: [{ id: 'H9', hblNumber: 'MFHBL900', shipmentId: 'MF-0100', status: 'Issued' } as any] });
let s2 = step(ij, ist)!;
ok('I arrival notice first', s2.key === 'arrival_notice' && s2.openView === 'arrival_notices', s2);
ist = { ...ist, arrivalNotices: [{ id: 'AN1', hblNumber: 'MFHBL900', status: 'SENT' } as any] };
s2 = step(ij, ist)!;
ok('I then the CSN (due ETA - 72 h = 01-Jan: late)', s2.key === 'csn' && s2.late && s2.openParam === 'H9', s2);
ist = { ...ist, hbls: [{ id: 'H9', hblNumber: 'MFHBL900', shipmentId: 'MF-0100', status: 'Issued', csn: { pcin: 'PC1', filedDate: '2026-12-30' } } as any] };
s2 = step(ij, ist)!;
ok('I before ETA: mark arrived waits', s2.key === 'mark_arrived' && s2.action === undefined, s2);
const afterEta = new Date('2027-01-05T06:30:00Z');
s2 = step(ij, ist, afterEta)!;
ok('I ETA passed: Mark arrived with the one-tap action', s2.key === 'mark_arrived' && s2.action === 'mark_arrived', s2);
ij = impJob({ status: 'discharged', actualArrival: '2027-01-04' });
s2 = step(ij, ist, afterEta)!;
ok('I then the invoice', s2.key === 'invoice', s2);
const iinv = { id: 'I9', invoiceNumber: 'MF/INV/009', shipmentId: 'MF-0100', status: 'Issued', invoiceType: 'Tax Invoice', balanceDue: 500, totalAmount: 500, dueDate: '2027-01-10' };
ist = { ...ist, invoices: [iinv as any] };
ok('I then the payment', step(ij, ist, afterEta)?.key === 'payment');
ist = { ...ist, invoices: [{ ...iinv, status: 'Paid', balanceDue: 0 } as any] };
s2 = step(ij, ist, afterEta)!;
ok('I then issue the DO', s2.key === 'do' && /Issue the DO/.test(s2.label), s2);
ist = { ...ist, deliveryOrders: [{ id: 'DO1', doNumber: 'MFDO1', shipmentId: 'MF-0100', status: 'Issued', paymentCleared: false } as any] };
s2 = step(ij, ist, afterEta)!;
ok('I a DO waiting for release: "Release the DO" opens it', s2.key === 'do' && /Release the DO/.test(s2.label) && s2.openParam === 'DO1', s2);
ist = { ...ist, deliveryOrders: [{ id: 'DO1', doNumber: 'MFDO1', shipmentId: 'MF-0100', status: 'Issued', paymentCleared: true } as any] };
const mc = (stage: string) => ({ id: 'C1', containerNumber: 'MSKU1234565', shipmentId: 'MF-0100', direction: 'Import', currentStage: stage, equipmentType: "20'GP", stageHistory: [{ stage: 'DISCHARGED', date: '2027-01-04' }], carrierName: 'Maersk', carrierScac: 'MAEU', freeTimeDays: 7 });
s2 = step(ij, { ...ist, managedContainers: [mc('DISCHARGED') as any] }, afterEta)!;
ok('I then the gate-out of the box', s2.key === 'gate_out' && s2.openView === 'container_control' && s2.openParam === 'open:MF-0100|MSKU1234565', s2);
s2 = step(ij, { ...ist, managedContainers: [mc('GATED OUT') as any] }, afterEta)!;
ok('I then the empty return, due by the end of free time', s2.key === 'empty_return' && typeof s2.dueAt === 'number', s2);
ok('I empty returned: done (null)', step(ij, { ...ist, managedContainers: [mc('EMPTY RETURNED') as any] }, afterEta) === null);

// ── The dot ──
const at = (h: number) => ({ key: 'si', label: 'x', late: h < 0, dueAt: NOW.getTime() + h * HOUR, openView: 'x', recordId: 'x' }) as any;
ok('dot: nothing due in 48 h is green', jobStatusDot(at(72), NOW) === 'green' && jobStatusDot(null, NOW) === 'green');
ok('dot: due within 48 h is amber', jobStatusDot(at(47), NOW) === 'amber');
ok('dot: late is red', jobStatusDot(at(-1), NOW) === 'red');
ok('dot: no due date is green', jobStatusDot({ ...at(1), dueAt: null }, NOW) === 'green');

// ── One pass for many jobs: the reader indexes once and agrees with nextStepFor ──
const many = Array.from({ length: 1000 }, (_, i) => exportJob({ id: `MF-${i}`, bookingNo: i % 3 ? `BK${i}` : '' }));
const t0 = Date.now();
const read = nextStepReader(base({ shipments: many as any[] }), NOW);
const steps = many.map(read);
const ms = Date.now() - t0;
ok('1,000 jobs in one pass well under a second', ms < 1000, ms);
ok('the reader gives the same answer as nextStepFor', steps[1]?.key === nextStepFor(many[1] as any, base({ shipments: many as any[] }), NOW)?.key && steps[0]?.key === 'booking');

console.log(`\nFix 15b S1: ${pass} passed, ${fail} failed`);
if (fail > 0) process.exit(1);
