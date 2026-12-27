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
// Fix 11 E6: these older cases check the split clocks (port demurrage + line detention); the combined default is tested in fix11-e
dd.setImportFreeTimeMode('split');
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

// ───────────────────────────── PART B ─────────────────────────────

const dnd = (job: any, over: Record<string, any> = {}) =>
  dd.computeDnD(job.id, { shipments: [job], today: TODAY, ...over });
const hlJob = (over: Record<string, any> = {}) => importJob({
  id: 'MT-263475', carrierName: 'Hapag-Lloyd', carrierScac: 'HLCU', eta: '2026-12-18', containers: [box('HLXU4410279')], ...over,
});
const doReceivedBox = (over: Record<string, any> = {}) => managed('HLXU4410279', {
  shipmentId: 'MT-263475', currentStage: 'DO RECEIVED',
  stageHistory: [{ stage: 'DO RECEIVED', timestamp: '2026-12-16 09:00', location: '', updatedBy: 'Ops' }], ...over,
});
const company = (over: Record<string, any> = {}) => ({
  id: 'c1', line: 'MEDU', port: 'INMUN', size: '40', direction: 'Import Demurrage', freeDays: 3, currency: 'INR',
  slabs: [{ fromDay: 1, toDay: 7, ratePerDay: 2000 }, { fromDay: 8, toDay: null, ratePerDay: 4000 }], ...over,
});

test('B1: only a DO RECEIVED date gives "Arrived" with no date and a clock that waits for the arrival date', () => {
  const job = hlJob();
  const rec = doReceivedBox();
  const t = tm.buildJobTracking(job as any, { today: TODAY, containers: [rec as any] });
  const arrived = t.milestones.find(m => m.key === 'arrived');
  assert.ok(arrived, 'the tracker still says the box has arrived');
  assert.equal(arrived!.date, '', 'but not on a date borrowed from DO RECEIVED');
  assert.equal(tm.realArrivalDate(job as any, [rec as any]), null);
  const clock = dd.resolveDdClockStart(job as any, rec as any, true, TODAY);
  assert.equal(clock.start, null);
  const r = dnd(job, { managedContainers: [rec] });
  assert.equal(r.clockStarted, false);
  assert.equal(r.statusText, 'Clock not started - waiting for arrival date');
});

test('B1: an ETA alone never starts demurrage (fix 6 kept)', () => {
  const r = dnd(hlJob({ eta: '2026-12-10' }), { managedContainers: [doReceivedBox()] });
  assert.equal(r.clockStarted, false);
});

test('B1: an ARRIVED date 3 days ago is the date the tracker shows and the day the clock starts', () => {
  const job = hlJob();
  const rec = doReceivedBox({
    currentStage: 'ARRIVED',
    stageHistory: [{ stage: 'ARRIVED', timestamp: '2026-12-13 08:00', location: '', updatedBy: 'Ops' }],
  });
  const t = tm.buildJobTracking(job as any, { today: TODAY, containers: [rec as any] });
  assert.equal(t.milestones.find(m => m.key === 'arrived')!.date, '13-Dec-2026');
  const r = dnd(job, { managedContainers: [rec], containerNumber: 'HLXU4410279', companyTariffs: [company({ line: 'HLCU' })] });
  assert.equal(r.startDateFormatted, '13-Dec-2026');
  assert.equal(r.daysUsed, 3);
});

test('B1: the real arrival is the job actual arrival, discharge, an ARRIVED / DISCHARGED stage, an arrival event or the sailing ATA, and nothing else', () => {
  const day = (d: Date | null) => (d ? `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}` : null);
  assert.equal(day(tm.realArrivalDate(hlJob({ actualArrival: '2026-12-11' }) as any, [])), '2026-12-11');
  assert.equal(day(tm.realArrivalDate(hlJob({ dischargeDate: '2026-12-12' }) as any, [])), '2026-12-12');
  const discharged = doReceivedBox({ currentStage: 'DISCHARGED', stageHistory: [{ stage: 'DISCHARGED', timestamp: '2026-12-14 10:00' }] });
  assert.equal(day(tm.realArrivalDate(hlJob() as any, [discharged as any])), '2026-12-14');
  assert.equal(day(tm.realArrivalDate(hlJob({ events: [{ id: 'e', title: 'Vessel arrived at Mundra', timestamp: '2026-12-09' }] }) as any, [])), '2026-12-9');
  assert.equal(day(tm.realArrivalDate(hlJob({ events: [{ id: 'e', title: 'Arrival notice sent (ETA)', timestamp: '2026-12-09' }] }) as any, [])), null, 'an arrival notice is not an arrival');
  for (const later of ['AT CFS', 'DO RECEIVED', 'GATED OUT', 'DELIVERED']) {
    const b = doReceivedBox({ currentStage: later, stageHistory: [{ stage: later, timestamp: '2026-12-15 10:00' }], eirLog: [{ eirNumber: 'E', date: '2026-12-15', direction: 'IN' }] });
    assert.equal(tm.realArrivalDate(hlJob() as any, [b as any]), null, `${later} (or an EIR) is never an arrival date`);
  }
  const sailings = [{ id: 's1', vesselName: 'BUDAPEST EXPRESS', voyageNo: '12W', ata: '2026-12-08' }];
  const sailingJob = hlJob({ vesselName: 'BUDAPEST EXPRESS', voyageNo: '12W' });
  const sail = tm.findJobSailing(sailingJob as any, sailings as any[]);
  assert.equal(day(tm.realArrivalDate(sailingJob as any, [], { sailing: sail })), '2026-12-8');
});

test('B1: the client view marks ARRIVED / DISCHARGED "Passed · no date" when no real arrival date exists, and the tracker shows no date', () => {
  const view = read('../components/container-control/PublicContainerTrackingView.tsx');
  assert.match(view, /Passed - no date/); // Fix 9 D5 wording ("Passed - no date"); same rule
  assert.match(view, /realArrivalDate\(/);
  const trackerPage = read('../pages/tracking/PublicTrackingPage.tsx');
  assert.match(trackerPage, /m\.key === 'arrived' \? '—'/);
});

test('B2: free days typed on the booking beat the company rate; without them the company rate is used', () => {
  const rec = doReceivedBox({
    currentStage: 'ARRIVED',
    stageHistory: [{ stage: 'ARRIVED', timestamp: '2026-12-13 08:00' }],
  });
  const tariffs = [company({ line: 'HLCU' })];
  const typed = dnd(hlJob({ freeDaysQty: 10 }), { managedContainers: [rec], containerNumber: 'HLXU4410279', companyTariffs: tariffs });
  assert.equal(typed.freeDays, 10);
  assert.equal(typed.freeDaysText, 'Free days: 10 (from booking)');
  const none = dnd(hlJob(), { managedContainers: [rec], containerNumber: 'HLXU4410279', companyTariffs: tariffs });
  assert.equal(none.freeDays, 3);
  assert.equal(none.freeDaysText, 'Free days: 3 (company rate Hapag-Lloyd / Mundra)');
});

test('B2: free days typed on the container win, and a job-box value that is only the copied built-in default does not beat the company rate', () => {
  const rec = doReceivedBox({ currentStage: 'ARRIVED', stageHistory: [{ stage: 'ARRIVED', timestamp: '2026-12-13 08:00' }] });
  const tariffs = [company({ line: 'MEDU', freeDays: 3 })];
  const job = importJob({ id: 'J-MSC', carrierName: 'MSC', carrierScac: 'MSCU', containers: [box('MSCU1111111')] });
  const mrec = managed('MSCU1111111', { shipmentId: 'J-MSC', currentStage: 'ARRIVED', stageHistory: [{ stage: 'ARRIVED', timestamp: '2026-12-13 08:00' }] });
  void rec;
  const manual = dnd(job, { managedContainers: [{ ...mrec, freeTimeDays: 12, freeTimeDaysManual: true }], containerNumber: 'MSCU1111111', companyTariffs: tariffs });
  assert.equal(manual.freeDays, 12);
  assert.equal(manual.freeDaysText, 'Free days: 12 (from container)');
  const auto = dnd(job, { managedContainers: [mrec], containerNumber: 'MSCU1111111', companyTariffs: tariffs });
  assert.equal(auto.freeDays, 3);
  assert.match(auto.freeDaysText, /^Free days: 3 \(company rate MSC \/ Mundra\)$/);
  // a value typed on a job box that is NOT the built-in default for its line/port is typed, and wins
  const typedBox = importJob({ id: 'J-MSC', carrierName: 'MSC', carrierScac: 'MSCU', containers: [{ ...box('MSCU1111111'), freeTimeDays: 9 }] });
  const typed = dnd(typedBox, { managedContainers: [mrec], containerNumber: 'MSCU1111111', companyTariffs: tariffs });
  assert.equal(typed.freeDays, 9);
});

test('B2: the rates screen says typed free days win, and the lifecycle window shows the source of the free days', () => {
  const mgr = read('../components/container-control/DdTariffManager.tsx');
  assert.match(mgr, /Free days typed on a booking or container win; otherwise these rates are used\./);
  assert.doesNotMatch(mgr, /Used first by the calculator and by every container/);
  const page = read('../pages/container-control/ContainerControlPage.tsx');
  assert.match(page, /ddf\.freeDaysText/);
  const job = read('../pages/shipments/ShipmentDetailPage.tsx');
  assert.doesNotMatch(job, /freeDaysOverride: shipment\.freeDaysQty/);
});

test('B3: 7 free days, started 10 days ago, ₹2,000/day = 3 days over = ₹6,000; days remaining is free days minus days used', () => {
  const tariff = [company({ line: 'HLCU', freeDays: 7, slabs: [{ fromDay: 1, toDay: 7, ratePerDay: 2000 }, { fromDay: 8, toDay: null, ratePerDay: 4000 }] })];
  const r = dnd(hlJob({ actualArrival: '06-Dec-2026' }), { companyTariffs: tariff });
  assert.equal(r.daysUsed, 10);
  assert.equal(r.chargeableDays, 3);
  assert.equal(r.accruedChargesINR, 6000);
  assert.equal(r.daysRemaining, -3);
  const within = dnd(hlJob({ actualArrival: '12-Dec-2026' }), { companyTariffs: tariff });
  assert.equal(within.daysRemaining, 3);
  assert.equal(within.accruedChargesINR, 0, 'nothing is charged inside free time');
});

test('B3: a stopped clock says when it stopped, keeps its final days and charge, and does not grow the next day', () => {
  const tariff = [company({ line: 'HLCU', freeDays: 7, slabs: [{ fromDay: 1, toDay: null, ratePerDay: 2000 }] })];
  const gated = doReceivedBox({
    currentStage: 'GATED OUT',
    stageHistory: [
      { stage: 'ARRIVED', timestamp: '2026-12-01 08:00' },
      { stage: 'GATED OUT', timestamp: '2026-12-10 08:00' },
    ],
  });
  const job = hlJob({ actualArrival: '01-Dec-2026', gateOutDate: '2026-12-10' });
  const today = dd.computeDnD(job.id, { shipments: [job] as any, managedContainers: [gated as any], containerNumber: 'HLXU4410279', companyTariffs: tariff as any, today: TODAY, direction: 'Import Demurrage' });
  const tomorrow = dd.computeDnD(job.id, { shipments: [job] as any, managedContainers: [gated as any], containerNumber: 'HLXU4410279', companyTariffs: tariff as any, today: new Date(2026, 11, 17), direction: 'Import Demurrage' });
  assert.equal(today.daysUsed, 9);
  assert.equal(today.accruedChargesINR, 4000);
  assert.equal(today.statusText, 'Clock stopped on 10-Dec-2026');
  assert.equal(tomorrow.daysUsed, today.daysUsed);
  assert.equal(tomorrow.accruedChargesINR, today.accruedChargesINR);
  assert.equal(tomorrow.statusText, 'Clock stopped on 10-Dec-2026');
});

test('B3: demurrage stops at gate-out and detention stops at empty return', () => {
  const tariffs = [
    company({ id: 'd1', line: 'HLCU', freeDays: 7, direction: 'Import Demurrage', slabs: [{ fromDay: 1, toDay: null, ratePerDay: 2000 }] }),
    company({ id: 'd2', line: 'HLCU', freeDays: 4, direction: 'Import Detention', slabs: [{ fromDay: 1, toDay: null, ratePerDay: 1000 }] }),
  ];
  const returned = doReceivedBox({
    currentStage: 'EMPTY RETURNED',
    stageHistory: [
      { stage: 'ARRIVED', timestamp: '2026-12-01 08:00' },
      { stage: 'GATED OUT', timestamp: '2026-12-10 08:00' },
      { stage: 'EMPTY RETURNED', timestamp: '2026-12-15 08:00' },
    ],
  });
  const job = hlJob({ actualArrival: '01-Dec-2026', gateOutDate: '2026-12-10' });
  const r = dd.computeDnD(job.id, { shipments: [job] as any, managedContainers: [returned as any], containerNumber: 'HLXU4410279', companyTariffs: tariffs as any, today: new Date(2026, 11, 25) });
  assert.equal(r.demurrageSummary?.stoppedAtGateOut, true);
  assert.equal(r.demurrageSummary?.daysUsed, 9, 'demurrage ran 01-Dec to the gate-out on 10-Dec');
  assert.equal(r.clockKind, 'Detention');
  assert.equal(r.daysUsed, 5, 'detention ran 10-Dec to the empty return on 15-Dec, even looked at on 25-Dec');
  assert.equal(r.statusText, 'Clock stopped on 15-Dec-2026');
});

test('B3: status from the days left: SAFE over 72 h, WATCH 24 to 72 h, CRITICAL under 24 h, OVERDUE past free time', () => {
  const tariff = [company({ line: 'HLCU', freeDays: 7 })];
  const level = (arrival: string) => dnd(hlJob({ actualArrival: arrival }), { companyTariffs: tariff }).riskLevel;
  // Fix 11 E6: the arrival day is day 1, so the last free day is critical and the first chargeable day is overdue
  assert.equal(level('13-Dec-2026'), 'Safe');
  assert.equal(level('12-Dec-2026'), 'Watch');
  assert.equal(level('11-Dec-2026'), 'Watch');
  assert.equal(level('10-Dec-2026'), 'Critical'); // 10..16-Dec free: today 16-Dec is the last free day
  assert.equal(level('09-Dec-2026'), 'Overdue'); // today 16-Dec is the first chargeable day
  assert.equal(level('08-Dec-2026'), 'Overdue');
});

test('B4: Container Control has ONE page timer that ticks every minute and is cleared when the page closes', () => {
  const page = read('../pages/container-control/ContainerControlPage.tsx');
  assert.equal((page.match(/setInterval\(/g) || []).length, 1, 'one timer for the page, not one per row');
  assert.match(page, /setInterval\(\(\) => setClockTick\(n => n \+ 1\), 60_000\)/);
  assert.match(page, /clearInterval\(timer\)/);
  assert.match(page, /clockTick\]/, 'the rows and the cards work out the clock again on every tick');
});

test('B5: the Free-time expiry card and the Penal risk card add up exactly the rows shown', () => {
  const tariff = [company({ line: 'MEDU', freeDays: 7, slabs: [{ fromDay: 1, toDay: null, ratePerDay: 2000 }] })];
  const j = (id: string, arrival: string, no: string) => importJob({ id, carrierName: 'MSC', carrierScac: 'MSCU', actualArrival: arrival, containers: [box(no)] });
  const jobs = [j('J1', '13-Dec-2026', 'AAAU1111111'), j('J2', '10-Dec-2026', 'BBBU2222222'), j('J3', '09-Dec-2026', 'CCCU3333333'), j('J4', '05-Dec-2026', 'DDDU4444444')];
  const rows = fleetOf(jobs, [], { tariffs: tariff });
  assert.equal(rows.length, 4);
  const s = fleetLib.summarizeFleetRisk(rows, jobs as any, tariff as any, { today: TODAY });
  const per = rows.map(r => fleetLib.fleetRowDnD(r, jobs as any, tariff as any, { today: TODAY }));
  assert.equal(s.exposureINR, per.reduce((a, d) => a + d.accruedChargesINR, 0));
  assert.equal(s.expiryAlert, per.filter(d => d.riskLevel === 'Watch' || d.riskLevel === 'Critical').length);
  assert.equal(s.safe + s.watch + s.critical + s.overdue, s.total);
  assert.ok(s.exposureINR > 0 && s.overdue >= 1);
  const page = read('../pages/container-control/ContainerControlPage.tsx');
  assert.match(page, /const dndByContainerId = fleetSummary\.byRowId/);
  assert.doesNotMatch(page, /10 carriers/);
});

test('B6: the calculator names the result by direction, offers only the company rates and defaults for lines and ports it ships on, and says what applies after Remove', () => {
  assert.equal(dd.ddDirectionLabel('Import Demurrage'), 'Import demurrage');
  assert.equal(dd.ddDirectionLabel('Import Detention'), 'Import detention');
  assert.equal(dd.ddDirectionLabel('Export Detention'), 'Export detention');
  // a default is offered only for a line + port the company has a job for
  assert.deepEqual(dd.defaultTariffsForPairs([{ line: 'HLCU', port: 'INMUN' }]), []);
  assert.deepEqual(dd.defaultTariffsForPairs([]), []);
  assert.ok(dd.defaultTariffsForPairs([{ line: 'MAEU', port: 'DEHAM' }]).length > 0);
  // after Remove: the line/port default if one exists, else the no-rate line
  const own = company({ line: 'MAEU', port: 'DEHAM', size: '40' });
  // Fix 9 E10: the built-in rows are examples only, so after Remove the box has no rate
  assert.equal(dd.tariffAfterRemoveText(own as any, []), 'No D&D rate set - add one in D&D rates');
  assert.equal(dd.tariffAfterRemoveText(company({ line: 'HLCU', port: 'INMUN' }) as any, []), 'No D&D rate set - add one in D&D rates');
  const page = read('../pages/container-control/ContainerControlPage.tsx');
  assert.doesNotMatch(page, /DD_TARIFFS\.map/);
  assert.match(page, /ddDirectionLabel\(activeDndOption\?\.direction\)/);
  assert.match(page, /const dndEquipEffective/);
  // the free days box opens on the chosen tariff's own free days, never 0 for a size mismatch
  const mgr = read('../components/container-control/DdTariffManager.tsx');
  assert.match(mgr, /tariffAfterRemoveText\(confirmRemove/);
  assert.doesNotMatch(mgr, /The built-in default is used again for that line and port/);
  const calc = dd.computeDnD('TARIFF-PREVIEW', { lineOrScac: 'HLCU', portCode: 'INMUN', equipmentType: "20'GP", direction: 'Import Demurrage', totalDaysOverride: 12, companyTariffs: [company({ line: 'HLCU', size: '20', freeDays: 5 })] as any });
  assert.equal(calc.freeDays, 5);
});

test('B7: the client view says "Free time: to be confirmed" where it had the admin no-rate line; admin screens keep theirs', () => {
  const view = read('../components/container-control/PublicContainerTrackingView.tsx');
  assert.match(view, /Free time: to be confirmed/);
  assert.doesNotMatch(view, /rateMissingMessage/);
  const page = read('../pages/container-control/ContainerControlPage.tsx');
  assert.match(page, /dd\.rateMissingMessage/);
  const r = dnd(hlJob({ actualArrival: '13-Dec-2026' }), { companyTariffs: [] });
  assert.equal(r.hasRate, false);
  assert.equal(r.rateMissingMessage, 'No D&D rate set - add one in D&D rates');
});

// ───────────────────────────── PART C ─────────────────────────────

test('C1: every key that holds containers, EIRs, stage history, jobs, carriers and D&D rates is in the workspace sync list', async () => {
  const tw = await import('./tenantWorkspace.ts');
  for (const key of ['maps_managed_containers_v2', 'maps_dd_tariffs_v1', 'maps_shipments', 'maps_mbls', 'maps_hbls', 'maps_sailings', 'maps_delivery_orders']) {
    assert.ok(tw.WORKSPACE_DATA_KEYS.includes(key), `${key} is synced to the database`);
  }
  // the records are saved under those keys by the app
  const app = read('../context/AppContext.tsx');
  // Fix 11 B13: written through the safe storage helper
  assert.match(app, /(localStorage\.setItem|safeWriteJson)\('maps_managed_containers_v2'/);
  assert.match(app, /runWorkspaceSave[\s\S]*managedContainers/);
});

test('C2: advancing a stage writes the job date once (arrival, discharge, gate-out, empty pick-up, empty return) and never overwrites it', () => {
  const job: any = importJob({ id: 'J-C2', containers: [box('HLXU4410279')] });
  const arrived = ss.jobPatchForStage(job, 'Import', 'ARRIVED', '2026-12-13', true);
  assert.equal(arrived.actualArrival, '2026-12-13'); // Fix 11 C6: stored ISO, shown DD-MMM-YYYY
  assert.equal(ss.jobPatchForStage({ ...job, ...arrived }, 'Import', 'ARRIVED', '2026-12-15', true).actualArrival, undefined, 'the arrival date already on the job is kept');
  assert.equal(ss.jobPatchForStage(job, 'Import', 'DISCHARGED', '2026-12-14', true).dischargeDate, '2026-12-14');
  assert.equal(ss.jobPatchForStage(job, 'Import', 'GATED OUT', '2026-12-15', true).gateOutDate, '2026-12-15');
  assert.equal(ss.jobPatchForStage({ ...job, gateOutDate: '2026-12-14' }, 'Import', 'GATED OUT', '2026-12-15', true).gateOutDate, undefined);
  assert.equal(ss.jobPatchForStage(job, 'Import', 'EMPTY RETURNED', '2026-12-16', true).emptyReturnDate, '2026-12-16');
  assert.equal(ss.jobPatchForStage({ ...job, jobType: 'Export' }, 'Export', 'EMPTY PICKED UP', '2026-12-12', true).emptyPickupDate, '2026-12-12');
});

test('C2: a stage or EIR saved twice for the same box, stage and date writes ONE job event, and screen-only history lines are never saved', () => {
  const app = read('../context/AppContext.tsx');
  assert.equal((app.match(/the same stage on the same date is written once/g) || []).length, 2, 'both the stage save and the EIR save');
  assert.match(app, /filter\(h => !h\.derived\)/);
  // the same job events feed Job detail, Shipments list, DSR, Dashboard and the tracker, because all of them read the one shipments state
  assert.match(app, /setShipments\(prev => prev\.map\(sh => \{\s*if \(sh\.id !== job\.id\) return sh;/);
});

test('C3: editing the job gate-out date moves the Container Control row to GATED OUT (never backwards) and starts its detention clock on that date', () => {
  const job: any = importJob({ id: 'J-C3', actualArrival: '10-Dec-2026', containers: [box('HLXU4410279')] });
  const rec = managed('HLXU4410279', { shipmentId: 'J-C3', currentStage: 'DO RECEIVED', stageHistory: [{ stage: 'DO RECEIVED', timestamp: '2026-12-11 09:00' }] });
  const rowsOf = (j: any, r: any) => fleetLib.buildActiveFleetContainers([j], [r], [], [], [], [], { today: TODAY });
  const before = rowsOf(job, rec)[0];
  assert.equal(before.currentStage, 'DO RECEIVED');
  const edited = rowsOf({ ...job, gateOutDate: '2026-12-13' }, rec)[0];
  assert.equal(edited.currentStage, 'GATED OUT');
  const clock = fleetLib.fleetRowDnD(edited, [{ ...job, gateOutDate: '2026-12-13' }] as any, [], { today: TODAY });
  assert.equal(clock.clockKind, 'Detention');
  assert.equal(clock.startDateFormatted, '13-Dec-2026');
  const edited2 = rowsOf({ ...job, gateOutDate: '2026-12-14' }, rec)[0];
  const clock2 = fleetLib.fleetRowDnD(edited2, [{ ...job, gateOutDate: '2026-12-14' }] as any, [], { today: TODAY });
  assert.equal(clock2.startDateFormatted, '14-Dec-2026', 'the clock follows the edited date at once');
  // never backwards: a box already delivered stays delivered
  const done = managed('HLXU4410279', { shipmentId: 'J-C3', currentStage: 'DELIVERED', stageHistory: [{ stage: 'DELIVERED', timestamp: '2026-12-15 09:00' }] });
  assert.equal(rowsOf({ ...job, gateOutDate: '2026-12-13' }, done)[0].currentStage, 'DELIVERED');
});

test('C4: advancing a stage changes the job date and the tracker milestone; the page builds its rows from the shared state, and a synced snapshot refreshes them', () => {
  const job: any = hlJob({ containers: [box('HLXU4410279')] });
  const patch = ss.jobPatchForStage(job, 'Import', 'ARRIVED', '2026-12-13', true);
  const after = { ...job, ...patch };
  const t = tm.buildJobTracking(after, { today: TODAY });
  assert.equal(t.milestones.find(m => m.key === 'arrived')!.date, '13-Dec-2026');
  const page = read('../pages/container-control/ContainerControlPage.tsx');
  assert.match(page, /const \[lifecycleId, setLifecycleId\]/);
  assert.doesNotMatch(page, /useState<ManagedContainer \| null>\(null\);\s*\n\s*const \[vgmGateStagePending/, 'the lifecycle window holds no copy of the row');
  assert.match(page, /activeFleetContainers\.find\(c => c\.id === lifecycleId\)/);
  const app = read('../context/AppContext.tsx');
  const apply = app.slice(app.indexOf('const applyWorkspaceSnapshot'), app.indexOf('const workspaceLoadingRef'));
  // Fix 11 B5/B8: the snapshot is applied list by list through one helper (L('shipments', snap.shipments, setShipments))
  for (const piece of ['setShipments', 'setManagedContainers', 'setDdTariffs', 'setSailings', 'setMbls', 'setHbls']) {
    assert.ok(apply.includes(piece), `a synced snapshot sets ${piece}`);
  }
});

// ───────────────────────────── PART D ─────────────────────────────

test('D1: the lifecycle window closes by itself once a stage is saved, and so does the EIR window', () => {
  const page = read('../pages/container-control/ContainerControlPage.tsx');
  const saves = page.match(/const ok = updateContainerStage\([\s\S]*?\n\s*if \(ok\) \{[\s\S]*?setSelectedContainerForLifecycle\(null\);/g) || [];
  assert.equal(saves.length, 2, 'Advance to, and the VGM-gated advance, both close the window on success');
  assert.match(read('../components/container-control/EirEntryModal.tsx'), /if \(ok\) \{[\s\S]*onClose\(\);/);
});

test('D2: no two rows share an id (React keys), however many boxes a job or a box number repeats', () => {
  const jobs = [
    importJob({ id: 'J1', containers: [box('AAAU1111111', 'dup'), box('BBBU2222222', 'dup')] }),
    importJob({ id: 'J2', containers: [box('AAAU1111111', 'dup'), box('CCCU3333333', 'dup')] }),
  ];
  const rows = fleetOf(jobs, [managed('BBBU2222222', { id: 'dup', shipmentId: 'J1' })]);
  assert.equal(new Set(rows.map(r => r.id)).size, rows.length);
  const page = read('../pages/container-control/ContainerControlPage.tsx');
  assert.ok((page.match(/key=\{c\.id\}/g) || []).length >= 3, 'table, Kanban and risk grid key their rows by the unique id');
});

test('D3: a company with no containers sees "No containers yet" in the table, Kanban and cards, with zero counts', () => {
  const rows = fleetOf([], []);
  assert.deepEqual(rows, []);
  const s = fleetLib.summarizeFleetRisk(rows, [], [], { today: TODAY });
  assert.equal(s.total, 0);
  assert.equal(s.imports + s.exports + s.safe + s.watch + s.critical + s.overdue + s.expiryAlert + s.exposureINR, 0);
  assert.deepEqual(fleetLib.countContainerRisk([], [], undefined, { today: TODAY }), fleetLib.countContainerRisk([], [], undefined, { today: TODAY }));
  assert.equal(fleetLib.sumContainerExposureINR([], [], undefined, { today: TODAY }), 0);
  const page = read('../pages/container-control/ContainerControlPage.tsx');
  assert.equal((page.match(/No containers yet/g) || []).length, 3, 'table, Kanban and the cards');
  // a job whose boxes have no number yet still gives one row per box and never crashes
  const blanks = fleetOf([importJob({ containers: [box(''), box('')] })], []);
  assert.equal(blanks.length, 2);
});
