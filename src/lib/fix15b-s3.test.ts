/** Fix 15b S3: duplicate guard. Run: npx tsx src/lib/fix15b-s3.test.ts */
import { buildDuplicateIndex, duplicatesFor, jobDuplicates, duplicateText, normaliseNo } from './duplicateGuard';

let pass = 0, fail = 0; const ok = (n: string, c: boolean, d?: unknown) => { if (c) pass++; else { fail++; console.log('FAIL', n, d === undefined ? '' : JSON.stringify(d)); } };

const job = (id: string, over: Record<string, unknown> = {}) => ({ id, jobType: 'Export', status: 'booked', bookingNo: '', containers: [], ...over });
const st: any = {
  shipments: [
    job('MF-0007', { bookingNo: 'BKG 100', containers: [{ containerNumber: 'MSCU7712343' }], shippingBillNo: '1234567' }),
    job('MF-0008', { containers: [{ containerNumber: 'MSCU7712343' }], status: 'delivered' }),                 // closed job
    job('MF-0009', { containers: [{ containerNumber: 'TGHU1234567' }], status: 'cancelled' }),                 // cancelled
    job('MF-0010', { containers: [{ containerNumber: 'TGHU1234567' }], deleted_at: '2027-01-01' }),             // deleted
    job('MF-0011', { jobType: 'Import', status: 'delivered', containers: [{ containerNumber: 'MRKU1111111' }] }), // delivered, empty returned
    job('MF-0012', { bookingNo: 'bkg100', containers: [{ containerNumber: 'mscu 771234-3' }] }),
  ],
  hbls: [{ id: 'H1', hblNumber: 'HB-1', shipmentId: 'MF-0007', status: 'Draft' }, { id: 'H2', hblNumber: 'hb-1', shipmentId: 'MF-0012', status: 'Draft' }, { id: 'H3', hblNumber: 'HB-9', shipmentId: 'MF-0008', status: 'Cancelled' }],
  mbls: [{ id: 'M1', mblNumber: 'MEDU123' }, { id: 'M2', mblNumber: 'MEDU 123' }, { id: 'M3', mblNumber: 'MEDU999', deletedAt: 'x' }],
  chaJobs: [{ id: 'C1', shipmentId: 'MF-0012', shippingBillNumber: '1234567' }],
  managedContainers: [{ containerNumber: 'MRKU1111111', shipmentId: 'MF-0011', direction: 'Import', currentStage: 'EMPTY RETURNED' }, { containerNumber: 'MSCU7712343', shipmentId: 'MF-0007', direction: 'Export', currentStage: 'GATE-IN' }],
};
const idx = buildDuplicateIndex(st);
ok('normalisation: spaces, dashes and case', normaliseNo('container', ' mscu 771234-3 ') === 'MSCU7712343' && normaliseNo('booking', 'bkg 100') === 'BKG100');
const c = duplicatesFor('container', 'MSCU 7712343', idx, 'MF-0012');
ok('the same box on another live job is found', c.length === 1 && c[0].jobId === 'MF-0007', c);
ok('a delivered import still holds its box until the empty is back (the save rule)', duplicatesFor('container', 'MRKU2222222', buildDuplicateIndex({ ...st, shipments: [job('I9', { jobType: 'Import', status: 'delivered', containers: [{ containerNumber: 'MRKU2222222' }] })], managedContainers: [{ containerNumber: 'MRKU2222222', shipmentId: 'I9', currentStage: 'GATED OUT' }] }), '').length === 1);
ok('a closed (delivered) job is ignored', !c.some(h => h.jobId === 'MF-0008'));
ok('the record itself is excluded', !duplicatesFor('container', 'MSCU7712343', idx, 'MF-0007').some(h => h.jobId === 'MF-0007'));
ok('cancelled and deleted jobs are ignored', duplicatesFor('container', 'TGHU1234567', idx, '').length === 0);
ok('an export box at gate-in still counts (not taken as returned)', duplicatesFor('container', 'MSCU7712343', idx, 'MF-0012').length === 1);
ok('a box whose empty is returned is ignored', duplicatesFor('container', 'MRKU1111111', idx, '').length === 0);
ok('booking no, case and spaces ignored', duplicatesFor('booking', 'BKG100', idx, 'MF-0012').map(h => h.jobId).join() === 'MF-0007');
ok('HBL no on another job', duplicatesFor('hbl', 'HB-1', idx, 'MF-0012').map(h => h.jobId).join() === 'MF-0007');
ok('a cancelled HBL is ignored', duplicatesFor('hbl', 'HB-9', idx, '').length === 0);
ok('MBL no: two MBL records with the same number', duplicatesFor('mbl', 'MEDU123', idx, 'M1').map(h => h.recordId).join() === 'M2');
ok('a deleted MBL is ignored', duplicatesFor('mbl', 'MEDU999', idx, '').length === 0);
ok('shipping bill no from the job and from the CHA record', duplicatesFor('sb', '1234567', idx, 'MF-0012').map(h => h.jobId).join() === 'MF-0007' && duplicatesFor('sb', '1234567', idx, 'MF-0007').map(h => h.jobId).join() === 'MF-0012');
ok('an empty value never matches', duplicatesFor('container', '  ', idx, '').length === 0);
const jd = jobDuplicates(st.shipments[5], idx);
ok('the job page lists every duplicate of the job', jd.map(h => `${h.field}:${h.jobId}`).sort().join() === 'booking:MF-0007,container:MF-0007,hbl:MF-0007,sb:MF-0007', jd);
ok('plain words', duplicateText(c[0]) === 'MSCU7712343 is already on live job MF-0007', duplicateText(c[0]));
ok('MBL text names the other MBL', /already saved as another MBL/.test(duplicateText(duplicatesFor('mbl', 'MEDU123', idx, 'M1')[0])));
ok('an empty company: nothing', duplicatesFor('container', 'MSCU7712343', buildDuplicateIndex({ shipments: [], hbls: [], mbls: [], chaJobs: [], managedContainers: [] }), '').length === 0);

console.log(`\nFix 15b S3: ${pass} passed, ${fail} failed`);
if (fail > 0) process.exit(1);
