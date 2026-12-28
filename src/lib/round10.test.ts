/**
 * Round 10: a new company never defaults to MAPS names/codes/places, forms cannot be skipped,
 * the DO release waiver and the data wipe are enforced in the data layer.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');

const numbering = await import('./invoiceNumbering.ts');
const unCatalog = await import('../data/unCatalog.ts');
const desks = await import('./quoteDesks.ts');
const hbl = await import('./hblStepChecks.ts');
const ports = await import('./portNames.ts');
const vgm = await import('./vgmChecks.ts');
const portal = await import('./portalIdentity.ts');
const tracking = await import('./trackingLinks.ts');
const doRelease = await import('./doRelease.ts');
const wipe = await import('./wipeConfirm.ts');

// ── 1. numbering prefix ─────────────────────────────────────────────────────────────────
const MAPS_DEFAULTS = {
  hblPrefix: 'MAPS', invoicePrefix: 'MAPS', quotePrefix: 'MAPS', doPrefix: 'LANDO',
  hblNextSeq: 125, quoteNextSeq: 305, doNextSeq: 3632035,
};

test('item 1: new company never starts on MAPS / LANDO; prefix comes from its own name', () => {
  const c = numbering.normalizeNumberingForNewCompany(MAPS_DEFAULTS, numbering.derivePrefixFromName('Sunrise Exports Pvt Ltd'), false);
  assert.equal(c.hblPrefix, 'SE');
  assert.equal(c.invoicePrefix, 'SE');
  assert.equal(c.quotePrefix, 'SE');
  assert.equal(c.doPrefix, 'SEDO');
  assert.equal(c.hblNextSeq, 1);
  assert.equal(c.quoteNextSeq, 1);
  assert.equal(c.doNextSeq, 1);
});

test('item 1: company with no name keeps prefixes blank (and is asked the first time a number is needed)', () => {
  const c = numbering.normalizeNumberingForNewCompany(MAPS_DEFAULTS, '', false);
  assert.deepEqual([c.hblPrefix, c.invoicePrefix, c.quotePrefix, c.doPrefix], ['', '', '', '']);
  assert.equal(numbering.numberingPrefixMissing(c), true);
  assert.equal(numbering.numberingPrefixMissing({ hblPrefix: 'A', invoicePrefix: 'A', quotePrefix: 'A', doPrefix: 'ADO' }), false);
});

test('item 1: a prefix the user typed is never replaced, even if it is MAPS', () => {
  const typed = { ...MAPS_DEFAULTS, hblPrefix: 'MAPS', hblNextSeq: 125 };
  const c = numbering.normalizeNumberingForNewCompany(typed, 'ACME', true);
  assert.equal(c.hblPrefix, 'MAPS');
  assert.equal(c.hblNextSeq, 125);
  const custom = numbering.normalizeNumberingForNewCompany({ ...MAPS_DEFAULTS, hblPrefix: 'XYZ' }, 'ACME', false);
  assert.equal(custom.hblPrefix, 'XYZ');
});

test('item 1: typed prefix is cleaned (2 to 6 letters or numbers) and the app asks for it when needed', () => {
  assert.equal(numbering.cleanTypedPrefix(' ac-me '), 'ACME');
  assert.equal(numbering.cleanTypedPrefix('A'), '');
  assert.equal(numbering.cleanTypedPrefix(null), '');
  const ctx = read('../context/AppContext.tsx');
  assert.match(ctx, /ensureNumberingPrefix/);
  assert.match(ctx, /normalizeNumberingForNewCompany/);
  // every screen that hands out a number asks first
  assert.match(read('../pages/hbl/CreateHblModal.tsx'), /ensureNumberingPrefix\(\)/);
  assert.match(read('../pages/invoicing/CreateInvoiceModal.tsx'), /ensureNumberingPrefix\(\)/);
  assert.match(read('../pages/delivery-orders/CreateDeliveryOrderModal.tsx'), /ensureNumberingPrefix\(\)/);
  assert.match(read('../pages/rates-quotes/QuotationPipelinePage.tsx'), /ensureNumberingPrefix\(\)/);
  assert.match(read('../pages/shipments/CreateShipmentModal.tsx'), /ensureNumberingPrefix\(\)/);
});

// ── 2. fixed built-in lists ─────────────────────────────────────────────────────────────
test('item 2: UN list is more than the 8 sample numbers and any UN number can be typed', () => {
  assert.ok(unCatalog.UN_CATALOG.length > 30, `only ${unCatalog.UN_CATALOG.length} UN numbers`);
  const nums = unCatalog.UN_CATALOG.map(u => u.unNumber);
  assert.equal(new Set(nums).size, nums.length, 'no duplicate UN numbers');
  for (const sample of ['UN1230', 'UN1263', 'UN1789', 'UN1950']) assert.ok(nums.includes(sample), `${sample} kept`);
  assert.ok(nums.includes('UN3077'));
  assert.equal(unCatalog.parseTypedUnNumber('un 1993'), 'UN1993');
  assert.equal(unCatalog.parseTypedUnNumber('1993'), 'UN1993');
  assert.equal(unCatalog.parseTypedUnNumber('hello'), null);
  const page = read('../pages/transport/DangerousGoodsPage.tsx');
  assert.match(page, /list="dg-un-numbers"/);
  assert.match(page, /\^UN\\d\{4\}\$/); // the form accepts any UNxxxx number
});

test('item 2: quote HS code is typed (nothing preselected) and desks are the company\'s own', () => {
  const quote = read('../pages/rates-quotes/QuotationPipelinePage.tsx');
  assert.ok(!/<select\s+value=\{hsCode\}/.test(quote), 'HS code is no longer a select that looks preselected');
  assert.match(quote, /<HsCodeInput\s+value=\{hsCode\}/); // fix 9 C2: typed box with the full HS list (was a datalist)
  assert.ok(!/h\.code === '69089090'/.test(quote), 'no hard-coded ceramic tile suggestion');
  assert.ok(!/<option value="Mundra Export Desk">/.test(quote));
  assert.ok(!/<option value="Kandla Trade Desk">/.test(quote));

  const none = desks.quoteDeskOptions(true, []);
  assert.deepEqual(none, ['Commercial Desk', 'Company Owner']);
  assert.ok(!none.some(d => /mundra|kandla/i.test(d)));
  const own = desks.quoteDeskOptions(true, [{ name: 'Chennai Office', ops: 'Chennai Desk' }]);
  assert.ok(own.includes('Chennai Desk'));
  assert.deepEqual(desks.quoteDeskOptions(false, []), desks.DEMO_QUOTE_DESKS);
});

test('item 2: DO depot is not preselected; booking hint is neutral', () => {
  const doModal = read('../pages/delivery-orders/CreateDeliveryOrderModal.tsx');
  assert.match(doModal, /<option value="">\{depotChoices\.length === 0 \? [^<]*Select empty return depot/);
  assert.match(doModal, /useState\(demoSample\('KDPP TERMINALS', ''\)\)/);
  const print = read('../components/common/PrintModal.tsx');
  assert.ok(!/data\.emptyReturnDepot \|\| 'KDPP TERMINALS'/.test(print));
  const booking = read('../pages/shipments/CreateShipmentModal.tsx');
  assert.ok(!/Morbi\/Bhuj/.test(booking));
  assert.match(booking, /GSTIN and address come from the Party Master/);
});

// ── 3. HBL tab skip ─────────────────────────────────────────────────────────────────────
const emptyHbl = {
  shipperName: '', consigneeText: '', polCode: '', podCode: '', fpodCode: '', vesselName: '', voyageNumber: '',
  containerCount: 1, invalidContainerNumbers: ['(blank)'], totalCbm: 0, cargoDescription: '',
  hasDestinationAgent: false, placeOfDelivery: '',
};
const fullHbl = {
  shipperName: 'A Ltd', consigneeText: 'B GmbH', polCode: 'INMUN', podCode: 'DEHAM', fpodCode: 'DEHAM', vesselName: 'V', voyageNumber: '1',
  containerCount: 1, invalidContainerNumbers: [], totalCbm: 20, cargoDescription: 'TILES',
  hasDestinationAgent: true, placeOfDelivery: 'Hamburg',
};

test('item 3: on an empty HBL, clicking the tab name "3" cannot skip the checks', () => {
  const jump = hbl.resolveHblStepJump(1, 3, n => hbl.hblStepProblem(n, emptyHbl));
  assert.equal(jump.step, 1, 'stays on the first step with a problem');
  assert.ok(jump.problem);
  // from step 2 too
  const jump2 = hbl.resolveHblStepJump(2, 3, n => hbl.hblStepProblem(n, { ...emptyHbl, shipperName: 'A', consigneeText: 'B', polCode: 'X', podCode: 'Y', fpodCode: 'Y', vesselName: 'V', voyageNumber: '1' }));
  assert.equal(jump2.step, 2);
  assert.ok(jump2.problem);
});

test('item 3: Issue buttons stay disabled until every required field passes', () => {
  assert.ok(hbl.hblIssueProblem(emptyHbl));
  assert.ok(hbl.hblIssueProblem({ ...fullHbl, hasDestinationAgent: false }));
  assert.ok(hbl.hblIssueProblem({ ...fullHbl, invalidContainerNumbers: ['ABCD1234567'] }));
  assert.equal(hbl.hblIssueProblem(fullHbl), null);
  // going back is always allowed, and a complete form can jump forward
  assert.equal(hbl.resolveHblStepJump(3, 1, () => 'x').step, 1);
  assert.equal(hbl.resolveHblStepJump(1, 3, n => hbl.hblStepProblem(n, fullHbl)).step, 3);
  const src = read('../pages/hbl/CreateHblModal.tsx');
  assert.match(src, /goToHblStep\(item\.s\)/);
  assert.ok(!/onClick=\{\(\) => setStep\(item\.s\)\}/.test(src));
  assert.equal((src.match(/disabled=\{Boolean\(currentIssueProblem\)( \|\| !perm\.can\('hbl\.issueFinal'\))?\}/g) || []).length, 2, 'both Issue buttons are disabled'); // fix 9 A7: also disabled without the role
});

// ── 4. alerts panel ─────────────────────────────────────────────────────────────────────
test('item 4: alerts panel closes on screen change, Escape and a click outside', () => {
  const header = read('../components/layout/Header.tsx');
  assert.match(header, /\[activeView, viewParam\]/);
  assert.match(header, /e\.key === 'Escape'/);
  assert.match(header, /notifRef\.current && !notifRef\.current\.contains/);
  assert.match(header, /ref=\{notifRef\}/);
});

// ── 5. small items ──────────────────────────────────────────────────────────────────────
test('item 5: priority strip shows a port name or nothing, never a company code', () => {
  assert.equal(ports.priorityStripText('INMUN1'), 'Mundra port queue & compliance checks');
  assert.equal(ports.priorityStripText('INIXY'), 'Kandla port queue & compliance checks');
  assert.equal(ports.priorityStripText(''), 'compliance checks');
  assert.equal(ports.priorityStripText('ZZZZ9'), 'compliance checks');
  assert.ok(!/INMUN1/.test(ports.priorityStripText('INMUN1')));
});

test('item 5: VGM shows no "differs by" warning on an empty form', () => {
  assert.deepEqual(vgm.vgmVariance({ method: 'METHOD_1', weighbridgeReadingKg: 0, cargoWeightKg: 0, tareWeightKg: 3950 }), { varianceKg: 0, hasWarning: false });
  assert.equal(vgm.vgmVariance({ method: 'METHOD_1', weighbridgeReadingKg: 0, cargoWeightKg: 20000, tareWeightKg: 3950 }).hasWarning, false);
  const w = vgm.vgmVariance({ method: 'METHOD_1', weighbridgeReadingKg: 30000, cargoWeightKg: 20000, tareWeightKg: 3950 });
  assert.equal(w.hasWarning, true);
  assert.equal(w.varianceKg, 6050);
  assert.equal(vgm.vgmVariance({ method: 'METHOD_1', weighbridgeReadingKg: 24100, cargoWeightKg: 20000, tareWeightKg: 3950 }).hasWarning, false);
});

test('item 5: Customer Portal header uses a customer / company name, never a role', () => {
  const base = { isNewCompany: true, demoName: 'Krishna Ceramics', companyName: 'Sunrise Exports' };
  assert.equal(portal.portalCustomerName({ ...base, userName: 'Super Admin', userRole: 'super_admin' }), 'Sunrise Exports');
  assert.equal(portal.portalCustomerName({ ...base, userName: 'Operations', userRole: 'operations' }), 'Sunrise Exports');
  assert.equal(portal.portalCustomerName({ ...base, userName: 'Asha Patel', userRole: 'customer' }), 'Asha Patel');
  assert.equal(portal.portalCustomerName({ ...base, userName: '', companyName: '' }), '');
  assert.equal(portal.portalCustomerName({ ...base, isNewCompany: false, userName: 'Super Admin' }), 'Krishna Ceramics');
});

test('item 5: template tracking links use the company\'s own Tracking Base URL only', () => {
  const own = tracking.companyTrackingBase({ trackingBaseUrl: 'track.sunrise.example' }, true);
  assert.equal(own, 'https://track.sunrise.example/tracking');
  assert.ok(!/mapsai/.test(own));
  // website is not used, and nothing is made up when the URL is not set
  assert.equal(tracking.companyTrackingBase({ website: 'https://sunrise.example' }, true), '');
  assert.equal(tracking.companyTrackingBase({}, true), '');
  const text = 'Dear {{shipper_name}}, booked. Track: {{firm.tracking_url}}/{{shipment_id}}';
  // Fix 14 S1: the link ends in the job's own tracking code; a job number there opened nothing for a customer
  assert.equal(tracking.applyTrackingLinks(text, own, 'ab12'), 'Dear {{shipper_name}}, booked. Track: https://track.sunrise.example/tracking/ab12');
  for (const none of [tracking.applyTrackingLinks(text, '', 'ab12'), tracking.applyTrackingLinks(text, own, '')]) assert.ok(!/mapsai|sunrise|tracking_url|Track:/.test(none));
  assert.equal(tracking.applyTrackingLinks('Sailed. Track {{firm.tracking_url}}/{job}. Thanks', '', ''), 'Sailed. Thanks');
  assert.ok(!/Track \/ accept/.test(tracking.applyTrackingLinks('Ready. Track / accept: {{firm.tracking_url}}/{{quote_no}}', '', '')));
});

// ── 6. DO release and wipe ──────────────────────────────────────────────────────────────
const unproven = { doItem: { blNumber: 'H1', shipmentId: 'J1', status: 'Issued', paymentCleared: true }, hbls: [], invoices: [] };

test('item 6: DO release without proof works for Finance and Super Admin only', () => {
  for (const role of ['finance', 'super_admin']) {
    const r = doRelease.evaluateDoRelease({ ...unproven, role });
    assert.equal(r.isRelease, true);
    assert.equal(r.allowed, true, role);
    assert.deepEqual(r.waivedGates, ['HBL surrender', 'Payment clearance']);
  }
  for (const role of ['operations', 'sales', 'customer', undefined]) {
    const r = doRelease.evaluateDoRelease({ ...unproven, role: role as any });
    assert.equal(r.allowed, false, String(role));
    assert.ok(r.reason);
  }
});

test('item 6: with proof anyone can release; an approved waiver or an already-released DO is not blocked', () => {
  const proofHbls = [{ shipmentId: 'J1', hblNumber: 'H1', status: 'Telex Released' }];
  const proofInv = [{ shipmentId: 'J1', invoiceType: 'Tax Invoice', balanceDue: 0 }];
  const ok = doRelease.evaluateDoRelease({ ...unproven, role: 'operations', hbls: proofHbls, invoices: proofInv });
  assert.equal(ok.allowed, true);
  assert.deepEqual(ok.waivedGates, []);
  // unpaid invoice = payment gate not proven
  const unpaid = doRelease.evaluateDoRelease({ ...unproven, role: 'operations', hbls: proofHbls, invoices: [{ shipmentId: 'J1', balanceDue: 500 }] });
  assert.equal(unpaid.allowed, false);
  assert.deepEqual(unpaid.waivedGates, ['Payment clearance']);
  // approved on the approval screen
  assert.equal(doRelease.evaluateDoRelease({ ...unproven, role: 'operations', approvedByRequest: true }).allowed, true);
  // extending an already released DO is not a new release
  const again = doRelease.evaluateDoRelease({ ...unproven, role: 'operations', previous: { status: 'Issued', paymentCleared: true } });
  assert.equal(again.isRelease, false);
  assert.equal(again.allowed, true);
  // not releasing (still pending) is never blocked
  assert.equal(doRelease.evaluateDoRelease({ ...unproven, doItem: { ...unproven.doItem, status: 'Pending Charges' }, role: 'operations' }).allowed, true);
});

test('item 6: the data layer applies the rule and writes the audit rows with name and role', () => {
  const ctx = read('../context/AppContext.tsx');
  assert.match(ctx, /const guardDoRelease = /);
  assert.match(ctx, /if \(!guardDoRelease\(doItem, undefined\)\) return null;/); // Fix 11 B6: addDeliveryOrder returns the saved DO or null
  assert.match(ctx, /guardDoRelease\(\{ \.\.\.existing, \.\.\.updates \}, existing, options\?\.approvedByRequest\)/);
  assert.match(ctx, /'DO_RELEASE_WAIVER'[\s\S]{0,200}\$\{currentUser\.name\} \(\$\{currentUser\.role\}\)/);
  assert.match(ctx, /'DO_RELEASE_BLOCKED'/);
  // the screens stop when the data layer says no
  assert.match(read('../pages/delivery-orders/CreateDeliveryOrderModal.tsx'), /const saved = await addDeliveryOrder\(newDo\);\s*if \(!saved\) return;/);
  assert.match(read('../pages/delivery-orders/DeliveryOrderPage.tsx'), /if \(!released\) return;/);
  // the buttons on the modal go through the data layer (Round 11 fix 1, A3), which logs with name and role
  const modal = read('../pages/delivery-orders/CreateDeliveryOrderModal.tsx');
  assert.match(modal, /requestDoGateOverride\(/);
  assert.match(ctx, /const requestDoGateOverride = [\s\S]{0,1200}'DO_RELEASE_WAIVER'[\s\S]{0,300}\$\{currentUser\.name\} \(\$\{currentUser\.role\}\)/);
});

test('item 6: Pass All Gates / Mark Released / Mark Paid check the role on the modal too', () => {
  const modal = read('../pages/delivery-orders/CreateDeliveryOrderModal.tsx');
  // Round 11 fix 1 (A3): same rule, now in doRelease.ts; the buttons are greyed out and every press is checked in the data layer
  assert.match(modal, /const canWaiveGate = canWaiveDoGate\(currentUser\?\.role\);/);
  assert.match(modal, /if \(!requestDoGateOverride\('Gate 1 \(HBL surrender\)', gateRef\)\)/);
  assert.match(modal, /if \(!requestDoGateOverride\('Gate 2 \(payment\)', gateRef\)\)/);
  assert.match(modal, /const passAllGates = \(\) => \{\s*if \(!requestDoGateOverride\('Both gates \(Pass All Gates\)', gateRef\)\)/);
  assert.match(modal, /disabled=\{!canWaiveGate\}/);
  assert.match(read('../lib/approvalRules.ts'), /Finance or Super Admin/);
});

test('follow-up: the wipe exists only for the demo company, on screen and in the data layer', () => {
  assert.equal(wipe.isWipeAvailable(false), true, 'demo company: available');
  assert.equal(wipe.isWipeAvailable(true), false, 'any other company: not available');
  const settings = read('../pages/settings/SettingsPage.tsx');
  // Fix 11 G1: still demo-company only; the button is shown disabled with the reason when the role lacks data.wipe
  assert.match(settings, /isWipeAvailable\(isNewTenantWorkspace\(\)\) && \(/);
  assert.match(settings, /const wipeBtn = permissionButtonProps\(currentUser, 'data\.wipe'\)/);
  const ctx = read('../context/AppContext.tsx');
  const fn = ctx.slice(ctx.indexOf('const wipeDemoSeedData = (confirmText?: string) => {'));
  const guard = fn.slice(0, fn.indexOf('setShipments([])'));
  assert.match(guard, /if \(!isWipeAvailable\(NEW_TENANT\)\) \{[\s\S]*return;/);
  assert.match(guard, /Blocked Data Wipe/);
});

test('item 6: wipe needs a typed confirm word, a Super Admin, and happens before anything is deleted', () => {
  assert.equal(wipe.isWipeConfirmed('WIPE', 'Acme'), true);
  assert.equal(wipe.isWipeConfirmed(' wipe ', ''), true);
  assert.equal(wipe.isWipeConfirmed('acme freight', 'Acme Freight'), true);
  assert.equal(wipe.isWipeConfirmed('', 'Acme'), false);
  assert.equal(wipe.isWipeConfirmed('yes', 'Acme'), false);
  assert.equal(wipe.isWipeConfirmed('Other Company', 'Acme'), false);
  const ctx = read('../context/AppContext.tsx');
  const fn = ctx.slice(ctx.indexOf('const wipeDemoSeedData = (confirmText?: string) => {'));
  const confirmAt = fn.indexOf('isWipeConfirmed(confirmText');
  const roleAt = fn.indexOf("requirePermission('data.wipe', 'TENANT')"); // Fix 11 G1: through can() (data.wipe, Super Admin by default)
  const availableAt = fn.indexOf('isWipeAvailable(NEW_TENANT)');
  const firstDelete = fn.indexOf('setShipments([])');
  assert.ok(availableAt > 0 && roleAt > availableAt && confirmAt > roleAt && firstDelete > confirmAt, 'checks come before the first delete');
  // it only clears this company's own state: no database call, no other workspace key, in the wipe itself
  const body = fn.slice(0, fn.indexOf('const [automationHistory'));
  assert.ok(!/supabase|\.from\(|localStorage|workspace_owner/i.test(body), 'wipe touches only the current in-app company state');
  const settings = read('../pages/settings/SettingsPage.tsx');
  assert.match(settings, /wipeDemoSeedData\(wipeConfirmText\)/);
  assert.match(settings, /disabled=\{!wipeConfirmMatches\}/);
});
