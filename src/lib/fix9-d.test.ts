/**
 * Fix 9, Part D: wrong numbers, sync and fake text.
 * Pure rules are tested directly; screen wiring is checked as source text (same style as fix7.test.ts).
 * Every test passes its own "today" so none depends on the real clock.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');
const dd = await import('./ddTariffs.ts');
const fleetLib = await import('./containerFleet.ts');

const TODAY = new Date(2026, 11, 21); // 21-Dec-2026
const box = (no: string) => ({ id: `cntr-${no}`, containerNumber: no, equipmentType: "40'HC", sealNumber: 'S1' });
const tariff = (direction: string) => ({
  id: `t-${direction}`, line: 'MSCU', port: 'INMUN', size: '40', direction, freeDays: 10, currency: 'INR',
  slabs: [{ fromDay: 1, toDay: null, ratePerDay: 2500 }],
});
const exportJob = (extra: any = {}): any => ({
  id: 'MAPS-241397', jobType: 'Export', status: 'booked', polCode: 'INMUN', podCode: 'AEJEA', carrierName: 'MSC', carrierScac: 'MSCU',
  containers: [box('MSCU7712343'), box('MSCU7712359')], ...extra,
});
const pickedUp = (no: string, date: string, extra: any = {}): any => ({
  id: `m-${no}`, containerNumber: no, shipmentId: 'MAPS-241397', direction: 'Export', currentStage: 'EMPTY PICKED UP',
  stageHistory: [{ stage: 'EMPTY PICKED UP', timestamp: `${date} 09:00` }], eirLog: [{ eirNumber: 'E1', date, direction: 'OUT' }], ...extra,
});

// ───────────────────────────── D1 ─────────────────────────────
test('D1: the job D&D card lists each box with the Container Control numbers, total = sum of boxes', () => {
  const job = exportJob();
  const recs = [pickedUp('MSCU7712359', '2026-12-01'), pickedUp('MSCU7712343', '2026-12-05')];
  const tariffs = [tariff('Export Detention')] as any;
  const jc = fleetLib.jobBoxClocks(job, recs, tariffs, [], [], [], { today: TODAY });
  assert.equal(jc.boxes.length, 2);
  const fleet = fleetLib.buildActiveFleetContainers([job], recs, tariffs, [], [], [], { today: TODAY });
  const sum = fleetLib.summarizeFleetRisk(fleet, [job], tariffs, { today: TODAY });
  for (const b of jc.boxes) assert.equal(b.dd.accruedChargesINR, sum.byRowId.get(b.row.id)!.accruedChargesINR);
  // box 59: 20 days - 10 free = 10 x 2,500; box 43: 16 days - 10 free = 6 x 2,500
  assert.equal(jc.totalINR, 25000 + 15000);
  assert.equal(jc.totalINR, sum.exposureINR);
  const page = read('../pages/shipments/ShipmentDetailPage.tsx');
  assert.match(page, /jobBoxClocks\(shipment, managedContainers, ddTariffs/);
  assert.match(page, /data-job-dd-boxes/);
});

// ───────────────────────────── D2 / D26 ─────────────────────────────
test('D2: one group per box: Not started, No rate and Closed are their own groups; Dashboard At-Risk = overdue + critical', () => {
  const job = exportJob({ containers: [box('MSCU7712343'), box('MSCU7712359'), box('MSCU7712360')] });
  const recs = [
    pickedUp('MSCU7712359', '2026-12-01'),
    pickedUp('MSCU7712360', '2026-12-01', { stageHistory: [{ stage: 'EMPTY PICKED UP', timestamp: '2026-12-01 09:00' }, { stage: 'GATE-IN', timestamp: '2026-12-08 10:00' }] }),
  ];
  const tariffs = [tariff('Export Detention')] as any;
  const fleet = fleetLib.buildActiveFleetContainers([job], recs, tariffs, [], [], [], { today: TODAY });
  const s = fleetLib.summarizeFleetRisk(fleet, [job], tariffs, { today: TODAY });
  assert.equal(s.overdue, 1);
  assert.equal(s.notStarted, 1);
  assert.equal(s.closed, 1);
  assert.equal(s.running + s.notStarted + s.noRate + s.closed, s.safe);
  assert.equal(s.safe + s.watch + s.critical + s.overdue, s.total);
  const noRate = fleetLib.summarizeFleetRisk(fleet, [job], [], { today: TODAY });
  assert.equal(noRate.noRate, 1, 'the running clock without a rate (the closed one stays Closed)');
  const risk = fleetLib.countContainerRisk(fleet, [job], tariffs, { today: TODAY });
  assert.equal(risk.overdue + risk.urgent, s.overdue + s.critical);
  const dash = read('../pages/dashboard/DashboardPage.tsx');
  assert.match(dash, /const atRiskCount = containerRisk\.overdue \+ containerRisk\.urgent;/);
  assert.match(dash, /buildActiveFleetContainers\(activeShipmentsList, managedContainers, ddTariffs/);
  const page = read('../pages/container-control/ContainerControlPage.tsx');
  assert.match(page, /data-dd-gauge-not-started/);
  assert.match(page, /data-dd-gauge-no-rate/);
  assert.match(page, /data-dd-accrued=/);
});

test('D2: clock names by kind and "Rs X accrued" text', () => {
  const base: any = { clockKind: 'Demurrage', isClosed: false, accruedChargesINR: 12500 };
  assert.equal(fleetLib.ddClockLabel(base, 'Import'), 'Import demurrage');
  assert.equal(fleetLib.ddClockLabel({ ...base, clockKind: 'Detention' }, 'Import'), 'Import detention');
  assert.equal(fleetLib.ddClockLabel({ ...base, clockKind: 'Detention' }, 'Export'), 'Export detention');
  assert.equal(fleetLib.ddAccruedText(base), 'Rs 12,500 accrued');
  assert.equal(fleetLib.ddAccruedText({ ...base, isClosed: true }), 'Final charge Rs 12,500');
  assert.equal(fleetLib.ddAccruedText({ ...base, accruedChargesINR: 0 }), '');
  const view = read('../components/container-control/PublicContainerTrackingView.tsx');
  assert.match(view, /ddClockLabel\(dd, container\.direction\)/);
  assert.doesNotMatch(view, /Penal Demurrage Accruing/);
});

test('D26: a delivered / closed box is never SAFE with a countdown', () => {
  const job = exportJob({ status: 'delivered', containers: [box('MSCU7712359')] });
  const r = dd.computeDnD(job.id, { shipments: [job], managedContainers: [], containerNumber: 'MSCU7712359', companyTariffs: [tariff('Export Detention')] as any, today: TODAY });
  assert.equal(r.isClosed, true);
  assert.equal(fleetLib.ddGroupOf(r), 'Closed');
  assert.notEqual(r.badgeText, '🟢 SAFE');
  const page = read('../pages/container-control/ContainerControlPage.tsx');
  assert.match(page, /Fix 9 D26: a closed \/ not-started \/ no-rate box shows its group, never a countdown/);
});

// ───────────────────────────── D17 ─────────────────────────────
test('D17: an export detention clock stops at gate-in; without one it stops at sailing with the note; closed clocks are not live exposure', () => {
  const tariffs = [tariff('Export Detention')] as any;
  // sailed (job ATD 08-Dec), no gate-in: stops at 08-Dec with the note
  const sailed = exportJob({ atd: '2026-12-08', containers: [box('MRKU8891235')] });
  const rec = pickedUp('MRKU8891235', '2026-11-28', { shipmentId: sailed.id, currentStage: 'DISCHARGED', stageHistory: [{ stage: 'EMPTY PICKED UP', timestamp: '2026-11-28 09:30' }, { stage: 'DISCHARGED', timestamp: '2026-12-18 16:00' }] });
  const r = dd.computeDnD(sailed.id, { shipments: [sailed], managedContainers: [rec], containerNumber: 'MRKU8891235', companyTariffs: tariffs, today: TODAY });
  assert.equal(r.isClosed, true);
  assert.equal(r.endDateFormatted, '08-Dec-2026');
  assert.equal(r.daysUsed, 10);
  assert.match(r.statusText, /Stopped at sailing \(port gate-in date not entered\)/);
  const r2 = dd.computeDnD(sailed.id, { shipments: [sailed], managedContainers: [rec], containerNumber: 'MRKU8891235', companyTariffs: tariffs, today: new Date(2027, 0, 20) });
  assert.equal(r2.accruedChargesINR, r.accruedChargesINR, 'the stopped clock does not grow');
  // box stage LEO/LOADED dated 06-Dec wins over the job ATD
  const loaded = { ...rec, stageHistory: [...rec.stageHistory, { stage: 'LEO/LOADED', timestamp: '2026-12-06 12:00' }] };
  assert.equal(dd.computeDnD(sailed.id, { shipments: [sailed], managedContainers: [loaded], containerNumber: 'MRKU8891235', companyTariffs: tariffs, today: TODAY }).endDateFormatted, '06-Dec-2026');
  // a real gate-in comes first and has no note
  const gated = { ...rec, stageHistory: [...rec.stageHistory, { stage: 'GATE-IN', timestamp: '2026-12-04 10:00' }] };
  const g = dd.computeDnD(sailed.id, { shipments: [sailed], managedContainers: [gated], containerNumber: 'MRKU8891235', companyTariffs: tariffs, today: TODAY });
  assert.equal(g.endDateFormatted, '04-Dec-2026');
  assert.doesNotMatch(g.statusText, /Stopped at sailing/);
  // not sailed: keeps running
  const open = exportJob({ containers: [box('MRKU8891235')] });
  const o = dd.computeDnD(open.id, { shipments: [open], managedContainers: [{ ...rec, currentStage: 'EMPTY PICKED UP', stageHistory: [rec.stageHistory[0]] }], containerNumber: 'MRKU8891235', companyTariffs: tariffs, today: TODAY });
  assert.equal(o.isClosed, false);
  // live exposure excludes closed clocks; their final charge is counted separately
  const fleet = fleetLib.buildActiveFleetContainers([sailed], [rec], tariffs, [], [], [], { today: TODAY });
  const s = fleetLib.summarizeFleetRisk(fleet, [sailed], tariffs, { today: TODAY });
  assert.equal(s.exposureINR, 0);
  assert.equal(s.closedChargeINR, r.accruedChargesINR);
});
