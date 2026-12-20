/**
 * Fix 7: Container Control, the D&D clock and sync.
 * Pure rules are tested directly; screen wiring that needs a browser is checked as source text, in the same style as the
 * earlier rounds. Every test passes its own "today" so none depends on the real clock.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');
const fleetLib = await import('./containerFleet.ts');
const tm = await import('./trackingMilestones.ts');
const dd = await import('./ddTariffs.ts');
const ss = await import('./containerStageSync.ts');

const TODAY = new Date(2026, 11, 16); // 16-Dec-2026, midnight

const box = (no: string, id = `cntr-${no}`) => ({ id, containerNumber: no, equipmentType: "40'HC", sealNumber: 'S1' });
const importJob = (over: Record<string, any> = {}) => ({
  id: 'MAPS-241397', jobType: 'Import', status: 'booked', statusLabel: 'Booked', polCode: 'DEHAM', podCode: 'INMUN',
  carrierName: 'MSC', carrierScac: 'MSCU', shipperName: 'Schelde Chemie NV', consigneeName: 'Mandvi Machine Tools',
  eta: '2026-12-29', etd: '2026-12-01', containers: [box('MSCU7712343'), box('MSCU7712359')], ...over,
});
const managed = (no: string, over: Record<string, any> = {}) => ({
  id: `m-${no}`, containerNumber: no, shipmentId: 'MAPS-241397', direction: 'Import', currentStage: 'DO RECEIVED',
  stageHistory: [{ stage: 'DO RECEIVED', timestamp: '2026-12-12 10:15', location: '', updatedBy: 'Ops' }],
  equipmentType: "40'HC", carrierName: 'MSC', carrierScac: 'MSCU', shipperName: 'S', consigneeName: 'C', sealNumber: 'S1',
  cfsName: '', cfsLocation: '', cfsEntryDate: '', ...over,
});
const fleetOf = (jobs: any[], recs: any[], extra: { mbls?: any[]; hbls?: any[]; sailings?: any[]; tariffs?: any[] } = {}) =>
  fleetLib.buildActiveFleetContainers(jobs as any, recs as any, (extra.tariffs || []) as any, extra.mbls || [], extra.hbls || [], extra.sailings || [], { today: TODAY });

// ───────────────────────────── PART A ─────────────────────────────

test('A1: a 2-box job with an EIR on one box keeps both boxes, each at its own stage', () => {
  // the box with the EIR is the SECOND box of the job: the old "first box takes the job's record" fallback made box 1 a copy of it
  const eirBox = managed('MSCU7712359', {
    currentStage: 'GATED OUT',
    stageHistory: [{ stage: 'GATED OUT', timestamp: '2026-12-15 09:00', location: '', updatedBy: 'Ops', notes: 'EIR E1 (out)' }],
    eirLog: [{ eirNumber: 'E1', date: '2026-12-15', direction: 'OUT', recordedBy: 'Ops' }],
  });
  const rows = fleetOf([importJob()], [eirBox]);
  assert.equal(rows.length, 2);
  assert.deepEqual(rows.map(r => r.containerNumber), ['MSCU7712343', 'MSCU7712359']);
  assert.equal(new Set(rows.map(r => r.id)).size, 2, 'every row has its own id');
  const a = rows.find(r => r.containerNumber === 'MSCU7712359')!;
  const b = rows.find(r => r.containerNumber === 'MSCU7712343')!;
  assert.equal(a.currentStage, 'GATED OUT');
  assert.equal(b.currentStage, 'CONFIRMED', 'the other box keeps the stage its own job row has');
  assert.equal((b.eirLog || []).length, 0);
});

test('A1: a 3-box job with records on 2 boxes gives 3 rows; matching is by container id first, then container number (spaces / case ignored)', () => {
  const job = importJob({ containers: [box('AAAU1111111', 'c1'), box('BBBU2222222', 'c2'), box('CCCU3333333', 'c3')] });
  const recs = [
    managed('AAAU1111111', { id: 'rec-a', currentStage: 'ARRIVED' }),
    // matched by container number only: lower case + a space, and an id that matches no job box
    managed('bbbu 2222222', { id: 'rec-b', currentStage: 'AT CFS' }),
  ];
  const rows = fleetOf([job], recs);
  assert.equal(rows.length, 3);
  assert.equal(rows.find(r => r.containerNumber === 'AAAU1111111')!.currentStage, 'ARRIVED');
  assert.equal(rows.find(r => r.containerNumber === 'BBBU2222222')!.currentStage, 'AT CFS');
  assert.equal(rows.find(r => r.containerNumber === 'CCCU3333333')!.currentStage, 'CONFIRMED');
  // by id: a record whose id is the job box's id and whose number was typed differently is still that box
  const byId = fleetOf([job], [managed('ZZZU9999999', { id: 'c3', currentStage: 'DELIVERED' })]);
  assert.equal(byId.find(r => r.containerNumber === 'CCCU3333333')!.currentStage, 'DELIVERED');
  assert.equal(byId.length, 3);
});

test('A1: one box number appears once across the fleet, and the cards count distinct boxes', () => {
  const j1 = importJob({ id: 'J1', containers: [box('HLXU4410279', 'x1')] });
  const j2 = importJob({ id: 'J2', containers: [box('HLXU4410279', 'x2'), box('MSCU7712343', 'x3')] });
  const rows = fleetOf([j1, j2], []);
  const nos = rows.map(r => r.containerNumber);
  assert.equal(new Set(nos).size, nos.length);
  assert.equal(rows.length, 2);
  const summary = fleetLib.summarizeFleetRisk(rows, [j1, j2] as any, [], { today: TODAY });
  assert.equal(summary.total, 2);
});

test('A1: the page and the lifecycle window read the same rows (source check)', () => {
  const src = read('../pages/container-control/ContainerControlPage.tsx');
  assert.ok(!/m\.shipmentId[^\n]*&&\s*idx === 0/.test(read('./containerFleet.ts')), 'no job-level fallback in the fleet merge');
  assert.ok(src.includes('buildActiveFleetContainers('));
});

test('A2: a box at DO RECEIVED with an older EIR Out shows GATED OUT and detention from the EIR date (display only)', () => {
  const job = importJob({ id: 'MT-263475', eta: '2026-12-18', containers: [box('HLXU4410279')] });
  const rec = managed('HLXU4410279', {
    shipmentId: 'MT-263475', currentStage: 'DO RECEIVED',
    stageHistory: [{ stage: 'DO RECEIVED', timestamp: '2026-12-12 10:15', location: '', updatedBy: 'Ops' }],
    eirLog: [{ eirNumber: 'EIR-1', date: '2026-12-14', direction: 'OUT', recordedBy: 'Ops' }],
  });
  const before = JSON.stringify(rec);
  const [row] = fleetOf([job], [rec]);
  assert.equal(row.currentStage, 'GATED OUT');
  const clock = dd.resolveDdClockStart(job as any, row as any, true, TODAY);
  assert.equal(clock.kind, 'Detention');
  assert.equal(clock.start?.getDate(), 14);
  assert.equal(JSON.stringify(rec), before, 'the saved record is not rewritten');
});

test('A2: import EIR In after gate-out means EMPTY RETURNED; export EIR Out means EMPTY PICKED UP; never backwards', () => {
  const imp = ss.deriveBoxStage(
    { direction: 'Import', currentStage: 'GATED OUT', stageHistory: [{ stage: 'GATED OUT', timestamp: '2026-12-10 00:00' }], eirLog: [{ direction: 'IN', date: '2026-12-13', eirNumber: 'E2' }] } as any, undefined, TODAY);
  assert.equal(imp.stage, 'EMPTY RETURNED');
  const exp = ss.deriveBoxStage(
    { direction: 'Export', currentStage: 'BOOKING', stageHistory: [], eirLog: [{ direction: 'OUT', date: '2026-12-10', eirNumber: 'E3' }] } as any, undefined, TODAY);
  assert.equal(exp.stage, 'EMPTY PICKED UP');
  // a box already past the stage an EIR implies is left alone
  const past = ss.deriveBoxStage(
    { direction: 'Import', currentStage: 'DELIVERED', stageHistory: [{ stage: 'DELIVERED', timestamp: '2026-12-15 00:00' }], eirLog: [{ direction: 'OUT', date: '2026-12-16', eirNumber: 'E4' }] } as any, undefined, TODAY);
  assert.equal(past.stage, 'DELIVERED');
  // an EIR Out dated BEFORE the last stage date is an earlier cycle of the same box: it does not move the stage
  const stale = ss.deriveBoxStage(
    { direction: 'Import', currentStage: 'DO RECEIVED', stageHistory: [{ stage: 'DO RECEIVED', timestamp: '2026-12-16 00:00' }], eirLog: [{ direction: 'OUT', date: '2026-11-01', eirNumber: 'E5' }] } as any, undefined, TODAY);
  assert.equal(stale.stage, 'DO RECEIVED');
  // an EIR In before any gate-out does not jump to EMPTY RETURNED
  const early = ss.deriveBoxStage(
    { direction: 'Import', currentStage: 'DO RECEIVED', stageHistory: [], eirLog: [{ direction: 'IN', date: '2026-12-13', eirNumber: 'E6' }] } as any, undefined, TODAY);
  assert.equal(early.stage, 'DO RECEIVED');
});

const budapestSailings = [{ vesselName: 'BUDAPEST EXPRESS', voyageNo: '049E', carrierName: 'Hapag-Lloyd' }];
const mt263475 = (over: Record<string, any> = {}) => ({
  id: 'MT-263475', jobType: 'Import', status: 'booked', polCode: 'BEANR', podCode: 'INMUN', vesselName: 'BUDAPEST EXPRESS', voyageNumber: '049E',
  carrierName: 'Maersk', carrierScac: 'MAER-MUM', eta: '2026-12-18', containers: [box('HLXU4410279')], mblNo: '', hblNo: '', ...over,
});

test('A3: MT-263475 has no MBL, so the carrier comes from the BUDAPEST EXPRESS sailing: Hapag-Lloyd (HLCU), never the booking code', () => {
  const job = mt263475();
  assert.equal(tm.jobCarrierName(job, [], [], budapestSailings), 'Hapag-Lloyd');
  assert.equal(tm.jobCarrierScac(job, [], [], budapestSailings), 'HLCU');
  const [row] = fleetOf([job], [], { sailings: budapestSailings });
  assert.equal(row.carrierName, 'Hapag-Lloyd');
  assert.equal(row.carrierScac, 'HLCU');
  // a stale booking carrier saved on the container record does not win either
  const [row2] = fleetOf([job], [managed('HLXU4410279', { shipmentId: 'MT-263475', carrierName: 'Maersk', carrierScac: 'MAEU' })], { sailings: budapestSailings });
  assert.equal(row2.carrierName, 'Hapag-Lloyd');
  assert.equal(row2.carrierScac, 'HLCU');
});

test('A3: the SCAC follows the same order as the name (MBL, job shipping line, sailing, booking) and maps known names', () => {
  const names: Array<[string, string]> = [['Hapag-Lloyd', 'HLCU'], ['Maersk', 'MAEU'], ['MSC', 'MSCU'], ['CMA CGM', 'CMDU'], ['ONE', 'ONEY'], ['Evergreen', 'EGLV'], ['COSCO', 'COSU'], ['Yang Ming', 'YMLU'], ['HMM', 'HDMU'], ['ZIM', 'ZIMU']];
  for (const [name, scac] of names) assert.equal(tm.jobCarrierScac({ id: 'J', shippingLine: name, carrierScac: 'MAER-MUM' }, [], [], []), scac, name);
  // an MBL's own SCAC wins over a job shipping line
  assert.equal(tm.jobCarrierScac({ id: 'J', mblNo: 'M1', shippingLine: 'Maersk' }, [{ mblNumber: 'M1', carrierName: 'Hapag-Lloyd', carrierScac: 'HLCU' }], [], []), 'HLCU');
  // an MBL that names the carrier but has no SCAC: the code is mapped from the name
  assert.equal(tm.jobCarrierScac({ id: 'J', mblNo: 'M1' }, [{ mblNumber: 'M1', carrierName: 'CMA CGM' }], [], []), 'CMDU');
  // the booking carrier is the last resort, and a booking code that is not a real SCAC is never shown
  assert.equal(tm.jobCarrierScac({ id: 'J', carrierName: 'Maersk', carrierScac: 'MAER-MUM' }, [], [], []), 'MAEU');
  // unknown line: the name is shown with no code
  assert.equal(tm.jobCarrierName({ id: 'J', shippingLine: 'Wan Hai Lines', carrierScac: 'MAER-MUM' }, [], [], []), 'Wan Hai Lines');
  assert.equal(tm.jobCarrierScac({ id: 'J', shippingLine: 'Wan Hai Lines', carrierScac: 'MAER-MUM' }, [], [], []), '');
});

test('A3: every screen passes the sailings (source check)', () => {
  for (const f of ['../pages/container-control/ContainerControlPage.tsx', '../pages/dashboard/DashboardPage.tsx', '../components/container-control/PublicContainerTrackingView.tsx', './useJobTracking.ts']) {
    const src = read(f);
    assert.ok(/sailings/.test(src), `${f} reads sailings`);
  }
  assert.ok(/jobCarrierScac\([^)]*sailings/.test(read('./useJobTracking.ts')));
  assert.ok(/jobCarrierScac\([^)]*sailings/.test(read('../components/container-control/PublicContainerTrackingView.tsx')));
});

test('A4: two jobs sharing a container number each get their own MBL carrier', () => {
  const j1: any = { id: 'J1', jobType: 'Import', containers: [box('HLXU4410279')] };
  const j2: any = { id: 'J2', jobType: 'Import', containers: [box('HLXU4410279')] };
  const mbls = [
    { id: 'm-old', mblNumber: 'OLD1', shipmentId: 'J1', carrierName: 'Maersk', carrierScac: 'MAEU', containerNumbers: ['HLXU4410279'], linkedHbls: [] },
    { id: 'm-new', mblNumber: 'NEW1', shipmentId: 'J2', carrierName: 'Hapag-Lloyd', carrierScac: 'HLCU', containerNumbers: ['HLXU4410279'], linkedHbls: [] },
  ];
  assert.equal(tm.jobCarrierName(j1, mbls), 'Maersk');
  assert.equal(tm.jobCarrierName(j2, mbls), 'Hapag-Lloyd');
  assert.equal(tm.jobCarrierScac(j1, mbls), 'MAEU');
  assert.equal(tm.jobCarrierScac(j2, mbls), 'HLCU');
});

test('A4: the container-number match is only for a job nothing else links, and never to an MBL that belongs to another job', () => {
  const lonely: any = { id: 'J3', jobType: 'Import', containers: [box('HLXU4410279')] };
  const linkedElsewhere = [{ mblNumber: 'OLD1', shipmentId: 'J1', carrierName: 'Maersk', containerNumbers: ['HLXU4410279'] }];
  assert.equal(tm.jobCarrierName(lonely, linkedElsewhere), '', 'an MBL linked to another job is not borrowed');
  const unlinked = [{ mblNumber: 'FREE1', carrierName: 'ONE', containerNumbers: ['HLXU4410279'], linkedHbls: [] }];
  assert.equal(tm.jobCarrierName(lonely, unlinked), 'ONE', 'an unlinked MBL is matched by container when the job has no other link');
  // a job with its own explicit MBL link never also takes a container-number match
  const own: any = { id: 'J4', jobType: 'Import', mblNo: 'OWN1', containers: [box('HLXU4410279')] };
  const both = [
    { mblNumber: 'FREE1', carrierName: 'ONE', containerNumbers: ['HLXU4410279'], linkedHbls: [] },
    { mblNumber: 'OWN1', carrierName: 'MSC', containerNumbers: [], linkedHbls: [] },
  ];
  assert.equal(tm.jobCarrierName(own, both), 'MSC');
});

test('A5: one helper names the party of a row: consignee for imports, shipper for exports; the lifecycle header and the table both use it', () => {
  assert.equal(fleetLib.containerPartyName({ direction: 'Import', shipperName: 'Schelde Chemie NV', consigneeName: 'Mandvi Machine Tools' } as any), 'Mandvi Machine Tools');
  assert.equal(fleetLib.containerPartyName({ direction: 'Import', shipperName: 'Schelde Chemie NV', consigneeName: '' } as any), 'Schelde Chemie NV');
  assert.equal(fleetLib.containerPartyName({ direction: 'Export', shipperName: 'Exporter Ltd', consigneeName: 'Buyer GmbH' } as any), 'Exporter Ltd');
  assert.equal(fleetLib.containerPartyName({ direction: 'Export', shipperName: '', consigneeName: 'Buyer GmbH' } as any), '—');
  const src = read('../pages/container-control/ContainerControlPage.tsx');
  assert.ok(src.includes('containerPartyName(selectedContainerForLifecycle)'));
  assert.ok(src.includes('containerPartyName(c)'));
});
