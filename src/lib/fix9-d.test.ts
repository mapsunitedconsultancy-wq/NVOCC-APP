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

// ───────────────────────────── D3 ─────────────────────────────
const tm = await import('./trackingMilestones.ts');
const importJob = (extra: any = {}): any => ({ id: 'MT-263475', jobType: 'Import', status: 'destination_cfs', polCode: 'BEANR', podCode: 'INMUN', eta: '2026-12-08', actualArrival: '2026-12-08', containers: [box('HLXU4410279')], ...extra });

test('D3: a box at DO RECEIVED with an EIR Out shows "Gated out" (with the EIR date) in the job status and milestones', () => {
  const job = importJob();
  const rec: any = {
    id: 'm1', containerNumber: 'HLXU4410279', shipmentId: job.id, direction: 'Import', currentStage: 'DO RECEIVED',
    stageHistory: [{ stage: 'DO RECEIVED', timestamp: '2026-12-09 10:00' }], eirLog: [{ eirNumber: 'E-77', date: '2026-12-10', direction: 'OUT' }],
  };
  const v = tm.buildJobTracking(job, { containers: [rec], today: TODAY });
  assert.equal(v.statusLabel, 'Gated out');
  assert.equal(v.headline, 'Gated out');
  const ms = v.milestones.find(m => m.key === 'gated_out');
  assert.ok(ms, 'gated-out milestone');
  assert.equal(ms!.date, '10-Dec-2026');
  assert.equal(tm.statusPillLabel(v), 'Gated out');
  assert.equal(rec.currentStage, 'DO RECEIVED', 'display only: the record is not changed');
  // never backwards: a delivered job stays delivered
  const done = tm.buildJobTracking({ ...job, status: 'delivered' }, { containers: [rec], today: TODAY });
  assert.equal(done.status, 'delivered');
  assert.notEqual(done.statusLabel, 'Gated out');
  // no EIR: no gated-out step
  const none = tm.buildJobTracking(job, { containers: [{ ...rec, eirLog: [] }], today: TODAY });
  assert.equal(none.milestones.some(m => m.key === 'gated_out'), false);
});

test('D3 / D15: the job Containers tab reads stage, location, EIR no. and VGM (with method) from the records', async () => {
  const { jobBoxView } = await import('./jobContainerView.ts');
  const row: any = { containerNumber: 'HLXU4410279', currentStage: 'GATED OUT', cfsLocation: 'Gateway CFS, Mundra', eirLog: [{ eirNumber: 'E-77', date: '2026-12-10', direction: 'OUT' }] };
  const vgms: any[] = [
    { containerNumber: 'HLXU 4410279', method: 'METHOD_1', weighbridgeReadingKg: 26450, cargoWeightKg: 22100, tareWeightKg: 3900, status: 'Verified', updatedAt: '2026-12-05' },
    { containerNumber: 'HLXU4410279', method: 'METHOD_2', cargoWeightKg: 1, tareWeightKg: 1, status: 'Rejected', updatedAt: '2026-12-06' },
  ];
  const v = jobBoxView({ containerNumber: 'HLXU4410279', vgmWeight: 99999, currentLocation: 'Typed on booking' }, row, vgms);
  assert.equal(v.stage, 'GATED OUT');
  assert.equal(v.location, 'Gateway CFS');
  assert.equal(v.eirText, 'EIR Out E-77');
  assert.equal(v.vgmKg, 26450, 'the weighed VGM, not the cargo weight typed on the booking');
  assert.equal(v.vgmMethod, 'Method 1 (weighed)');
  const nv = jobBoxView({ containerNumber: 'MSKU1234565', vgmWeight: 24000 }, undefined, vgms);
  assert.equal(nv.vgmKg, null);
  assert.equal(nv.vgmMethod, 'No VGM declaration');
  assert.equal(nv.stage, '—');
  const page = read('../pages/shipments/ShipmentDetailPage.tsx');
  assert.match(page, /jobBoxView\(c, fleetBox\?\.row, vgmDeclarations/);
});

// ───────────────────────────── D4 ─────────────────────────────
test('D4: "days at this stage" = whole days from the stage date; "—" when the stage has no date', () => {
  const job = importJob({ actualArrival: '', status: 'discharged' });
  const rec: any = { id: 'm1', containerNumber: 'HLXU4410279', shipmentId: job.id, direction: 'Import', currentStage: 'AT CFS', stageHistory: [{ stage: 'AT CFS', timestamp: '2026-12-10 09:00' }] };
  const [row] = fleetLib.buildActiveFleetContainers([job], [rec], [], [], [], [], { today: TODAY });
  assert.equal(row.daysAtStage, 11);
  assert.equal(fleetLib.stageDaysText(row), '11d at this stage');
  const [undated] = fleetLib.buildActiveFleetContainers([job], [{ ...rec, stageHistory: [] }], [], [], [], [], { today: TODAY });
  assert.equal(undated.stageSince, '');
  assert.equal(fleetLib.stageDaysText(undated), '—');
  assert.equal(fleetLib.stageDaysText({ stageSince: '2026-12-21', daysAtStage: 0 }), 'Today');
});

// ───────────────────────────── D5 ─────────────────────────────
test('D5: client view shows the real tax invoice, Credit Note labels, "EIR Out" and "Passed - no date"', async () => {
  const { eirNoteText } = await import('./jobContainerView.ts');
  assert.equal(eirNoteText('EIR E1 (out)'), 'EIR Out E1');
  assert.equal(eirNoteText('Shown from EIR E-9 (in)'), 'Shown from EIR In E-9');
  assert.equal(eirNoteText('Moved by ops'), 'Moved by ops');
  const view = read('../components/container-control/PublicContainerTrackingView.tsx');
  assert.match(view, /jobInvoices\.find\(i => \(i as any\)\.invoiceType !== 'Credit Note'\)/);
  assert.match(view, /data-client-credit-note/);
  assert.match(view, /'Passed - no date'/);
  assert.doesNotMatch(view, /'Complete'\)/);
});

// ───────────────────────────── D6 ─────────────────────────────
test('D6: notice free days from the one free-days rule; expiry = real arrival + free days, blank before arrival', async () => {
  const an = await import('./arrivalNoticeView.ts');
  const tariffs: any[] = [{ id: 'c1', line: 'MAEU', port: 'INMUN', size: '40', direction: 'Import Demurrage', freeDays: 14, currency: 'INR', slabs: [{ fromDay: 1, toDay: null, ratePerDay: 2500 }] }];
  const job: any = { id: 'J1', jobType: 'Import', carrierScac: 'MAEU', podCode: 'INMUN', eta: '2026-12-08', containers: [{ containerNumber: 'MRKU6129154', equipmentType: "40'HC" }] };
  assert.equal(an.noticeImportFreeDays({ job, ddTariffs: tariffs }), 14, 'company rate');
  assert.equal(an.noticeImportFreeDays({ job: { ...job, freeDaysQty: 7 }, ddTariffs: tariffs }), 7, 'booking wins over the company rate');
  assert.equal(an.noticeImportFreeDays({ explicit: 5, job, ddTariffs: tariffs }), 5, 'typed on the notice wins');
  assert.equal(an.noticeFreeTimeExpiry(job, 14), '', 'ETA alone never gives an expiry');
  assert.equal(an.noticeFreeTimeExpiry({ ...job, actualArrival: '2026-12-10' }, 14), '24-Dec-2026');
  assert.equal(an.noticeFreeTimeExpiry({ ...job, dischargeDate: '2026-12-11' }, 14), '25-Dec-2026');
  // a value already saved on the notice stays
  const kept = an.enrichArrivalNotice({ hblNumber: 'H1', freeDaysExpiryDate: '30-Dec-2026', grantedFreeDays: 14 }, { shipments: [{ ...job, hblNo: 'H1' }], hbls: [], mbls: [], ddTariffs: tariffs as any });
  assert.equal(kept.freeDaysExpiryDate, '30-Dec-2026');
  const page = read('../pages/arrival-notices/ArrivalNoticePage.tsx');
  assert.match(page, /data-notice-expiry/);
  assert.doesNotMatch(page, /onChange=\{e => setEditFreeExpiry\(e\.target\.value\)\}/);
});

// ───────────────────────────── D7 / D14 / D10 ─────────────────────────────
test('D7: portal "View as" lists shippers and consignees on jobs; labels and statuses follow the register', async () => {
  const portal = await import('./portalIdentity.ts');
  const names = portal.portalViewAsParties(
    [{ id: 'p1', name: 'Tapi Chem Industries Pvt Ltd' }, { id: 'p2', name: 'Mueller GmbH' }, { id: 'p3', name: 'Maersk Line' }, { id: 'p4', name: 'By Id Only' }],
    [{ shipperName: 'tapi chem  industries pvt ltd', consigneeName: 'Mueller GmbH' }, { shipperId: 'p4', shipperName: 'Other spelling' }]
  );
  assert.deepEqual(names, ['By Id Only', 'Mueller GmbH', 'Tapi Chem Industries Pvt Ltd']);
  const page = read('../pages/customer-portal/CustomerPortalPage.tsx');
  assert.match(page, />Total TEU</);
  assert.match(page, /Your live shipments/);
  assert.match(page, /<StatusPill status=\{portalTrackingOf\(s\)\.status\}/);
});

test('D14 / D10: global search badge and the Dashboard stream / donut use the register status and active jobs only', async () => {
  const gs = read('../components/common/GlobalSearchModal.tsx');
  assert.match(gs, /const v = trackingOf\(s\); return statusPillLabel\(v\) \|\| getShipmentStatusBadge\(v\.status as any\)\.label;/);
  const metrics = await import('./dashboardMetrics.ts');
  const jobs: any[] = [{ id: 'a', status: 'sailed' }, { id: 'b', status: 'delivered' }, { id: 'c', status: 'booked', deleted_at: 'x' }, { id: 'd', status: 'at_cfs' }];
  const mix = metrics.shipmentStatusMix(jobs);
  assert.equal(mix.some(m => m.key === 'delivered'), false);
  assert.equal(mix.reduce((a, m) => a + m.count, 0), 2);
  const tracked = metrics.shipmentStatusMix(jobs, s => (s.id === 'd' ? 'delivered' : String(s.status)));
  assert.equal(tracked.reduce((a, m) => a + m.count, 0), 1, 'a job the tracker shows as delivered leaves the mix');
  const dash = read('../pages/dashboard/DashboardPage.tsx');
  assert.match(dash, /if \(!isActiveShipment\(s\) \|\| view\.status === 'delivered'\) return false;/);
});
