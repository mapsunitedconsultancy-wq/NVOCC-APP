/**
 * Fix 11 Part E: the import workflow (IGM -> arrival -> notice -> DO -> gate-out -> D&D -> empty return).
 * Run: npx tsx src/lib/fix11-e.test.ts   (prints one line per case, exits non-zero on a failure)
 */
import { readFileSync } from 'node:fs';
import { computeDnD, setImportFreeTimeMode, setDdExchangeRate, NO_DD_USD_RATE_MESSAGE, type CompanyDdTariff } from './ddTariffs';
import { ddBillingClocks, ddBoxBilling } from './ddInvoice';
import { igmConsignmentsFromJob, igmRecordFromJob } from './igmLine';
import { igmLineDoStatus, igmLineJob } from './importJobStatus';
import { noticeFreeTime } from './arrivalNoticeView';
import { doExtendProblem, doValidTillDefaultIso } from './doExtend';
import { boxStageGate } from './boxStageGate';
import { findActiveContainerConflicts, jobHoldsBox } from './iso6346';
import { isFleetShipment, getFleetShipments } from './jobPnl';
import { boxesForMove, buildEmptyPlanner } from './emptyPlanner';
import { setTestNow } from './time';

setTestNow(new Date('2026-12-20T10:00:00+05:30'));
const TODAY = new Date(2026, 11, 20);

let passed = 0;
let failed = 0;
const ok = (name: string, cond: unknown, extra?: unknown) => {
  if (cond) { passed++; console.log(`ok - ${name}`); }
  else { failed++; console.log(`not ok - ${name}${extra !== undefined ? ` :: ${JSON.stringify(extra)}` : ''}`); }
};
const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');

const BOX = 'MSCU1234565';
const tariff = (over: Partial<CompanyDdTariff> = {}): CompanyDdTariff => ({
  id: 't1', line: 'MSCU', port: 'INMUN', size: '40', direction: 'Import Demurrage', freeDays: 14, currency: 'INR',
  slabs: [{ fromDay: 1, toDay: null, ratePerDay: 1000 }], ...over,
} as CompanyDdTariff);
const importJob = (over: Record<string, any> = {}) => ({
  id: 'JOB-I1', jobType: 'Import', status: 'discharged', carrierScac: 'MSCU', podCode: 'INMUN', polCode: 'CNSHA', hblNo: 'HBL-I1',
  actualArrival: '2026-12-01', containers: [{ containerNumber: BOX, equipmentType: "40'HC", sealNumber: 'S1' }], ...over,
});
const stageRec = (stages: Array<[string, string]>, over: Record<string, any> = {}) => ({
  id: 'mc-i1', shipmentId: 'JOB-I1', containerNumber: BOX, direction: 'Import', equipmentType: "40'HC",
  currentStage: stages[stages.length - 1][0], stageHistory: stages.map(([stage, timestamp]) => ({ stage, timestamp })), ...over,
});

// ─────────────────────────────────────────────── E6: one clock, inclusive start day, close only on empty return
{
  setImportFreeTimeMode('combined');
  // arrival 01-Dec, gate-out 10-Dec, return 20-Dec, 14 free, combined -> 5 chargeable days
  const job = importJob();
  const rec = stageRec([['ARRIVED', '2026-12-01'], ['GATED OUT', '2026-12-10'], ['EMPTY RETURNED', '2026-12-20']]);
  const dd = computeDnD('JOB-I1', { shipments: [job] as any, managedContainers: [rec] as any, containerNumber: BOX, companyTariffs: [tariff()], today: new Date(2026, 11, 22) });
  ok('E6: combined, arrival 01-Dec, gate-out 10-Dec, return 20-Dec, 14 free -> 5 chargeable days', dd.chargeableDays === 5, { c: dd.chargeableDays, kind: dd.clockKind });
  ok('E6: combined is ONE clock from the arrival ("Free time")', dd.clockKind === 'Free time' && dd.startDateFormatted === '01-Dec-2026', dd.startDateFormatted);
  ok('E6: free until 14-Dec (arrival day = day 1)', dd.expiryDateFormatted === '14-Dec-2026', dd.expiryDateFormatted);
  const clocks = ddBillingClocks(rec, [job], [tariff()], { today: new Date(2026, 11, 22) });
  ok('E6: the D&D invoice bills ONE clock in combined mode (no double free days)', clocks.length === 1 && clocks[0].label === 'Import free time');
  const bill = ddBoxBilling(rec, clocks, []);
  ok('E6: the D&D invoice bills 15-Dec to 19-Dec (5 days)', bill.lines.length === 1 && bill.lines[0].fromIso === '2026-12-15' && bill.lines[0].toIso === '2026-12-19' && bill.lines[0].days === 5, bill.lines);
  const notice = noticeFreeTime({ containers: [{ containerNumber: BOX }] }, job, { shipments: [job], managedContainers: [rec], ddTariffs: [tariff()] });
  ok('E6 / E3: the arrival notice shows the same free time as Container Control', notice.expiry === '14-Dec-2026' && notice.freeDays === 14, notice);

  // arrival 01-Dec, 7 free -> free until 07-Dec, first chargeable day 08-Dec
  const seven = tariff({ freeDays: 7 });
  const d7 = computeDnD('JOB-I1', { shipments: [job] as any, managedContainers: [stageRec([['ARRIVED', '2026-12-01']])] as any, containerNumber: BOX, companyTariffs: [seven], today: new Date(2026, 11, 9) });
  ok('E6: arrival 01-Dec, 7 free -> free until 07-Dec', d7.expiryDateFormatted === '07-Dec-2026', d7.expiryDateFormatted);
  const b7 = ddBoxBilling(stageRec([['ARRIVED', '2026-12-01']]), ddBillingClocks(stageRec([['ARRIVED', '2026-12-01']]), [job], [seven], { today: new Date(2026, 11, 9) }), []);
  ok('E6: the first chargeable day is 08-Dec (on the D&D invoice too)', b7.lines[0]?.fromIso === '2026-12-08' && b7.lines[0]?.days === 1, b7.lines);
  const last = computeDnD('JOB-I1', { shipments: [job] as any, managedContainers: [stageRec([['ARRIVED', '2026-12-01']])] as any, containerNumber: BOX, companyTariffs: [seven], today: new Date(2026, 11, 7) });
  ok('E6: on the last free day the clock says "Expires today" and is critical', last.statusText === 'Expires today' && last.riskLevel === 'Critical', { t: last.statusText, r: last.riskLevel });
  const first = computeDnD('JOB-I1', { shipments: [job] as any, managedContainers: [stageRec([['ARRIVED', '2026-12-01']])] as any, containerNumber: BOX, companyTariffs: [seven], today: new Date(2026, 11, 8) });
  ok('E6: on the first chargeable day the box is overdue', first.riskLevel === 'Overdue', first.riskLevel);

  // gate-out 01-Dec, DO delivered, no return, 7 free days, today 20-Dec -> 12 chargeable days, box listed
  const delivered = importJob({ status: 'delivered', actualArrival: '2026-12-01' });
  const out = stageRec([['GATED OUT', '2026-12-01'], ['DELIVERED', '2026-12-02']]);
  const dOut = computeDnD('JOB-I1', { shipments: [delivered] as any, managedContainers: [out] as any, containerNumber: BOX, companyTariffs: [seven], today: TODAY });
  ok('E6: a delivered DO / job does not stop the clock: 12 chargeable days on 20-Dec', dOut.chargeableDays === 12 && !dOut.isClosed, { c: dOut.chargeableDays, closed: dOut.isClosed });
  ok('E6: the delivered job with a box still out stays in the fleet (Container Control / Dashboard)', isFleetShipment(delivered as any, [out]) && getFleetShipments([delivered as any], [out]).length === 1);
  const returned = stageRec([['GATED OUT', '2026-12-01'], ['EMPTY RETURNED', '2026-12-05']]);
  ok('E6: once the box is returned the delivered job leaves the fleet', !isFleetShipment(delivered as any, [returned]));
  ok('E6: an old delivered job with no gate-out on record is finished as before', !isFleetShipment(importJob({ status: 'delivered' }) as any, []));

  // split mode keeps two clocks, each with its own free days
  setImportFreeTimeMode('split');
  const splitClocks = ddBillingClocks(rec, [job], [tariff(), tariff({ id: 't2', direction: 'Import Detention' })], { today: new Date(2026, 11, 22) });
  ok("E6: 'split' keeps port demurrage and line detention as two clocks", splitClocks.length === 2 && splitClocks[0].label === 'Import demurrage' && splitClocks[1].label === 'Import detention');
  setImportFreeTimeMode('combined');

  // no USD rate: never billed as 0
  setDdExchangeRate(0);
  const usd = tariff({ currency: 'USD', freeDays: 7 });
  const usdRec = stageRec([['ARRIVED', '2026-12-01']]);
  const dUsd = computeDnD('JOB-I1', { shipments: [job] as any, managedContainers: [usdRec] as any, containerNumber: BOX, companyTariffs: [usd], today: TODAY });
  ok('E6: a USD rate with no company USD rate shows "Add today\'s USD rate" (no ₹0 charge)', dUsd.usdRateMissing === true && dUsd.rateMissingMessage === NO_DD_USD_RATE_MESSAGE && dUsd.accruedChargesINR === 0);
  const bUsd = ddBoxBilling(usdRec, ddBillingClocks(usdRec, [job], [usd], { today: TODAY }), []);
  ok('E6: the D&D invoice is blocked with the message (not "nothing to bill")', bUsd.blockedReason === NO_DD_USD_RATE_MESSAGE && bUsd.lines.length === 0);
  setDdExchangeRate(90, '2026-12-20');
  const bUsd2 = ddBoxBilling(usdRec, ddBillingClocks(usdRec, [job], [usd], { today: TODAY }), []);
  ok('E6: with the USD rate added the box can be billed', !bUsd2.blockedReason && bUsd2.toBill > 0, bUsd2);
  setDdExchangeRate(0);

  const mgr = read('../components/container-control/DdTariffManager.tsx');
  ok('E6: the import free-time setting is on the D&D rates screen, marked DRAFT until confirmed', /data-import-free-time/.test(mgr) && /data-free-time-draft/.test(mgr) && /IMPORT_FREE_TIME_NOTE/.test(mgr));
  const ctx = read('../context/AppContext.tsx');
  ok('E6: every clock follows the company setting (saved in the shared firm profile)', /setImportFreeTimeMode\(\(firmDetails as any\)\.importFreeTimeMode\)/.test(ctx));
}

// ─────────────────────────────────────────────── E1: IGM lines per box, DO status read from the DOs
{
  const three = importJob({ containers: [{ containerNumber: 'MSCU1234565', equipmentType: "40'HC" }, { containerNumber: 'TGHU9876543', equipmentType: "20'GP" }, { containerNumber: 'CAIU7654321', equipmentType: "40'HC" }], mblNo: 'MBL1', vesselName: 'V', consigneeName: 'C', shipperName: 'S' });
  const lines = igmConsignmentsFromJob(three as any, [], 'x', false);
  ok('E1: a 3-box import job lists 3 containers on the IGM', lines.length === 3 && new Set(lines.map(l => l.containerNumber)).size === 3);
  const rec = igmRecordFromJob(three as any, [], { id: 'igm1', lineMatched: false });
  ok('E1: the IGM HBL count matches its B/Ls (one HBL, 3 boxes)', rec.hblCount === 1 && rec.consignments.length === 3);
  const line = { hblNumber: 'HBL-I1', mblNumber: '', containerNumber: BOX, doStatus: 'Not Requested' };
  ok('E1: an IGM line with no DO says "Not Requested"', igmLineDoStatus(line, { shipments: [importJob()], deliveryOrders: [] }) === 'Not Requested');
  const dos = [{ id: 'do1', shipmentId: 'JOB-I1', blNumber: 'HBL-I1', status: 'Issued', containers: [{ containerNumber: BOX }] }];
  ok('E1: after a DO is issued the IGM line says Issued (no stale "Issue DO")', igmLineDoStatus(line, { shipments: [importJob()], deliveryOrders: dos }) === 'Issued');
  ok('E1: a cancelled DO does not count', igmLineDoStatus(line, { shipments: [importJob()], deliveryOrders: [{ ...dos[0], status: 'Cancelled' }] }) === 'Not Requested');
  ok('E1: "Issue DO" finds the line\'s own job', igmLineJob(line, [importJob()], [])?.id === 'JOB-I1');
  const page = read('../pages/manifests/ImportManifestPage.tsx');
  ok('E1: "Issue DO" opens the DO form on that job', /setDoForJobId\(String\(job\.id\)\)/.test(page) && /preSelectedShipmentId=\{doForJobId\}/.test(page));
  ok('E1: the CSN / ETA badges read the live job ETA first', /igmEtaIso\(\{ eta: headerOf\(r\)\.eta \}\) \|\| igmEtaIso\(r\)/.test(page));
}

// ─────────────────────────────────────────────── E4: DO extend and valid-till
{
  const fin = { id: 'u1', name: 'Fin', role: 'finance' };
  const ops = { id: 'u2', name: 'Ops', role: 'operations' };
  const job = importJob();
  const rec = stageRec([['ARRIVED', '2026-12-01'], ['GATED OUT', '2026-12-05']]);
  const doItem = { id: 'do1', doNumber: 'DO1', shipmentId: 'JOB-I1', status: 'Issued', containers: [{ containerNumber: BOX }] };
  const ctxBase = { shipments: [job], managedContainers: [rec], ddTariffs: [tariff({ freeDays: 7 })], invoices: [], today: TODAY };
  ok("E4: Operations cannot extend a DO (do.extend: Finance / Super Admin)", doExtendProblem(doItem, { ...ctxBase, user: ops }) !== '');
  const unbilled = doExtendProblem(doItem, { ...ctxBase, user: fin });
  ok('E4: Finance is blocked while D&D on the box is due and not billed', /not billed yet/.test(unbilled), unbilled);
  const ddInv = { id: 'i1', invoiceNumber: 'INV1', status: 'Issued', ddContainerNumber: BOX, shipmentId: 'JOB-I1', ddTo: '2026-12-19', ddClockKind: 'combined' };
  ok('E4: once the D&D invoice exists the DO can be extended', doExtendProblem(doItem, { ...ctxBase, user: fin, invoices: [ddInv] }) === '', doExtendProblem(doItem, { ...ctxBase, user: fin, invoices: [ddInv] }));
  ok('E4: a new DO\'s valid-till starts at the free-time end', doValidTillDefaultIso(job, BOX, ctxBase) === '2026-12-07', doValidTillDefaultIso(job, BOX, ctxBase));
  ok('E4: no arrival yet -> valid-till blank (never invented)', doValidTillDefaultIso(importJob({ actualArrival: '' }), BOX, { ...ctxBase, managedContainers: [] }) === '');
  const page = read('../pages/delivery-orders/DeliveryOrderPage.tsx');
  ok('E4: the Extend buttons are disabled with the reason', /disabled=\{Boolean\(extendProblemOf\(detailDo\)\)\}/.test(page) && /title=\{extendProblemOf\(doItem\)/.test(page));
  ok('E4: extending never releases a DO waiting for charges', /existing\?\.status === 'Expired' \? \{ status: 'Issued' as const \} : \{\}/.test(page));
}

// ─────────────────────────────────────────────── E5: no gate-out without a DO
{
  const ij = importJob();
  const atCfs = stageRec([['ARRIVED', '2026-12-01'], ['AT CFS', '2026-12-02']]);
  const g = boxStageGate(atCfs, 'GATED OUT', { job: ij, deliveryOrders: [] });
  ok('E5: box at AT CFS with no DO -> EIR Out refused', g.problems.some(p => p.kind === 'do'));
  const skip = boxStageGate(stageRec([['ARRIVED', '2026-12-01']]), 'EMPTY RETURNED', { job: ij, deliveryOrders: [] });
  ok('E5: stages cannot be skipped without a reason', skip.problems.some(p => p.kind === 'skip'));
}

// ─────────────────────────────────────────────── E8: a box delivered but not returned is still busy
{
  const delivered = importJob({ status: 'delivered' });
  const out = stageRec([['GATED OUT', '2026-12-01'], ['DELIVERED', '2026-12-02']]);
  ok('E8: a delivered import whose box is not returned still holds the box', jobHoldsBox(delivered as any, BOX, [out]));
  const c = findActiveContainerConflicts(BOX, undefined, [delivered as any], [], [out]);
  ok('E8: adding that box to an export is refused', c.hasConflict && c.shipmentConflicts[0] === 'JOB-I1', c);
  const back = stageRec([['GATED OUT', '2026-12-01'], ['EMPTY RETURNED', '2026-12-05']]);
  ok('E8: after the empty return the box is free', !findActiveContainerConflicts(BOX, undefined, [delivered as any], [], [back]).hasConflict);
  ok('E8: a cancelled job holds nothing', !jobHoldsBox({ ...delivered, status: 'cancelled' } as any, BOX, [out]));
}

// ─────────────────────────────────────────────── E9: a repositioning move moves the boxes' depot
{
  const empty = (no: string, depot: string) => ({ id: `r-${no}`, shipmentId: 'J9', containerNumber: no, direction: 'Import', equipmentType: "20'GP", depotName: depot, currentStage: 'EMPTY RETURNED', stageHistory: [{ stage: 'EMPTY RETURNED', timestamp: '2026-12-10' }] });
  const fleet = [empty('TGHU1111111', 'DEPOT A'), empty('TGHU2222222', 'DEPOT A')];
  const move = { id: 'm1', fromDepot: 'DEPOT A', toDepot: 'DEPOT B', sizeType: "20'GP", boxes: 2 };
  ok('E9: the move offers the empties of that size at the "from" depot', boxesForMove(move, fleet, TODAY).length === 2);
  const before = buildEmptyPlanner(fleet as any, [], [move], TODAY);
  ok('E9: a planned (not done) move counts as planned in / out', before.find(r => r.location === 'DEPOT B')?.plannedIn === 2);
  const moved = fleet.map(f => ({ ...f, depotName: 'DEPOT B' }));
  const after = buildEmptyPlanner(moved as any, [], [{ ...move, doneAt: '2026-12-20T10:00:00Z' }], TODAY);
  ok('E9: once done, the boxes count at the new depot and the move is not counted twice', after.find(r => r.location === 'DEPOT B')?.inStock === 2 && (after.find(r => r.location === 'DEPOT B')?.plannedIn || 0) === 0 && !after.some(r => r.location === 'DEPOT A' && r.inStock > 0), after);
  const ctx = read('../context/AppContext.tsx');
  ok('E9: "Mark move done" sets each box\'s depot and logs it', /const completeRepositioningMove = /.test(ctx) && /Repositioning move done/.test(ctx));
}

setTestNow(null);
console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
