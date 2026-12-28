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
// Fix 11 E6: these older cases check the split clocks (port demurrage + line detention); the combined default is tested in fix11-e
dd.setImportFreeTimeMode('split');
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
  // Fix 11 E6: the Dashboard fleet = Container Control's (unreturned import boxes of delivered jobs included)
  assert.match(dash, /buildActiveFleetContainers\(getFleetShipments\(shipments, managedContainers as any\[\]\), managedContainers, ddTariffs/);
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
  // Fix 11 H6 / R7: money with ₹ and paise
  assert.equal(fleetLib.ddAccruedText(base), '₹12,500.00 accrued');
  assert.equal(fleetLib.ddAccruedText({ ...base, isClosed: true }), 'Final charge ₹12,500.00');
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
  // Fix 11 E6: the arrival day is day 1 (free until arrival + free days - 1)
  assert.equal(an.noticeFreeTimeExpiry({ ...job, actualArrival: '2026-12-10' }, 14), '23-Dec-2026');
  assert.equal(an.noticeFreeTimeExpiry({ ...job, dischargeDate: '2026-12-11' }, 14), '24-Dec-2026');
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
  assert.match(gs, /const v = trackingOf\(x\); return \{ text: statusPillLabel\(v\) \|\| getShipmentStatusBadge\(v\.status as any\)\.label/);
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

// ───────────────────────────── D8 ─────────────────────────────
test('D8: EGM completeness counts every export job on the voyage, names the missing ones, and is "ready" only when nothing is missing', async () => {
  const egm = await import('../egm-filing/utils/egmLines.ts');
  const ship = (id: string, hbl: string, extra: any = {}) => ({ id, jobType: 'Export', status: 'sailed', vesselName: 'MAERSK KUTCH', voyageNumber: '652W', hblNo: hbl, containers: [box('MRKU0000001')], ...extra });
  const src: any = { hbls: [], shipments: [ship('MT-264840', 'H-1'), ship('MT-264846', 'H-2'), ship('MT-IMP', 'H-9', { jobType: 'Import' })] };
  const filing: any = { vesselName: 'MAERSK KUTCH', voyageNumber: '652W', hblList: ['H-1'], sailedDate: '22-12-2026' };
  const okLine: any = { hblNumber: 'H-1', validated: true };
  const c = egm.egmCompleteness(filing, [okLine], src, TODAY);
  assert.equal(c.total, 2, 'the import job is not counted');
  assert.equal(c.percent, 50);
  assert.deepEqual(c.missingJobs, ['MT-264846']);
  assert.equal(c.ready, false);
  assert.equal(c.sailed, false, 'sailing on 22-Dec is after 21-Dec');
  const all = egm.egmCompleteness({ ...filing, hblList: ['H-1', 'H-2'] }, [okLine, { hblNumber: 'H-2', validated: true }], src, TODAY);
  assert.equal(all.percent, 100);
  assert.equal(all.ready, true);
  const oneBad = egm.egmCompleteness({ ...filing, hblList: ['H-1', 'H-2'] }, [okLine, { hblNumber: 'H-2', validated: false }], src, TODAY);
  assert.equal(oneBad.ready, false);
  const view = read('../egm-filing/components/EgmDetailView.tsx');
  assert.match(view, /Deadline starts at sailing/);
  assert.match(view, /comp\.sailed \? 'Total Sailed HBLs' : 'HBLs'/);
  assert.match(view, /comp\.ready \? 'CHA handoff file ready/);
  assert.match(read('../egm-filing/components/EgmManifestList.tsx'), /\(filing\.hblList \|\| \[\]\)\.length/);
  const print = await import('./manifestPrintModels.ts');
  const ctx: any = { firm: { legalName: 'X', manifestFormatsApproved: false }, numbering: {}, now: TODAY, seqs: {} };
  assert.equal(print.buildEgmPrintModel({ lines: [{ leoDate: '10-Dec-2026' }] }, ctx).fileReady, false);
  assert.equal(print.buildEgmPrintModel({ lines: [{ leoDate: '10-Dec-2026' }], fileReady: true }, ctx).fileReady, true);
});

// ───────────────────────────── D9 ─────────────────────────────
test('D9: manifest packages print the kind ("Packages" + warning when none); slot operator from the sailing; overrides saved per voyage (synced)', async () => {
  const pk = await import('./packageKind.ts');
  assert.deepEqual(pk.manifestPackages(80, 'Drums'), { text: '80 Drums', kindMissing: false });
  assert.deepEqual(pk.manifestPackages(80, ''), { text: '80 Packages', kindMissing: true });
  assert.deepEqual(pk.manifestPackages(undefined, '', '1200 Bags'), { text: '1200 Bags', kindMissing: false });
  assert.deepEqual(pk.manifestPackages(undefined, '', '1200'), { text: '1200 Packages', kindMissing: true });
  assert.deepEqual(pk.manifestPackages(40, '', '', 'Cartons'), { text: '40 Cartons', kindMissing: false }, 'the job kind');
  assert.deepEqual(pk.manifestPackages(undefined, '', ''), { text: '', kindMissing: false });
  const rec = await import('./cargoManifestRecord.ts');
  assert.equal(rec.manifestSlotOperator({ slotOperatorName: 'Unifeeder' }), 'Unifeeder');
  assert.equal(rec.manifestSlotOperator({ slotOperatorName: '' }), 'Not set');
  let list = rec.withManifestOverride([], 'X-PRESS ANNAPURNA', '653W', 'H1::C1', 'NEW TEXT', { reason: 'Customs asked', by: 'Aman', at: '2026-12-23T10:00:00Z' });
  list = rec.withManifestOverride(list, 'MAERSK KUTCH', '652W', 'H9::C9', 'OTHER', { reason: 'r', by: 'Aman', at: '2026-12-23T10:00:00Z' });
  assert.deepEqual(rec.overridesFor(list, 'x-press annapurna', '653w'), { 'H1::C1': 'NEW TEXT' });
  assert.equal(list[0].overrides['H1::C1'].reason, 'Customs asked');
  list = rec.withManifestOverride(list, 'X-PRESS ANNAPURNA', '653W', 'H1::C1', null, { reason: '', by: 'Aman', at: '2026-12-23T11:00:00Z' });
  assert.deepEqual(rec.overridesFor(list, 'X-PRESS ANNAPURNA', '653W'), {});
  assert.deepEqual(rec.overridesFor(list, 'MAERSK KUTCH', '652W'), { 'H9::C9': 'OTHER' }, 'the other voyage is kept');
  const { syncProblems } = await import('./syncProof.ts');
  assert.deepEqual(syncProblems({ storageKey: 'maps_cargo_manifests_v1', snapshotKey: 'cargoManifests', stateVar: 'cargoManifests', list: true }), []);
  const page = read('../pages/manifests/CargoManifestPage.tsx');
  assert.doesNotMatch(page, /useState<Record<string, string>>\(\{\}\)/, 'overrides are not page state');
  assert.doesNotMatch(page + read('../utils/sailingGenerators.ts'), /DIRECT CARRIER/);
  assert.match(page, /data-package-kind-missing/);
  const tdr = await import('./tdrView.ts');
  const voyages: any[] = [{ vesselName: 'A', voyageNo: '1' }, { vesselName: 'B', voyageNo: '2' }, { vesselName: 'C', voyageNo: '3' }];
  const jobs: any[] = [{ vesselName: 'A', voyageNumber: '1', jobType: 'Export' }, { vesselName: 'B', voyageNumber: '2', jobType: 'Import' }];
  assert.deepEqual(tdr.cargoManifestVoyages(voyages as any, jobs).map(v => v.vesselName), ['A', 'C']);
});

// ───────────────────────────── D11 ─────────────────────────────
test('D11: SAC = line SAC, else Charge Master SAC, else "SAC missing" (screen, PDF, GSTR-1); warning before Issue', async () => {
  const sac = await import('./sacCode.ts');
  const cm: any[] = [{ code: 'THC-O', name: 'Origin Terminal Handling Charges (THC)', sacCode: '996719' }, { code: 'DOC', name: 'Documentation Fee', sacCode: '' }];
  assert.equal(sac.resolveLineSac({ hsnSacCode: '996511', description: 'THC-O' }, cm), '996511', 'the line wins');
  assert.equal(sac.resolveLineSac({ hsnSacCode: '', chargeCode: 'thc-o' }, cm), '996719');
  assert.equal(sac.resolveLineSac({ hsnSacCode: '', description: 'Origin Terminal Handling Charges (THC)' }, cm), '996719');
  assert.equal(sac.sacText({ hsnSacCode: '', description: 'Documentation Fee' }, cm), 'SAC missing');
  assert.equal(sac.sacText({ hsnSacCode: '', description: 'Something new' }, cm), 'SAC missing');
  assert.deepEqual(sac.linesMissingSac([{ hsnSacCode: '996511', description: 'Ocean' }, { hsnSacCode: '', description: 'Misc' }], cm), ['Misc']);
  const gst = await import('./gstCompliance.ts');
  const inv: any = { invoiceType: 'Tax Invoice', exchangeRate: 1, igstAmount: 0, lineItems: [{ hsnSacCode: '', description: 'Misc', amount: 100, gstRate: 18, currency: 'INR' }], billToGstin: '' };
  const rows = gst.computeGstr1HsnSummary([inv], '24');
  assert.equal(rows[0].sacCode, 'SAC missing');
  const modal = read('../pages/invoicing/CreateInvoiceModal.tsx');
  assert.doesNotMatch(modal, /hsnSacCode: partial\?\.hsnSacCode \|\| '996719'/);
  assert.match(modal, /linesMissingSac\(lineItems, chargeMaster\)/);
  assert.match(read('../components/common/PrintModal.tsx'), /String\(item\.hsnSacCode \|\| ''\)\.trim\(\) \|\| SAC_MISSING/);
  assert.doesNotMatch(read('../pages/invoicing/InvoicingPage.tsx'), /'996521'/);
});

// ───────────────────────────── D12 ─────────────────────────────
test('D12: ICEGATE EGM file and sailing pack use the EGM / sailing / HBL POL; blank + warning when missing (no INMUN)', async () => {
  const ice = await import('../egm-filing/utils/icegateExport.ts');
  assert.equal(ice.egmPortCode('Kandla (INIXY)'), 'INIXY');
  assert.equal(ice.egmPortCode('INIXY'), 'INIXY');
  assert.equal(ice.egmPortCode('Kandla'), '');
  const filing: any = { pol: 'Kandla', pod: 'Jebel Ali (AEJEA)', hblList: ['H1'], vesselName: 'V', voyageNumber: '1', sailedDate: '', iemNumber: '', amendments: [] };
  const csv = ice.generateIcegateCsvContent(filing, {}, [{ hblNumber: 'H1', containerNumber: 'C1', sealNumber: 'S', packageCountAndType: '1 Drums', grossWeightKg: 1, cargoDescription: 'X', sbNumber: '', leoDate: '' } as any]);
  const row = csv.split('\n')[1].split(',');
  assert.ok(!csv.includes('INMUN'), csv);
  assert.equal(row[row.length - 5], '', 'POL column blank');
  assert.equal(row[row.length - 4], 'AEJEA');
  assert.equal(ice.icegatePortWarnings(filing).length, 1);
  const sg = await import('../utils/sailingGenerators.ts');
  assert.deepEqual(sg.sailingPackPolWarnings({ polCode: '' }, [{ hblNumber: 'H1', polCode: '' }, { hblNumber: 'H2', polCode: 'INIXY' }]), ['POL not set for H1 (left blank in the EGM file)']);
  assert.deepEqual(sg.sailingPackPolWarnings({ polCode: 'INIXY' }, [{ hblNumber: 'H1', polCode: '' }]), []);
  assert.doesNotMatch(read('../utils/sailingGenerators.ts'), /h\.polCode \|\| 'INMUN'/);
});

// ───────────────────────────── D13 ─────────────────────────────
test('D13 / Fix 10 C7: the fake barcode scanner is gone from the booking wizard and its component is removed', () => {
  const wiz = read('../pages/shipments/CreateShipmentModal.tsx');
  assert.doesNotMatch(wiz, /Scan EIR/);
  assert.doesNotMatch(wiz, /BarcodeScannerModal/);
  // Fix 10 C7: the dead fake-scanner component (hardcoded sample container numbers) was deleted.
  assert.throws(() => read('../components/common/BarcodeScannerModal.tsx'));
});

// ───────────────────────────── D16 ─────────────────────────────
test('D16: Sailing Hub rows read the job, departure falls back to the job, HBL picker filtered, no invented dates', async () => {
  const sh = await import('./sailingHub.ts');
  const jobs: any[] = [
    { id: 'J1', jobType: 'Export', vesselName: 'X-PRESS ANNAPURNA', voyageNumber: '653W', polCode: 'INMUN', etd: '26-Dec-2026', hblNo: 'H1', containers: [box('TGHU1111111'), box('TGHU2222222')] },
    { id: 'J2', jobType: 'Import', vesselName: 'X-PRESS ANNAPURNA', voyageNumber: '653W', polCode: 'AEJEA', hblNo: 'H2', containers: [] },
  ];
  const hbls: any[] = [
    { id: 'h1', hblNumber: 'H1', shipmentId: 'J1', containers: [], oceanVessel: 'X-PRESS ANNAPURNA', voyageNo: '653W', polCode: 'INMUN' },
    { id: 'h2', hblNumber: 'H2', shipmentId: 'J2', containers: [], oceanVessel: 'X-PRESS ANNAPURNA', voyageNo: '653W', polCode: 'AEJEA' },
    { id: 'h3', hblNumber: 'H3', shipmentId: '', containers: [], oceanVessel: 'MAERSK KUTCH', voyageNo: '652W', polCode: 'INMUN' },
    { id: 'h4', hblNumber: 'H4', shipmentId: '', containers: [{ containerNumber: 'MSCU1' }], oceanVessel: 'X-PRESS ANNAPURNA', voyageNo: '653W', polCode: 'INMUN' },
  ];
  assert.equal(sh.hblBoxesText(hbls[0], jobs), 'TGHU1111111, TGHU2222222');
  assert.equal(sh.hblBoxesText(hbls[2], jobs), '—');
  assert.equal(sh.sailingDepartureDate({ vesselName: 'X-PRESS ANNAPURNA', voyageNo: '653W', etd: '', atd: '' } as any, jobs), '26-Dec-2026');
  assert.equal(sh.sailingDepartureDate({ vesselName: 'NONE', voyageNo: '1', etd: '' } as any, jobs), '');
  const sailings: any[] = [{ id: 's1', vesselName: 'OTHER', voyageNo: '1', hblIds: ['h4'], status: 'OPEN' }];
  const pick = sh.sailingHblCandidates({ vesselName: 'x-press annapurna', voyageNo: '653W', polCode: 'INMUN' }, hbls, jobs, sailings);
  assert.deepEqual(pick.fit.map(h => h.hblNumber), ['H1']);
  const why = Object.fromEntries(pick.other.map(o => [o.hbl.hblNumber, o.reason]));
  assert.match(why.H2, /POL AEJEA/);
  assert.match(why.H2, /import job/);
  assert.match(why.H3, /other vessel/);
  assert.match(why.H4, /already on sailing OTHER 1/);
  assert.equal(sh.sailingHblCandidates({ vesselName: '', voyageNo: '', polCode: '' }, hbls, jobs, []).fit.length, 0);
  const page = read('../pages/sailing-hub/SailingHubPage.tsx');
  assert.doesNotMatch(page, /'1 Container'/);
  assert.doesNotMatch(page, /hbls\.slice\(0, 12\)/);
  assert.doesNotMatch(page, /etd: addDaysFormatted|eta: addDaysFormatted|Cutoff: addDaysFormatted/);
  assert.match(page, /etd: newEtd,/);
});

// ───────────────────────────── D18 ─────────────────────────────
test('D18: the quote PDF prints the carrier only when one was chosen (never the first option)', () => {
  const pipe = read('../pages/rates-quotes/QuotationPipelinePage.tsx');
  assert.match(pipe, /carrierName: chosenCarrier,/);
  assert.doesNotMatch(pipe, /preferredCarrier = quote\.carrierOptions\?\.\[0\]/);
  assert.doesNotMatch(read('../pages/rates-quotes/QuoteRateBuilder.tsx'), /carrierOptions\?\.\[0\]\?\.carrier \|\| ''/);
});

// ───────────────────────────── D19 ─────────────────────────────
test('D19: due date = invoice date + credit days (party, else company default, else 0); typed due date wins', async () => {
  const due = await import('./invoiceDue.ts');
  assert.equal(due.creditDaysFor({ creditTermsDays: 30 }, { defaultCreditDays: 15 }), 30);
  assert.equal(due.creditDaysFor({ creditTermsDays: 0 }, { defaultCreditDays: 15 }), 15);
  assert.equal(due.creditDaysFor(null, null), 0);
  assert.equal(due.dueDateFor('17 Dec 2026', 30), '16 Jan 2027');
  assert.equal(due.dueDateFor('17-Dec-2026', 0), '17 Dec 2026');
  assert.equal(due.dueDateFor('not a date', 30), '');
  assert.equal(due.creditTermsText(30), '30 days credit');
  assert.equal(due.creditTermsText(0), 'Due on receipt');
  const modal = read('../pages/invoicing/CreateInvoiceModal.tsx');
  assert.match(modal, /if \(dueTouched\) return;/);
  assert.match(modal, /setCreditDays\(creditDaysFor\(found, firmDetails as any\)\)/);
  assert.doesNotMatch(modal, /useState\('14 Days Credit'\)/);
  assert.match(read('../pages/settings/SettingsPage.tsx'), /data-default-credit-days/);
});

// ───────────────────────────── D20 ─────────────────────────────
test('D20: Payables Gross - TDS = Net; Unpaid and Settled on the Net basis', async () => {
  const { payablesTotals } = await import('./payablesTotals.ts');
  const t = payablesTotals([
    { totalAmountINR: 11800, tdsAmountINR: 200, paidAmountINR: 0 },
    { totalAmountINR: 5900, tdsAmountINR: 100, paidAmountINR: 5800, status: 'Paid' },
    { totalAmountINR: 1000, tdsAmountINR: 0, paidAmountINR: 0, deleted_at: '2026-12-01' },
  ]);
  assert.equal(t.grossINR, 17700);
  assert.equal(t.tdsINR, 300);
  assert.equal(t.netINR, t.grossINR - t.tdsINR);
  assert.equal(t.paidINR, 5800);
  assert.equal(t.unpaidINR, 11600);
  assert.equal(t.paidINR + t.unpaidINR, t.netINR);
  assert.match(read('../pages/payables/PayablesPage.tsx'), /Total Cost Booked \(Net\)/);
});

// ───────────────────────────── D21 / D22 ─────────────────────────────
test('D21 / D22: foreign vendor or currency starts at GST 0 / TDS None; bill container must be a job box; Loss badge', async () => {
  const vb = await import('./vendorBillChecks.ts');
  assert.equal(vb.isForeignBill({ type: 'Overseas Agent', country: 'Germany' }, 'INR'), true);
  assert.equal(vb.isForeignBill({ type: 'Carrier', country: 'Denmark' }, 'INR'), true);
  assert.equal(vb.isForeignBill({ type: 'Carrier', country: 'India' }, 'INR'), false);
  assert.equal(vb.isForeignBill({ type: 'CFS Operator', country: 'India' }, 'USD'), true);
  assert.equal(vb.isForeignBill({ type: 'Transporter', country: 'India' }, 'INR'), false);
  const job = { containers: [{ containerNumber: 'MSCU7712359' }, { containerNumber: 'MSCU7712343' }] };
  assert.deepEqual(vb.billContainerCheck('', job), { ok: true, boxes: ['MSCU7712359', 'MSCU7712343'] });
  assert.equal(vb.billContainerCheck('mscu 7712343', job).ok, true);
  assert.equal(vb.billContainerCheck('TGHU0000001', job).ok, false);
  assert.equal(vb.isLossMargin(-1), true);
  assert.equal(vb.isLossMargin(0), false);
  assert.equal(vb.isLossMargin(-5, true), false, 'awaiting re-bill is not a loss');
  const page = read('../pages/payables/PayablesPage.tsx');
  assert.match(page, /data-foreign-gst-hint/);
  assert.match(page, /data-loss-badge/);
  assert.match(read('../pages/shipments/ShipmentDetailPage.tsx'), /data-loss-badge/);
});

// ───────────────────────────── D23 ─────────────────────────────
test('D23: agent ledger currency from its entries, running balance, "Paid to agent" direction, "Recorded" toast', async () => {
  const al = await import('./agentLedger.ts');
  const tx: any[] = [{ type: 'Debit', amount: 1000, currency: 'EUR' }, { type: 'Credit', amount: 400, currency: 'EUR' }, { type: 'Debit', amount: 50, currency: 'USD' }];
  assert.equal(al.ledgerCurrency(tx), 'EUR');
  assert.equal(al.ledgerCurrency([]), '');
  // Fix 11 F6: the running balance is per currency (the USD entry is not added to the EUR balance)
  assert.deepEqual(al.runningBalances(tx), [-1000, -600, -50]);
  assert.equal(al.wireType('paid'), 'Debit');
  assert.equal(al.wireType('received'), 'Credit');
  const page = read('../pages/accounting/AgentAccountingPage.tsx');
  assert.match(page, /Credit \(received\)/);
  assert.match(page, /Debit \(owed\)/);
  assert.doesNotMatch(page, /agentCode\.includes\('DE'\)/);
  assert.match(page, /showToast\('success', 'Recorded'/);
  assert.doesNotMatch(page, /Transferred/);
});

// ───────────────────────────── D24 / D25 ─────────────────────────────
test('D24 / D25: LCL voyage from the sailing record and removal confirm; notice Acknowledged and Paid counted apart', async () => {
  const sh = await import('./sailingHub.ts');
  const sailings: any[] = [{ vesselName: 'MSC JADE', voyageNo: '437W' }];
  assert.deepEqual(sh.lclManifestVoyage('MSC JADE / 437W', sailings), { vessel: 'MSC JADE', voyage: '437W', fromSailing: true });
  assert.deepEqual(sh.lclManifestVoyage('ONE COMMITMENT 028E', sailings), { vessel: 'ONE COMMITMENT 028E', voyage: '', fromSailing: false });
  const lcl = read('../pages/consolidation/ConsolidationPage.tsx');
  assert.match(lcl, /askYesNo\(\{ title: 'Remove this consignment\?'/);
  assert.doesNotMatch(lcl, /split\(\/\\s\+\/\)\.pop\(\)/);
  const an = await import('./arrivalNoticeView.ts');
  const shipments: any[] = [{ id: 'J1', jobType: 'Import', hblNo: 'H1' }, { id: 'J2', jobType: 'Import', hblNo: 'H2' }];
  const invoices: any[] = [
    { id: 'i1', shipmentId: 'J1', invoiceType: 'Tax Invoice', status: 'Paid' },
    { id: 'i2', shipmentId: 'J2', invoiceType: 'Tax Invoice', status: 'Issued' },
    { id: 'i3', shipmentId: 'J2', invoiceType: 'Credit Note', status: 'Issued' },
  ];
  const money = (i: any) => ({ status: i.status });
  assert.equal(an.noticeIsPaid({ hblNumber: 'H1' }, shipments, [], invoices, money), true);
  assert.equal(an.noticeIsPaid({ hblNumber: 'H2' }, shipments, [], invoices, money), false);
  assert.equal(an.noticeIsPaid({ hblNumber: 'H9' }, shipments, [], invoices, money), false);
  const page = read('../pages/arrival-notices/ArrivalNoticePage.tsx');
  assert.match(page, /data-an-ack-count/);
  assert.match(page, /data-an-paid-count/);
});
