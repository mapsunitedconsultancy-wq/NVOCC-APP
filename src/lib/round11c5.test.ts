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
