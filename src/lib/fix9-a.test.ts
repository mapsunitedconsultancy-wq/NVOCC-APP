/**
 * Fix 9, Part A: must-fix bugs before a customer gets an account.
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

// ───────────────────────────── A1 ─────────────────────────────
test('A1: 2-box export job, EIR Out on box A only, job.emptyPickupDate set: box B clock not started, Rs 0', () => {
  const job: any = {
    id: 'MAPS-241397', jobType: 'Export', status: 'booked', polCode: 'INMUN', podCode: 'AEJEA', carrierName: 'MSC', carrierScac: 'MSCU',
    emptyPickupDate: '2026-12-10', containers: [box('MSCU7712343'), box('MSCU7712359')],
  };
  const recA: any = {
    id: 'm-A', containerNumber: 'MSCU7712359', shipmentId: job.id, direction: 'Export', currentStage: 'EMPTY PICKED UP',
    stageHistory: [{ stage: 'EMPTY PICKED UP', timestamp: '2026-12-10 09:00', notes: 'EIR E1 (out)' }],
    eirLog: [{ eirNumber: 'E1', date: '2026-12-10', direction: 'OUT' }],
  };
  const tariffs = [tariff('Export Detention')];
  const a = dd.computeDnD(job.id, { shipments: [job], managedContainers: [recA], containerNumber: 'MSCU7712359', companyTariffs: tariffs as any, today: TODAY });
  const b = dd.computeDnD(job.id, { shipments: [job], managedContainers: [recA], containerNumber: 'MSCU7712343', companyTariffs: tariffs as any, today: TODAY });
  assert.equal(a.clockStarted, true);
  assert.equal(a.startDateFormatted, '10-Dec-2026');
  assert.equal(a.daysUsed, 11);
  assert.equal(a.accruedChargesINR, 2500);
  assert.equal(b.clockStarted, false, 'box B has no EIR of its own');
  assert.match(b.statusText, /Clock not started/);
  assert.equal(b.accruedChargesINR, 0);
  // the fleet (Container Control top card) adds box A only
  const rows = fleetLib.buildActiveFleetContainers([job], [recA], tariffs as any, [], [], [], { today: TODAY });
  const sum = fleetLib.summarizeFleetRisk(rows, [job], tariffs as any, { today: TODAY });
  assert.equal(rows.length, 2);
  assert.equal(sum.exposureINR, 2500);
  const rowB = rows.find(r => r.containerNumber === 'MSCU7712343')!;
  assert.equal(sum.byRowId.get(rowB.id)!.clockStarted, false);
});

test('A1: 2-box import job whose gateOutDate was set by one box: the other box keeps demurrage, no detention', () => {
  const job: any = {
    id: 'IMP-1', jobType: 'Import', status: 'booked', polCode: 'DEHAM', podCode: 'INMUN', carrierName: 'MSC', carrierScac: 'MSCU',
    actualArrival: '2026-12-08', gateOutDate: '2026-12-10', containers: [box('MSCU1111111'), box('MSCU2222222')],
  };
  const recA: any = {
    id: 'm-1', containerNumber: 'MSCU1111111', shipmentId: job.id, direction: 'Import', currentStage: 'GATED OUT',
    stageHistory: [{ stage: 'GATED OUT', timestamp: '2026-12-10 09:00' }], eirLog: [{ eirNumber: 'E9', date: '2026-12-10', direction: 'OUT' }],
  };
  const tariffs = [tariff('Import Detention'), tariff('Import Demurrage')];
  const a = dd.computeDnD(job.id, { shipments: [job], managedContainers: [recA], containerNumber: 'MSCU1111111', companyTariffs: tariffs as any, today: TODAY });
  const b = dd.computeDnD(job.id, { shipments: [job], managedContainers: [recA], containerNumber: 'MSCU2222222', companyTariffs: tariffs as any, today: TODAY });
  assert.equal(a.clockKind, 'Detention');
  assert.equal(a.startDateFormatted, '10-Dec-2026');
  assert.equal(b.clockKind, 'Demurrage', 'box B was never gated out');
});

test('A1: a one-box job still uses the job date (fix 7 C3 kept)', () => {
  const job: any = {
    id: 'ONE', jobType: 'Export', status: 'booked', polCode: 'INMUN', podCode: 'AEJEA', carrierName: 'MSC', carrierScac: 'MSCU',
    emptyPickupDate: '2026-12-10', containers: [box('MSCU3333333')],
  };
  const r = dd.computeDnD(job.id, { shipments: [job], managedContainers: [], containerNumber: 'MSCU3333333', companyTariffs: [tariff('Export Detention')] as any, today: TODAY });
  assert.equal(r.clockStarted, true);
  assert.equal(r.startDateFormatted, '10-Dec-2026');
});

// ───────────────────────────── A2 / A4: customer portal ─────────────────────────────
const portal = await import('./portalIdentity.ts');
test('A2: the portal prints the job cargo description (or only the weight), never the word "Tiles"', () => {
  const src = read('../pages/customer-portal/CustomerPortalPage.tsx');
  assert.doesNotMatch(src, /Tiles/);
  assert.equal(portal.portalCargoText({ cargoDescription: 'ACRYLIC RESIN\nIN 80 DRUMS', grossWeight: 18000 }), '18,000 KG ACRYLIC RESIN');
  assert.equal(portal.portalCargoText({ grossWeight: 5200 }), '5,200 KG');
  assert.equal(portal.portalCargoText({}), '—');
});

test('A4: a customer is matched to its party exactly (id first, then whole name), never by part of a name', () => {
  const party = { id: 'p-tapi', name: 'Tapi Chem Industries Pvt Ltd' };
  assert.equal(portal.recordMatchesParty([], ['Tapi'], party), false);
  assert.equal(portal.recordMatchesParty([], ['tapi  chem industries pvt ltd '], party), true);
  assert.equal(portal.recordMatchesParty(['p-tapi'], ['Some other spelling'], party), true);
  assert.equal(portal.recordMatchesParty([], ['Tapi Chem Industries Pvt Ltd (Unit 2)'], party), false);
  // a search typed as "Tapi" matches nothing
  assert.equal(portal.recordMatchesParty([], ['Tapi Chem Industries Pvt Ltd'], { name: 'Tapi' }), false);
  const src = read('../pages/customer-portal/CustomerPortalPage.tsx');
  assert.doesNotMatch(src, /\.includes\(customerName/);
  assert.match(src, /All company shipments/, 'the Super Admin overview stays');
});

// ───────────────────────────── A3: hazardous quote ─────────────────────────────
const dgForm = await import('./dgForm.ts');
test('A3: a hazardous quote with only Class 3 typed gives class 3 and nothing made up', () => {
  const stub = dgForm.dgStubFromQuote({ id: 'dg-1', quoteNumber: 'MT/Q/0001', dgClass: '3', grossWeightKg: 12000 });
  assert.equal(stub.imdgClass, '3');
  assert.equal(stub.unNumber, '');
  assert.equal(stub.segregationGroup, '');
  assert.equal(stub.emsNumber, '');
  assert.equal(stub.netQuantityKg, 0);
  assert.equal(stub.emergencyContact, '');
  assert.equal(stub.status, 'DGD Drafted');
  const json = JSON.stringify(stub);
  for (const bad of ['UN 1823', 'SG35', 'F-A, S-B', '+91 2836 123456', 'UN Certified Drums', 'Advisory Pending']) assert.ok(!json.includes(bad), bad);
  const toast = dgForm.dgStubToastText(stub);
  assert.doesNotMatch(toast, /undefined/);
  assert.match(toast, /Needs DG details/);
  const q = read('../pages/rates-quotes/QuotationPipelinePage.tsx');
  assert.doesNotMatch(q, /UN 1823|SG35 \(Acids|\+91 2836 123456|cargoWeightKg \* 0\.92/);
  // the company's own phone is used when it is set
  assert.equal(dgForm.dgStubFromQuote({ id: 'x', quoteNumber: 'Q', firmPhone: ' +91 22 1234 5678 ' }).emergencyContact, '+91 22 1234 5678');
});

// ───────────────────────────── A5: subsidiary risk ─────────────────────────────
const dgdModel = await import('./dgdModel.ts');
test('A5: a typed UN with subsidiary risk 8 prints "3 (8)"; an old record with "5.1 (8)" in the class prints as before', () => {
  const m = dgdModel.buildDgdPrintModel({ item: { id: 'd1', unNumber: 'UN9999', imdgClass: '3', subsidiaryRisk: '8', properShippingName: 'TEST', packingGroup: 'II', hblNumber: '' } });
  assert.equal(m.pages[0][0].classSub, '3 (8)');
  const old = dgdModel.buildDgdPrintModel({ item: { id: 'd2', unNumber: 'UN1234', imdgClass: '5.1 (8)', properShippingName: 'OLD', packingGroup: 'II', hblNumber: '' } });
  assert.equal(old.pages[0][0].classSub, '5.1 (8)');
  const page = read('../pages/transport/DangerousGoodsPage.tsx');
  assert.match(page, /Subsidiary risk \(optional\)/);
  assert.match(page, /subsidiaryRisk: subsidiaryRisk\.trim\(\) \|\| undefined/);
});

// ───────────────────────────── A6: credit note print ─────────────────────────────
const ipv = await import('./invoicePrintView.ts');
test('A6: a credit note prints "Credit Note", its own number label and the invoice it is against; tax invoices unchanged', () => {
  const all = [{ id: 'i5', invoiceNumber: 'MT/26-27/0005', invoiceDate: '2026-12-17', invoiceType: 'Tax Invoice' }];
  const h = ipv.invoiceDocHeading({ invoiceType: 'Credit Note', creditNoteForInvoiceId: 'MT/26-27/0005', notes: 'Rate corrected' }, all, d => (d === '2026-12-17' ? '17-Dec-2026' : d));
  assert.equal(h.title, 'Credit Note');
  assert.equal(h.numberLabel, 'CREDIT NOTE NO.');
  assert.equal(h.againstLine, 'Against Tax Invoice MT/26-27/0005 dated 17-Dec-2026');
  assert.equal(h.reason, 'Rate corrected');
  assert.equal(ipv.invoiceDocHeading({ invoiceType: 'Debit Note', creditNoteForInvoiceId: 'MT/26-27/0005' }, all).title, 'Debit Note');
  const t = ipv.invoiceDocHeading({ invoiceType: 'Tax Invoice' }, all);
  assert.equal(t.title, 'Tax Invoice');
  assert.equal(t.againstLine, '');
  const pm = read('../components/common/PrintModal.tsx');
  assert.match(pm, /\{docHead\.title\}/);
  assert.doesNotMatch(pm, />\s*Tax Invoice\s*<\/h2>/);
});

// ───────────────────────────── A7: permissions ─────────────────────────────
const rbac = await import('../utils/rbac.ts');
test('A7: can() — operations cannot pay a vendor bill, finance cannot issue an HBL final, super admin cannot decide a Finance request', () => {
  assert.equal(rbac.can({ role: 'operations' }, 'vendorBill.pay'), false);
  assert.equal(rbac.cannotReason({ role: 'operations' }, 'vendorBill.pay'), 'Needs Finance or Super Admin');
  assert.equal(rbac.can({ role: 'finance' }, 'hbl.issueFinal'), false);
  assert.equal(rbac.can({ role: 'operations' }, 'hbl.issueFinal'), true);
  assert.equal(rbac.can({ role: 'super_admin' }, 'approval.decide', { approverRole: 'finance' }), false);
  assert.equal(rbac.cannotReason({ role: 'super_admin' }, 'approval.decide', { approverRole: 'finance' }), 'Finance approval needed');
  assert.equal(rbac.can({ role: 'finance' }, 'approval.decide', { approverRole: 'finance' }), true);
  assert.equal(rbac.can({ role: 'finance' }, 'approval.decide', { approverRole: 'super_admin' }), false);
  assert.equal(rbac.can({ role: 'super_admin' }, 'approval.decide', { approverRole: 'super_admin' }), true);
  assert.equal(rbac.can({ role: 'operations' }, 'approval.decide', { approverRole: 'operations' }), true);
  for (const a of rbac.PERMISSION_ACTIONS) assert.equal(rbac.can({ role: 'sales' }, a, { approverRole: 'sales' }), false, `sales ${a}`);
  for (const a of rbac.PERMISSION_ACTIONS) assert.equal(rbac.can({ role: 'customer' }, a, { approverRole: 'customer' }), false, `customer ${a}`);
  const p = rbac.permissionButtonProps({ role: 'sales' }, 'invoice.issue');
  assert.equal(p.disabled, true);
  assert.match(p.title!, /^Needs /);
});

test('A7: a custom role with only "Record a payment receipt" can record a receipt and nothing else', () => {
  rbac.setCustomRoleRegistry([{ id: 'custom_cashier', name: 'Cashier', view: ['invoicing'], edit: ['invoicing'], actions: ['invoice.recordPayment'] }]);
  const u = { role: 'custom_cashier' };
  assert.equal(rbac.can(u, 'invoice.recordPayment'), true);
  for (const a of rbac.PERMISSION_ACTIONS.filter(x => x !== 'invoice.recordPayment')) assert.equal(rbac.can(u, a, { approverRole: 'finance' }), false, a);
  assert.deepEqual(rbac.cleanRoleActions(['bogus', 'doc.delete', 'invoice.issue']), ['invoice.issue', 'doc.delete']);
  rbac.setCustomRoleRegistry([]);
});

test('A7: the old limits now come from can() and keep the same people; a customer can save nothing but portal uploads', async () => {
  const inv = await import('./invoiceRules.ts');
  const dor = await import('./doRelease.ts');
  const ua = await import('./userAdmin.ts');
  assert.equal(inv.canCancelInvoiceRole('finance'), true);
  assert.equal(inv.canCancelInvoiceRole('super_admin'), true);
  assert.equal(inv.canCancelInvoiceRole('operations'), false);
  assert.equal(dor.canWaiveDoGate('finance'), true);
  assert.equal(dor.canWaiveDoGate('operations'), false);
  assert.equal(ua.canManageUsers('super_admin'), true);
  assert.equal(ua.canManageUsers('finance'), false);
  assert.equal(ua.canChangeCompanySettings('operations'), false);
  // Fix 11 A8: a Customer login never writes the company snapshot (its uploads / SI go through the portal function)
  assert.equal(rbac.isCustomerLogin('customer'), true);
  assert.equal(rbac.isCustomerLogin('operations'), false);
  const app = read('../context/AppContext.tsx');
  assert.match(app, /if \(isCustomerLogin\(currentUserRoleRef\.current\)\) return;/);
  for (const a of ['vendorBill.pay', 'vendorBill.delete', 'hbl.issueFinal', 'invoice.recordPayment', 'creditNote.create', 'party.archive', 'agent.settle', 'approval.decide', 'do.release', 'invoice.issue', 'settings.edit']) {
    assert.ok(app.includes(`requirePermission('${a}'`), `AppContext checks ${a}`);
  }
  const aq = read('../components/common/ApprovalQueueModal.tsx');
  // Fix 16 2.3: the buttons follow the one rule canDecideApproval (approval.decide for these requests, rates.approve for a
  // rate request), the same rule as the list, the Owner screen and AppContext
  assert.match(aq, /const mayDecide = \(req: ApprovalRequest\) => canDecideApproval\(currentUser, req, \{ hasActiveFinanceUser \}\)/);
  assert.match(aq, /disabled=\{!mayDecide\(req\)\}/);
  assert.match(read('../utils/rbac.ts'), /return can\(user, 'approval\.decide', \{ approverRole: req\.requiredRole, hasActiveFinanceUser: ctx\.hasActiveFinanceUser \}\)/);
});

// ───────────────────────────── A8: VGM ─────────────────────────────
const vgmc = await import('./vgmChecks.ts');
test('A8: no code path sets a VGM ack reference or Acknowledged without a typed value', () => {
  assert.equal(vgmc.vgmCarrierAckPatch('', '2026-12-20', 'Ops'), null);
  assert.equal(vgmc.vgmCarrierAckPatch('ACK-77', '', 'Ops'), null);
  const p = vgmc.vgmCarrierAckPatch(' ACK-77 ', '2026-12-20', 'Ops')!;
  assert.equal(p.lineAckRef, 'ACK-77');
  assert.equal(p.lineAckAt, '2026-12-20');
  assert.equal(p.status, 'Acknowledged');
  const page = read('../pages/vgm/VgmPage.tsx');
  assert.doesNotMatch(page, /Send VERMAS EDI/);
  assert.doesNotMatch(page, /VERMAS-\$\{Math\.floor/);
  assert.doesNotMatch(page, /cleared for vessel loading/);
  assert.match(page, /<option value="Rejected">Rejected<\/option>/);
  assert.equal((page.match(/status: 'Acknowledged'/g) || []).length, 0, 'the page sets Acknowledged only through vgmCarrierAckPatch');
});

// ───────────────────────────── A9: branches ─────────────────────────────
const br = await import('./branchOffices.ts');
const { syncProblems } = await import('./syncProof.ts');
test('A9: branch GSTIN is checked against the company PAN and the state code (warn, not block); branches sync', () => {
  const ok = br.checkBranch({ name: 'Mundra Desk', address: 'Mundra', stateCode: '24', gstin: '24AAKCM1234F1Z5' }, 'AAKCM1234F');
  assert.deepEqual(ok.errors, []);
  assert.deepEqual(ok.warnings, []);
  const wrongPan = br.checkBranch({ name: 'X', address: 'Y', stateCode: '24', gstin: '24AAAAA9999A1Z5' }, 'AAKCM1234F');
  assert.equal(wrongPan.errors.length, 0, 'a wrong PAN warns, it never blocks');
  assert.ok(wrongPan.warnings.some(w => /not the company PAN/.test(w)));
  const wrongState = br.checkBranch({ name: 'X', address: 'Y', stateCode: '27', gstin: '24AAKCM1234F1Z5' }, 'AAKCM1234F');
  assert.ok(wrongState.warnings.some(w => /state code of the branch is 27/.test(w)));
  assert.ok(br.checkBranch({ name: '', address: '', stateCode: '' }).errors.length === 3);
  assert.deepEqual(syncProblems({ storageKey: 'maps_branch_offices_v1', snapshotKey: 'branchOffices', list: true }), []);
  const settings = read('../pages/settings/SettingsPage.tsx');
  assert.doesNotMatch(settings, /showToast\('success', 'Branch Added'/);
  assert.equal((settings.match(/gstin: firm\.gstin \|\| '—'/g) || []).length, 1, 'only the demo head office shows the firm GSTIN');
});

test('R-j: trucking trips now reach Supabase (they were only in the browser before)', () => {
  assert.deepEqual(syncProblems({ storageKey: 'maps_trucking_trips', snapshotKey: 'truckingTrips', list: true }), []);
});
