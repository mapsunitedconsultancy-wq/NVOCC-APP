/**
 * Fix 13 C: Cut-off board and "Chase all". Run: npx tsx src/lib/fix13-c.test.ts
 */
import { buildChaseMessages, buildCutoffBoard, buildCutoffChangedMessages, chaseLogRow, changedText, cutoffChanges, cutoffText, filterBoard, jobsDueWithin, timeLeftText, type CutoffState } from './cutoffBoard';
import { canonicalCarrierKey } from './carrierLabel';
import { computeMyTasks } from './myTasks';
import { calculateISO6346CheckDigit } from './iso6346';
import { effectiveTemplates } from './waTemplates';

let passed = 0; let failed = 0;
const ok = (name: string, cond: unknown, extra?: unknown) => { if (cond) { passed++; console.log(`ok - ${name}`); } else { failed++; console.log(`not ok - ${name}${extra !== undefined ? ` :: ${JSON.stringify(extra)}` : ''}`); } };
const same = (name: string, a: unknown, b: unknown) => ok(name, JSON.stringify(a) === JSON.stringify(b), { got: a, want: b });
const box = (first10: string) => first10 + calculateISO6346CheckDigit(first10);
const A = box('DEMU100200'); const B = box('DEMU100201');
type Rec = Record<string, any>;
const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x));

const NOW = new Date('2027-01-20T10:00:00+05:30');
const base = (): Rec => ({
  shipments: [{ id: 'J1', referenceNo: 'DEMO-1', jobType: 'Export', direction: 'EXPORT', status: 'booked', bookingNo: 'SMPL1', shipperId: 'P1', shipperName: 'DEMO EXPORTS PVT LTD', assignedTo: 'Asha Demo', carrierName: 'Sample Line',
    polCode: 'INMUN', podCode: 'AEJEA', vesselName: 'SAMPLE STAR', voyageNumber: '012W', etd: '22-Jan-2027', containers: [{ containerNumber: A }, { containerNumber: B }] }],
  sailings: [{ id: 'S1', vesselName: 'SAMPLE STAR', voyageNo: '012W', carrierName: 'Sample Line', polCode: 'INMUN', podCode: 'AEJEA', etd: '22-Jan-2027', eta: '27-Jan-2027', docCutoff: '20-Jan-2027 18:00', vgmCutoff: '20-Jan-2027 21:00', cyCutoff: '20-Jan-2027 23:00', customsCutoff: '21-Jan-2027 12:00', status: 'OPEN', hblIds: [] }],
  hbls: [], shippingInstructions: [{ id: 'SI1', matchedShipmentId: 'J1', status: 'Parsed' }],
  vgms: [{ id: 'V1', shipmentId: 'J1', containerNumber: A, status: 'Acknowledged', vgmWeightKg: 25000 }],
  chaJobs: [{ id: 'C1', direction: 'Export', shipmentId: 'J1', shippingBillNumber: '1234567', shippingBillDate: '18-Jan-2027' }],
  dgShipments: [], managedContainers: [], communications: [], cutoffSettings: {},
});
const PARTIES: any[] = [{ id: 'P1', name: 'Demo Exports Pvt Ltd', type: 'Shipper', primaryContactName: 'Ravi', phone: '9000000001', email: 'docs@example.com' }, { id: 'P2', name: 'Demo Tiles', type: 'Shipper' }];
const T = effectiveTemplates([]);
const board = (edit: (x: Rec) => void = () => {}, now = NOW) => { const x = clone(base()); edit(x); return buildCutoffBoard(x as CutoffState, now); };
const states = (b: ReturnType<typeof board>) => Object.fromEntries(b[0].jobs[0].items.map(i => [i.key, i.state]));

// ── what is marked ──
{
  const b = board();
  same('SI in, one box without VGM, not gated in, SB without LEO: exactly those are missing', states(b), { si: 'done', vgm: 'missing', gate: 'missing', sb: 'missing', dg: 'n/a', draft: 'info' });
  const job = b[0].jobs[0];
  ok('... only the box without an accepted VGM is named', job.items.find(i => i.key === 'vgm')!.ask === `VGM for ${B}`, job.items.find(i => i.key === 'vgm'));
  ok('... only the LEO is asked', job.items.find(i => i.key === 'sb')!.ask === 'LEO');
  same('the VGM shows the time left', job.items.find(i => i.key === 'vgm')!.leftText, '11 h 0 m');
  ok('11 hours left with something missing is red', job.colour === 'red');
  ok('13 hours left is amber', board(x => { x.shipments[0].status = 'booked'; x.managedContainers = [{ id: 'm1', shipmentId: 'J1', containerNumber: A, currentStage: 'GATE-IN' }, { id: 'm2', shipmentId: 'J1', containerNumber: B, currentStage: 'GATE-IN' }]; x.sailings[0].vgmCutoff = '20-Jan-2027 23:00'; })[0].jobs[0].colour === 'amber');
  const late = board(x => { x.sailings[0].vgmCutoff = '20-Jan-2027 09:00'; })[0].jobs[0];
  ok('a passed cut-off is late and red', late.items.find(i => i.key === 'vgm')!.state === 'late' && late.items.find(i => i.key === 'vgm')!.leftText === 'late' && late.colour === 'red');
  const unset = board(x => { x.sailings[0].vgmCutoff = ''; })[0];
  ok('no VGM cut-off: "Cut-off not set", never a made-up time', unset.jobs[0].items.find(i => i.key === 'vgm')!.leftText === 'Cut-off not set' && unset.cutoffs.find(c => c.field === 'vgmCutoff')!.text === 'Cut-off not set');
  ok('the SI cut-off of the job is used when the vessel has none', board(x => { x.sailings[0].docCutoff = ''; x.shipments[0].siCutoff = '20-Jan-2027 15:00'; x.shippingInstructions = []; })[0].jobs[0].items[0].leftText === '5 h 0 m');
  const done = board(x => { x.vgms.push({ ...x.vgms[0], id: 'V2', containerNumber: B }); x.shipments[0].portGateInDate = '19-Jan-2027'; x.chaJobs[0].leoDate = '19-Jan-2027'; })[0];
  ok('everything done is green', done.jobs[0].colour === 'green' && done.ready === 1 && done.atRisk === 0);
  ok('another job\'s VGM does not count', board(x => { x.vgms.push({ ...x.vgms[0], id: 'V2', shipmentId: 'J9', containerNumber: B }); })[0].jobs[0].items[1].state === 'missing');
  const roll = board(x => { x.sailings[0].cyCutoff = '20-Jan-2027 08:00'; })[0];
  ok('gate cut-off passed with a box outside: roll-over risk', roll.rollOver && !b[0].rollOver);
  ok('hazardous cargo needs the line\'s approval', board(x => { x.shipments[0].isHazardous = true; })[0].jobs[0].items.find(i => i.key === 'dg')!.state === 'missing' && board(x => { x.shipments[0].isHazardous = true; x.dgShipments = [{ id: 'D', shipmentId: 'J1', status: 'Carrier Approved' }]; })[0].jobs[0].items.find(i => i.key === 'dg')!.state === 'done');
  ok('an SI that arrived but is not checked is ours to do: the shipper is not asked', (i => i.state === 'missing' && i.ask === '')(board(x => { x.shippingInstructions[0].status = 'New'; })[0].jobs[0].items[0]));
}
// ── which vessels ──
{
  same('a sailed vessel is off the board', board(x => { x.sailings[0].status = 'SAILED'; x.shipments[0].status = 'sailed'; }).length, 0);
  same('an import job is never on it', board(x => { x.shipments[0].jobType = 'Import'; x.shipments[0].direction = 'IMPORT'; }).flatMap(v => v.jobs).length, 0);
  same('a vessel sailing in a month with cut-offs still ahead is shown', board(x => { x.sailings[0].etd = '25-Feb-2027'; x.sailings[0].docCutoff = '23-Feb-2027 18:00'; }).length, 1);
  same('... one long gone is not', board(x => { x.sailings[0].etd = '02-Jan-2027'; for (const k of ['docCutoff', 'vgmCutoff', 'cyCutoff', 'customsCutoff']) x.sailings[0][k] = '01-Jan-2027 10:00'; }).length, 0);
  const noSailing = board(x => { x.sailings = []; x.shipments[0].siCutoff = '20-Jan-2027 15:00'; });
  ok('a job whose vessel has no sailing record still shows', noSailing.length === 1 && noSailing[0].sailingId === '' && noSailing[0].jobs.length === 1);
}
// ── fee ──
{
  const lateSi = (settings: Rec) => board(x => { x.shippingInstructions = []; x.sailings[0].docCutoff = '20-Jan-2027 09:00'; x.cutoffSettings = settings; })[0].jobs[0].items[0].lateFee;
  ok('no fee typed: no fee shown', lateSi({}) === undefined);
  const typed = board(x => { x.shippingInstructions = []; x.sailings[0].docCutoff = '20-Jan-2027 09:00'; x.sailings[0].carrierName = 'Sample Line'; x.cutoffSettings = { [`fee:${canonicalCarrierKey('Sample Line')}`]: { carrier: 'Sample Line', amount: 140, currency: 'USD' } }; })[0].jobs[0].items[0].lateFee;
  same('the typed fee is shown on a late SI', typed, 'Late SI fee about USD 140');
}
// ── chase ──
{
  const two = (x: Rec) => {
    x.shipments.push({ ...x.shipments[0], id: 'J2', referenceNo: 'DEMO-2', bookingNo: 'SMPL2', containers: [{ containerNumber: box('DEMU100300') }] });
    x.shipments.push({ ...x.shipments[0], id: 'J3', referenceNo: 'DEMO-3', shipperId: 'P2', shipperName: 'Demo Tiles', portGateInDate: '19-Jan-2027', containers: [{ containerNumber: box('DEMU100400') }] });
    x.shippingInstructions.push({ id: 'SI3', matchedShipmentId: 'J3', status: 'Parsed' });
    x.vgms.push({ id: 'V3', shipmentId: 'J3', containerNumber: box('DEMU100400'), status: 'Acknowledged' });
    x.chaJobs.push({ id: 'C3', direction: 'Export', shipmentId: 'J3', shippingBillNumber: '7654321', leoDate: '19-Jan-2027' });
  };
  const b = board(two);
  const msgs = buildChaseMessages(b, PARTIES, T, 'Demo Freight Lines');
  same('two jobs of one shipper: one message; the shipper with nothing missing gets none', msgs.map(m => [m.partyName, m.jobIds.length]), [['Demo Exports Pvt Ltd', 2]]);
  const text = msgs[0].text;
  ok('... it lists both jobs', text.includes('Job J1') && text.includes('Job J2') && text.includes('booking SMPL1'), text);
  ok('... only what is missing (job 1 has its SI, job 2 does not)', !/SI\)/.test(text.slice(text.indexOf('Job J1'), text.indexOf('Job J2') > text.indexOf('Job J1') ? text.indexOf('Job J2') : undefined)) || text.indexOf('Job J2') < text.indexOf('Job J1'), text);
  same('... the SI is asked once', (text.match(/Shipping instructions \(SI\)/g) || []).length, 1);
  ok('... with the cut-off in India time', text.includes('20-Jan-2027 21:00 IST') && text.includes('SAMPLE STAR 012W') && text.includes('Dear Ravi') && text.includes('Demo Freight Lines'));
  ok('... no unfilled placeholder is left', !/\{\w+\}/.test(text));
  ok('WhatsApp and mail links are ready, nothing is sent', msgs[0].waLink.startsWith('https://wa.me/91') && msgs[0].mailLink.startsWith('mailto:docs@example.com'), msgs[0].waLink.slice(0, 40));
  const noPhone = buildChaseMessages(b, [{ ...PARTIES[0], phone: '', email: '' }], T, 'X');
  ok('a shipper without a number has no WhatsApp link', noPhone[0].waLink === '' && noPhone[0].mailLink === '');
  const row = chaseLogRow(msgs[0], 'WhatsApp');
  ok('the log row is a Draft that names both jobs', row.status === 'Draft' && row.shipmentIds!.length === 2 && row.templateKey === 'cutoff_chase');
  const chased = board(x => { two(x); x.communications = [{ id: 'c1', timestamp: '20-Jan-2027 09:15', templateKey: 'cutoff_chase', status: 'Opened', shipmentIds: ['J1', 'J2'], shipmentId: 'J1' }]; });
  same('the board shows when a job was chased', Object.fromEntries(chased[0].jobs.map(j => [j.jobId, j.chasedAt])), { ...Object.fromEntries(chased[0].jobs.map(j => [j.jobId, j.jobId === 'J3' ? '' : '20-Jan 09:15'])) });
  same('... also from the stamp the app writes', board(x => { x.communications = [{ id: 'c1', timestamp: '20 Jan 2027 09:15 IST', templateKey: 'cutoff_chase', status: 'Opened', shipmentIds: ['J1'] }]; })[0].jobs[0].chasedAt, '20-Jan 09:15');
  ok('... a draft nobody opened is not a chase', board(x => { x.communications = [{ id: 'c1', timestamp: '20-Jan-2027 09:15', templateKey: 'cutoff_chase', status: 'Draft', shipmentIds: ['J1'] }]; })[0].jobs[0].chasedAt === '');
}
// ── changed cut-off ──
{
  const hist = cutoffChanges({ vgmCutoff: '29-Jan-2027 17:00', cyCutoff: '' } as any, { vgmCutoff: '28-Jan-2027 12:00', cyCutoff: '28-Jan-2027 10:00' } as any, 'Asha Demo', NOW, 'Line booking SMPL1');
  same('a changed cut-off is kept with the old value; a first value is not a change', hist.map(h => [h.field, h.from, h.to, h.source]), [['vgmCutoff', '29-Jan-2027 17:00', '28-Jan-2027 12:00', 'Line booking SMPL1']]);
  same('the same time written another way is not a change', cutoffChanges({ vgmCutoff: '29-Jan-2027 17:00' } as any, { vgmCutoff: '2027-01-29T17:00' } as any, 'x', NOW).length, 0);
  const flagged = (hours: number) => board(x => { x.sailings[0].vgmCutoff = '20-Jan-2027 21:00'; x.sailings[0].cutoffHistory = [{ field: 'vgmCutoff', from: '29-Jan-2027 17:00', to: '20-Jan-2027 21:00', at: new Date(NOW.getTime() - hours * 3600000).toISOString(), by: 'x' }]; })[0];
  ok('it is flagged for 48 hours, then not', flagged(47).changes.length === 1 && flagged(49).changes.length === 0);
  same('the words on the board', changedText(flagged(1).changes[0]), 'VGM changed from 29-Jan 17:00');
  const msgs = buildCutoffChangedMessages(flagged(1), PARTIES, T, 'Demo Freight Lines');
  ok('one message per shipper with the new time', msgs.length === 1 && msgs[0].text.includes('VGM cut-off: 20-Jan-2027 21:00 IST (was 29-Jan-2027 17:00 IST)') && msgs[0].text.includes('Your job: J1'), msgs[0]?.text);
  same('no change, no message', buildCutoffChangedMessages(board()[0], PARTIES, T, 'x').length, 0);
}
const EMPTY = { shipments: [], invoices: [], hbls: [], shippingInstructions: [], deliveryOrders: [], vgmDeclarations: [], egmFilings: [], fleet: [], ddTariffs: [] };
// ── filters, 24 h, My tasks ──
{
  const b = board();
  ok('My jobs / line / red filters', filterBoard(b, { mine: 'asha demo' }).length === 1 && filterBoard(b, { mine: 'Other' }).length === 0 && filterBoard(b, { redOnly: true }).length === 1 && filterBoard(b, { carrier: 'Another Line' }).length === 0);
  same('due in 24 h', jobsDueWithin(b, NOW, 24).map(x => x.job.jobId), ['J1']);
  const task = computeMyTasks({ ...EMPTY, now: NOW, cutoffsDue24: 1 } as any).find(t => t.key === 'cutoffs_24h');
  ok('My tasks opens the board on them', task?.count === 1 && task.view === 'sailing_hub' && task.param === 'tab:cutoffs:due24', task);
  ok('... and the line is absent until the board has loaded', !computeMyTasks({ ...EMPTY, now: NOW } as any).some(t => t.key === 'cutoffs_24h'));
  same('times are India time', [cutoffText('2027-01-29T17:00'), cutoffText('29-Jan-2027'), cutoffText(''), timeLeftText(260 * 60000)], ['29-Jan-2027 17:00 IST', '29-Jan-2027', 'Cut-off not set', '4 h 20 m']);
}
{ // speed: 500 jobs on 50 vessels
  const x = clone(base()); const big: Rec = { ...clone(base()), shipments: [], sailings: [], vgms: [], shippingInstructions: [], chaJobs: [] };
  for (let v = 0; v < 50; v++) big.sailings.push({ ...x.sailings[0], id: `S${v}`, voyageNo: `${100 + v}W` });
  for (let i = 0; i < 500; i++) { big.shipments.push({ ...x.shipments[0], id: `J${i}`, voyageNumber: `${100 + (i % 50)}W` }); big.vgms.push({ ...x.vgms[0], id: `V${i}`, shipmentId: `J${i}` }); }
  const t = Date.now(); const b = buildCutoffBoard(big as CutoffState, NOW); const ms = Date.now() - t;
  ok(`500 jobs on 50 vessels in under 0.7 s (${ms} ms)`, ms < 700 && b.length === 50 && b.reduce((a, v) => a + v.total, 0) === 500, { ms, n: b.length });
}
console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
