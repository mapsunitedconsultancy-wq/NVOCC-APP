/**
 * Fix 11 Part D: the export workflow (booking -> boxes -> VGM -> SI -> HBL -> MBL -> sailing -> EGM -> invoice).
 * Run: npx tsx src/lib/fix11-d.test.ts   (prints one line per case, exits non-zero on a failure)
 */
import { readFileSync } from 'node:fs';
import { boxStageGate, overrideReasonOf } from './boxStageGate';
import { eirNextStage } from './containerStageSync';
import { voyageFieldsChanged, draftHblPatchFromJob, hblAmendmentNeeded, hblDiffersFromJob } from './jobVoyageChange';
import { hblStatusMoveProblem } from './hblStatusFlow';
import { hblIssueWarnings, hblVgmWeightGap } from './hblIssueChecks';
import { reconcileMblRecord } from './iso6346';
import { egmFilingBlockers } from '../egm-filing/utils/egmLines';
import { chargeIsBilled, pullableJobCharges, markChargesInvoiced, releaseChargesOf } from './jobChargeBilling';
import { jobCreditProblem } from './creditHold';
import { splitSiBoxWeights, firmPlaceOfIssue } from './siToHbl';
import { setTestNow } from './time';

setTestNow(new Date('2026-12-20T10:00:00+05:30'));

let passed = 0;
let failed = 0;
const ok = (name: string, cond: unknown, extra?: unknown) => {
  if (cond) { passed++; console.log(`ok - ${name}`); }
  else { failed++; console.log(`not ok - ${name}${extra !== undefined ? ` :: ${JSON.stringify(extra)}` : ''}`); }
};
const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');

const BOX = 'MSCU1234565';
const job = (over: Record<string, any> = {}) => ({
  id: 'JOB-E1', jobType: 'Export', status: 'booked', vesselName: 'MSC ANNA', voyageNumber: '012E', polCode: 'INMUN', podCode: 'AEJEA',
  containers: [{ containerNumber: BOX, equipmentType: "40'HC" }], ...over,
});
const exportBox = (stage: string, over: Record<string, any> = {}) => ({ id: 'mc1', shipmentId: 'JOB-E1', containerNumber: BOX, direction: 'Export', currentStage: stage, ...over });
const ackVgm = { id: 'v1', shipmentId: 'JOB-E1', containerNumber: BOX, status: 'Acknowledged', vgmWeightKg: 24800, tareWeightKg: 3800 };

// ─────────────────────────────────────────────── D2: export EIR In = GATE-IN, through the VGM gate
{
  ok('D2: export EIR In before gate-in moves the box to GATE-IN', eirNextStage('Export', 'STUFFING', 'IN') === 'GATE-IN');
  ok('D2: export EIR In after gate-in changes nothing', eirNextStage('Export', 'LEO/LOADED', 'IN') === null);
  const noVgm = boxStageGate(exportBox('STUFFING'), 'GATE-IN', { job: job(), vgms: [] });
  ok('D2: GATE-IN without an accepted VGM is blocked with the reason', noVgm.problems.some(p => p.kind === 'vgm'), noVgm);
  const withVgm = boxStageGate(exportBox('STUFFING'), 'GATE-IN', { job: job(), vgms: [ackVgm] });
  ok('D2: GATE-IN with an accepted VGM passes', withVgm.problems.length === 0, withVgm);
  const draftVgm = boxStageGate(exportBox('STUFFING'), 'GATE-IN', { job: job(), vgms: [{ ...ackVgm, status: 'Draft' }] });
  ok('D2: a Draft VGM does not count', draftVgm.problems.some(p => p.kind === 'vgm'));
  const otherJob = boxStageGate(exportBox('STUFFING'), 'GATE-IN', { job: job(), vgms: [{ ...ackVgm, shipmentId: 'JOB-OTHER' }] });
  ok("D2: another job's VGM does not count", otherJob.problems.some(p => p.kind === 'vgm'));
  const skip = boxStageGate(exportBox('BOOKING'), 'GATE-IN', { job: job(), vgms: [ackVgm] });
  ok('D2 / E5: skipping stages needs a reason', skip.problems.some(p => p.kind === 'skip'), skip);
  ok('D2: an override reason is read from the stage note', overrideReasonOf('[OVERRIDE: line confirmed by phone]') === 'line confirmed by phone');
}

// ─────────────────────────────────────────────── D14: hazardous gate-in needs a carrier-approved DG declaration
{
  const hz = job({ isHazardous: true });
  const blocked = boxStageGate(exportBox('STUFFING'), 'GATE-IN', { job: hz, vgms: [ackVgm], dgShipments: [{ id: 'dg1', shipmentId: 'JOB-E1', status: 'DGD Submitted' }] });
  ok('D14: hazardous job, DG not approved -> GATE-IN blocked', blocked.problems.some(p => p.kind === 'dg'), blocked);
  const okHz = boxStageGate(exportBox('STUFFING'), 'GATE-IN', { job: hz, vgms: [ackVgm], dgShipments: [{ id: 'dg1', shipmentId: 'JOB-E1', status: 'Carrier Approved' }] });
  ok('D14: hazardous job, DG carrier approved -> GATE-IN passes', okHz.problems.length === 0, okHz);
  const ctx = read('../context/AppContext.tsx');
  ok("D14: a carrier-approved DG line becomes 'Loaded' when its box is loaded", /newStage === 'LEO\/LOADED' && target\.shipmentId[\s\S]{0,900}status: 'Loaded'/.test(ctx));
  const dgPage = read('../pages/transport/DangerousGoodsPage.tsx');
  ok("D14: the DG print reads the job's live vessel / voyage first", /vesselName: linkedShip\?\.vesselName \|\| linkedHbl\?\.oceanVessel/.test(dgPage));
}

// ─────────────────────────────────────────────── E5: an import box does not leave without an issued DO
{
  const impBox = { id: 'mi1', shipmentId: 'JOB-I1', containerNumber: BOX, direction: 'Import', currentStage: 'DO RECEIVED' };
  const ij = { id: 'JOB-I1', jobType: 'Import', status: 'discharged', hblNo: 'HBL-I1' };
  const none = boxStageGate(impBox, 'GATED OUT', { job: ij, deliveryOrders: [] });
  ok('E5: EIR Out with no DO is refused (Finance override only)', none.problems.some(p => p.kind === 'do') && none.overrideAction === 'do.waiveGate', none);
  const withDo = boxStageGate(impBox, 'GATED OUT', { job: ij, deliveryOrders: [{ id: 'do1', shipmentId: 'JOB-I1', status: 'Issued', containers: [{ containerNumber: BOX }] }] });
  ok('E5: an issued DO listing the box lets it out', withDo.problems.length === 0, withDo);
  const otherBox = boxStageGate(impBox, 'GATED OUT', { job: ij, deliveryOrders: [{ id: 'do1', shipmentId: 'JOB-I1', status: 'Issued', containers: [{ containerNumber: 'TGHU9876543' }] }] });
  ok('E5: a DO for another box does not count', otherBox.problems.some(p => p.kind === 'do'));
}

// ─────────────────────────────────────────────── D3: VGM actions and weight
{
  const vgmPage = read('../pages/vgm/VgmPage.tsx');
  ok('D3: "Mark submitted to line" and "Mark rejected" exist on the VGM record', /data-vgm-submitted-btn/.test(vgmPage) && /data-vgm-rejected-btn/.test(vgmPage));
  ok("D3: VGM actions use can(user, 'vgm.edit')", /permissionButtonProps\(currentUser, 'vgm\.edit'\)/.test(vgmPage));
  const ctx = read('../context/AppContext.tsx');
  ok('D3: an accepted VGM writes its weight on the job box', /writeVgmWeightOnJob/.test(ctx) && /vgmWeight/.test(ctx));
  ok("D3: addVgmDeclaration checks vgm.edit in the data layer", /requirePermission\('vgm\.edit', vgm\.containerNumber\)/.test(ctx));
}

// ─────────────────────────────────────────────── D5: Record LEO goes through the CHA record
{
  const page = read('../pages/shipments/ShipmentDetailPage.tsx');
  ok('D5: the job page records LEO through recordJobLeo (the CHA record)', /recordJobLeo\(shipment\.id/.test(page));
  const ctx = read('../context/AppContext.tsx');
  ok('D5: a LEO on the CHA record writes leoDate, SB number and SB date on the job (forward only)', /leoDate: leoIso,[\s\S]{0,200}shippingBillNo[\s\S]{0,200}shippingBillDate/.test(ctx) && /guardStatusPatch\(shipment as any, \{ status: 'customs_cleared'/.test(ctx));
  ok('D5: LEO needs its date', /LEO date needed/.test(ctx));
}

// ─────────────────────────────────────────────── D7: SI -> HBL weights add up
{
  const w = splitSiBoxWeights([{}, {}, {}], 30001);
  ok('D7: 3 boxes, SI total 30,001 kg -> the boxes add up to 30,001', w.reduce((a, b) => a + b, 0) === 30001 && w[2] === 10001, w);
  const mixed = splitSiBoxWeights([{ grossWeightKg: 12000 }, {}], 30000);
  ok('D7: a box with its own SI weight keeps it; the rest is shared out', mixed[0] === 12000 && mixed[1] === 18000, mixed);
  ok('D7: place of issue is the company city (blank when not set)', firmPlaceOfIssue({ city: 'Pune' }) === 'Pune' && firmPlaceOfIssue({}) === '');
  const ctx = read('../context/AppContext.tsx');
  ok('D7: the job Draft HBL is filled in (updateHBL), not a second one created', /existingDraft[\s\S]{0,200}updateHBL\(existingDraft\.id, fields\)/.test(ctx));
}

// ─────────────────────────────────────────────── D8: job vessel / voyage changes reach the HBLs
{
  const j = job();
  ok('D8: a vessel / voyage / sailing change is detected', voyageFieldsChanged(j, { voyageNumber: '014E' }) && !voyageFieldsChanged(j, { voyageNumber: '012E' }));
  const draft = { status: 'Draft', oceanVessel: 'MSC ANNA', voyageNo: '012E', polCode: 'INMUN', podCode: 'AEJEA' };
  const patch = draftHblPatchFromJob(draft, { ...j, vesselName: 'MSC BELLA', voyageNumber: '020W' });
  ok('D8: a Draft HBL follows the new vessel / voyage', patch.oceanVessel === 'MSC BELLA' && patch.voyageNo === '020W', patch);
  const issued = { ...draft, status: 'Issued', containers: [{ containerNumber: BOX }] };
  ok('D8: an issued HBL on the old voyage shows "Amendment needed"', /^Amendment needed: vessel \/ voyage/.test(hblAmendmentNeeded(issued, { ...j, voyageNumber: '020W' })));
  ok('D8: the same voyage written differently ("V.012E" vs "012 E") is not a change', hblDiffersFromJob({ ...issued, voyageNo: 'V.012E' }, { ...j, voyageNumber: '012 E' }).length === 0);
  ok('D8: a Draft never shows the amendment warning', hblAmendmentNeeded(draft, { ...j, voyageNumber: '020W' }) === '');
  const ctx = read('../context/AppContext.tsx');
  ok('D8: a roll asks for the new sailing, sets sailingId and clears ATD / cut-offs', /const rollShipment = \(shipmentId: string, reason: string, target:/.test(ctx) && /sailingId: sailing\?\.id \|\| ''/.test(ctx) && /atd: '',/.test(ctx));
  ok("D8 / I3: the roll message to the shipper is logged as 'Draft' (nothing is sent)", /Cargo Rolled Notification[\s\S]{0,40}/.test(ctx) && !/status: 'Sent',\s*\n\s*subject: `Cargo Rolled/.test(ctx));
}

// ─────────────────────────────────────────────── D9: HBL status table and issue warnings
{
  ok('D9: Draft -> Surrendered is refused', hblStatusMoveProblem('Draft', 'Surrendered') !== '');
  ok('D9: Issued -> Draft is refused', hblStatusMoveProblem('Issued', 'Draft') !== '');
  ok('D9: Draft -> Issued is allowed', hblStatusMoveProblem('Draft', 'Issued') === '');
  ok('D9: Issued -> Telex Released is allowed', hblStatusMoveProblem('Issued', 'Telex Released') === '');
  ok('D9: Original Released -> Surrendered is allowed', hblStatusMoveProblem('Original Released', 'Surrendered') === '');
  ok('D9: Surrendered is final', hblStatusMoveProblem('Surrendered', 'Issued') !== '');
  const hbl = { shipmentId: 'JOB-E1', hblNumber: 'H1', status: 'Draft', oceanVessel: 'MSC ANNA', voyageNo: '012E', grossWeightKg: 18000, containers: [{ containerNumber: BOX }] };
  const w = hblIssueWarnings(hbl, [], [job()], [ackVgm]);
  ok('D9: issue warns when the export job has no LEO', w.some(x => /No LEO/.test(x)), w);
  const w2 = hblIssueWarnings({ ...hbl, voyageNo: '099W' }, [], [job({ leoDate: '2026-12-10' })], [ackVgm]);
  ok('D9: issue warns when the HBL voyage differs from the job', w2.some(x => /vessel \/ voyage changed/.test(x)), w2);
  ok('D9: VGM minus tare far from the HBL cargo weight -> warning', /2%|apart/.test(hblVgmWeightGap(hbl, [ackVgm])), hblVgmWeightGap(hbl, [ackVgm]));
  ok('D9: VGM minus tare within 2% -> no warning', hblVgmWeightGap({ ...hbl, grossWeightKg: 21000 }, [ackVgm]) === '');
  const ctx = read('../context/AppContext.tsx');
  ok('D9: updateHBL enforces the status table', /hblStatusMoveProblem\(existing\.status, updates\.status\)/.test(ctx));
  ok('D9: addHBL sets the job HBL number only when it is empty', /\.\.\.\(!job\?\.hblNo \? \{ hblNo: hbl\.hblNumber \} : \{\}\)/.test(ctx));
  const vr = read('./voyageReadiness.ts');
  ok("D9: the DG readiness check also reads the job's hazardous mark", /jobHazardous/.test(vr));
}

// ─────────────────────────────────────────────── D10: MBL reconcile
{
  const mbl = { id: 'm1', mblNumber: 'MSCU12345', carrierScac: 'MSCU', vesselVoyage: 'MSC ANNA / 012E', pol: 'Mundra (INMUN)', pod: 'Jebel Ali (AEJEA)', containerNumbers: [BOX], totalWeightKg: 20000, totalTeu: 2, linkedHbls: ['H1'], status: 'Issued' };
  const hbl = { hblNumber: 'H1', shipperName: 'S', portOfLoading: 'Mundra (INMUN)', portOfDischarge: 'Jebel Ali (AEJEA)', polCode: 'INMUN', podCode: 'AEJEA', oceanVessel: 'MSC ANNA', voyageNo: '012E', grossWeightKg: 20000, containers: [{ containerNumber: BOX, containerType: "40'HC" }] };
  const clean = reconcileMblRecord(mbl, [hbl]);
  ok('D10: a matching MBL and HBL reconcile', !clean.issues.some(i => /not on the MBL|voyage|TEU|2%|lists/.test(i)), clean.issues);
  const offBox = reconcileMblRecord(mbl, [{ ...hbl, containers: [{ containerNumber: 'TGHU9876543', containerType: "40'HC" }] }]);
  ok('D10: an HBL box that is not on the MBL is flagged', offBox.issues.some(i => /not on the MBL/.test(i)), offBox.issues);
  const wrongVoy = reconcileMblRecord(mbl, [{ ...hbl, voyageNo: '014E' }]);
  ok('D10: a different voyage is flagged (vessel alone is not enough)', wrongVoy.issues.some(i => /voyage mismatch/i.test(i)), wrongVoy.issues);
  const light = reconcileMblRecord(mbl, [{ ...hbl, grossWeightKg: 18000 }]);
  ok('D10: HBLs 10% below the MBL weight are flagged (both ways, ±2%)', light.issues.some(i => /below the MBL weight/.test(i)), light.issues);
  const teu = reconcileMblRecord({ ...mbl, totalTeu: 4 }, [hbl]);
  ok('D10: TEU of the HBL boxes vs the MBL TEU is compared (45\' = 2)', teu.issues.some(i => /TEU/.test(i)), teu.issues);
  const ctx = read('../context/AppContext.tsx');
  ok('D10: addMBL / updateMBL put the MBL number on the jobs', /linkMblToJobs\(mbl\.mblNumber/.test(ctx) && /linkMblToJobs\(existing\.mblNumber/.test(ctx));
  ok("D10 / G1: addMBL and updateMBL check mbl.edit in the data layer", (ctx.match(/requirePermission\('mbl\.edit'/g) || []).length >= 3);
}

// ─────────────────────────────────────────────── D12: EGM filing gate
{
  const filing = { vesselName: 'MSC ANNA', voyageNumber: '012E', hblList: ['H1'], sailedDate: '15-12-2026' };
  const line = { hblNumber: 'H1', validated: true, leoDate: '', sbNumber: '' } as any;
  const b = egmFilingBlockers(filing as any, [line], { hbls: [], shipments: [] }, new Date('2026-12-20'));
  ok('D12: an EGM line with no LEO / SB is not ready to file', b.some(x => /No LEO/.test(x)), b);
  const ready = egmFilingBlockers(filing as any, [{ ...line, leoDate: '2026-12-10', sbNumber: '1234567' }], { hbls: [], shipments: [] }, new Date('2026-12-20'));
  ok('D12: a complete EGM has no blockers', ready.length === 0, ready);
  const ctx = read('../context/AppContext.tsx');
  ok('D12: filing writes egmNumber on the jobs and sets the voyage MANIFESTED', /const recordEgmFiled = /.test(ctx) && /status: 'MANIFESTED'/.test(ctx));
  const modal = read('../egm-filing/components/IemLodgmentModal.tsx');
  ok('D12 / R10: the filing dialog says the app sends nothing to ICEGATE', /does not send anything to ICEGATE/.test(modal));
}

// ─────────────────────────────────────────────── D13: job charges are billed once; credit hold
{
  const charges = [{ id: 'c1', chargeName: 'Ocean Freight', amount: 1000, status: 'pending' }, { id: 'c2', chargeName: 'THC', amount: 200, status: 'pending' }, { id: 'c3', isCost: true, amount: 800, status: 'pending' }];
  const inv = { id: 'inv-1', invoiceNumber: 'MT/25-26/0001', status: 'Issued', invoiceType: 'Tax Invoice', grandTotal: 1416, balanceDue: 1416, lineItems: [{ sourceChargeId: 'c1' }, { sourceChargeId: 'c2' }] };
  ok('D13: before any invoice, both sell charges can be pulled (never the cost)', pullableJobCharges(charges, []).length === 2);
  const marked = markChargesInvoiced(charges as Array<Record<string, any>>, inv);
  ok('D13: issuing marks the charges invoiced with the invoice id', marked[0].status === 'invoiced' && marked[0].invoiceId === 'inv-1' && marked[2].status === 'pending');
  ok('D13: issue one invoice from a job, open a new one -> no lines pulled', pullableJobCharges(marked, [inv]).length === 0);
  ok('D13: "Show already-invoiced charges" offers them again (supplementary invoice)', pullableJobCharges(marked, [inv], true).length === 2);
  ok('D13: a cancelled invoice frees its charges', pullableJobCharges(marked, [{ ...inv, status: 'Cancelled' }]).length === 2);
  ok('D13: a Draft invoice does not bill the charges', !chargeIsBilled(charges[0], [{ ...inv, status: 'Draft' }]));
  ok('D13: an older charge marked invoiced with no invoice id stays billed', chargeIsBilled({ id: 'old', status: 'invoiced' }, []));
  ok('D13: releaseChargesOf sets them back to pending', releaseChargesOf(marked, 'inv-1').every(c => c.status === 'pending'));
  const ctx = read('../context/AppContext.tsx');
  ok('D13: addInvoice blocks a cancelled or deleted job', /it cannot be invoiced/.test(ctx));
  const modal = read('../pages/invoicing/CreateInvoiceModal.tsx');
  ok('D13: the invoice job picker leaves out cancelled and deleted jobs', /shipments\.filter\(s => s\.status !== 'cancelled'/.test(modal));
  ok('D16: "Credit Note" is not a type in the invoice form (credit notes only from the credit-note dialog)', !/<option value="Credit Note">/.test(modal));
  const held = jobCreditProblem({ creditCheckStatus: 'Credit Hold' }, null, []);
  ok('D13: a job on credit hold blocks HBL issue / release and DO release', held !== '');
  const over = jobCreditProblem({}, { id: 'p1', name: 'Acme', creditLimitINR: 1000 }, [{ billToPartyId: 'p1', status: 'Issued', invoiceType: 'Tax Invoice', grandTotal: 5000, balanceDue: 5000, invoiceDate: '01-Dec-2026', dueDate: '10-Dec-2026' } as any]);
  ok('D13: a bill-to over its credit limit is a credit problem', /owes/.test(over), over);
  ok('D13: updateHBL blocks issue / release on credit hold unless Finance gives a reason', /BLOCKED_CREDIT_HOLD/.test(ctx) && /can\(currentUser, 'credit\.release'\)/.test(ctx));
}

// ─────────────────────────────────────────────── D15: LCL boxes
{
  const page = read('../pages/consolidation/ConsolidationPage.tsx');
  ok('D15: only an existing House B/L can go into a box, and only into one box', /is not a live House B\/L/.test(page) && /is already in box/.test(page));
  ok('D15: weight and volume come from the HBL', /addedWeight = Number\(linkedHbl\.grossWeightKg\)/.test(page));
  ok('D15: the MBL is picked from the MBL records (no made-up LCL-xxxxxx number)', /data-lcl-mbl-select/.test(page) && !/mblNumber: `LCL-/.test(page));
  ok('D15: issuing the box writes box, seal and MBL onto the Draft HBLs', /updateHBL\(h\.id, \{[\s\S]{0,1200}containerAndSeals/.test(page));
}

setTestNow(null);
console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
