/**
 * Fix 11 Part C: one function per fact (status, sailing link, TEU, arrival, VGM, money, D&D clock, box identity).
 * Run: npx tsx src/lib/fix11-c.test.ts   (prints one line per case, exits non-zero on a failure)
 */
import { readFileSync } from 'node:fs';
import { applyJobStatus, guardStatusPatch, exportLoadGateProblems, AUTO_SAILED_FLAG } from './jobStatusMove';
import { STATUS_RANK, statusRank, isPreSailStatus } from './jobStatusRank';
import { IMPORT_STATUS_FLOW, readImportStoredStatus, reconcileImportJobStatus } from './importJobStatus';
import { sailingKey, findJobSailing } from './sailingKey';
import { teuOfEquipment, jobTeu, jobTeuInfo } from '../utils/equipmentMaster';
import { teuOf as slotTeuOf } from './slotPurchases';
import { realArrivalDate, jobArrivalDate, effectiveJobStatus } from './trackingMilestones';
import { vgmAcceptedFor } from './vgmChecks';
import { hblIssueWarnings } from './hblIssueChecks';
import { isBillableInvoice, revenueForPeriod, lineTaxableINR, jobChargesPaid, makeRateFor } from './moneyFacts';
import { invoiceMoney } from './invoicePayments';
import { isOpenReceivable, summarizeReceivables } from './invoiceOverdue';
import { partyOutstandingINR } from './creditHold';
import { computeJobPnl } from './jobPnl';
import { portalInvoiceRows } from './portalMoney';
import { computeKpiRows } from './kpiReport';
import { monthlyRevenueTrend } from './dashboardMetrics';
import { isSameBoxRecord, buildActiveFleetContainers } from './containerFleet';
import { ddBoxBilling, ddBilledUpToClock } from './ddInvoice';
import { tripCompletionStage } from './containerStageSync';
import { noticeFreeTime } from './arrivalNoticeView';
import { quoteHasBooking, kpiQuoteRows } from './quoteBooking';
import { evaluateDoRelease, arrivalCheck } from './doRelease';
import { setTestNow } from './time';

setTestNow(new Date('2026-12-20T10:00:00+05:30'));

let passed = 0;
let failed = 0;
const ok = (name: string, cond: unknown, extra?: unknown) => {
  if (cond) { passed++; console.log(`ok - ${name}`); }
  else { failed++; console.log(`not ok - ${name}${extra !== undefined ? ` :: ${JSON.stringify(extra)}` : ''}`); }
};
const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');
const noRate = () => 0;

const exportJob = (over: Record<string, any> = {}) => ({
  id: 'JOB-E1', jobType: 'Export', status: 'booked', polCode: 'INMUN', podCode: 'AEJEA',
  vesselName: 'MSC ANNA', voyageNo: '012E', containers: [{ containerNumber: 'MSCU1234565', equipmentType: "40'HC" }],
  ...over,
});
const ackVgm = (jobId: string, box: string, extra: Record<string, any> = {}) => ({ id: `v-${jobId}-${box}`, shipmentId: jobId, containerNumber: box, status: 'Acknowledged', createdAt: '2026-12-01', ...extra });

// ─────────────────────────────────────────────── C1 / C3 / D4: status moves forward only, export gates
{
  const job = exportJob({ status: 'sailed' });
  const back = applyJobStatus(job, 'booked', '', { source: 'user', vgms: [] });
  ok('C3: a lower status is refused without an audited go-back', !back.ok && /back/i.test(back.message), back);
  const revert = applyJobStatus(job, 'booked', 'wrong click', { source: 'user', vgms: [], revert: { permitted: true, reason: 'wrong click' } });
  ok('C3: go-back with permission and a reason is allowed (and marked backward)', revert.ok && revert.backward === true, revert);
  const revertNoPerm = applyJobStatus(job, 'booked', 'x', { source: 'user', vgms: [], revert: { permitted: false, reason: 'x' } });
  ok('C3: go-back without job.status.revert is refused', !revertNoPerm.ok);

  const booked = exportJob();
  const sail = applyJobStatus(booked, 'sailed', '', { source: 'user', vgms: [] });
  ok('D4: Booked -> Sailed refused with the LEO / VGM reasons', !sail.ok && sail.problems.some(p => /LEO/.test(p)) && sail.problems.some(p => /VGM/i.test(p)), sail.problems);
  const auto = guardStatusPatch(booked, { status: 'sailed', statusLabel: 'Sailed' }, { source: 'auto', vgms: [] });
  ok('D4: voyage marked SAILED, job without LEO stays pre-sail with the flag', auto.patch.status === undefined && auto.patch.statusFlag === AUTO_SAILED_FLAG, auto.patch);
  const ready = exportJob({ leoDate: '2026-12-10' });
  const ok2 = applyJobStatus(ready, 'sailed', '', { source: 'auto', vgms: [ackVgm('JOB-E1', 'MSCU1234565')] });
  ok('D4: with LEO + accepted VGM per box the job sails', ok2.ok && ok2.status === 'sailed', ok2);
  const atPort = applyJobStatus(exportJob(), 'at_port', '', { source: 'user', vgms: [] });
  ok('C7 / D2: At port (gate-in) needs an accepted VGM per box (no LEO needed yet)', !atPort.ok && atPort.problems.every(p => !/LEO/.test(p)) && atPort.problems.some(p => /VGM/i.test(p)), atPort.problems);
  const blank = exportLoadGateProblems(exportJob({ leoDate: '2026-12-10', containers: [{ containerNumber: '' }] }), []);
  ok('D4: a blank box number blocks loading', blank.some(p => /number/i.test(p)), blank);
  ok('C1: one PRE_SAIL test (rank below sailed)', isPreSailStatus('pickup_scheduled') && isPreSailStatus('draft') && !isPreSailStatus('sailed') && !isPreSailStatus('discharged'));
}

// ─────────────────────────────────────────────── C2: import status meaning
{
  ok('C2: import flow = booked > sailed > discharged > destination_cfs > delivered', IMPORT_STATUS_FLOW.map(s => s.status).join(',') === 'booked,sailed,discharged,destination_cfs,delivered', IMPORT_STATUS_FLOW);
  const old = { id: 'JOB-I1', jobType: 'Import', status: 'at_port' };
  ok('C2: an old import saved at_port reads as Arrived (discharged), stored value untouched', readImportStoredStatus(old, []) === 'discharged' && old.status === 'at_port');
  ok('C2: old at_cfs reads as discharged', readImportStoredStatus({ jobType: 'Import', status: 'at_cfs' }, []) === 'discharged');
  ok('C2: old loaded with no DO reads as discharged', readImportStoredStatus({ id: 'J', jobType: 'Import', status: 'loaded' }, []) === 'discharged');
  ok('C2: old loaded with a live issued DO reads as DO issued', readImportStoredStatus({ id: 'J', jobType: 'Import', status: 'loaded' }, [{ shipmentId: 'J', status: 'Issued' }]) === 'destination_cfs');
  ok('C2: discharged ranks above sailed', statusRank('discharged') > STATUS_RANK.sailed);
  const sailedImport = { id: 'JOB-I2', jobType: 'Import', status: 'sailed' };
  const arrived = applyJobStatus(sailedImport, 'discharged', '', { source: 'user', vgms: [] });
  ok('C2: Mark arrived on a sailed import -> discharged', arrived.ok && arrived.status === 'discharged');
  const doIssued = applyJobStatus({ ...sailedImport, status: 'discharged' }, 'destination_cfs', '', { source: 'user', vgms: [] });
  ok('C2: "DO issued" from the stepper with no DO is refused', !doIssued.ok);
  const viaDo = applyJobStatus({ ...sailedImport, status: 'discharged' }, 'destination_cfs', '', { source: 'auto', vgms: [], fromDeliveryOrder: true });
  ok('C2: "DO issued" from a DO record is allowed', viaDo.ok);
  const delivered = applyJobStatus({ ...sailedImport, status: 'destination_cfs' }, 'delivered', '', { source: 'auto', vgms: [], fromDeliveryOrder: true, allBoxesReturned: false });
  ok('E4: delivered only when every box is EMPTY RETURNED', !delivered.ok);
  const shown = effectiveJobStatus({ id: 'J9', jobType: 'Import', status: 'at_port', containers: [] }, {});
  ok('C2: the shown status of an old at_port import is "Arrived"', /arriv/i.test(shown.statusLabel), shown);
}

// ─────────────────────────────────────────────── E4: DO cancel reverts; one DO per HBL; arrival
{
  const job = { id: 'JOB-I3', jobType: 'Import', status: 'destination_cfs', doNumber: 'DO-1', doStatus: 'Issued' };
  const r = reconcileImportJobStatus(job, [{ shipmentId: 'JOB-I3', status: 'Cancelled', doNumber: 'DO-1' }]);
  ok('E4: cancelling the only DO clears doNumber and goes back to Arrived (audited revert)', !!r && r.doNumber === '' && r.status === 'discharged' && r.reverted === true, r);
  ok('E4: ETA in 5 days with no arrival -> too early', arrivalCheck('', '2026-12-25', '2026-12-20') === 'too_early');
  ok('E4: ETA in 2 days -> pre-arrival (Finance waiver)', arrivalCheck('', '2026-12-22', '2026-12-20') === 'pre_arrival');
  const tooEarly = evaluateDoRelease({ role: 'finance', doItem: { status: 'Issued', shipmentId: 'J', blNumber: 'HBL1' }, hbls: [], invoices: [], arrival: 'too_early' });
  ok('E4: a DO before arrival (ETA > 2 days) is blocked even for Finance', !tooEarly.allowed);
  const dup = evaluateDoRelease({ role: 'super_admin', doItem: { id: 'd2', status: 'Issued', shipmentId: 'J', blNumber: 'HBL1' } as any, hbls: [], invoices: [], allDos: [{ id: 'd1', status: 'Issued', blNumber: 'HBL1', doNumber: 'DO-9' }] });
  ok('E4: a second live DO on the same HBL is blocked', !dup.allowed && /already has a live/.test(dup.reason || ''), dup);
  const ops = evaluateDoRelease({ role: 'operations', doItem: { status: 'Issued', shipmentId: 'J', blNumber: 'HBL2' }, hbls: [{ shipmentId: 'J', status: 'Surrendered' }], invoices: [{ shipmentId: 'J', status: 'Paid', invoiceType: 'Tax Invoice', grandTotal: 100, balanceDue: 0 }] as any, arrival: 'pre_arrival' });
  ok('E4: pre-arrival DO is a Finance-only waiver (Operations blocked)', !ops.allowed && ops.waivedGates.some(g => /Arrival/.test(g)), ops);
}

// ─────────────────────────────────────────────── C4: sailing link
{
  ok('C4: "V.012E" and "012 E" give the same key', sailingKey('MSC Anna', 'V.012E') === sailingKey('MSC ANNA', '012 E'), [sailingKey('MSC Anna', 'V.012E'), sailingKey('MSC ANNA', '012 E')]);
  const sailings = [
    { id: 's1', vesselName: 'MSC ANNA', voyageNo: '012E' },
    { id: 's2', vesselName: 'MAERSK KIM', voyageNo: '101W' },
  ];
  ok('C4: a job matches its sailing by vessel + voyage key', findJobSailing({ vesselName: 'M.V. MSC Anna', voyageNo: 'V.012 E' }, sailings)?.id === 's1');
  ok('C4: a job with sailingId uses it even when the vessel text differs', findJobSailing({ sailingId: 's2', vesselName: 'MSC ANNA', voyageNo: '012E' }, sailings)?.id === 's2');
}

// ─────────────────────────────────────────────── C5: TEU
{
  ok("C5: 20' = 1, 40' = 2, 45'HC = 2, unknown = 0", teuOfEquipment("20'GP") === 1 && teuOfEquipment("40'HC") === 2 && teuOfEquipment("45'HC") === 2 && teuOfEquipment('') === 0 && teuOfEquipment('XYZ') === 0);
  const job = { containers: [{ equipmentType: "45'HC" }] };
  ok("C5: one 45'HC = 2 TEU in jobTeu and slot purchases", jobTeu(job as any) === 2 && slotTeuOf("45'HC") === 2);
  const info = jobTeuInfo({ containers: [{ equipmentType: "40'HC" }, { equipmentType: '' }] } as any);
  ok('C5: a box of unknown size counts 0 and is reported', info.teu === 2 && info.unknownBoxes === 1, info);
}

// ─────────────────────────────────────────────── C6: real arrival date
{
  const job = { id: 'JOB-I5', jobType: 'Import', eta: '2026-12-08', containers: [{ containerNumber: 'TGHU1234567' }] };
  const boxes = [{ id: 'b1', shipmentId: 'JOB-I5', containerNumber: 'TGHU1234567', stage: 'ARRIVED', stageHistory: [{ stage: 'ARRIVED', timestamp: '2026-12-10' }] }];
  const d = jobArrivalDate(job, { managedContainers: boxes, sailings: [] });
  ok('C6: only a box ARRIVED stage dated 10-Dec (ETA 08-Dec) -> arrival 10-Dec, never the ETA', !!d && d.getDate() === 10 && d.getMonth() === 11, d);
  ok('C6: no arrival recorded -> none (the ETA is not an arrival)', realArrivalDate({ eta: '2026-12-08' }, []) === null);
  ok('C6: a sailing ATA counts as arrival', realArrivalDate({ eta: '2026-12-08' }, [], { sailing: { ata: '2026-12-09' } })?.getDate() === 9);
  ok('C6: DO modal pre-fills arrival from jobArrivalDate (not job.eta)', /jobArrivalDate\(/.test(read('../pages/delivery-orders/CreateDeliveryOrderModal.tsx')) && !/setArrivalDate\(s\.eta\)/.test(read('../pages/delivery-orders/CreateDeliveryOrderModal.tsx')));
}

// ─────────────────────────────────────────────── C7: VGM accepted
{
  const vgms = [
    ackVgm('J1', 'MSCU1234565'),
    { id: 'v2', shipmentId: 'J1', containerNumber: 'TGHU7654321', status: 'Draft', createdAt: '2026-12-01' },
    { id: 'v3', shipmentId: 'J1', containerNumber: 'CAIU1111111', status: 'Submitted to Line', terminalAcceptedAt: '2026-12-02', createdAt: '2026-12-01' },
    ackVgm('J2', 'BEAU2222222'),
  ];
  ok('C7: an acknowledged VGM of that job and box passes', !!vgmAcceptedFor('J1', 'MSCU1234565', vgms));
  ok('C7: terminal-accepted passes', !!vgmAcceptedFor('J1', 'CAIU1111111', vgms));
  ok('C7: a Draft VGM does not pass', !vgmAcceptedFor('J1', 'TGHU7654321', vgms));
  ok('C7: a VGM of another job does not count', !vgmAcceptedFor('J1', 'BEAU2222222', vgms));
  const warn = hblIssueWarnings({ shipmentId: 'J1', containers: [{ containerNumber: 'TGHU7654321' }] }, [], [], vgms);
  ok('C7: a Draft VGM warns at HBL issue', warn.some(w => /not acknowledged/.test(w)), warn);
  ok('C7: the gate-in milestone no longer reads a VGM', !/vgmDone/.test(read('./trackingMilestones.ts')));
  // Fix 11 D2: the gate moved into the one box-stage rule (boxStageGate), which every stage path calls
  ok('C7: Container Control GATE-IN gate uses vgmAcceptedFor', /vgmAcceptedFor\(box\.shipmentId/.test(read('./boxStageGate.ts')) && /passBoxGate\(target, newStage/.test(read('../context/AppContext.tsx')));
}

// ─────────────────────────────────────────────── C8: money facts
{
  const base = { billToPartyId: 'P1', billToPartyName: 'Acme', invoiceDate: '2026-12-05', dueDate: '2026-12-01', shipmentId: 'J1' };
  const issued = { ...base, id: 'i1', invoiceNumber: 'INV/1', invoiceType: 'Tax Invoice', status: 'Issued', subtotal: 100000, grandTotal: 118000, balanceDue: 118000 };
  const draft = { ...base, id: 'i2', invoiceNumber: 'INV/2', invoiceType: 'Tax Invoice', status: 'Draft', subtotal: 50000, grandTotal: 59000, balanceDue: 59000 };
  const proforma = { ...base, id: 'i3', invoiceNumber: 'PRO/1', invoiceType: 'Proforma', status: 'Issued', subtotal: 40000, grandTotal: 47200, balanceDue: 47200 };
  const list: any[] = [issued, draft, proforma];
  ok('C8: isBillableInvoice: Issued yes, Draft / Proforma / Cancelled / deleted no', isBillableInvoice(issued) && !isBillableInvoice(draft) && !isBillableInvoice(proforma) && !isBillableInvoice({ ...issued, status: 'Cancelled' }) && !isBillableInvoice({ ...issued, deletedAt: '2026-12-01' }));
  const rec = summarizeReceivables(list);
  const portal = portalInvoiceRows(list).reduce((s, r) => s + r.balance, 0);
  const outstanding = partyOutstandingINR({ id: 'P1', name: 'Acme', outstandingBalanceINR: 999999 }, list);
  const kpi = computeKpiRows([], list, [], [], { groupBy: 'customer', rateFor: noRate }).reduce((s, r) => s + r.overdueReceivableINR, 0);
  ok('C8: Issued + Draft + Proforma -> Invoicing card = Portal = party outstanding = KPI overdue = 1,18,000', rec.openTotal === 118000 && portal === 118000 && outstanding === 118000 && kpi === 118000, { open: rec.openTotal, portal, outstanding, kpi });
  ok('C8: party outstanding never reads the stored figure', outstanding !== 999999);
  ok('C8: the portal shows no Proforma and no Draft', portalInvoiceRows(list).every(r => r.inv.id === 'i1'));

  const cn = { ...base, id: 'c1', invoiceNumber: 'CN/1', invoiceType: 'Credit Note', status: 'Issued', invoiceDate: '2026-12-15', subtotal: 10000, grandTotal: 11800, balanceDue: 0, creditNoteForInvoiceId: 'INV/1' };
  const revList: any[] = [issued, cn, draft, proforma];
  const rev = revenueForPeriod(revList, '2026-12-01', '2026-12-31').revenueINR;
  const dash = monthlyRevenueTrend([], revList, [], new Date('2026-12-20T10:00:00'), 1)[0].valueINR;
  const kpiRev = computeKpiRows([], revList, [], [], { groupBy: 'month', rateFor: noRate }).find(r => r.key === '2026-12')?.revenueINR;
  ok('C8: Rs 1,00,000 + 18% invoice and a Rs 10,000 CN in December -> revenue 90,000 on Dashboard, KPI, Reports', rev === 90000 && dash === 90000 && kpiRev === 90000, { rev, dash, kpiRev });
  const dn = { ...base, id: 'd1', invoiceNumber: 'DN/1', invoiceType: 'Debit Note', status: 'Issued', subtotal: 5000, grandTotal: 5900, balanceDue: 5900 };
  ok('C8: a debit note adds to revenue', revenueForPeriod([...revList, dn], '2026-12-01', '2026-12-31').revenueINR === 95000);
  ok('C8: Reports total revenue uses revenueForPeriod', /revenueForPeriod\(/.test(read('../pages/reports/ReportsPage.tsx')));

  const rates = [{ id: 'r1', currency: 'EUR', rate: 92.5, date: '2026-12-01', type: 'Company' }];
  const rateFor = makeRateFor([], rates as any);
  const eurLine = { currency: 'EUR', amount: 100 };
  ok('C8: EUR 100 line -> 100 x EUR rate (9,250), never 100', lineTaxableINR(eurLine, { invoiceDate: '2026-12-05' }, rateFor) === 9250);
  ok('C8: EUR line with no rate -> null ("Rate not set")', lineTaxableINR(eurLine, { invoiceDate: '2026-12-05' }, noRate) === null);
  ok('C8: a USD line uses the invoice\'s own saved rate', lineTaxableINR({ currency: 'USD', amount: 10 }, { exchangeRate: 85 }, noRate) === 850);

  const paid = { ...base, id: 'p1', invoiceNumber: 'INV/9', invoiceType: 'Tax Invoice', status: 'Paid', grandTotal: 1000, balanceDue: 0 };
  const cancelled = { ...base, id: 'p2', invoiceNumber: 'INV/10', invoiceType: 'Tax Invoice', status: 'Cancelled', grandTotal: 500, balanceDue: 500 };
  ok('C8: job with a paid invoice + a cancelled one with a balance -> jobChargesPaid true', jobChargesPaid('J1', [paid, cancelled]));
  ok('C8: job with no billable invoice -> not paid', !jobChargesPaid('J1', [cancelled]));

  const credited = invoiceMoney({ ...issued, payments: [] }, [issued, { ...cn, subtotal: 100000, grandTotal: 118000 }]);
  ok('C8: a balance cleared only by credit notes is "Credited", not "Paid"', credited.status === 'Credited', credited);
  const partly = invoiceMoney({ ...issued, payments: [] }, [issued, cn]);
  ok('C8: part-credited with nothing received is "Partly credited"', partly.status === 'Partly credited', partly);
  const oldPaid = invoiceMoney({ ...issued, status: 'Paid', amountPaid: 0, balanceDue: 0 }, [issued, { ...cn, subtotal: 100000, grandTotal: 118000 }]);
  ok('C8: an old invoice saved "Paid" by a credit note reads as Credited (nothing rewritten)', oldPaid.status === 'Credited');
  ok('C8: isOpenReceivable leaves out Credited', !isOpenReceivable({ ...issued, status: 'Credited', balanceDue: 0 } as any));

  const job = { id: 'J1', jobType: 'Export', charges: [{ chargeName: 'Ocean Freight', currency: 'USD', amount: 1000 }], containers: [] };
  const pnl = computeJobPnl(job as any, [], [], noRate);
  ok('C8 / F1: a USD job with no company rate -> rateMissing (never 84.25)', pnl.rateMissing && pnl.plannedRevenueINR === 0, pnl);
  const pnlDraft = computeJobPnl(job as any, [draft, proforma] as any, [], () => 90);
  ok('C8: Draft and Proforma are not invoiced revenue in the job P&L', pnlDraft.invoicedRevenueINR === 0);
  ok('C8: revenue / margin are no longer copied onto the job', !/syncShipmentMarginFromBills/.test(read('../context/AppContext.tsx')));
  ok('F1: no 84.25 constant left in jobPnl / invoiceUtils / carrierRules / integrations', !/84\.25/.test(read('./jobPnl.ts') + read('../utils/invoiceUtils.ts') + read('../data/container-control/carrierRules.ts') /* Fix 11 I1: integrationsService.ts (fake integrations) was deleted */));
}

// ─────────────────────────────────────────────── F6: agent entries in the job P&L
{
  const job = { id: 'J7', jobType: 'Export', charges: [], containers: [] };
  const pnl = computeJobPnl(job as any, [], [], noRate, { agentTx: [{ shipmentId: 'J7', type: 'Debit', currency: 'EUR', amount: 100, fxRate: 92, amountINR: 9200 }, { shipmentId: 'J7', type: 'Credit', currency: 'USD', amount: 10, fxRate: 85, amountINR: 850 }, { shipmentId: 'OTHER', type: 'Debit', amount: 1, amountINR: 1 }] });
  ok('F6: agent Debit is cost and Credit is income, each at its own rate', pnl.agentCostINR === 9200 && pnl.agentIncomeINR === 850, { cost: pnl.agentCostINR, inc: pnl.agentIncomeINR });
}

// ─────────────────────────────────────────────── C9 / C10: box identity and D&D
{
  ok('C10: same id = same record', isSameBoxRecord({ id: 'a', containerNumber: 'X' }, { id: 'a', containerNumber: 'Y' }));
  ok('C10: same number on another job = another record', !isSameBoxRecord({ shipmentId: 'A', containerNumber: 'MSCU1234565' }, { shipmentId: 'B', containerNumber: 'MSCU1234565' }));
  ok('C10: same job + same number (no ids) = same record', isSameBoxRecord({ shipmentId: 'A', containerNumber: 'MSCU 1234565' }, { shipmentId: 'A', containerNumber: 'MSCU1234565' }));
  const aInv = { id: 'dd1', invoiceNumber: 'INV/DD1', invoiceType: 'Tax Invoice', status: 'Issued', shipmentId: 'A', ddContainerNumber: 'MSCU1234565', ddFrom: '2026-12-01', ddTo: '2026-12-10' };
  const clocks = [{ label: 'Export detention' as const, result: { clockStarted: true, hasRate: true, chargeableDays: 6, expiryDateISO: '2026-12-14', freeDays: 0, slabs: [{ fromDay: 1, toDay: null, rateINRPerDay: 100 }] } as any }];
  const bBill = ddBoxBilling({ containerNumber: 'MSCU1234565', shipmentId: 'B' }, clocks, [aInv]);
  ok('C10: box billed to 10-Dec on job A; job B charged 15-20 Dec -> 6 days to bill on B', bBill.lines.reduce((s, l) => s + l.days, 0) === 6 && bBill.billedUpTo === '', bBill);
  const demInv = { ...aInv, shipmentId: 'B', ddClockKind: 'demurrage', ddTo: '2026-12-30' };
  ok('E7: a demurrage bill does not count as billed detention', ddBilledUpToClock([demInv], 'MSCU1234565', 'B', 'detention') === '' && ddBilledUpToClock([demInv], 'MSCU1234565', 'B', 'demurrage') === '2026-12-30');
  ok('E7: an old D&D invoice (no clock saved) still counts for every clock', ddBilledUpToClock([{ ...aInv, shipmentId: 'B' }], 'MSCU1234565', 'B', 'detention') === '2026-12-10');
  ok('E7: D&D text uses the rupee sign, not "Rs"', !/x Rs |To bill: Rs/.test(read('./ddInvoice.ts')));
  ok('C9: Intelligence D&D goes through fleetRowDnD', /fleetRowDnD\(/.test(read('../pages/intelligence/IntelligencePage.tsx')) && !/computeDnD\(s\.id, \{ shipments \}\)/.test(read('../pages/intelligence/IntelligencePage.tsx')));

  const exportShip = { id: 'B', jobType: 'Export', status: 'booked', vesselName: 'V', voyageNo: '1', containers: [{ containerNumber: 'MSCU1234565', sealNumber: 'NEW-SEAL', equipmentType: "40'HC" }] };
  const rows = buildActiveFleetContainers([exportShip as any], [{ id: 'old', shipmentId: 'A', containerNumber: 'MSCU1234565', sealNumber: 'OLD', stage: 'EMPTY RETURNED' } as any], [], [], [], []);
  ok('C10: an earlier job\'s record of the same box is not merged into this job\'s row', rows.length === 1 && rows[0].id !== 'old' && rows[0].sealNumber === 'NEW-SEAL', rows.map(r => ({ id: r.id, seal: r.sealNumber })));
}

// ─────────────────────────────────────────────── D6: trucking by trip type
{
  ok('D6: Empty Pickup -> EMPTY PICKED UP', tripCompletionStage('Empty Pickup', 'Export') === 'EMPTY PICKED UP');
  ok('D6: CFS to Port -> GATE-IN', tripCompletionStage('CFS to Port', 'Export') === 'GATE-IN');
  ok('D6: Empty Return -> EMPTY RETURNED', tripCompletionStage('Empty Return', 'Import') === 'EMPTY RETURNED');
}

// ─────────────────────────────────────────────── E3: notice free time follows the D&D clock
{
  const job = { id: 'JOB-N', jobType: 'Import', freeDaysQty: 14, actualArrival: '2026-12-01', containers: [{ containerNumber: 'TGHU1234567', equipmentType: "20'GP" }] };
  const notice = { grantedFreeDays: 10, freeDaysTyped: false, freeDaysExpiryDate: '2026-12-10' };
  const ft = noticeFreeTime(notice, job, { shipments: [job], managedContainers: [], sailings: [] });
  ok('E3: notice built with 10 free days, booking changed to 14 -> the notice shows 14', ft.freeDays === 14, ft);
  const typed = noticeFreeTime({ ...notice, freeDaysTyped: true }, job, { shipments: [job], managedContainers: [], sailings: [] });
  ok('E3: a value typed on the notice wins', typed.freeDays === 10, typed);
}

// ─────────────────────────────────────────────── D1: quote -> job
{
  ok('D1: a booking id whose job was cancelled no longer counts ("+ Book" comes back)', !quoteHasBooking({ quoteNumber: 'Q1', bookingCreatedId: 'J1' }, [{ id: 'J1', status: 'cancelled' }]));
  ok('D1: a live booked job counts', quoteHasBooking({ quoteNumber: 'Q1', bookingCreatedId: 'J1' }, [{ id: 'J1', status: 'booked' }]));
  const q = kpiQuoteRows([{ quoteNumber: 'Q1', stage: 'Won', createdAt: '2026-12-01' }, { quoteNumber: 'Q2', stage: 'Lost', createdAt: '2026-12-02' }], []);
  const kpi = computeKpiRows([], [], q as any, [], { groupBy: 'month', rateFor: noRate });
  ok('D1: 1 of 2 quotes Won = 50% win rate (from the quote pipeline)', kpi[0]?.quoteWinRate === 50, kpi);
}

setTestNow(null);
console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
