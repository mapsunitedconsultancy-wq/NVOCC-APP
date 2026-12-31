/** Fix 15b F3: bulk actions on one vessel. Run: npx tsx src/lib/fix15b-f3.test.ts */
import { paidDosForJobs, noticeDraftsForJobs, bulkJobsText } from './vesselBulk';

let pass = 0, fail = 0; const ok = (n: string, c: boolean, d?: unknown) => { if (c) pass++; else { fail++; console.log('FAIL', n, d === undefined ? '' : JSON.stringify(d)); } };

const inv = (job: string, balance: number, status = balance > 0 ? 'Issued' : 'Paid') => ({ id: `I-${job}`, invoiceNumber: `INV-${job}`, shipmentId: job, status, invoiceType: 'Tax Invoice', balanceDue: balance, totalAmount: 1000 });
const dos = [
  { id: 'D1', doNumber: 'DO-1', shipmentId: 'MF-1', blNumber: 'HB1', status: 'Pending Charges', paymentCleared: false },
  { id: 'D2', doNumber: 'DO-2', shipmentId: 'MF-2', blNumber: 'HB2', status: 'Pending Charges', paymentCleared: false },
  { id: 'D3', doNumber: 'DO-3', shipmentId: 'MF-3', blNumber: 'HB3', status: 'Pending Charges', paymentCleared: false },
  { id: 'D4', doNumber: 'DO-4', shipmentId: 'MF-4', blNumber: 'HB4', status: 'Issued', paymentCleared: true },
  { id: 'D9', doNumber: 'DO-9', shipmentId: 'MF-9', blNumber: 'HB9', status: 'Pending Charges', paymentCleared: false },
  { id: 'DX', doNumber: 'DO-X', shipmentId: 'MF-1', blNumber: 'HB1', status: 'Cancelled', paymentCleared: false },
];
const hbls = ['HB1', 'HB2', 'HB3', 'HB4', 'HB9'].map((n, i) => ({ id: `H${i}`, hblNumber: n, shipmentId: `MF-${n.slice(2)}`, status: n === 'HB3' ? 'Issued' : 'Surrendered' }));
const invoices = [inv('MF-1', 0), inv('MF-2', 500), inv('MF-3', 0), inv('MF-4', 0), inv('MF-9', 0)];
const r = paidDosForJobs(['MF-1', 'MF-2', 'MF-3', 'MF-4', 'MF-5'], { deliveryOrders: dos, invoices, hbls });
ok('only the fully paid, surrendered DO is released', JSON.stringify(r.eligible.map(x => x.doId)) === '["D1"]', r);
ok('an unpaid job is skipped with the reason shown', r.skipped.some(x => x.jobId === 'MF-2' && /not fully paid/.test(x.reason)), r.skipped);
ok('an HBL not surrendered is skipped with the reason', r.skipped.some(x => x.jobId === 'MF-3' && /surrender/i.test(x.reason)), r.skipped);
ok('a DO already released is not touched again', !r.eligible.some(x => x.doId === 'D4') && r.skipped.some(x => x.jobId === 'MF-4' && /already released/.test(x.reason)));
ok('a job with no DO is named', r.skipped.some(x => x.jobId === 'MF-5' && /No DO/.test(x.reason)));
ok('a job of another vessel is never included', !r.eligible.some(x => x.jobId === 'MF-9') && !r.skipped.some(x => x.jobId === 'MF-9'));
ok('a cancelled DO is ignored', !r.eligible.some(x => x.doId === 'DX'));
ok('no invoice at all is "not fully paid"', paidDosForJobs(['MF-1'], { deliveryOrders: dos, invoices: [], hbls }).skipped[0]?.reason.includes('not fully paid'));

// arrival notice drafts: only this vessel's HBLs on an IGM, never a second notice
const igm = [{ id: 'G1', vesselName: 'MAERSK ONE', voyageNumber: '012E', eta: '2027-01-04', consignments: [
  { id: 'c1', hblNumber: 'HB1', mblNumber: 'M1', consignee: 'Made-up Imports', containerNumber: 'MSKU1234565' },
  { id: 'c2', hblNumber: 'HB2', mblNumber: 'M1', consignee: 'Made-up Imports', containerNumber: 'MSKU7654321' },
  { id: 'c9', hblNumber: 'HB9', mblNumber: 'M9', consignee: 'Other', containerNumber: 'TGHU1234567' },
] }];
const jobs = ['MF-1', 'MF-2', 'MF-3', 'MF-9'].map(id => ({ id, jobType: 'Import', direction: 'IMPORT', containers: [] }));
let n = 0;
const ctx = { igmRecords: igm, arrivalNotices: [{ hblNumber: 'HB2', status: 'DRAFT' }], hbls, shipments: jobs, parties: [], firm: {}, now: '06-Jan-2027', newId: () => `an-${++n}` };
const d = noticeDraftsForJobs(['MF-1', 'MF-2', 'MF-3'], ctx as any);
ok('a draft is made for each HBL of the vessel on an IGM with no notice yet', JSON.stringify(d.notices.map(x => x.hblNumber)) === '["HB1"]' && d.notices.every(x => x.status === 'DRAFT'), d.notices.map(x => [x.hblNumber, x.status]));
ok('an HBL that already has a notice is skipped and named', d.skipped.some(x => x.jobId === 'MF-2' && /already has/.test(x.reason)), d.skipped);
ok('an HBL not on an IGM yet is skipped and named', d.skipped.some(x => x.jobId === 'MF-3' && /IGM/.test(x.reason)), d.skipped);
ok('another vessel\'s HBL is never drafted', !d.notices.some(x => x.hblNumber === 'HB9'));

// the confirm text lists the jobs
ok('the confirm lists the jobs ("6 jobs: MF-0007, ...")', bulkJobsText(['MF-1', 'MF-2']) === '2 jobs: MF-1, MF-2' && bulkJobsText(['MF-1']) === '1 job: MF-1');

console.log(`\nFix 15b F3: ${pass} passed, ${fail} failed`);
if (fail > 0) process.exit(1);
