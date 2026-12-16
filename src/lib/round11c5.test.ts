/**
 * Round 11c fix 5: tests for the pure rules (tracking, D&D, container stages, GSTR-1, credit notes, package kind ...).
 * Screen wiring that cannot run without a browser is checked as source text, in the same style as the earlier rounds.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');
const tm = await import('./trackingMilestones.ts');
const attn = await import('./jobAttention.ts');
const dv = await import('./dashboardView.ts');

const TODAY = new Date(2026, 11, 16); // 16-Dec-2026

const importJob = {
  id: 'MT-263475', jobType: 'Import', status: 'booked', statusLabel: 'Booked', createdDate: '10-Nov-2026',
  polCode: 'INMUN', polName: 'Mundra, India', originPortCode: 'BEANR', originPortName: 'Antwerp, Belgium',
  podCode: 'INMUN', podName: 'Mundra, India', vesselName: 'BUDAPEST EXPRESS', voyageNumber: '049E',
  etd: '2026-11-25', eta: '2026-12-18', carrierName: 'Maersk', containers: [],
  events: [{ id: 'e1', title: 'Booking Confirmed with Carrier', timestamp: '10-Nov-2026', location: 'Kutch', description: '' }],
};

test('A1: a sailed import with a future ETA reads In transit, with booked and sailed done, ETA current', () => {
  const v = tm.buildJobTracking(importJob, { today: TODAY });
  assert.equal(v.inTransit, true);
  assert.equal(v.headline, 'In transit');
  assert.equal(v.status, 'sailed');
  const keys = v.milestones.map(m => m.key);
  assert.deepEqual(keys, ['booked', 'sailed', 'eta']);
  assert.equal(v.milestones[0].location, 'Antwerp'); // the POL city, not the company's city
  assert.equal(v.milestones[0].state, 'done');
  assert.equal(v.milestones[1].state, 'done');
  assert.equal(v.milestones[1].date, '25-Nov-2026');
  assert.equal(v.milestones[2].state, 'current');
  assert.equal(v.milestones[2].date, '18-Dec-2026');
});

test('A1: nothing is invented - no arrival, DO or delivery step without data', () => {
  const v = tm.buildJobTracking(importJob, { today: TODAY });
  for (const k of ['arrived', 'do_issued', 'delivered', 'transhipment', 'gate_in', 'leo']) {
    assert.ok(!v.milestones.some(m => m.key === k), k);
  }
});

test('A1: arrival, DO and delivery are added only when recorded', () => {
  const arrived = tm.buildJobTracking({ ...importJob, actualArrival: '17-Dec-2026' }, { today: new Date(2026, 11, 18) });
  assert.equal(arrived.inTransit, false);
  assert.equal(arrived.status, 'discharged');
  assert.ok(arrived.milestones.some(m => m.key === 'arrived' && m.state === 'done'));
  const doIssued = tm.buildJobTracking({ ...importJob, actualArrival: '17-Dec-2026', doNumber: 'DO-1', doStatus: 'Issued' }, { today: new Date(2026, 11, 18) });
  assert.equal(doIssued.status, 'destination_cfs');
  assert.equal(doIssued.statusLabel, 'DO Issued');
});

test('A1: an export is "sailed" only on a real record (ATD / sailing / status), never on ETD alone', () => {
  const exp = { id: 'MT-1', jobType: 'Export', status: 'booked', statusLabel: 'Booked (Awaiting CFS)', polCode: 'INMUN', polName: 'Mundra, India', podCode: 'OMSOH', podName: 'Sohar, Oman', etd: '2026-12-01', eta: '2026-12-10', containers: [], events: [], createdDate: '20-Nov-2026' };
  assert.equal(tm.buildJobTracking(exp, { today: TODAY }).sailed, false);
  assert.equal(tm.buildJobTracking({ ...exp, atd: '2026-12-02' }, { today: TODAY }).sailed, true);
});

test('A2: LEO / VGM move a booked export job forward; a stored later status is never moved back', () => {
  const exp = { id: 'MT-2', jobType: 'Export', status: 'booked', statusLabel: 'Booked (Awaiting CFS)', polCode: 'INMUN', polName: 'Mundra, India', podCode: 'OMSOH', podName: 'Sohar', etd: '2026-12-30', eta: '2027-01-08', containers: [], events: [], createdDate: '20-Nov-2026' };
  assert.equal(tm.effectiveJobStatus({ ...exp, leoDate: '2026-12-15' }, { today: TODAY }).status, 'customs_cleared');
  const vgm = tm.effectiveJobStatus(exp, { today: TODAY, vgms: [{ shipmentId: 'MT-2', status: 'Submitted to Line' }] });
  assert.equal(vgm.status, 'at_cfs');
  assert.equal(tm.effectiveJobStatus({ ...exp, status: 'loaded', statusLabel: 'Loaded on Vessel' }, { today: TODAY }).status, 'loaded');
  assert.equal(tm.effectiveJobStatus({ ...exp, status: 'cancelled' }, { today: TODAY }).status, 'cancelled');
});

test('A3: isJobInTransit counts a sailed, not-arrived job and skips closed ones', () => {
  assert.equal(tm.isJobInTransit(importJob, { today: TODAY }), true);
  assert.equal(tm.isJobInTransit({ ...importJob, status: 'delivered' }, { today: TODAY }), false);
  assert.equal(tm.isJobInTransit({ ...importJob, actualArrival: '15-Dec-2026' }, { today: TODAY }), false);
});

test('A4: Needs Attention lists only jobs with a real reason', () => {
  const ctx = { hbls: [], invoices: [], containers: [], now: new Date(2026, 11, 16, 9), today: TODAY };
  const complete = { ...importJob, mblNo: 'M1', hblNo: 'H1', cargoDescription: 'x', hsCode: '1', containers: [{ containerNumber: 'MSKU1234567' }] };
  const inv = [{ shipmentId: 'MT-263475', status: 'Issued', balanceDue: 10, dueDate: '2026-12-30', invoiceType: 'Tax Invoice' }];
  assert.deepEqual(attn.jobAttentionReasons(complete, { ...ctx, invoices: inv as any }), []);
  assert.ok(attn.jobAttentionReasons(importJob, ctx).some(r => r.startsWith('Documents')));
  const past = [{ shipmentId: 'MT-263475', status: 'Issued', balanceDue: 10, dueDate: '2026-12-01', invoiceType: 'Tax Invoice' }];
  assert.ok(attn.jobAttentionReasons(complete, { ...ctx, invoices: past as any }).includes('Invoice past due'));
  assert.ok(attn.jobAttentionReasons({ ...complete, creditCheckStatus: 'Credit Hold' }, { ...ctx, invoices: inv as any }).includes('Credit hold'));
  const soon = { ...complete, jobType: 'Export', status: 'booked', cyCutoff: '17-Dec-2026 10:00' };
  assert.ok(attn.jobAttentionReasons(soon, { ...ctx, invoices: inv as any }).includes('Cut-off within 48 h'));
});

test('A5: the carrier comes from the job\'s MBL, not the booking-time choice', () => {
  const mbls = [{ mblNumber: 'HLCU123', carrierName: 'Hapag-Lloyd', linkedHbls: ['H1'] }];
  assert.equal(tm.jobCarrierName({ id: 'J', mblNo: 'HLCU123', carrierName: 'Maersk' }, mbls), 'Hapag-Lloyd');
  assert.equal(tm.jobCarrierName({ id: 'J', hblNo: 'H1', carrierName: 'Maersk' }, mbls), 'Hapag-Lloyd');
  assert.equal(tm.jobCarrierName({ id: 'J', carrierName: 'Maersk' }, mbls), 'Maersk');
  const t = dv.buildVesselTracker([importJob as any], new Date(2026, 11, 16), 6, { carrierOf: () => 'Hapag-Lloyd' });
  assert.equal(t.rows[0].line, 'Hapag-Lloyd');
});

test('A6: tracking ETA text is DD-MMM-YYYY', async () => {
  const { formatEtaDisplay } = await import('./time.ts');
  assert.equal(formatEtaDisplay('2099-12-18', 'sailed', '').text, 'Expected: 18-Dec-2099');
  assert.equal(formatEtaDisplay('2026-12-18', 'discharged', '2026-12-17').text, '17-Dec-2026');
});

// ───────────────────────── PART B: D&D ─────────────────────────
const dd = await import('./ddTariffs.ts');
const ss = await import('./containerStageSync.ts');

const ddJob = (over: Record<string, any> = {}) => ({
  id: 'MT-1', jobType: 'Import', status: 'booked', polCode: 'DEHAM', podCode: 'INMUN', carrierScac: 'MAEU', carrierName: 'Maersk',
  eta: '2026-12-29', containers: [{ containerNumber: 'MRKU6129154', equipmentType: "40'HC" }], ...over,
});

test('B1/B2: MRKU6129154 starting 29-Dec shows Clock not started, no days, no charge, no "active" wording', () => {
  const r = dd.computeDnD('MT-1', { shipments: [ddJob()] as any, today: TODAY });
  assert.equal(r.clockStarted, false);
  assert.equal(r.statusText, 'Clock not started');
  assert.equal(r.daysUsed, 0);
  assert.equal(r.accruedChargesINR, 0);
  assert.ok(!/active/i.test(r.statusText) && !/active/i.test(r.displayText));
});

test('B1: import demurrage starts at the real arrival date; ETA counts only once the vessel has arrived', () => {
  const arrived = ddJob({ status: 'at_port', eta: '2026-12-10' });
  const a = dd.resolveDdClockStart(arrived, undefined, true, TODAY);
  assert.equal(a.kind, 'Demurrage');
  assert.equal(a.start?.getDate(), 10);
  const notArrived = dd.resolveDdClockStart(ddJob({ eta: '2026-12-10' }), undefined, true, TODAY);
  assert.equal(notArrived.start, null);
  const actual = dd.resolveDdClockStart(ddJob({ actualArrival: '12-Dec-2026' }), undefined, true, TODAY);
  assert.equal(actual.start?.getDate(), 12);
});

test('B1: import detention starts at gate-out of the full box; export detention at empty pick-up; future dates do not start a clock', () => {
  const go = dd.resolveDdClockStart(ddJob({ actualArrival: '05-Dec-2026', gateOutDate: '2026-12-12' }), undefined, true, TODAY);
  assert.equal(go.kind, 'Detention');
  assert.equal(go.start?.getDate(), 12);
  const ex = dd.resolveDdClockStart({ jobType: 'Export', emptyPickupDate: '2026-12-08' }, undefined, false, TODAY);
  assert.equal(ex.kind, 'Detention');
  assert.equal(ex.start?.getDate(), 8);
  const future = dd.resolveDdClockStart({ jobType: 'Export', emptyPickupDate: '2026-12-28' }, undefined, false, TODAY);
  assert.equal(future.start, null);
});

test('B2: days used = today - start, remaining = free - used, charges only past free time', () => {
  const j = ddJob({ actualArrival: '09-Dec-2026' }); // 7 days used on 16-Dec
  const r = dd.computeDnD('MT-1', { shipments: [j] as any, today: TODAY, freeDaysOverride: 7, companyTariffs: [{ id: 't', line: 'MAEU', port: 'INMUN', size: '40', direction: 'Import', freeDays: 7, currency: 'INR', slabs: [{ fromDay: 1, toDay: null, ratePerDay: 1000 }] }] as any });
  assert.equal(r.clockStarted, true);
  assert.equal(r.daysUsed, 7);
  assert.equal(r.daysRemaining, 0);
  assert.equal(r.accruedChargesINR, 0);
  const late = dd.computeDnD('MT-1', { shipments: [ddJob({ actualArrival: '05-Dec-2026' })] as any, today: TODAY, companyTariffs: [{ id: 't', line: 'MAEU', port: 'INMUN', size: '40', direction: 'Import', freeDays: 7, currency: 'INR', slabs: [{ fromDay: 1, toDay: null, ratePerDay: 1000 }] }] as any });
  assert.equal(late.daysUsed, 11);
  assert.equal(late.daysRemaining, -4);
  assert.equal(late.chargeableDays, 4);
  assert.equal(late.accruedChargesINR, 4000);
  assert.equal(late.tariffSource, 'company');
});

test('B3: yard stay is 0 without a gate-in date and uses the right plural', () => {
  assert.equal(dd.yardStayDays({ cfsEntryDate: '' }, TODAY), 0);
  assert.equal(dd.yardStayText(0), 'Not in a yard');
  assert.equal(dd.yardStayText(1), '1 day yard stay');
  assert.equal(dd.yardStayText(2), '2 days yard stay');
  assert.equal(dd.yardStayDays({ cfsEntryDate: '2026-12-16' }, TODAY), 1);
});

test('B4: company tariff beats the built-in default; slabs charge per band; Mundra and Kandla can be added', () => {
  const company = [{ id: 'x', line: 'MAEU', port: 'INIXY', size: '20', direction: 'Import', freeDays: 5, currency: 'INR', slabs: [{ fromDay: 1, toDay: 5, ratePerDay: 100 }, { fromDay: 6, toDay: null, ratePerDay: 300 }] }] as any;
  const t = dd.resolveDdTariff({ lineOrScac: 'MAEU', portCode: 'INIXY', equipmentType: "20'GP", direction: 'Import', companyTariffs: company });
  assert.equal(t.source, 'company');
  assert.equal(t.freeDays, 5);
  assert.equal(dd.chargeForDays(t.slabs, 7), 5 * 100 + 2 * 300);
  const dflt = dd.resolveDdTariff({ lineOrScac: 'MAEU', portCode: 'INIXY', equipmentType: "20'GP", direction: 'Import', companyTariffs: [] });
  assert.equal(dflt.source, 'default');
  assert.equal(dd.validateCompanyTariff(company[0]), null);
  assert.ok(dd.validateCompanyTariff({ ...company[0], freeDays: -1 }));
});

test('B5: one company rate - from the newest invoice, else the labelled default', () => {
  const fx = companyFxMod;
  const r1 = fx.resolveCompanyUsdRate([{ status: 'Issued', invoiceDate: '2026-12-01', exchangeRate: 85.1, exchangeRateRefDate: '2026-12-01' }, { status: 'Issued', invoiceDate: '2026-11-01', exchangeRate: 83 }]);
  assert.equal(r1.rate, 85.1);
  assert.equal(r1.source, 'invoice');
  assert.equal(r1.date, '01-Dec-2026');
  assert.equal(fx.resolveCompanyUsdRate([]).source, 'default');
  assert.match(fx.fxNote(r1), /85\.10 \(01-Dec-2026\)/);
});
const companyFxMod = await import('./companyFx.ts');

test('B6: the alert hub has no fixed preview, phone or response-rate numbers', () => {
  const src = read('../pages/container-control/ContainerControlPage.tsx');
  for (const bad of ['94.2%', '96.8%', '82.4%', '142 Messages', 'TEST-R8B', 'MSKU8880016', '+91 98250 11492']) assert.ok(!src.includes(bad), bad);
  assert.ok(src.includes('No containers near free-time end'));
  assert.ok(src.includes('No alerts sent yet'));
});

// ───────────────────────── PART C: Container Control ─────────────────────────
test('C1: stage date helper rejects a future date and keeps today', () => {
  const now = new Date(2026, 11, 16, 14, 5);
  assert.deepEqual(ss.stageTimestamp('', now), { ok: true, iso: '2026-12-16', value: '2026-12-16 14:05' });
  const old = ss.stageTimestamp('2026-12-10', now);
  assert.equal(old.ok && old.value, '2026-12-10 00:00');
  assert.equal(ss.stageTimestamp('2026-12-20', now).ok, false);
  assert.equal(ss.stageTimestamp('not a date', now).ok, false);
});

test('C1: arriving a box records the actual arrival and moves the job forward, never back', () => {
  const p = ss.jobPatchForStage({ status: 'booked' }, 'Import', 'ARRIVED', '2026-12-14', true);
  assert.equal(p.actualArrival, '14-Dec-2026');
  assert.equal(p.status, 'at_port');
  const back = ss.jobPatchForStage({ status: 'delivered' }, 'Import', 'ARRIVED', '2026-12-14', true);
  assert.equal(back.status, undefined);
  const multi = ss.jobPatchForStage({ status: 'booked' }, 'Import', 'ARRIVED', '2026-12-14', false);
  assert.equal(multi.status, undefined);
  const leo = ss.jobPatchForStage({ status: 'booked' }, 'Export', 'LEO/LOADED', '2026-12-14', true);
  assert.equal(leo.status, undefined);
  assert.equal(ss.jobPatchForStage({ status: 'booked' }, 'Import', 'GATED OUT', '2026-12-15', true).gateOutDate, '2026-12-15');
  assert.equal(ss.jobPatchForStage({ status: 'booked' }, 'Export', 'EMPTY PICKED UP', '2026-12-15', true).emptyPickupDate, '2026-12-15');
});

test('C2: the Kanban has a column for every stage, so BOOKING, CONFIRMED and STUFFING are not lost', () => {
  for (const st of ['BOOKING', 'CONFIRMED', 'STUFFING', 'ARRIVED', 'AT CFS', 'GATE-IN', 'DELIVERED', 'BILLED']) assert.ok(ss.ALL_STAGES_IN_ORDER.includes(st as any), st);
  assert.equal(new Set(ss.ALL_STAGES_IN_ORDER).size, ss.ALL_STAGES_IN_ORDER.length);
});

test('C4/C6/C7: no fake scanner on Container Control, CSV labels, sample-rates card', () => {
  const src = read('../pages/container-control/ContainerControlPage.tsx');
  assert.ok(!src.includes('BarcodeScannerModal'));
  assert.ok(src.includes('Bulk Import (CSV)'));
  assert.ok(src.includes('Sample rates — set your own'));
  assert.ok(!/Excel/.test(read('../components/container-control/BulkImportContainersModal.tsx').split('\n').filter(l => /title|label|Excel/.test(l) && !/^\s*\/\//.test(l)).join('\n')));
});
