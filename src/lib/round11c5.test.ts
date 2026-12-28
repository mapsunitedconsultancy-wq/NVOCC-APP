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
// Fix 11 E6: these older cases check the split clocks (port demurrage + line detention); the combined default is tested in fix11-e
(await import('./ddTariffs.ts')).setImportFreeTimeMode('split');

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
  assert.equal(doIssued.statusLabel, 'DO issued'); // Fix 11 C2 label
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
  // Fix 11 C7: a VGM is not a gate-in; a VGM on its own no longer moves the shown status
  assert.equal(vgm.status, 'booked');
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
  assert.equal(formatEtaDisplay('2026-12-18', 'discharged', '2026-12-17').text, 'Arrived 17-Dec-2026'); // Fix 11 C6: never the ETA as arrival
});

// ───────────────────────── PART B: D&D ─────────────────────────
const dd = await import('./ddTariffs.ts');
const ss = await import('./containerStageSync.ts');

const ddJob = (over: Record<string, any> = {}) => ({
  id: 'MT-1', jobType: 'Import', status: 'booked', polCode: 'DEHAM', podCode: 'INMUN', carrierScac: 'MAEU', carrierName: 'Maersk',
  eta: '2026-12-29', containers: [{ containerNumber: 'MRKU6129154', equipmentType: "40'HC" }], ...over,
});

test('B1/B2: MRKU6129154 starting 29-Dec shows Clock not started - waiting for arrival date, no days, no charge, no "active" wording', () => {
  const r = dd.computeDnD('MT-1', { shipments: [ddJob()] as any, today: TODAY });
  assert.equal(r.clockStarted, false);
  assert.equal(r.statusText, 'Clock not started - waiting for arrival date');
  assert.equal(r.daysUsed, 0);
  assert.equal(r.accruedChargesINR, 0);
  assert.ok(!/active/i.test(r.statusText) && !/active/i.test(r.displayText));
});

test('B1 / Item 1: demurrage never starts from ETA alone; starts from saved ARRIVED / DISCHARGED / actualArrival date', () => {
  // Import job with ETA 5 days ago (11-Dec on 16-Dec) and no other date -> Clock not started
  const etaOnly = ddJob({ status: 'at_port', eta: '2026-12-11' });
  const rEtaOnly = dd.computeDnD('MT-1', { shipments: [etaOnly] as any, today: TODAY });
  assert.equal(rEtaOnly.clockStarted, false);
  assert.equal(rEtaOnly.statusText, 'Clock not started - waiting for arrival date');
  assert.equal(dd.resolveDdClockStart(etaOnly, undefined, true, TODAY).start, null);

  // Same job with ARRIVED stage date 3 days ago (13-Dec) -> demurrage starts from 13-Dec
  const arrivedBox = {
    containerNumber: 'MRKU6129154',
    currentStage: 'ARRIVED',
    stageHistory: [{ stage: 'ARRIVED', timestamp: '2026-12-13 00:00', location: 'Mundra', updatedBy: 'Ops' }],
  };
  const a = dd.resolveDdClockStart(etaOnly, arrivedBox, true, TODAY);
  assert.equal(a.kind, 'Demurrage');
  assert.equal(a.start?.getDate(), 13);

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

test('B4 / Item 5: company rate beats default; DEHAM keeps default; INIXY/INMUN with no rate shows No D&D rate set message', () => {
  const company = [{ id: 'x', line: 'MAEU', port: 'INIXY', size: '20', direction: 'Import Demurrage', freeDays: 5, currency: 'INR', slabs: [{ fromDay: 1, toDay: 5, ratePerDay: 100 }, { fromDay: 6, toDay: null, ratePerDay: 300 }] }] as any;
  const t = dd.resolveDdTariff({ lineOrScac: 'MAEU', portCode: 'INIXY', equipmentType: "20'GP", direction: 'Import Demurrage', companyTariffs: company });
  assert.equal(t.hasRate, true);
  assert.equal(t.source, 'company');
  assert.equal(t.freeDays, 5);
  assert.equal(dd.chargeForDays(t.slabs, 7), 5 * 100 + 2 * 300);

  // Fix 9 E10: the DEHAM built-in row is an example only and never makes a charge
  const dehamDflt = dd.resolveDdTariff({ lineOrScac: 'MAEU', portCode: 'DEHAM', equipmentType: "20'GP", direction: 'Import Demurrage', companyTariffs: [] });
  assert.equal(dehamDflt.hasRate, false);
  assert.equal(dehamDflt.source, 'none');

  // INIXY / INMUN with no company tariff has no general ₹3,500 fallback
  const noRate = dd.resolveDdTariff({ lineOrScac: 'MAEU', portCode: 'INIXY', equipmentType: "20'GP", direction: 'Import Demurrage', companyTariffs: [] });
  assert.equal(noRate.hasRate, false);
  assert.equal(noRate.source, 'none');

  const computedNoRate = dd.computeDnD('MT-1', { shipments: [ddJob({ actualArrival: '01-Dec-2026' })] as any, today: TODAY, companyTariffs: [] });
  assert.equal(computedNoRate.hasRate, false);
  assert.equal(computedNoRate.accruedChargesINR, 0);
  assert.match(computedNoRate.statusText, /No D&D rate set/);

  assert.equal(dd.validateCompanyTariff(company[0]), null);
  assert.ok(dd.validateCompanyTariff({ ...company[0], freeDays: -1 }));
});

test('B5: one company rate - from the newest invoice, else none (Fix 10 A5: no silent 84.25 default)', () => {
  const fx = companyFxMod;
  const r1 = fx.resolveCompanyUsdRate([{ status: 'Issued', invoiceDate: '2026-12-01', exchangeRate: 85.1, exchangeRateRefDate: '2026-12-01' }, { status: 'Issued', invoiceDate: '2026-11-01', exchangeRate: 83 }]);
  assert.equal(r1.rate, 85.1);
  assert.equal(r1.source, 'invoice');
  assert.equal(r1.date, '01-Dec-2026');
  // Fix 10 A5: with no table and no invoice there is no rate at all — rate 0, source 'none' (was a labelled 84.25 default).
  assert.equal(fx.resolveCompanyUsdRate([]).source, 'none');
  assert.equal(fx.resolveCompanyUsdRate([]).rate, 0);
  assert.match(fx.fxNote(r1), /85\.10 \(01-Dec-2026\)/);
});
const companyFxMod = await import('./companyFx.ts');

test('B6: the alert hub has no fixed preview, phone or response-rate numbers', () => {
  const src = read('../pages/container-control/ContainerControlPage.tsx');
  for (const bad of ['94.2%', '96.8%', '82.4%', '142 Messages', 'TEST-R8B', 'MSKU8880016', '+91 98250 11492']) assert.ok(!src.includes(bad), bad);
  assert.ok(src.includes('No containers near free-time end'));
  assert.ok(src.includes('No messages prepared yet')); // Fix 14 N4: nothing is sent from here, so it no longer says "sent"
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
  assert.equal(p.actualArrival, '2026-12-14'); // Fix 11 C6: stored ISO
  assert.equal(p.status, 'discharged'); // Fix 11 C2: Arrived = discharged in the import flow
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

// ───────────────────────── PART D: money and GST ─────────────────────────
const g1 = await import('./gstr1Rows.ts');
const cnm = await import('./creditNotes.ts');
const pnl = await import('./jobPnl.ts');

const line = (amount: number, gstRate: number, over: Record<string, any> = {}) => ({ id: 'l' + amount, hsnSacCode: '996511', description: 'x', quantity: 1, unit: 'JOB', rate: amount, currency: 'INR', amount, gstRate, gstAmount: (amount * gstRate) / 100, totalAmount: amount * (1 + gstRate / 100), ...over });
const navlakhi: any = {
  id: 'MT/26-27/0003', invoiceNumber: 'MT/26-27/0003', invoiceType: 'Tax Invoice', status: 'Issued', invoiceDate: '2026-12-02',
  billToGstin: '24AAACN1234A1Z5', billToPartyName: 'Navlakhi', billToState: 'Gujarat', billToStateCode: '24', placeOfSupply: '24',
  lineItems: [line(54762.5, 0), line(17000, 18)], subtotal: 71762.5, cgstAmount: 1530, sgstAmount: 1530, igstAmount: 0, totalTax: 3060, grandTotal: 74822.5, amountPaid: 0, balanceDue: 74822.5,
};

test('D1: a mixed-rate invoice has one row per rate; the 0% part is never counted at 18%', () => {
  const rows = g1.invoiceRateRows(navlakhi);
  assert.deepEqual(rows.map(r => r.rate), [0, 18]);
  assert.equal(rows[0].taxable, 54762.5);
  assert.equal(rows[0].cgst + rows[0].sgst + rows[0].igst, 0);
  assert.equal(rows[1].taxable, 17000);
  assert.equal(rows[1].cgst + rows[1].sgst, 3060);
  assert.equal(rows.reduce((s, r) => s + r.taxable, 0), 71762.5);
});

test('D1: IGST invoices put the tax in IGST, one row per rate', () => {
  const rows = g1.invoiceRateRows({ ...navlakhi, cgstAmount: 0, sgstAmount: 0, igstAmount: 3060 });
  assert.equal(rows[1].igst, 3060);
  assert.equal(rows[1].cgst, 0);
});

test('D2: place of supply is exactly NN-State Name', () => {
  assert.equal(g1.posPortalText('24'), '24-Gujarat');
  assert.equal(g1.posPortalText('24 — Gujarat'), '24-Gujarat');
  assert.equal(g1.posPortalText('96'), '96-Other Countries');
});

test('D3: an invoice to a party outside India is EXP - WPAY with IGST, WOPAY under LUT - with port code and shipping bill', () => {
  const gst = gstMod;
  const foreign: any = { ...navlakhi, id: 'MT/26-27/0004', invoiceNumber: 'MT/26-27/0004', billToGstin: '', billToPartyName: 'Sohar Metal Trading', billToCountry: 'Oman', billToStateCode: '96', placeOfSupply: '96', cgstAmount: 0, sgstAmount: 0, igstAmount: 0, totalTax: 0, lineItems: [line(1000, 0)], subtotal: 1000, grandTotal: 1000, shipmentId: 'MT-9' };
  const wopay = gst.classifyGstr1Invoice(foreign, []);
  assert.equal(wopay.table, '6A');
  assert.equal(wopay.exportType, 'WOPAY');
  const wpay = gst.classifyGstr1Invoice({ ...foreign, igstAmount: 180, totalTax: 180, grandTotal: 1180, lineItems: [line(1000, 18)] }, []);
  assert.equal(wpay.exportType, 'WPAY');
  const x = g1.exportInfoFor(foreign, [{ id: 'MT-9', polCode: 'INMUN', shippingBillNo: '1234567', shippingBillDate: '2026-12-05' } as any]);
  assert.deepEqual(x, { portCode: 'INMUN', sbNo: '1234567', sbDate: '2026-12-05' });
  assert.deepEqual(g1.exportInfoFor(foreign, []), { portCode: '', sbNo: '', sbDate: '' });
});
const gstMod = await import('./gstCompliance.ts');

const inv5: any = {
  id: 'MT/26-27/0005', invoiceNumber: 'MT/26-27/0005', invoiceType: 'Tax Invoice', status: 'Paid', invoiceDate: '2026-12-05', shipmentId: 'MT-263475',
  billToGstin: '24AAACN1234A1Z5', billToPartyName: 'Navlakhi', billToStateCode: '24', placeOfSupply: '24',
  lineItems: [line(573125, 0, { }), ], subtotal: 573125, cgstAmount: 2295, sgstAmount: 2295, igstAmount: 0, totalTax: 4590, grandTotal: 577715, amountPaid: 0, balanceDue: 0,
};
inv5.lineItems = [line(573125 - 25500, 0), line(25500, 18)];
const oldCn: any = { ...inv5, id: 'MT/26-27/CN/0001', invoiceNumber: 'MT/26-27/CN/0001', invoiceType: 'Credit Note', creditNoteForInvoiceId: 'MT/26-27/0005', lineItems: [line(577715, 0)], subtotal: 577715, cgstAmount: 0, sgstAmount: 0, igstAmount: 0, totalTax: 0, grandTotal: 577715, balanceDue: 0, status: 'Issued' };

test('D4: a credit note mirrors the taxable value and tax heads of the invoice it reverses', () => {
  const fixed = cnm.normalizeCreditNotes([inv5, oldCn]);
  const cn = fixed.find((i: any) => i.invoiceType === 'Credit Note') as any;
  assert.equal(cn.subtotal, 573125);
  assert.equal(cn.cgstAmount, 2295);
  assert.equal(cn.sgstAmount, 2295);
  assert.equal(cn.grandTotal, 577715);
  assert.equal(cn.subtotal + cn.totalTax, cn.grandTotal);
  // already right: untouched (same array back)
  assert.equal(cnm.normalizeCreditNotes(fixed), fixed);
});

test('D4: a part credit keeps the same proportions and adds up to the credited total', () => {
  const f = cnm.mirrorCreditNoteFields(inv5, 288857.5, 'part', 'x');
  assert.equal(Math.round((f.subtotal + f.totalTax + f.roundOff) * 100) / 100, 288857.5);
  assert.ok(Math.abs(f.cgstAmount - 1147.5) < 0.01);
});

test('D4: job P&L compares taxable with taxable', () => {
  const job: any = { id: 'MT-263475', jobType: 'Import', charges: [], totalCostINR: 0, containers: [] };
  const r = pnl.computeJobPnl(job, [inv5, oldCn] as any, [], () => 0);
  assert.equal(r.actualInvoicedRevenueINR, 0); // 573,125 taxable - 573,125 taxable credit
  assert.equal(r.awaitingRebill, true);
});

test('D5: a fully credited invoice reads Credited, never PAID; Credited - refund due when money was received', () => {
  const all = cnm.normalizeCreditNotes([inv5, oldCn]) as any[];
  assert.equal(cnm.creditedLabel(inv5, all), 'Credited');
  assert.equal(cnm.invoiceStatusWord(inv5, all), 'Credited');
  assert.equal(cnm.creditedLabel({ ...inv5, amountPaid: 577715 }, all), 'Credited — refund due');
  assert.equal(cnm.isFullyCredited(navlakhi, all), false);
  assert.equal(cnm.invoiceStatusWord(navlakhi, all), 'Issued');
});

test('D6: an export-section invoice with CGST / SGST is listed and held back', () => {
  const bad: any = { ...navlakhi, id: 'MAP/26-27/0002', invoiceNumber: 'MAP/26-27/0002', billToGstin: '', billToPartyName: 'Schelde Chemie NV', billToCountry: 'Belgium', cgstAmount: 1395, sgstAmount: 1395, igstAmount: 0 };
  const v = g1.exportSectionViolations([bad, navlakhi], []);
  assert.deepEqual(v.map(i => i.invoiceNumber), ['MAP/26-27/0002']);
  const issues = gstMod.validateGstr1Invoices([bad], { gstin: '24AAACM1234A1Z5' } as any, []);
  assert.ok(issues.some(i => i.invoiceNumber === 'MAP/26-27/0002' && i.code === 'CGST_ON_FOREIGN'));
});

test('D7: a job with no credit has no awaiting-rebill flag and keeps its margin formula', () => {
  const job: any = { id: 'MT-1', jobType: 'Import', charges: [], totalCostINR: 0, containers: [] };
  const r = pnl.computeJobPnl(job, [{ ...navlakhi, shipmentId: 'MT-1' }] as any, [], () => 0);
  assert.equal(r.awaitingRebill, false);
  assert.equal(r.actualInvoicedRevenueINR, 71763);
});

test('D1/D3: reports and invoicing exports are built from the per-rate rows and the EXP section', () => {
  const rep = read('../pages/reports/ReportsPage.tsx');
  assert.ok(rep.includes('invoiceRateRows') && rep.includes("EXP (${cls.exportType") && rep.includes('portCode: x.portCode'));
  assert.ok(read('../pages/invoicing/InvoicingPage.tsx').includes('invoiceRateRows(inv).map'));
  assert.ok(rep.includes('awaiting re-bill'));
});

// ───────────────────────────── Part E ─────────────────────────────
const pk = await import('./packageKind.ts');
const egm = await import('./egmVoyages.ts');
const anv = await import('./arrivalNoticeView.ts');

test('E1: packages print "<count> <kind>"; no kind prints Packages; the old Bags on Pallets default is gone', () => {
  assert.equal(pk.formatPackages(80, 'Drums'), '80 Drums');
  assert.equal(pk.formatPackages(80, ''), '80 Packages');
  assert.equal(pk.formatPackages(80, 'Bags on Pallets'), '80 Packages');
  assert.equal(pk.formatPackages(12, 'Other kind typed'), '12 Other kind typed');
  assert.equal(pk.cleanPackagesText('80 BAGS ON PALLETS'), '80 PACKAGES');
  assert.deepEqual([...pk.PACKAGE_KINDS], ['Drums', 'Bags', 'Cartons', 'Pallets', 'Bundles', 'Crates', 'Bales', 'Coils', 'Rolls', 'Packages']);
  const wiz = read('../pages/shipments/CreateShipmentModal.tsx');
  assert.ok(wiz.includes('Package kind') && wiz.includes('Package Kind Required'));
  assert.ok(!wiz.includes("useState('Bags on Pallets')") && !wiz.includes('useState("Bags on Pallets")'));
});

test('E1: the DO, HBL, IGM and notice print through the same package text', () => {
  assert.ok(read('./igmLine.ts').includes('formatPackages'));
  assert.ok(read('../pages/delivery-orders/CreateDeliveryOrderModal.tsx').includes('formatPackages'));
  assert.ok(read('../components/common/PrintModal.tsx').includes('cleanPackagesText'));
});

test('E2: Uses of Product is edited on the job and the HBL, and the warning link opens that field', () => {
  assert.ok(read('../components/common/CargoParticularsEditor.tsx').includes('usesOfProduct'));
  assert.ok(read('../pages/hbl/HblPage.tsx').includes('uses-of-product'));
  assert.ok(read('./voyageReadiness.ts').includes('#uses-of-product'));
  assert.ok(read('../pages/shipments/ShipmentDetailPage.tsx').includes('CargoParticularsEditor'));
});

const exportJob = (id: string, extra: any = {}) => ({
  id, jobType: 'Export', vesselName: 'MAERSK KUTCH', voyageNumber: '652W', polName: 'Mundra', podName: 'Jebel Ali',
  containers: [{ containerNumber: `MSKU${id}` }], ...extra,
});

test('E3: every export job is listed by vessel+voyage from booking onward, with its SB/LEO state', () => {
  const jobs: any[] = [exportJob('1'), exportJob('2', { leoDate: '2026-12-10' }), { ...exportJob('3'), jobType: 'Import' }];
  const rows = egm.exportVoyageRows(jobs, [], []);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].jobCount, 2);
  assert.equal(rows[0].containerCount, 2);
  assert.equal(rows[0].status, 'Pending SB/LEO');
  const done = egm.exportVoyageRows([exportJob('2', { leoDate: '2026-12-10' })] as any[], [], []);
  assert.equal(done[0].status, 'LEO received');
});

test('E4: the EGM manifest is a DRAFT until LEO is received for every job on the voyage', () => {
  const jobs: any[] = [exportJob('1'), exportJob('2', { leoDate: '2026-12-10' })];
  assert.equal(egm.voyageLeoComplete('Maersk Kutch', '652W', jobs, [], []), false);
  jobs[0].leoDate = '2026-12-11';
  assert.equal(egm.voyageLeoComplete('Maersk Kutch', '652W', jobs, [], []), true);
  assert.ok(read('../pages/shipments/ShipmentDetailPage.tsx').includes('isDraft: !voyageLeoComplete'));
});

test('E5: Cargo Manifest prints POL and POD the same way and carries SB number and LEO date', async () => {
  const gen = await import('../utils/sailingGenerators.ts');
  assert.equal(gen.manifestLeoText('2026-12-10'), '10-Dec-2026');
  assert.equal(gen.manifestLeoText('LEO'), '');
  const src = read('../utils/sailingGenerators.ts');
  assert.ok(src.includes('sbNumber') && src.includes('leoDate'));
});

test('E6: placeholders on a stored notice are filled from the job and HBL; the vessel prints once', () => {
  const stored: any = {
    hblNumber: 'MAPSMUNMUN260005', mblNumber: '', polName: 'OVERSEAS AGENT (VERIFIED ENTRY)', podName: 'Mundra', shipperName: 'OVERSEAS EXPORTER',
    goodsDescription: 'REVIEW REQUIRED', blDate: 'TBD', eta: 'TBD', vesselName: 'MAERSK MC-KINNEY MOLLER V.650W', voyageNo: '650W',
    containers: [{ containerNumber: 'MSKU1234567', packagesText: 'REVIEW' }], charges: [],
  };
  const job: any = {
    id: 'MT-1', jobType: 'Import', hblNo: 'MAPSMUNMUN260005', originPortName: 'Antwerp', shipperName: 'Schelde Chemie NV', cargoDescription: 'ACRYLIC RESIN',
    eta: '2026-12-18', vesselName: 'MAERSK MC-KINNEY MOLLER', voyageNumber: '650W', packageCountAndType: '80 Drums',
  };
  const hbl: any = { hblNumber: 'MAPSMUNMUN260005', shipmentId: 'MT-1', dateOfIssue: '2026-11-25' };
  assert.ok(anv.noticeMissingFields(stored).length >= 5);
  const e = anv.enrichArrivalNotice(stored, { shipments: [job], hbls: [hbl], mbls: [] });
  assert.equal(e.polName, 'Antwerp');
  assert.equal(e.shipperName, 'Schelde Chemie NV');
  assert.equal(e.goodsDescription, 'ACRYLIC RESIN');
  assert.equal(e.vesselName, 'MAERSK MC-KINNEY MOLLER');
  assert.equal(e.voyageNo, '650W');
  assert.match(e.containers[0].packagesText, /80 DRUMS/);
  assert.deepEqual(anv.noticeMissingFields(e), []);
});

test('E6: a notice that still has a placeholder is blocked with a list; the letterhead has a separator', () => {
  assert.equal(anv.isNoticePlaceholder('REVIEW'), true);
  assert.equal(anv.isNoticePlaceholder('TBD'), true);
  assert.equal(anv.isNoticePlaceholder('Antwerp'), false);
  const miss = anv.noticeMissingFields({ polName: '', podName: 'Mundra', shipperName: 'X', goodsDescription: 'Y', blDate: '10-Dec-2026', eta: '18-Dec-2026', vesselName: 'V', containers: [] });
  assert.deepEqual(miss.map(m => m.key), ['polName']);
  const pm = read('../components/common/PrintModal.tsx');
  assert.ok(pm.includes('isNoticeBlocked') && pm.includes("join(' · ')"));
});

test('E7: DO autofill drops quote marks, uses DD-MMM-YYYY and fills the MBL number from the linked MBL', async () => {
  const doModal = await import('../pages/delivery-orders/CreateDeliveryOrderModal.tsx');
  assert.equal(doModal.voyageLine('BUDAPEST EXPRESS', "'049E"), 'BUDAPEST EXPRESS / 049E');
  assert.equal(doModal.doDateText('2026-12-18'), '18-Dec-2026');
  assert.equal(doModal.linkedMblNumber({ id: 'J1', mblNo: '' }, [{ shipmentId: 'J1', mblNumber: 'HLCU123' }], []), 'HLCU123');
  assert.equal(doModal.linkedMblNumber({ id: 'J1', mblNo: 'MB1' }, [{ shipmentId: 'J1', mblNumber: 'HLCU123' }], []), 'MB1');
});

// ───────────────────────────── Part F ─────────────────────────────
const si = await import('./siExtractor.ts');
const hon = await import('./commHonesty.ts');
const portal = await import('./portalIdentity.ts');

test('F1: plain labelled SI text gives POL, POD, vessel, HS, container, seal, packages and weight', () => {
  const r = si.extractShippingInstructionFromText('Shipper: Maps Exports\nConsignee: Gulf Trading LLC\nVessel MAERSK KUTCH 652W, POL Mundra, POD Jebel Ali, Commodity: Acrylic Resin, HS 39021000\n1 x 20GP MSKU1234565 / MH123456, 80 Drums, Gross Wt 18,500 KG');
  assert.equal(r.fields.pol.value, 'Mundra (INMUN)');
  assert.equal(r.fields.pod.value, 'Jebel Ali (AEJEA)');
  assert.equal(r.fields.vesselVoyage.value, 'MAERSK KUTCH / 652W');
  assert.equal(r.fields.hsCode.value, '39021000');
  assert.equal(r.fields.packageCount.value, '80 DRUMS');
  assert.equal(r.fields.grossWeightKg.value, 18500);
  assert.equal(r.containers[0].containerNumber, 'MSKU1234565');
  assert.equal(r.containers[0].sealNumber, 'MH123456');
  assert.ok(r.overallConfidence >= 80);
  const none = si.extractShippingInstructionFromText('please ship the goods asap');
  assert.equal(none.fields.pol.value, '');
  assert.equal(none.overallConfidence, 0);
});

test('F2: a Super Admin can preview the portal as a party that has at least one job; it is read-only', () => {
  const names = portal.portalViewAsParties(
    [{ name: 'Schelde Chemie NV' }, { name: 'Unused Party' }, { name: 'Gone Ltd', deleted_at: 'x' }],
    [{ shipperName: 'schelde chemie nv' }, { shipperName: 'Gone Ltd' }]
  );
  assert.deepEqual(names, ['Schelde Chemie NV']);
  const page = read('../pages/customer-portal/CustomerPortalPage.tsx');
  assert.ok(page.includes('View as customer') && page.includes('readOnlyPreview') && page.includes('companyProfileLine'));
});

test('F3: with no gateway a message reads Not sent (simulation), the job tab says Not connected, and test text is hidden', () => {
  assert.equal(hon.commStatusLabel('Sent'), 'Not sent (simulation)');
  assert.equal(hon.commStatusLabel('Failed'), 'Failed');
  assert.equal(hon.commGatewayLabel(), 'Gateway: Not connected');
  assert.equal(hon.cleanCommBody('Settlement received (Ref: SWIFT-TEST-MT0004) thanks'), 'Settlement received thanks');
  assert.ok(!read('../pages/shipments/ShipmentDetailPage.tsx').includes('Gateway: Connected'));
  // Fix 11 I3: every app-made message is a Draft (the label above still reads "Not sent (simulation)")
  assert.ok(read('../context/AppContext.tsx').includes("status: msg.status === 'Failed' ? 'Failed' : 'Draft'"));
});

test('F4: the Document Vault no longer shows the dead scanned-invoice button', () => {
  assert.ok(!read('../pages/documents/DocumentVaultPage.tsx').includes('Create Shipment from Scanned Invoice'));
});

test('F5: a received wire is a credit; the statement prints only ledger rows', () => {
  const acc = read('../pages/accounting/AgentAccountingPage.tsx');
  // Fix 9 D23: the direction is chosen; a received wire is still booked on the credit side
  assert.ok(acc.includes('type: wireType(wireDirection),'));
  assert.ok(read('./agentLedger.ts').includes("return direction === 'paid' ? 'Debit' : 'Credit';"));
  const pm = read('../components/common/PrintModal.tsx');
  assert.ok(!pm.includes('HBL-240342-01') && !pm.includes('Profit Share Split Mundra-Hamburg'));
  assert.ok(pm.includes('No ledger entries for this agent yet.'));
});

// ───────────────────────────── Part G ─────────────────────────────
const sk = await import('./sailingKind.ts');
const aw = await import('./auditWording.ts');
const ua = await import('./userAdmin.ts');
const gst = await import('./gstCompliance.ts');

test('G1: Escape on the wizard asks "Discard this booking?" once anything is filled', () => {
  const w = read('../pages/shipments/CreateShipmentModal.tsx');
  assert.ok(w.includes('Discard this booking?') && w.includes('Keep editing') && w.includes('onClose={requestClose}'));
  assert.ok(w.includes('bookingHasInput') && w.includes('if (bookingHasInput) setConfirmDiscard(true);'));
});

test('G2/G3: the review shows port names with codes, and an import has no destination-agent toast or VGM lines', () => {
  const w = read('../pages/shipments/CreateShipmentModal.tsx');
  assert.ok(w.includes('{reviewPort(polCode)} → {reviewPort(podCode)}'));
  assert.ok(w.includes("if (!resolvedAgentName && jobType !== 'Import')"));
  assert.ok(w.includes("item.key === 'vgm')"));
});

test('G4: an import job card labels the ETD with the overseas port of loading', () => {
  const d = read('../pages/shipments/ShipmentDetailPage.tsx');
  assert.ok(d.includes("shipment.jobType === 'Import' && (shipment.originPortName || shipment.originPortCode)"));
});

test('G5: Inspect Bookings opens the register on the counted jobs; the Active tile reads "N jobs · last 7 days"', () => {
  const d = read('../pages/dashboard/DashboardPage.tsx');
  assert.ok(d.includes('param: `filter:ids:') && d.includes('last 7 days'));
  const sp = read('../pages/shipments/ShipmentsPage.tsx');
  assert.ok(sp.includes("viewParam?.startsWith('filter:ids:')") && sp.includes('idFilter.includes(s.id)'));
});

test('G6: an import voyage offers IGM, Arrival Notice and DO; an export voyage keeps EGM and TDR; EGM opens on the voyage', () => {
  const imp = { vesselName: 'BUDAPEST EXPRESS', voyageNo: '049E', polCode: 'BEANR', podCode: 'INMUN' };
  const exp = { vesselName: 'MAERSK KUTCH', voyageNo: '652W', polCode: 'INMUN', podCode: 'AEJEA' };
  assert.equal(sk.isImportSailing(imp, []), true);
  assert.equal(sk.isImportSailing(exp, []), false);
  assert.equal(sk.isImportSailing(exp, [{ vesselName: 'maersk kutch', voyageNumber: '652w', jobType: 'Export' }]), false);
  assert.deepEqual(sk.sailingOutputs(true).map(o => o.view), ['import_manifest', 'arrival_notices', 'delivery_orders', 'cargo_manifest']);
  assert.deepEqual(sk.sailingOutputs(false).map(o => o.view), ['export_manifest', 'tdr', 'cargo_manifest']);
  assert.ok(read('../pages/sailing-hub/SailingHubPage.tsx').includes('voyage:${s.id}'));
  assert.ok(read('../pages/manifests/ExportManifestPage.tsx').includes('focusVoyage'));
});

test('G7: CHA tracker dates read DD-MMM-YYYY in any stored form', () => {
  const cha = read('../pages/customs-cha/ChaTrackerPage.tsx');
  assert.ok(cha.includes('showDate(job.shippingBillDate)') && cha.includes('showDate(job.leoDate)'));
});

test('G8: a refused save reads in plain words and the row is kept', () => {
  assert.equal(aw.plainAuditAction('Save refused: older copy'), 'Save blocked');
  assert.match(aw.plainAuditDetails('Save refused: older copy', 'x'), /Save blocked: someone else changed this record first/);
  assert.equal(aw.plainAuditDetails('Created job', 'Created MT-1'), 'Created MT-1');
  // Fix 11 B3/B4: an older-copy save is merged and saved again by itself, so it is no longer written to the audit log
  // as a refusal (old rows still read in plain words above). A save that would drop a whole list is still logged.
  assert.ok(!read('../context/AppContext.tsx').includes("action: 'Save refused: older copy'"));
  assert.ok(read('../context/AppContext.tsx').includes("action: 'Save refused: would drop lists'"));
});

test('G9: the payment mode defaults to SWIFT / Wire for a foreign party, else RTGS / NEFT', () => {
  assert.equal(gst.defaultPaymentMode({ billToPartyName: 'Sohar Metal Trading', billToCountry: 'Oman' } as any), 'SWIFT / Wire');
  assert.equal(gst.defaultPaymentMode({ billToPartyName: 'Navlakhi', billToGstin: '24AAACN1234A1Z5' } as any), 'RTGS / NEFT');
  assert.equal(gst.defaultPaymentMode(null), 'RTGS / NEFT');
});

test('G10: the header shows the person, not the role label; role dropdowns show role names', () => {
  assert.equal(ua.personDisplayName('Super Admin', 'utsav.shah@acme.com'), 'Utsav Shah');
  assert.equal(ua.personDisplayName('Rahul K', 'rahul@acme.com'), 'Rahul K');
  assert.equal(ua.personDisplayName('', 'meera_shah@acme.com'), 'Meera Shah');
  const st = read('../pages/settings/SettingsPage.tsx');
  assert.ok(!st.includes('<option value="super_admin">super_admin</option>'));
  assert.ok(read('../components/layout/Header.tsx').includes('personDisplayName(currentUser.name'));
});

test('D&D Fix 1 & 2: Clock starts from Advance Stage / Record EIR dates, and maps_dd_tariffs_v1 syncs to Supabase', async () => {
  const tw = await import('./tenantWorkspace.ts');
  assert.ok(tw.WORKSPACE_DATA_KEYS.includes('maps_dd_tariffs_v1'));
  const appSrc = read('../context/AppContext.tsx');
  assert.match(appSrc, /runWorkspaceSave[\s\S]*ddTariffs/);

  // Fix 7 (B1): a box that jumped straight to DO RECEIVED has no real arrival date, so the clock waits (it never starts from DO RECEIVED or the ETA)
  const doBox = {
    containerNumber: 'HLXU4410279',
    direction: 'Import',
    currentStage: 'DO RECEIVED',
    stageHistory: [{ stage: 'DO RECEIVED', timestamp: '2026-12-12 10:15', location: 'Mundra CFS', updatedBy: 'Ops' }],
  };
  const doClock = dd.resolveDdClockStart(ddJob({ status: 'booked', eta: '2026-12-20' }), doBox, true, TODAY);
  assert.equal(doClock.start, null);
  // an ARRIVED stage date starts the demurrage clock
  const arrivedBox = { ...doBox, currentStage: 'ARRIVED', stageHistory: [{ stage: 'ARRIVED', timestamp: '2026-12-12 10:15', location: 'Mundra', updatedBy: 'Ops' }] };
  const arrivedClock = dd.resolveDdClockStart(ddJob({ status: 'booked', eta: '2026-12-20' }), arrivedBox, true, TODAY);
  assert.equal(arrivedClock.kind, 'Demurrage');
  assert.equal(arrivedClock.start?.getDate(), 12);

  // Import EIR Out / GATED OUT starts Detention
  const eirOutImport = dd.resolveDdClockStart(
    ddJob({ status: 'at_cfs' }),
    { containerNumber: 'HLXU4410279', currentStage: 'DO RECEIVED', eirLog: [{ eirNumber: 'EIR-1', date: '2026-12-14', direction: 'OUT', recordedBy: 'Ops' }] },
    true,
    TODAY
  );
  assert.equal(eirOutImport.kind, 'Detention');
  assert.equal(eirOutImport.start?.getDate(), 14);

  // Export EIR Out starts Export Detention; Export EIR In alone keeps Clock not started
  const expEirOut = dd.resolveDdClockStart(
    { jobType: 'Export', status: 'booked' },
    { containerNumber: 'MSKU7715207', currentStage: 'BOOKING', eirLog: [{ eirNumber: 'EIR-2', date: '2026-12-10', direction: 'OUT', recordedBy: 'Ops' }] },
    false,
    TODAY
  );
  assert.equal(expEirOut.kind, 'Detention');
  assert.equal(expEirOut.start?.getDate(), 10);

  const expEirInOnly = dd.resolveDdClockStart(
    { jobType: 'Export', status: 'booked' },
    { containerNumber: 'MSKU7715207', currentStage: 'BOOKING', eirLog: [{ eirNumber: 'EIR-3', date: '2026-12-10', direction: 'IN', recordedBy: 'Ops' }] },
    false,
    TODAY
  );
  assert.equal(expEirInOnly.start, null);
});

test('Item 2 & 3: EIR stage transitions (no duplicates, never backwards) and UI renders EIR + Advance Stage', () => {
  assert.equal(ss.eirNextStage('Import', 'DO RECEIVED', 'OUT'), 'GATED OUT');
  assert.equal(ss.eirNextStage('Import', 'GATED OUT', 'OUT'), null); // 2nd EIR Out does not add duplicate stage
  assert.equal(ss.eirNextStage('Import', 'DELIVERED', 'OUT'), null); // never moves backwards
  assert.equal(ss.eirNextStage('Import', 'GATED OUT', 'IN'), 'EMPTY RETURNED');
  assert.equal(ss.eirNextStage('Import', 'DO RECEIVED', 'IN'), null); // before gate-out does not jump to empty return
  assert.equal(ss.eirNextStage('Export', 'BOOKING', 'OUT'), 'EMPTY PICKED UP');
  // Fix 11 D2: an export EIR In is the port gate-in (GATE-IN, through the VGM gate) when the box is before it
  assert.equal(ss.eirNextStage('Export', 'BOOKING', 'IN'), 'GATE-IN');
  assert.equal(ss.eirNextStage('Export', 'LEO/LOADED', 'IN'), null);

  const ccSrc = read('../pages/container-control/ContainerControlPage.tsx');
  assert.ok(ccSrc.includes('Equipment Interchange Receipts (EIR)'));
  assert.ok(ccSrc.includes('selectedContainerForLifecycle.eirLog.map'));
});

test('Item 4: Slab charges, stop at gate-out / empty return, status thresholds, and card totals = sum of rows', () => {
  const companyTariffs = [
    {
      id: 'c-inmun', line: 'MAEU', port: 'INMUN', size: '40', direction: 'Import Demurrage', freeDays: 7, currency: 'INR',
      slabs: [{ fromDay: 1, toDay: 7, ratePerDay: 2000 }, { fromDay: 8, toDay: null, ratePerDay: 4000 }],
    },
    {
      id: 'c-inmun-det', line: 'MAEU', port: 'INMUN', size: '40', direction: 'Import Detention', freeDays: 7, currency: 'INR',
      slabs: [{ fromDay: 1, toDay: 7, ratePerDay: 2000 }, { fromDay: 8, toDay: null, ratePerDay: 4000 }],
    },
  ] as any;

  // 7 free days, start 10 days ago (06-Dec on 16-Dec), slab ₹2,000/day days 8-14 -> 3 days over = ₹6,000
  const r = dd.computeDnD('MT-1', {
    shipments: [ddJob({ actualArrival: '06-Dec-2026' })] as any,
    today: TODAY,
    companyTariffs,
  });
  assert.equal(r.daysUsed, 10);
  assert.equal(r.chargeableDays, 3);
  assert.equal(r.accruedChargesINR, 6000);

  // Demurrage stops at gate-out date (arrived 01-Dec, gated out 10-Dec -> 9 days used even on 16-Dec -> 2 days over = ₹4,000); Detention starts 10-Dec and stops at empty return (15-Dec -> 5 days used, 0 over)
  const gatedAndReturned = {
    containerNumber: 'MRKU6129154',
    currentStage: 'EMPTY RETURNED',
    stageHistory: [
      { stage: 'ARRIVED', timestamp: '2026-12-01 00:00', location: 'Mundra', updatedBy: 'Ops' },
      { stage: 'GATED OUT', timestamp: '2026-12-10 00:00', location: 'Mundra', updatedBy: 'Ops' },
      { stage: 'EMPTY RETURNED', timestamp: '2026-12-15 00:00', location: 'Mundra', updatedBy: 'Ops' },
    ],
  };
  const stopped = dd.computeDnD('MT-1', {
    shipments: [ddJob({ actualArrival: '01-Dec-2026', gateOutDate: '2026-12-10' })] as any,
    managedContainers: [gatedAndReturned as any],
    today: new Date(2026, 11, 25),
    companyTariffs,
  });
  assert.equal(stopped.demurrageSummary?.stoppedAtGateOut, true);
  assert.equal(stopped.demurrageSummary?.daysUsed, 9);
  assert.equal(stopped.demurrageSummary?.accruedChargesINR, 4000);
  assert.equal(stopped.clockKind, 'Detention');
  assert.equal(stopped.daysUsed, 5); // stopped at 15-Dec even evaluated on 25-Dec
  assert.equal(stopped.accruedChargesINR, 0);

  // Thresholds: >72h Safe (day 3 -> 4d left), 24-72h Watch (day 4..6 -> 3d..1d left), <24h Critical (day 7 -> 0d left), Overdue (day 8 -> -1d)
  const thr = (arr: string) => dd.computeDnD('MT-1', { shipments: [ddJob({ actualArrival: arr })] as any, today: TODAY, companyTariffs }).riskLevel;
  // Fix 11 E6: arrival day = day 1, so the last free day is Critical and the first chargeable day Overdue
  assert.equal(thr('13-Dec-2026'), 'Safe');     // 4d = 96h (>72h)
  assert.equal(thr('12-Dec-2026'), 'Watch');    // 3d = 72h
  assert.equal(thr('11-Dec-2026'), 'Watch');    // 2d = 48h
  assert.equal(thr('10-Dec-2026'), 'Critical'); // last free day (24h)
  assert.equal(thr('09-Dec-2026'), 'Overdue');  // first chargeable day
  assert.equal(thr('08-Dec-2026'), 'Overdue');  // -1d

  const ccSrc = read('../pages/container-control/ContainerControlPage.tsx');
  assert.ok(ccSrc.includes('exposureINR: totalDemurrageExposureINR } = fleetSummary')); // Fix 7 (B5): the cards come from the one summary of the rows
});

test('Item 6, 7, 8 & 9: Job ahead label, clean client view, arrival notice free days/vessel, stage order, Escape, carrier ONE & deleted-job exclusion', async () => {
  const { shortCarrierName } = await import('./carrierLabel.ts');
  const an = await import('./arrivalNoticeView.ts');
  const { auditContainerFleetAnomalies } = await import('./iso6346.ts');

  // Item 6: Job status ahead of container stage BOOKING -> returns "Customs LEO" / "At CFS"
  assert.equal(ss.jobStatusAheadLabel({ id: 'MT-268974', jobType: 'Export', status: 'booked', leoDate: '2026-12-15' }, 'BOOKING'), 'Customs LEO');
  assert.equal(ss.jobStatusAheadLabel({ id: 'MT-264846', jobType: 'Export', status: 'at_cfs' }, 'BOOKING'), 'At CFS');
  assert.equal(ss.jobStatusAheadLabel({ id: 'MT-264846', jobType: 'Export', status: 'at_cfs' }, 'STUFFING'), null);

  // Item 7: Client view removes unimplemented telemetry claims
  const pubSrc = read('../components/container-control/PublicContainerTrackingView.tsx');
  assert.ok(!pubSrc.includes('GPS telemetry') && !pubSrc.includes('EDI 315') && !pubSrc.includes('ICEGATE customs interchange'));
  assert.ok(pubSrc.includes('Container stage, milestone dates'));

  // Item 8: Arrival notice free days from D&D rate + vessel name once + no "On Arrival + Free Days"
  assert.equal(an.noticeVesselVoyage('MAERSK MC-KINNEY MOLLER', 'MAERSK MC-KINNEY MOLLER V.650W'), 'MAERSK MC-KINNEY MOLLER / 650W');
  assert.equal(an.noticeVesselVoyage('MAERSK MC-KINNEY MOLLER / MAERSK MC-KINNEY MOLLER V.650W', '650W'), 'MAERSK MC-KINNEY MOLLER / 650W');
  const enriched = an.enrichArrivalNotice(
    { hblNumber: 'H1', freeDaysExpiryDate: 'On Arrival + Free Days', vesselName: 'MAERSK MC-KINNEY MOLLER / MAERSK MC-KINNEY MOLLER V.650W', voyageNo: '650W' },
    {
      shipments: [{ id: 'J1', jobType: 'Import', hblNo: 'H1', carrierScac: 'MAEU', podCode: 'INMUN', eta: '2026-12-19', containers: [{ containerNumber: 'MRKU6129154', equipmentType: "40'HC" }] }],
      hbls: [],
      mbls: [],
      ddTariffs: [{ id: 'c1', line: 'MAEU', port: 'INMUN', size: '40', direction: 'Import Demurrage', freeDays: 14, currency: 'INR', slabs: [{ fromDay: 1, toDay: null, ratePerDay: 2500 }] }],
    }
  );
  assert.equal(enriched.grantedFreeDays, 14);
  // Fix 9 D6: no real arrival date yet, so no expiry (the notice says "from arrival date")
  assert.equal(enriched.freeDaysExpiryDate, '');
  assert.equal(enriched.vesselName, 'MAERSK MC-KINNEY MOLLER');
  assert.equal(enriched.voyageNo, '650W');

  // Item 9: Advance-to skips passed stages, date formats as DD-MMM-YYYY HH:mm, CONFIRMED before IN TRANSIT, carrier ONE, deleted-job container excluded
  const opts = ss.advanceStageOptions('Import', 'DO RECEIVED');
  assert.ok(!opts.includes('ARRIVED') && opts.includes('GATED OUT'));
  assert.equal(ss.formatStageTimestampDisplay('2026-12-16 00:00'), '16-Dec-2026 00:00');
  assert.ok(ss.ALL_STAGES_IN_ORDER.indexOf('CONFIRMED') < ss.ALL_STAGES_IN_ORDER.indexOf('IN TRANSIT'));
  assert.equal(shortCarrierName('Ocean Network Express (ONE)', 'ONEY'), 'ONE');

  const anomalies = auditContainerFleetAnomalies(
    [{ id: 'MAPS-249289', status: 'booked', deleted_at: '2026-12-10', containers: [{ containerNumber: 'BADBOX1', equipmentType: "20'GP" }] }],
    [{ containerNumber: 'BADBOX1', shipmentId: 'MAPS-249289' }],
    []
  );
  assert.equal(anomalies.invalidContainers.length, 0);
});

test('Tracking Fix 1 & 2: MBL/container carrier overrides booking Maersk, StatusPill maps destination_cfs, Booking Confirmed avoids post-sailing entry date, Arrival prints stage date', async () => {
  const { getShipmentStatusBadge } = await import('../utils/formatters.ts');
  const { buildActiveFleetContainers } = await import('./containerFleet.ts');

  // Bug 1: job booked as Maersk on BUDAPEST EXPRESS / HLXU4410279, MBL links Hapag-Lloyd via containerNumbers or HBL
  const job = {
    ...importJob,
    id: 'MT-263475',
    carrierName: 'Maersk',
    carrierScac: 'MAEU',
    mblNo: '',
    hblNo: '',
    containers: [{ containerNumber: 'HLXU4410279', equipmentType: "40'HC" }],
  };
  const mbls = [{ id: 'm1', mblNumber: 'HLCUMEA2611', carrierName: 'Hapag-Lloyd', carrierScac: 'HLCU', containerNumbers: ['HLXU4410279'], linkedHbls: [] }];
  assert.equal(tm.jobCarrierName(job, mbls), 'Hapag-Lloyd');
  assert.equal(tm.jobCarrierScac(job, mbls), 'HLCU');

  // Container Control & client view fleet resolver carries Hapag-Lloyd even when managed container holds stale booking carrier
  const fleet = buildActiveFleetContainers(
    [job as any],
    [{ id: 'c1', containerNumber: 'HLXU4410279', shipmentId: 'MT-263475', carrierName: 'Maersk', carrierScac: 'MAEU', currentStage: 'DO RECEIVED', stageHistory: [] } as any],
    [],
    mbls,
    []
  );
  assert.equal(fleet[0].carrierName, 'Hapag-Lloyd');
  assert.equal(fleet[0].carrierScac, 'HLCU');

  // Bug 2a: status chip renders plain English label instead of raw DESTINATION_CFS
  assert.equal(getShipmentStatusBadge('destination_cfs').label, 'At Destination CFS');
  assert.equal(getShipmentStatusBadge('DESTINATION_CFS').label, 'At Destination CFS');

  // Bug 2b: Booking Confirmed created today (17-Dec-2026) after 25-Nov-2026 sailing does not show 17-Dec-2026
  const lateEntered = tm.buildJobTracking(
    { ...job, createdDate: '17-Dec-2026', etd: '2026-11-25', events: [{ id: 'e1', title: 'Booking Confirmed with Carrier', timestamp: '17-Dec-2026' }] },
    { today: new Date(2026, 11, 17) }
  );
  assert.equal(lateEntered.milestones.find(m => m.key === 'booked')?.date, '');

  const withRealBookingDate = tm.buildJobTracking(
    { ...job, bookingDate: '08-Nov-2026', createdDate: '17-Dec-2026', etd: '2026-11-25' },
    { today: new Date(2026, 11, 17) }
  );
  assert.equal(withRealBookingDate.milestones.find(m => m.key === 'booked')?.date, '08-Nov-2026');

  // Bug 2c (Fix 7 B1): Arrived Mundra shows a date only when the box really arrived (ARRIVED / DISCHARGED); a DO RECEIVED date is never an arrival date
  const arrivedViaStage = tm.buildJobTracking(
    { ...job, actualArrival: '', doNumber: 'DO-263475', doStatus: 'Issued' },
    {
      today: new Date(2026, 11, 17),
      containers: [{ containerNumber: 'HLXU4410279', shipmentId: 'MT-263475', currentStage: 'DO RECEIVED', stageHistory: [{ stage: 'DO RECEIVED', timestamp: '2026-12-15 00:00' }] }],
    }
  );
  const arrivedM = arrivedViaStage.milestones.find(m => m.key === 'arrived');
  assert.ok(arrivedM);
  assert.equal(arrivedM?.date, '');
  const arrivedReal = tm.buildJobTracking(
    { ...job, actualArrival: '', doNumber: 'DO-263475', doStatus: 'Issued' },
    {
      today: new Date(2026, 11, 17),
      containers: [{ containerNumber: 'HLXU4410279', shipmentId: 'MT-263475', currentStage: 'ARRIVED', stageHistory: [{ stage: 'ARRIVED', timestamp: '2026-12-15 00:00' }] }],
    }
  );
  assert.equal(arrivedReal.milestones.find(m => m.key === 'arrived')?.date, '15-Dec-2026');
});
