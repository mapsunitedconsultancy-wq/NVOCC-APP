/** Fix 15b F1: "Mark sailed? / Mark arrived?" prompts, Not yet, and Undo. Run: npx tsx src/lib/fix15b-f1.test.ts */
import { statusPrompts, vesselJobs, statusSnapshot, undoPatches, isNotYet, withNotYet, notYetId } from './autoStatus';

let pass = 0, fail = 0; const ok = (n: string, c: boolean, d?: unknown) => { if (c) pass++; else { fail++; console.log('FAIL', n, d === undefined ? '' : JSON.stringify(d)); } };

const NOW = new Date('2027-01-06T06:30:00Z'); // 06-Jan-2027 12:00 IST
const anna = { id: 'SL1', vesselName: 'MSC ANNA', voyageNo: '451W', etd: '2027-01-05', eta: '2027-01-20', status: 'OPEN' };
const one = { id: 'SL2', vesselName: 'MAERSK ONE', voyageNo: '012E', etd: '2026-12-20', eta: '2027-01-04', status: 'SAILED' };
const later = { id: 'SL3', vesselName: 'CMA LATER', voyageNo: '9', etd: '2027-02-01', eta: '2027-02-20', status: 'OPEN' };
const exp = (id: string, o: Record<string, any> = {}) => ({ id, jobType: 'Export', status: 'booked', sailingId: 'SL1', vesselName: 'MSC ANNA', voyageNumber: '451W', etd: '2027-01-05', eta: '2027-01-20', containers: [{ containerNumber: 'MSCU7712343' }], leoDate: '2027-01-04', ...o });
const imp = (id: string, o: Record<string, any> = {}) => ({ id, jobType: 'Import', status: 'sailed', sailingId: 'SL2', vesselName: 'MAERSK ONE', voyageNumber: '012E', etd: '2026-12-20', eta: '2027-01-04', containers: [], ...o });
const vgms = [{ shipmentId: 'MF-1', containerNumber: 'MSCU7712343', status: 'Acknowledged' }, { shipmentId: 'MF-2', containerNumber: 'MSCU7712343', status: 'Acknowledged' }];
const shipments: any[] = [
  exp('MF-1'), exp('MF-2'), exp('MF-3', { leoDate: '' }), exp('MF-4', { status: 'sailed' }), exp('MF-5', { status: 'cancelled' }), exp('MF-6', { deletedAt: '2027-01-01' }),
  exp('MF-7', { sailingId: 'SL3', vesselName: 'CMA LATER', voyageNumber: '9', etd: '2027-02-01' }),
  imp('MF-10'), imp('MF-11', { status: 'discharged' }),
];
const st = { shipments, sailings: [anna, one, later] as any[], vgms };

const p = statusPrompts(st, NOW);
const annaP = p.vessels.find(v => v.sailingId === 'SL1');
ok('a vessel whose ETD passed asks "sailed?"', annaP?.kind === 'sailed', p.vessels);
ok('it counts only its pre-sail jobs (not sailed, cancelled or deleted ones)', JSON.stringify(annaP?.jobIds) === '["MF-1","MF-2","MF-3"]', annaP?.jobIds);
ok('jobs with no LEO / VGM are named in the prompt (never moved silently)', JSON.stringify(annaP?.notReadyJobIds) === '["MF-3"]', annaP?.notReadyJobIds);
ok('a vessel still to sail asks nothing', !p.vessels.some(v => v.sailingId === 'SL3') && !p.jobs.some(j => j.jobId === 'MF-7'));
const oneP = p.vessels.find(v => v.sailingId === 'SL2');
ok('an import vessel whose ETA passed asks "arrived?" for the jobs not arrived', oneP?.kind === 'arrived' && JSON.stringify(oneP?.jobIds) === '["MF-10"]', oneP);
ok('each job has its own prompt too', p.jobs.some(j => j.jobId === 'MF-1' && j.kind === 'sailed') && p.jobs.some(j => j.jobId === 'MF-10' && j.kind === 'arrived'));
ok('a job already sailed has no prompt (never backwards)', !p.jobs.some(j => j.jobId === 'MF-4') && !p.jobs.some(j => j.jobId === 'MF-11'));
ok('the prompt text names the vessel and the count', annaP?.text === 'MSC ANNA 451W sailed? 3 jobs', annaP?.text);
// the shown status wins over the stored one
const shownSailed = statusPrompts({ ...st, statusOf: (j: any) => (j.id === 'MF-1' ? 'sailed' : j.status) }, NOW);
ok('the status the screens show is used (a job shown sailed is not asked)', !shownSailed.vessels.find(v => v.sailingId === 'SL1')?.jobIds.includes('MF-1'));
// the prompt disappears once marked
const after = statusPrompts({ ...st, shipments: shipments.map(j => (['MF-1', 'MF-2', 'MF-3'].includes(j.id) ? { ...j, status: 'sailed' } : j)) }, NOW);
ok('once marked, the vessel prompt is gone', !after.vessels.some(v => v.sailingId === 'SL1'));

// ── Not yet: hidden until the next day ──
let map: Record<string, string> = {};
map = withNotYet(map, notYetId('vessel', 'SL1'), '2027-01-06');
ok('"Not yet" hides the vessel prompt today', isNotYet(map, notYetId('vessel', 'SL1'), '2027-01-06') && !statusPrompts({ ...st, notYet: map }, NOW).vessels.some(v => v.sailingId === 'SL1'));
ok('... and it is back the next day', !isNotYet(map, notYetId('vessel', 'SL1'), '2027-01-07') && statusPrompts({ ...st, notYet: map }, new Date('2027-01-07T06:30:00Z')).vessels.some(v => v.sailingId === 'SL1'));
ok('old answers are dropped when a new one is written', Object.keys(withNotYet({ 'job:X': '2027-01-01' }, 'job:Y', '2027-01-06')).join() === 'job:Y');

// ── the jobs of a vessel: the one sailing rule (sailing id, else vessel + voyage) ──
ok('vesselJobs finds jobs by the sailing rule, HBL-linked jobs added', JSON.stringify(vesselJobs(anna as any, st as any, ['MF-4']).map(j => j.id).sort()) === JSON.stringify(['MF-1', 'MF-2', 'MF-3', 'MF-4']));

// ── Undo: the exact old values, only for jobs nobody changed since ──
const before = shipments.filter(j => ['MF-1', 'MF-2'].includes(j.id)).map(j => ({ id: j.id, before: statusSnapshot(j) }));
ok('the snapshot keeps status, label, ATD, flag, arrival and events', Object.keys(before[0].before).sort().join() === 'actualArrival,atd,events,status,statusFlag,statusLabel');
const now = shipments.map(j => (j.id === 'MF-1' ? { ...j, status: 'sailed', atd: '2027-01-05', events: [{ id: 'e1' }] } : j.id === 'MF-2' ? { ...j, status: 'loaded' } : j));
const u = undoPatches(before, now, 'sailed');
ok('undo puts back the exact old values of the jobs still at "sailed"', u.restore.length === 1 && u.restore[0].id === 'MF-1' && u.restore[0].patch.status === 'booked' && u.restore[0].patch.atd === undefined && Array.isArray(u.restore[0].patch.events));
ok('a job somebody changed since is left alone and named', JSON.stringify(u.skipped) === '["MF-2"]');

console.log(`\nFix 15b F1: ${pass} passed, ${fail} failed`);
if (fail > 0) process.exit(1);
