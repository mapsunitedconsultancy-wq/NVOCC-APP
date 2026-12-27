/**
 * Round 11 fix 1: fixes for PR #37 (users and logins) and PR #38 (VGM / EGM / IGM prints).
 *
 * Pure rules are tested directly. Wiring that cannot run without a browser or a Supabase project (edge function,
 * SQL, React screens) is checked as source text, in the same style as the Round 8 to 11 tests.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, readdirSync } from 'node:fs';

const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');

const ua = await import('./userAdmin.ts');
const ti = await import('./trustedIdentity.ts');
const doRelease = await import('./doRelease.ts');
const doJobs = await import('./doJobPicker.ts');
const dash = await import('./dashboardMetrics.ts');
const vc = await import('./vgmCalc.ts');
const md = await import('./manifestDocs.ts');
const pm = await import('./manifestPrintModels.ts');
const ih = await import('./igmHeader.ts');
const pp = await import('./pdfPaging.ts');
const mn = await import('./manifestNumbering.ts');
const inv = await import('./invoiceNumbering.ts');
const em = await import('../utils/equipmentMaster.ts');
const egm = await import('../egm-filing/utils/egmLines.ts');
const arr = await import('./arrivalNoticeRules.ts');

// ════════════════════════════════════════════════════════════════════════════════════════════
// PART A: users and logins
// ════════════════════════════════════════════════════════════════════════════════════════════

// ── A1. Users added before #37 have no login ───────────────────────────────────────────────
test('A1: a roster row with a fake id has no login; a real auth id or a demo login has one', () => {
  assert.equal(ua.rosterHasLogin({ id: 'user-1700000000', email: 'old@acme.co' }), false);
  assert.equal(ua.rosterHasLogin({ id: '7b1f2c9e-4d1a-4e6b-9a55-0c1d2e3f4a5b', email: 'new@acme.co' }), true);
  assert.equal(ua.rosterHasLogin({ id: 'user-ops', email: 'ops@mapsfreight.com' }), true, 'demo logins are real demo logins');
  // Fix 12 S10: info@mapsai.in is a real login, not a demo roster email: a fake id has no login, its real id has one
  assert.equal(ua.rosterHasLogin({ id: 'user-info', email: 'info@mapsai.in' }), false);
  assert.equal(ua.rosterHasLogin({ id: '7b1f2c9e-4d1a-4e6b-9a55-0c1d2e3f4a5c', email: 'info@mapsai.in' }), true);
});

test('A1: Create login is allowed only for a Super Admin, online, for a row with a valid email, name and role', () => {
  const target = { id: 'user-1700000000', email: 'old@acme.co', name: 'Old User', role: 'operations', branch: 'Mundra' };
  const base = { actorRole: 'super_admin', adminApiAvailable: true, actorHasRealSession: true, target };
  assert.equal(ua.canCreateLoginForRoster(base).ok, true);
  const nonAdmin = ua.canCreateLoginForRoster({ ...base, actorRole: 'operations' });
  assert.equal(nonAdmin.ok, false);
  const offline = ua.canCreateLoginForRoster({ ...base, adminApiAvailable: false });
  assert.equal(offline.ok, false);
  assert.match((offline as any).reason, /online/i, 'a clear message, never a silent success');
  const already = ua.canCreateLoginForRoster({ ...base, target: { ...target, id: '7b1f2c9e-4d1a-4e6b-9a55-0c1d2e3f4a5b' } });
  assert.equal(already.ok, false);
  assert.equal(ua.canCreateLoginForRoster({ ...base, target: { ...target, email: 'nope' } }).ok, false);
  assert.equal(ua.canCreateLoginForRoster({ ...base, target: { ...target, role: 'wizard' } }).ok, false);
});

test('A1: the create-login payload keeps the row\'s role and branch; the company is derived on the server', () => {
  const p: any = ua.buildCreateLoginPayloadForRoster(
    { name: 'Old User', email: 'Old@Acme.co', role: 'finance', branch: 'Nhava Sheva' }, 'Str0ng#Pass');
  assert.equal(p.role, 'finance');
  assert.equal(p.branch, 'Nhava Sheva');
  assert.equal(p.email, 'old@acme.co');
  assert.equal('tenantId' in p, false, 'the browser never sends the company');
  assert.equal('tenant_id' in p, false);
});

test('A1: reset on a row with no login creates the login (or says why it cannot); the badge shows', () => {
  const ctx = read('../context/AppContext.tsx');
  const resetFn = ctx.slice(ctx.indexOf('const resetUserPassword'), ctx.indexOf('const resetUserPassword') + 1400);
  assert.match(resetFn, /rosterHasLogin/, 'reset checks whether the row has a login');
  assert.match(resetFn, /createLoginForUser\(/, 'reset on a no-login row creates the login');
  const create = ctx.slice(ctx.indexOf('const createLoginForUser'), ctx.indexOf('const createLoginForUser') + 2600);
  assert.match(create, /canCreateLoginForRoster/);
  assert.match(create, /showToast\('error'/, 'a refusal is shown, not swallowed');
  const settings = read('../pages/settings/SettingsPage.tsx');
  assert.match(settings, /No login yet/);
  assert.match(settings, /Create login/);
  const edge = read('../../supabase/functions/admin-users/index.ts');
  assert.match(edge, /has no login yet/, 'the edge function no longer pretends a reset worked');
});

// ── A2. Trusted identity: user_metadata is never trusted ───────────────────────────────────
test('A2: editing your own user_metadata (role, company, firm) gives no extra access', () => {
  const honest = {
    id: '11111111-2222-4333-8444-555555555555',
    email: 'ops@acme.co',
    created_at: '2026-12-15T10:00:00Z',
    app_metadata: { role: 'operations', tenantId: 'tenant-acme' },
    user_metadata: { full_name: 'Ops Person' },
  };
  const before = ti.effectiveAccess(honest);
  assert.deepEqual(before, { role: 'operations', tenant: 'tenant-acme' });

  const tampered = {
    ...honest,
    user_metadata: {
      full_name: 'Ops Person', role: 'super_admin', tenantId: 'INMUN1', department: 'Finance',
      firm: { tenantId: 'INMUN1', role: 'super_admin' },
    },
  };
  assert.deepEqual(ti.effectiveAccess(tampered), before, 'same role and same company as before the edit');
});

test('A2: a new sign-up with no app_metadata stays in its OWN company whatever user_metadata says', () => {
  const u = {
    id: '99999999-aaaa-4bbb-8ccc-dddddddddddd', email: 'owner@newco.in', created_at: '2026-12-15T10:00:00Z',
    user_metadata: { role: 'finance', tenantId: 'INMUN1', firm: { tenantId: 'tenant-other' } },
  };
  assert.equal(ti.resolveTrustedTenant(u), u.id);
  // Fix 12 C1: with NO trusted role the login is a Customer (least access), never from user_metadata. A real new sign-up
  // is a Super Admin of its own company because the live trigger stamps app_metadata.role = super_admin before its first token.
  assert.equal(ti.resolveTrustedRole(u), 'customer', 'no trusted role = customer, not from user_metadata');
  assert.equal(ti.resolveTrustedRole({ ...u, app_metadata: { tenantId: u.id, role: 'super_admin' } }), 'super_admin', 'stamped new sign-up');
  assert.equal(ti.appMetadataRole(u), null);
  assert.equal(ti.appMetadataTenant(u), null);
});

test('A2: the company users table (role, tenant) is merged; user_metadata is not copied', () => {
  const merged: any = ti.mergeTrustedProfile(
    { id: 'x', email: 'a@b.co', user_metadata: { role: 'super_admin' }, app_metadata: {} },
    { role: 'sales', tenant_id: 'tenant-acme', status: 'active' }
  );
  assert.equal(merged.app_metadata.role, 'sales');
  // Fix 12 S5: the row's company is kept beside app_metadata (the server reads it AFTER the account-age rule)
  assert.equal(merged.app_metadata.tenantId, undefined);
  assert.equal(merged.users_row_tenant_id, 'tenant-acme');
  assert.equal(ti.resolveTrustedTenant(merged), 'tenant-acme', 'no date, no app company: the row company');
});

test('A2: no source reads role or company from user_metadata (edge function, SQL, services, routing)', () => {
  const edge = read('../../supabase/functions/admin-users/index.ts');
  assert.doesNotMatch(edge, /user_metadata\??\.(role|tenantId)/, 'edge function never reads role/tenant from user_metadata');
  assert.doesNotMatch(edge, /user_metadata\??\.firm\??\.tenantId/);
  assert.match(edge, /app_metadata/);

  const mig = read('../../supabase/migrations/20261216000001_round11_fix1_trusted_identity.sql');
  assert.match(mig, /current_workspace_key/);
  const fnBody = mig.slice(mig.indexOf('create or replace function public.current_workspace_key'));
  const fnOnly = fnBody.slice(0, fnBody.indexOf('$$;') > 0 ? fnBody.indexOf('$$;', fnBody.indexOf('$$') + 2) : 2000);
  assert.doesNotMatch(fnOnly.replace(/--.*$/gm, ''), /user_metadata/, 'current_workspace_key() no longer reads user_metadata');
  assert.match(mig, /raw_app_meta_data/);
  assert.match(mig, /before update/i, 'a trigger blocks self-editing role / company on public.users');

  for (const f of ['../services/authService.ts', '../lib/tenantWorkspace.ts', '../lib/trustedIdentity.ts']) {
    const src = read(f).replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
    assert.doesNotMatch(src, /user_metadata\??\.(role|tenantId)\b/, `${f} must not read role/tenant from user_metadata`);
    assert.doesNotMatch(src, /meta\.role\b/, `${f} must not read meta.role`);
  }
  const auth = read('../services/authService.ts');
  assert.match(auth, /resolveTrustedRole/);
  assert.match(auth, /mergeTrustedProfile/);
});

// ── A3. DO override buttons ────────────────────────────────────────────────────────────────
test('A3: only Finance and Super Admin can press the DO override buttons', () => {
  assert.equal(doRelease.evaluateDoGateOverride('super_admin').allowed, true);
  assert.equal(doRelease.evaluateDoGateOverride('finance').allowed, true);
  for (const r of ['operations', 'sales', 'customer', undefined, null, '']) {
    const res = doRelease.evaluateDoGateOverride(r as any);
    assert.equal(res.allowed, false, `role ${String(r)} refused`);
    assert.ok(res.reason);
  }
});

test('A3: the screen greys the buttons out AND the data layer refuses the press', () => {
  const modal = read('../pages/delivery-orders/CreateDeliveryOrderModal.tsx');
  assert.match(modal, /disabled=\{!canWaiveGate\}/);
  for (const gate of ["'Gate 1 (HBL surrender)'", "'Gate 2 (payment)'", "'Both gates (Pass All Gates)'"]) {
    assert.ok(modal.includes(gate), `${gate} goes through requestDoGateOverride`);
  }
  assert.match(modal, /requestDoGateOverride\(/);
  const ctx = read('../context/AppContext.tsx');
  const fn = ctx.slice(ctx.indexOf('const requestDoGateOverride'), ctx.indexOf('const requestDoGateOverride') + 900);
  assert.match(fn, /evaluateDoGateOverride\(currentUser\.role\)/);
  assert.match(fn, /return false/, 'a refused press returns false and nothing is released');
});

// ── A4. Operations dashboard shows no money ────────────────────────────────────────────────
test('A4: the portfolio pulse has no rupee amount or revenue for Operations; Finance still sees it', () => {
  const input = {
    activeShipments: 12, activeBoxes: 30, activeSailings: 4, openInvoices: 5,
    openInvoicesTotalText: '₹12.4L', revenueText: '₹48.2L',
  };
  const ops = dash.buildPortfolioPulse({ ...input, canViewFinance: false });
  assert.doesNotMatch(ops.text + ops.impact, /₹|revenue|receivable|invoice/i);
  assert.match(ops.text, /12 active shipments/);
  const fin = dash.buildPortfolioPulse({ ...input, canViewFinance: true });
  assert.match(fin.text, /₹12\.4L/);
  assert.match(fin.impact, /₹48\.2L revenue this month/); // Fix 11 C8: the figure is this month's invoiced revenue
});

test('A4: revenue, receivables, payables, margins and top shippers are gated behind finance access', async () => {
  const page = read('../pages/dashboard/DashboardPage.tsx');
  assert.match(page, /const canViewFinance = canViewFinancialMetrics\(currentUser\.role\)/);
  assert.ok((page.match(/canViewFinance/g) || []).length >= 6, 'the finance flag is used across the page');
  const rbac = read('../utils/rbac.ts');
  const fn = rbac.slice(rbac.indexOf('export function canViewFinancialMetrics'), rbac.indexOf('export function canViewFinancialMetrics') + 400);
  // Fix 11 G2: decided by can(role, 'finance.view'); Super Admin and Finance have it, Operations does not
  assert.match(fn, /can\(role, 'finance\.view'\)/);
  const rb = await import('../utils/rbac.ts');
  assert.ok(rb.canViewFinancialMetrics('super_admin') && rb.canViewFinancialMetrics('finance') && !rb.canViewFinancialMetrics('operations'));
});

// ── A5. Profile: company settings and own email ────────────────────────────────────────────
test('A5: a non-Super-Admin cannot change the company seal, own email, role or status from Profile', () => {
  assert.equal(ua.canChangeCompanySettings('super_admin'), true);
  for (const r of ['operations', 'finance', 'sales', 'customer', undefined]) assert.equal(ua.canChangeCompanySettings(r as any), false);

  const ops = ua.sanitizeSelfProfileUpdate('operations', { name: 'New Name', email: 'x@y.co', companySeal: 'data:...', role: 'super_admin', status: 'active' });
  assert.deepEqual(Object.keys(ops.allowed), ['name']);
  assert.deepEqual(ops.blocked.sort(), ['companySeal', 'email', 'role', 'status']);
  const sa = ua.sanitizeSelfProfileUpdate('super_admin', { name: 'N', companySeal: 'data:...', email: 'x@y.co' });
  assert.ok('companySeal' in sa.allowed, 'Super Admin may change the company seal');
  assert.deepEqual(sa.blocked, ['email'], 'even Super Admin changes a user\'s email through the edge function, not Profile');
});

test('A5: setCompanySeal refuses a non-Super-Admin; email changes go through the admin-users edge function', () => {
  const ctx = read('../context/AppContext.tsx');
  const seal = ctx.slice(ctx.indexOf('const setCompanySeal'), ctx.indexOf('const setCompanySeal') + 700);
  assert.match(seal, /canChangeCompanySettings/);
  const modal = read('../components/common/AccountSettingsModal.tsx');
  assert.match(modal, /canChangeCompanySettings/);
  assert.match(modal, /readOnly|disabled/);
  const svc = read('../services/adminUserService.ts');
  assert.match(svc, /update_email/);
  const edge = read('../../supabase/functions/admin-users/index.ts');
  assert.match(edge, /action === 'update_email'/);
  assert.equal(ua.validateEmailChange('new@acme.co', ['a@acme.co'], 'old@acme.co').ok, true);
  assert.equal(ua.validateEmailChange('a@acme.co', ['a@acme.co'], 'old@acme.co').ok, false);
  assert.equal(ua.validateEmailChange('bad', [], 'old@acme.co').ok, false);
});

// ── A6. Audit wording ──────────────────────────────────────────────────────────────────────
test('A6: audit sentence names the admin, the role with a/an, the NEW user and their email', () => {
  assert.equal(
    ua.describeLoginCreated('Seema Dana', 'operations', 'Aman Dana', 'aman@acme.co'),
    'Seema Dana created an operations login for Aman Dana (aman@acme.co)'
  );
  assert.equal(
    ua.describeLoginCreated('Seema Dana', 'finance', 'Ravi Shah', 'ravi@acme.co'),
    'Seema Dana created a finance login for Ravi Shah (ravi@acme.co)'
  );
  assert.equal(ua.describeLoginCreated('A', 'super_admin', 'B', 'b@c.co'), 'A created a super admin login for B (b@c.co)');
  const ctx = read('../context/AppContext.tsx');
  assert.doesNotMatch(ctx, /created a \$\{[^}]*role/i, 'no more hard-coded "a <role>"');
});

// ── A7. DO form ────────────────────────────────────────────────────────────────────────────
test('A7: the DO number hint is the company\'s own; LANDO is demo only', () => {
  assert.match(doJobs.doNumberHint({ doPrefix: 'ACM', doNextSeq: 7 }, true), /^ACM\/DO\/\d{2}-\d{2}\/0007$/);
  assert.match(doJobs.doNumberHint({}, true), /^DO\/\d{2}-\d{2}\/0001$/);
  assert.doesNotMatch(doJobs.doNumberHint({ doPrefix: 'LANDO', doNextSeq: 3 }, true), /LANDO|MAPS/, 'a new company never shows LANDO, even if it was inherited into its settings');
  assert.match(doJobs.doNumberHint({ doPrefix: 'LANDO', doNextSeq: 3 }, true), /^DO\/\d{2}-\d{2}\/0003$/);
  assert.match(doJobs.doNumberHint({}, false), /LANDO/, 'the demo company keeps its sample');
  assert.match(doJobs.buildDoNumber({ doPrefix: 'ACM', doNextSeq: 7 }, true), /^ACM\/DO\/\d{2}-\d{2}\/0007$/);
});

test('A7: the job picker lists import jobs only', () => {
  const jobs = [
    { id: '1', jobType: 'Import' }, { id: '2', jobType: 'Export' }, { id: '3', jobType: 'Cross-Trade' },
    { id: '4', jobType: 'Import', deleted_at: '2026-12-01' }, { id: '5', jobType: 'Import' },
  ];
  assert.deepEqual(doJobs.listImportJobs(jobs).map(j => j.id), ['1', '5']);
  const modal = read('../pages/delivery-orders/CreateDeliveryOrderModal.tsx');
  assert.match(modal, /listImportJobs\(shipments\)/);
  assert.match(modal, /doNumberHint\(numberingConfig, isNewTenantWorkspace\(\)/);
  assert.doesNotMatch(modal, /placeholder="LANDO/);
});

// ════════════════════════════════════════════════════════════════════════════════════════════
// PART B: prints
// ════════════════════════════════════════════════════════════════════════════════════════════

const NOW = new Date(2026, 11, 15, 12, 0, 0); // 15-Dec-2026

const firm = (over: any = {}) => ({ tradeName: 'Acme Logistics', legalName: 'Acme Logistics Pvt Ltd', ...over });
const ctx = (over: any = {}) => ({ firm: firm(), logoUrl: '', docPrefix: 'ACM', fy: '26-27', now: NOW, ...over });

// ── B1. VGM sum ────────────────────────────────────────────────────────────────────────────
test('B1: VGM = cargo gross + dunnage + tare, exactly (14,800 + 3,950 = 18,750, not 18,700)', () => {
  assert.equal(vc.computeVgmKg({ cargoKg: 14800, dunnageKg: 0, tareKg: 3950 }), 18750);
  assert.equal(vc.computeVgmKg({ cargoKg: 25480, dunnageKg: 92, tareKg: 3950 }), 29522);
  assert.equal(vc.computeVgmKg({ cargoKg: 14800, packingKg: 50, dunnageKg: 0, tareKg: 3950 }), 18800, 'legacy packing is part of cargo gross');
  const b = vc.vgmBreakdown({ cargoKg: 14800, tareKg: 3950 });
  assert.equal(b.rows.length, 3);
  assert.equal(b.rows[1].label, 'Dunnage, Lashing & Securing');
  assert.equal(b.rows[1].kg, 0, 'dunnage line is shown even when 0');
  assert.equal(b.totalKg, 18750);
});

test('B1: the print ignores a wrong stored total and sums the components', () => {
  const m = pm.buildVgmPrintModel({
    containerNumber: 'MSKU2345619', equipmentType: "40'HC", cargoWeightKg: 14800, dunnageWeightKg: 0,
    tareWeightKg: 3950, vgmWeightKg: 18700,
  }, ctx());
  assert.equal(m.totalVgmKg, 18750);
  assert.equal(m.rows.reduce((s, r) => s + r.kg, 0), 18750, 'the rows on the page add up to the total');
  assert.equal(m.rows.length, 3);
  assert.equal(m.dunnageKg, 0);
  assert.equal(m.rows[1].kg, 0);
});

// ── B2. ISO limits ─────────────────────────────────────────────────────────────────────────
test('B2: ISO table has the exact tare / max payload / max gross values', () => {
  const expected: Record<string, [number, number, number]> = {
    '22G1': [2200, 28180, 30480], '42G1': [3750, 26730, 30480], '45G1': [3950, 28610, 32560],
    '22R1': [3050, 27430, 30480], '45R1': [4880, 27680, 32560], '42P3': [5700, 39300, 45000],
    '22U1': [2400, 28080, 30480],
  };
  for (const [iso, [tare, payload, gross]] of Object.entries(expected)) {
    const r = vc.resolveContainerLimits({ isoCode: iso });
    assert.deepEqual([r.tareKg, r.maxPayloadKg, r.maxGrossKg], [tare, payload, gross], iso);
    assert.equal(r.source, 'iso-table');
  }
  const hc = vc.resolveContainerLimits({ equipmentType: "40'HC" });
  assert.equal(hc.isoCode, '45G1');
  assert.equal(hc.maxGrossKg, 32560, "a 40'HC is no longer 30,480 / 26,500");
  assert.equal(hc.maxPayloadKg, 28610);
});

test('B2: equipment master and mock containers carry the same values', () => {
  const hc = em.getEquipmentSpec("40'HC");
  assert.deepEqual([hc.tareKg, hc.maxPayloadKg, hc.maxGrossKg], [3950, 28610, 32560]);
  const rf20 = em.getEquipmentSpec('22R1');
  assert.deepEqual([rf20.tareKg, rf20.maxPayloadKg, rf20.maxGrossKg], [3050, 27430, 30480]);
  const rf40 = em.getEquipmentSpec('45R1');
  assert.deepEqual([rf40.tareKg, rf40.maxPayloadKg, rf40.maxGrossKg], [4880, 27680, 32560]);
  const gp40 = em.getEquipmentSpec("40'GP");
  assert.deepEqual([gp40.tareKg, gp40.maxPayloadKg, gp40.maxGrossKg], [3750, 26730, 30480]);
});

test('B2: a 31,400 kg VGM on a 40\'HC is accepted; the container\'s own record values win; headroom = max gross - VGM', () => {
  const lim = vc.resolveContainerLimits({ isoCode: '45G1' });
  const check = vc.checkVgmAgainstLimits(31400, lim.tareKg, lim.maxGrossKg);
  assert.equal(check.ok, true);
  assert.equal(check.exceeds, false);
  assert.equal(check.headroomKg, 1160);
  assert.equal(vc.vgmHeadroomKg(32560, 31400), 1160);
  assert.equal(vc.checkVgmAgainstLimits(32600, 3950, 32560).exceeds, true);

  const rec = vc.resolveContainerLimits({ isoCode: '45G1', tareKg: 3900, maxPayloadKg: 28000, maxGrossKg: 31900 });
  assert.deepEqual([rec.tareKg, rec.maxPayloadKg, rec.maxGrossKg, rec.source], [3900, 28000, 31900, 'record']);
  const mixed = vc.resolveContainerLimits({ isoCode: '22G1', tareKg: 2300 });
  assert.deepEqual([mixed.tareKg, mixed.maxGrossKg, mixed.source], [2300, 30480, 'mixed']);

  const m = pm.buildVgmPrintModel({ containerNumber: 'MSKU2345619', equipmentType: "40'HC", cargoWeightKg: 27450, tareWeightKg: 3950, containers: [{ containerNumber: 'MSKU2345619', maxGrossKg: 30480, maxPayloadKg: 26500 }] }, ctx());
  assert.equal(m.maxGrossKg, 30480, "the container's own record value is used when present");
  assert.equal(m.maxPayloadKg, 26500);
  // A stale max-gross snapshot stored on the declaration is ignored (it was the wrong 30,480 for a 40'HC)
  const stale = pm.buildVgmPrintModel({ containerNumber: 'MSKU2345619', equipmentType: "40'HC", cargoWeightKg: 27450, tareWeightKg: 3950, maxGrossKg: 30480 }, ctx());
  assert.equal(stale.maxGrossKg, 32560);
  const m2 = pm.buildVgmPrintModel({ containerNumber: 'MSKU2345619', equipmentType: "40'HC", cargoWeightKg: 27450, tareWeightKg: 3950 }, ctx());
  assert.equal(m2.maxGrossKg, 32560);
  assert.equal(m2.totalVgmKg, 31400);
  assert.equal(m2.exceedsMax, false);
  assert.equal(m2.headroomKg, 1160);
});

// ── B3. EGM lines ──────────────────────────────────────────────────────────────────────────
const sampleHbl = (over: any = {}) => ({
  id: 'h1', hblNumber: 'ACM-HBL-001', shipmentId: 's1', shipperName: 'Shipper A', cargoDescription: 'Towels',
  grossWeightKg: 31400, oceanVessel: 'MSC JADE', voyageNo: '437W',
  shippingBills: [{ sbNo: '7612345', sbDate: '01-Dec-2026', leoDate: '05-Dec-2026' }],
  containers: [{ containerNumber: 'MSKU2345619', sealNumber: 'KL789412', sizeType: "40'HC" }],
  ...over,
});
const sampleShip = (over: any = {}) => ({
  id: 's1', jobType: 'Export', hblNo: 'ACM-HBL-001', shipperName: 'Shipper A', consigneeName: 'Consignee B',
  cargoDescription: 'Towels', grossWeight: 27500, vesselName: 'MSC JADE', voyageNumber: '437W', containers: [], ...over,
});
const src = (over: any = {}) => ({ hbls: [sampleHbl()], shipments: [sampleShip()], vgmDeclarations: [], ...over }) as any;

test('B3: a line is not VALIDATED while shipper, consignee, container, seal or cargo is empty', () => {
  const ok = egm.resolveEgmLine('ACM-HBL-001', undefined, src());
  assert.equal(ok.validated, true);
  assert.deepEqual(ok.missing, []);

  const cases: Array<[string, any, string]> = [
    ['shipper', { hbls: [sampleHbl({ shipperName: '' })], shipments: [sampleShip({ shipperName: '' })] }, 'shipper'],
    ['consignee', { shipments: [sampleShip({ consigneeName: '' })] }, 'consignee'],
    ['container', { hbls: [sampleHbl({ containers: [] })] }, 'container'],
    ['seal', { hbls: [sampleHbl({ containers: [{ containerNumber: 'MSKU2345619', sealNumber: '', sizeType: "40'HC" }] })] }, 'seal'],
    ['cargo', { hbls: [sampleHbl({ cargoDescription: '' })], shipments: [sampleShip({ cargoDescription: '' })] }, 'cargo'],
  ];
  for (const [name, over, field] of cases) {
    const l = egm.resolveEgmLine('ACM-HBL-001', undefined, src(over));
    assert.equal(l.validated, false, `${name} empty -> not validated`);
    assert.ok(l.missing.includes(field), `${name} reported as missing`);
  }
  assert.deepEqual(egm.missingLineFields({}).sort(), ['cargo', 'consignee', 'container', 'seal', 'shipper']);
});

test('R16: a line with no Shipping Bill or LEO is "Pending SB/LEO", never VALIDATED; the CHA record counts', () => {
  const noSb = egm.resolveEgmLine('ACM-HBL-001', undefined, src({ hbls: [sampleHbl({ shippingBills: [] })] }));
  assert.equal(noSb.validated, false);
  assert.equal(noSb.pendingSbLeo, true);
  assert.deepEqual(noSb.missing, [], 'nothing else is missing');
  const viaCha = egm.resolveEgmLine('ACM-HBL-001', undefined, src({
    hbls: [sampleHbl({ shippingBills: [] })],
    chaJobs: [{ direction: 'Export', shipmentId: 's1', hblNumber: 'ACM-HBL-001', shippingBillNumber: '7612345', leoDate: '05-Dec-2026', currentStage: 'LEO' }],
  }));
  assert.equal(viaCha.validated, true);
  assert.equal(viaCha.sbNumber, '7612345');
});

test('B3: builder and print show the same weight for the same line (31,400 on both, never 27,500 / an average)', () => {
  const line = egm.resolveEgmLine('ACM-HBL-001', undefined, src());
  assert.equal(line.grossWeightKg, 31400, 'the HBL weight, not the job\'s 27,500');
  // The print model sums the same resolved line
  const m = pm.buildEgmPrintModel({ lines: [line], sailedDate: '09-12-2026', vesselName: 'MSC JADE' }, ctx());
  assert.equal(m.lines[0].grossWeightKg, 31400);
  assert.equal(m.totals.grossKg, 31400);
  assert.equal(egm.egmTotals([line]).grossKg, 31400);
  // A weight keyed in on the filing (detail) wins over the HBL, on both
  const withDetail = egm.resolveEgmLine('ACM-HBL-001', { grossWeightKg: 30000 } as any, src());
  assert.equal(withDetail.grossWeightKg, 30000);
  // The builder screen and the print both go through resolveEgmLines
  const builder = read('../egm-filing/components/EgmDetailView.tsx');
  assert.match(builder, /resolveEgmLines/);
  const page = read('../pages/manifests/ExportManifestPage.tsx');
  assert.match(page, /resolveEgmLines/);
  assert.doesNotMatch(builder, /totalGrossWtKg\s*\/\s*/, 'no more average weight per HBL');
});

test('B3: size/type comes from the container; lines are picked from the real HBLs/jobs on the vessel-voyage', () => {
  const line = egm.resolveEgmLine('ACM-HBL-001', undefined, src());
  assert.equal(line.sizeType, "40'HC");
  assert.equal(line.containers[0].isoCode, '45G1');
  assert.equal(line.containers[0].teu, 2);

  const cands = egm.listVoyageCandidates('msc jade', '437 w', src());
  assert.deepEqual(cands.map(c => c.hblNumber), ['ACM-HBL-001']);
  assert.equal(egm.listVoyageCandidates('MSC JADE', '999X', src()).length, 0, 'other voyage -> nothing to pick');
  assert.equal(egm.listVoyageCandidates('OTHER SHIP', '437W', src()).length, 0);
  // An import job is never offered for an export manifest
  const imp = egm.listVoyageCandidates('MSC JADE', '437W', { hbls: [], shipments: [sampleShip({ jobType: 'Import' })] } as any);
  assert.equal(imp.length, 0);
  // Nothing invented for a company with no HBLs
  assert.deepEqual(egm.listVoyageCandidates('MSC JADE', '437W', { hbls: [], shipments: [] } as any), []);

  const modal = read('../egm-filing/components/NewManifestModal.tsx');
  assert.match(modal, /listVoyageCandidates/);
  assert.doesNotMatch(modal, /placeholder="[^"]*HBL[^"]*(,|;)/i, 'no free-text HBL list input');
  const detail = read('../egm-filing/components/EgmDetailView.tsx');
  assert.match(detail, /INCOMPLETE/);
  assert.match(detail, />\s*Size\s*</);
});

// ── B4. EGM Box 11 / SOLAS VGM Certified ───────────────────────────────────────────────────
test('B4: VGM coverage is "all accepted" only when every container has an Acknowledged VGM', () => {
  const lines = [
    egm.resolveEgmLine('ACM-HBL-001', undefined, src()),
    egm.resolveEgmLine('ACM-HBL-002', undefined, src({
      hbls: [sampleHbl({ hblNumber: 'ACM-HBL-002', containers: [{ containerNumber: 'TGHU1149207', sealNumber: 'S2', sizeType: "40'HC" }] })],
    })),
  ];
  const decl = (cn: string, status: string) => ({ containerNumber: cn, status }) as any;
  const none = egm.egmVgmCoverage(lines, []);
  assert.equal(none.allAccepted, false);
  assert.deepEqual(none.missing.sort(), ['MSKU2345619', 'TGHU1149207']);
  const partial = egm.egmVgmCoverage(lines, [decl('MSKU2345619', 'Acknowledged'), decl('TGHU1149207', 'Draft')]);
  assert.equal(partial.allAccepted, false);
  assert.deepEqual(partial.missing, ['TGHU1149207']);
  const full = egm.egmVgmCoverage(lines, [decl('MSKU2345619', 'Acknowledged'), decl('tghu 1149207', 'Acknowledged')]);
  assert.equal(full.allAccepted, true);
  assert.deepEqual(full.missing, []);
  assert.equal(md.isVgmAccepted('Transmitted'), false);
});

test('B4: Box 11 only says "SOLAS VGM certified" when every container has an accepted VGM', () => {
  assert.doesNotMatch(pm.egmDeclarationText(false), /VGM/);
  assert.match(pm.egmDeclarationText(true), /SOLAS VGM certified/);
  const printSrc = read('../components/common/prints/EgmPrint.tsx');
  assert.match(printSrc, /egmDeclarationText\(m\.vgmAllAccepted\)/);
  assert.match(printSrc, /VGM not yet accepted for/);
  assert.match(printSrc, /data-doc="egm-vgm-missing"/);
  const m = pm.buildEgmPrintModel({ lines: [], vesselName: 'X', allVgmAccepted: false, vgmMissing: ['MSKU2345619'] }, ctx());
  assert.equal(m.vgmAllAccepted, false);
  assert.deepEqual(m.vgmMissing, ['MSKU2345619']);
  const page = read('../pages/manifests/ExportManifestPage.tsx');
  assert.match(page, /egmVgmCoverage/);
  assert.match(page, /allVgmAccepted/);
});

// ── B5. EGM sailed date ────────────────────────────────────────────────────────────────────
test('B5: a future sailed date is refused; past and today are accepted', () => {
  assert.equal(md.isFutureSailedDate('16-12-2026', NOW), true);
  assert.equal(md.isFutureSailedDate('15-12-2026', NOW), false);
  assert.equal(md.isFutureSailedDate('09-12-2026', NOW), false);
  assert.match(md.sailedDateProblem('20-12-2026', NOW) || '', /future/i);
  assert.equal(md.sailedDateProblem('09-12-2026', NOW), null);
  assert.ok(md.sailedDateProblem('', NOW));
  assert.ok(md.sailedDateProblem('not a date', NOW));
  const hook = read('../egm-filing/hooks/useEgmManager.ts');
  assert.match(hook, /sailedDateProblem/);
  assert.match(hook, /Sailed Date Refused/);
  const modal = read('../egm-filing/components/NewManifestModal.tsx');
  assert.match(modal, /sailedDateProblem/);
});

test('B5: "older than 7 days" counts only sailings MORE than 7 days in the past', () => {
  const b = md.bucketSailings(
    ['07-12-2026' /* 8d */, '08-12-2026' /* 7d */, '09-12-2026' /* 6d */, '15-12-2026' /* today */, '20-12-2026' /* future */, '', undefined],
    NOW
  );
  assert.equal(b.olderThan7, 1, 'only the 8-day-old sailing is older than 7 days');
  assert.equal(b.within7, 3, '7d, 6d and today are within the window');
  assert.equal(b.notSailed, 3, 'future / blank dates are not "older"');
  const mod = read('../egm-filing/components/EgmFilingModule.tsx');
  assert.match(mod, /bucketSailings/);
});

// ── B6. IGM filed wording ──────────────────────────────────────────────────────────────────
test('B6: IGM says Draft / Not filed, or Line IGM no. received - never Filed / LODGED (Round 11c B1 wording)', () => {
  for (const ref of ['', undefined, 'PENDING', 'PENDING-IGM-NO', 'TBD', 'N/A', 'Not filed', '—', 'pending igm no']) {
    assert.equal(md.isRealLodgmentRef(ref as any), false, `"${ref}" is not a lodgment reference`);
  }
  assert.equal(md.isRealLodgmentRef('248912'), true);
  const draft = md.igmFilingView({ status: 'Filed', lodgmentRef: 'PENDING-IGM-NO' });
  assert.equal(draft.state, 'draft');
  assert.doesNotMatch(`${draft.banner} ${draft.tile} ${draft.label}`, /FILED PRE-ARRIVAL|LODGED/);
  assert.equal(draft.label, 'Draft / Not filed');
  const typed = md.igmFilingView({ status: 'Draft', lodgmentRef: '248912' });
  assert.equal(typed.state, 'line-igm-received', 'a typed Line IGM number is shown as received, not as filed');
  assert.equal(typed.label, 'Line IGM no. received');
  assert.doesNotMatch(`${typed.banner} ${typed.tile} ${typed.label}`, /FILED PRE-ARRIVAL|LODGED/);
  const withStatus = md.igmFilingView({ status: 'Filed', lodgmentRef: '248912', arrivedAlready: true });
  assert.doesNotMatch(`${withStatus.banner} ${withStatus.tile} ${withStatus.label}`, /FILED PRE-ARRIVAL|LODGED|✓ FILED/);
  assert.equal(withStatus.state, 'line-igm-received');

  const m = pm.buildIgmPrintModel({ vesselName: 'EUPHORIA', status: 'Filed', lodgmentRef: 'PENDING-IGM-NO', filedAt: '14-Dec-2026', lines: [] }, ctx());
  assert.equal(m.filing.state, 'draft');
  assert.equal(m.lodgmentRef, '');
  assert.equal(m.filedAt, '', 'no filing date printed when nothing was filed');
  const printSrc = read('../components/common/prints/IgmPrint.tsx');
  assert.match(printSrc, /m\.filing\.banner/);
  assert.doesNotMatch(printSrc.replace(/\{m\.filing[^}]*\}/g, ''), />\s*LODGED\s*</, 'no hard-coded LODGED text');
});

// ── B7. IGM IEC ────────────────────────────────────────────────────────────────────────────
test('B7: a 10-character IEC is not flagged; only empty or wrongly formatted IEC is', () => {
  assert.deepEqual(['0314059918', 'AARCM6698J', ' 0311029411 '].map(v => md.checkIec(v).flagged), [false, false, false]);
  assert.equal(md.checkIec('0314059918').state, 'ok');
  assert.equal(md.checkIec('').state, 'missing');
  assert.equal(md.checkIec(undefined).flagged, true);
  assert.equal(md.checkIec('12345').state, 'invalid');
  assert.equal(md.checkIec('03140599181').state, 'invalid');
  assert.equal(md.checkIec('0314-05991').state, 'invalid');
  // Print: a shown 10-character IEC is OK
  const m = pm.buildIgmPrintModel({ vesselName: 'X', lines: [{ consigneeIec: '0314059918', consigneeName: 'A' }, { consigneeIec: '' }] }, ctx());
  assert.equal(m.lines[0].iec.state, 'ok');
  assert.equal(m.lines[1].iec.state, 'missing');
  assert.equal(m.totals.iecFlagged, 1);
  // The arrival-notice gate uses the same rule
  const rules = read('./arrivalNoticeRules.ts');
  assert.match(rules, /checkIec\(/);
  assert.equal(typeof arr.getIssueDoBlockReason, 'function');
});

// ── B8. IGM header ─────────────────────────────────────────────────────────────────────────
test('B8: the pasted vessel line is split into vessel, voyage and ETA', () => {
  const p = md.parseVesselLine('MAERSK MC-KINNEY MOLLER V.650W - ETA MUNDRA 19-DEC-2026');
  assert.deepEqual(p, { vessel: 'MAERSK MC-KINNEY MOLLER', voyage: '650W', eta: '19-Dec-2026' });
  assert.deepEqual(md.parseVesselLine('EUPHORIA / E603WMUN'), { vessel: 'EUPHORIA', voyage: 'E603WMUN', eta: '' });
  assert.deepEqual(md.parseVesselLine(''), { vessel: '', voyage: '', eta: '' });

  const m = pm.buildIgmPrintModel({ vesselName: 'MAERSK MC-KINNEY MOLLER V.650W - ETA MUNDRA 19-DEC-2026', lines: [] }, ctx());
  assert.equal(m.vesselName, 'MAERSK MC-KINNEY MOLLER');
  assert.equal(m.voyageNumber, '650W');
  assert.equal(m.eta, '19-Dec-2026');
});

test('B8: carrier, POL, POD and ETA come from the company\'s own import job / MBL', () => {
  const sources: any = {
    shipments: [{
      id: 'j1', jobType: 'Import', mblNo: 'MAEU123456', hblNo: 'H1', carrierName: 'Maersk Line',
      polCode: 'AEJEA', polName: 'Jebel Ali', podCode: 'INMUN', podName: 'Mundra', eta: '19-12-2026',
      vesselName: 'MAERSK MC-KINNEY MOLLER', voyageNumber: '650W',
    }, { id: 'j2', jobType: 'Export', mblNo: 'MAEU123456', carrierName: 'WRONG', polCode: 'XXXXX' }],
    mbls: [],
  };
  const h = ih.resolveIgmHeader({
    vesselName: 'MAERSK MC-KINNEY MOLLER V.650W - ETA MUNDRA 19-DEC-2026',
    consignments: [{ mblNumber: 'MAEU123456', hblNumber: 'H1' }],
  }, sources);
  assert.equal(h.carrierName, 'Maersk Line');
  assert.equal(h.vesselName, 'MAERSK MC-KINNEY MOLLER');
  assert.equal(h.voyageNumber, '650W');
  assert.equal(h.eta, '19-Dec-2026');
  assert.deepEqual([h.polCode, h.polName, h.podCode, h.podName], ['AEJEA', 'Jebel Ali', 'INMUN', 'Mundra']);

  // MBL fallback; nothing invented when the records do not have it
  const viaMbl = ih.resolveIgmHeader({ vesselName: 'SHIP A', consignments: [{ mblNumber: 'M9' }] }, {
    shipments: [], mbls: [{ mblNumber: 'M9', carrierName: 'MSC', pol: 'Jebel Ali (AEJEA)', pod: 'Mundra (INMUN)', eta: '2026-12-20' }],
  } as any);
  assert.equal(viaMbl.carrierName, 'MSC');
  assert.equal(viaMbl.polCode, 'AEJEA');
  assert.equal(viaMbl.podCode, 'INMUN');
  assert.equal(viaMbl.eta, '20-Dec-2026');
  const blank = ih.resolveIgmHeader({ vesselName: 'SHIP A', consignments: [] }, { shipments: [], mbls: [] });
  assert.deepEqual([blank.carrierName, blank.polCode, blank.podCode, blank.eta], ['', '', '', '']);
  assert.equal(ih.resolveIgmHeader({ vesselName: 'S', agentOrigin: 'Overseas Agent (Verified Entry)', consignments: [] }, { shipments: [], mbls: [] }).overseasAgentName, '');

  const page = read('../pages/manifests/ImportManifestPage.tsx');
  assert.match(page, /resolveIgmHeader/);
  assert.match(page, /parseVesselLine/);
  const printSrc = read('../components/common/prints/IgmPrint.tsx');
  assert.match(printSrc, /BOX 1/i);
  assert.match(printSrc, /m\.carrierName/);
  assert.match(printSrc, /m\.polName|m\.polCode/);
  assert.match(printSrc, /m\.podName|m\.podCode/);
});

// ── B9. Look ───────────────────────────────────────────────────────────────────────────────
test('B9: full-width dark navy header band, dark VGM container panel, EGM tiles, dark table header and total rows', () => {
  const parts = read('../components/common/prints/ManifestParts.tsx');
  assert.match(parts, /data-doc="header-band"[^>]*className="doc-navy/);
  const css = read('../index.css');
  assert.match(css, /\.doc-navy\b/);
  assert.match(css, /manifest-doc/);
  assert.match(css, /padding:\s*0\s*!important/, 'the sheet has no padding so the band is full width');
  // The prints never use the utility classes the light theme remaps to a light colour
  for (const f of ['VgmPrint', 'EgmPrint', 'IgmPrint', 'ManifestParts']) {
    const s = read(`../components/common/prints/${f}.tsx`);
    assert.doesNotMatch(s, /bg-\[#0A1628\]|bg-\[#0F1E36\]|bg-\[#16263F\]/, `${f} uses doc-* classes, not remapped navy utilities`);
  }
  const vgm = read('../components/common/prints/VgmPrint.tsx');
  assert.match(vgm, /data-doc="container-panel"/);
  assert.match(vgm, /doc-navy/);
  const egmP = read('../components/common/prints/EgmPrint.tsx');
  assert.match(egmP, /data-doc="egm-tiles"/);
  assert.match(egmP, /doc-navy/);
  const modal = read('../components/common/PrintModal.tsx');
  assert.match(modal, /manifest-doc/);
});

// ── B10. Logo ──────────────────────────────────────────────────────────────────────────────
test('B10: uploaded logo shows in the header; no logo shows the company name only (no default MAPS mark)', () => {
  const withLogo = pm.buildVgmPrintModel({ containerNumber: 'MSKU2345619' }, ctx({ logoUrl: 'https://cdn.example/acme.png' }));
  assert.equal(withLogo.header.logoUrl, 'https://cdn.example/acme.png');
  assert.equal(withLogo.header.companyName, 'Acme Logistics');
  for (const build of [
    () => pm.buildVgmPrintModel({}, ctx()), () => pm.buildEgmPrintModel({}, ctx()), () => pm.buildIgmPrintModel({}, ctx()),
  ]) {
    const m: any = build();
    assert.equal(m.header.logoUrl, '', 'no logo -> nothing but the name');
    assert.equal(m.header.companyName, 'Acme Logistics');
    assert.doesNotMatch(JSON.stringify(m.header), /MAPS/);
  }
  const parts = read('../components/common/prints/ManifestParts.tsx');
  assert.match(parts, /header\.logoUrl \? \(/, 'the <img> is rendered only when a logo exists');
  assert.doesNotMatch(parts, /MAPS NVOCC|>\s*MAPS\s*</, 'no default MAPS mark in the print header');
  for (const f of ['VgmPrint', 'EgmPrint', 'IgmPrint']) {
    assert.doesNotMatch(read(`../components/common/prints/${f}.tsx`), /MAPS NVOCC|MAPS Freight Solutions/, f);
  }
  const settings = read('../pages/settings/SettingsPage.tsx');
  assert.doesNotMatch(settings, />\s*MAPS\s*<\/(span|div)>[\s\S]{0,40}MAPS NVOCC/, 'default MAPS / MAPS NVOCC mark removed from Branding');
  assert.match(settings, /No logo uploaded/);
});

// ── B11. Number series ─────────────────────────────────────────────────────────────────────
test('B11: a non-demo company never gets MAPS (or LANDO) in its document numbers', () => {
  assert.equal(md.resolveDocPrefix({ hblPrefix: 'MAPS' }, false), '', 'Mapstesting\'s old hblPrefix "MAPS" is not used');
  assert.equal(md.resolveDocPrefix({ docPrefix: 'MAPS', hblPrefix: 'MAPS' }, false), '');
  assert.equal(md.resolveDocPrefix({ docPrefix: 'LANDO' }, false), '');
  assert.equal(md.resolveDocPrefix({ docPrefix: 'mpt' }, false), 'MPT');
  assert.equal(md.resolveDocPrefix({ docPrefix: 'MPT', hblPrefix: 'MAPS' }, false), 'MPT');
  assert.equal(md.resolveDocPrefix({ hblPrefix: 'MAPS' }, true), 'MAPS', 'the demo company keeps MAPS');
  assert.equal(md.resolveDocPrefix({}, true), 'MAPS');

  const mapstesting = md.suggestDocPrefix('Mapstesting');
  assert.notEqual(mapstesting, 'MAPS');
  assert.notEqual(mapstesting, 'MAP', 'fix 4 (A4): MAP is reserved for the original MAPS company too');
  assert.equal(md.suggestDocPrefix('Acme Logistics Pvt Ltd'), 'AL');
  assert.equal(md.suggestDocPrefix('Zenith'), 'ZENI');
  assert.notEqual(inv.derivePrefixFromName('Mapstesting'), 'MAP');
  assert.notEqual(inv.derivePrefixFromName('Mapstesting'), 'MAPS');
  assert.notEqual(inv.derivePrefixFromName('Maps Freight'), 'MAPS');

  assert.equal(md.cleanDocPrefixInput('maps', false), '', 'a non-demo company cannot type MAPS');
  assert.equal(md.cleanDocPrefixInput('lando', false), '');
  assert.equal(md.cleanDocPrefixInput('a', false), '');
  assert.equal(md.cleanDocPrefixInput(' mpt-1 ', false), 'MPT1');
  assert.equal(md.cleanDocPrefixInput('maps', true), 'MAPS');
});

test('B11: VGM, EGM and IGM numbers use the company\'s own prefix; without one the print asks for it', () => {
  const c = ctx({ docPrefix: 'MPT', seqs: { VGM: 1, EGM: 4, IGM: 12 } });
  // Fix 11 B6: a record with no saved number prints "Not numbered" (a number is never made up at print time);
  // an old record that saved its serial still prints that serial with the company prefix.
  assert.equal(pm.buildVgmPrintModel({}, c).vgmNumber, 'Not numbered');
  assert.equal(pm.buildEgmPrintModel({ egmSerial: 4 }, c).egmNumber, 'MPT/EGM/26-27/0004');
  assert.equal(pm.buildIgmPrintModel({ igmSerial: 12 }, c).igmNumber, 'MPT/IGM/26-27/0012');
  for (const m of [pm.buildVgmPrintModel({}, ctx({ docPrefix: '' })), pm.buildEgmPrintModel({}, ctx({ docPrefix: '' })), pm.buildIgmPrintModel({}, ctx({ docPrefix: '' }))] as any[]) {
    assert.equal(m.prefixMissing, true);
    assert.doesNotMatch(m.vgmNumber || m.egmNumber || m.igmNumber, /MAPS/);
  }
  assert.equal(mn.buildManifestNumber('VGM', 'MPT', 1, { fy: '26-27' }), 'MPT/VGM/26-27/0001');
  // An explicit number saved on the record is kept
  assert.equal(pm.buildVgmPrintModel({ vgmNumber: 'ACM/VGM/26-27/0009' }, c).vgmNumber, 'ACM/VGM/26-27/0009');

  const modal = read('../components/common/PrintModal.tsx');
  assert.match(modal, /resolveDocPrefix\(numberingConfig, isDemoCompany\)|resolveDocPrefix\(/);
  assert.match(modal, /needsDocPrefix/);
  assert.match(modal, /suggestDocPrefix/);
  assert.doesNotMatch(modal, /'MAPS\/(MCI|CN|DN|INV)\//, 'hard-coded MAPS numbers removed from the other documents');
  const settings = read('../pages/settings/SettingsPage.tsx');
  assert.match(settings, /Document Prefix/);
  assert.match(settings, /docPrefix/);
  assert.match(settings, /suggestDocPrefix|Use suggestion/);
  const types = read('../types/index.ts');
  assert.match(types, /docPrefix\?: string/);
  const ctxSrc = read('../context/AppContext.tsx');
  assert.match(ctxSrc, /isReservedDemoPrefix/, 'ensureNumberingPrefix rejects reserved prefixes');
});

// ── B12. Missing fields ────────────────────────────────────────────────────────────────────
test('B12: EGM Box 2 IMO and flag, Size column, Box 13 CB licence come from the records, blank when unknown', () => {
  const unknown = pm.buildEgmPrintModel({ vesselName: 'MSC JADE', lines: [] }, ctx());
  assert.equal(unknown.imoNumber, '');
  assert.equal(unknown.flag, '');
  assert.equal(unknown.chaLicense, '');
  const known = pm.buildEgmPrintModel({ vesselName: 'MSC JADE', imoNumber: '9704611', flag: 'Panama', lines: [] }, ctx({ firm: firm({ customsBrokerLicence: '11/CB/MUN/2024' }) }));
  assert.equal(known.imoNumber, '9704611');
  assert.equal(known.flag, 'Panama');
  assert.equal(known.chaLicense, '11/CB/MUN/2024');
  const egmSrc = read('../components/common/prints/EgmPrint.tsx');
  assert.match(egmSrc, />\s*Size\s*</);
  assert.match(egmSrc, /m\.imoNumber/);
  assert.match(egmSrc, /m\.flag/);
  assert.match(egmSrc, /CB Licen/i);
  const settings = read('../pages/settings/SettingsPage.tsx');
  assert.match(settings, /customsBrokerLicence/);
  assert.match(settings, /vgmOfficerName/);
  const page = read('../pages/manifests/ExportManifestPage.tsx');
  assert.match(page, /customsBrokerLicence/);
});

test('B12: VGM Box 4 IMO, Box 6 named VGM officer, Box 9 DG approval no. and validity', () => {
  const unknown = pm.buildVgmPrintModel({ containerNumber: 'MSKU2345619' }, ctx());
  assert.deepEqual([unknown.imoNumber, unknown.officerName, unknown.dgApprovalNo, unknown.dgApprovalValidTill], ['', '', '', '']);
  const known = pm.buildVgmPrintModel({
    containerNumber: 'MSKU2345619', imoNumber: '9704611', dgApprovalNo: 'VGM/GJ/2024/0817', dgApprovalValidTill: '31-Aug-2027',
  }, ctx({ firm: firm({ vgmOfficerName: 'Capt. R. Menon', vgmOfficerDesignation: 'DG-Approved VGM Officer' }) }));
  assert.equal(known.imoNumber, '9704611');
  assert.equal(known.officerName, 'Capt. R. Menon');
  assert.equal(known.officerDesignation, 'DG-Approved VGM Officer');
  assert.equal(known.dgApprovalNo, 'VGM/GJ/2024/0817');
  assert.equal(known.dgApprovalValidTill, '31-Aug-2027');
  const onRecord = pm.buildVgmPrintModel({ containerNumber: 'X', vgmOfficerName: 'Record Person' }, ctx({ firm: firm({ vgmOfficerName: 'Firm Person' }) }));
  assert.equal(onRecord.officerName, 'Firm Person', 'P7: the authorised officer comes from Settings first');
  const onlyRecord = pm.buildVgmPrintModel({ containerNumber: 'X', vgmOfficerName: 'Record Person' }, ctx());
  assert.equal(onlyRecord.officerName, 'Record Person', 'with nothing in Settings the typed name still prints');
  const vgmSrc = read('../components/common/prints/VgmPrint.tsx');
  assert.match(vgmSrc, /m\.imoNumber/);
  assert.match(vgmSrc, /m\.officerName/);
  assert.match(vgmSrc, /m\.dgApprovalNo/);
  assert.match(vgmSrc, /m\.dgApprovalValidTill/);
  const ship = read('../pages/shipments/CreateShipmentModal.tsx');
  assert.match(ship, /dgApprovalNo/);
  assert.match(ship, /dgApprovalValidTill/);
  const hub = read('../pages/sailing-hub/SailingHubPage.tsx');
  assert.match(hub, /Vessel IMO No\./, 'the vessel IMO / flag can be entered on the sailing');
  assert.match(hub, /imoNumber: imoNumber/);
  const vgmPage = read('../pages/vgm/VgmPage.tsx');
  assert.match(vgmPage, /imoNumber/);
  assert.match(vgmPage, /dgApprovalNo/);
});

// ── B13. EGM PDF Preview ───────────────────────────────────────────────────────────────────
test('B13: the PDF is cut into real A4 pages (aspect kept, row boundaries) and the preview shows those pages', () => {
  // A4 width 210 mm, 289 mm of content per page (8 mm footer band). Sheet 1000 px wide -> 1376 px content per page.
  const one = pp.planPdfPages({ canvasWidthPx: 1000, canvasHeightPx: 1200, pageWidthMm: 210, contentHeightMm: 289 });
  assert.equal(one.length, 1, 'a short sheet is one page (no stretching to fill A4)');
  assert.deepEqual(one[0], { startPx: 0, endPx: 1200 });

  const heightPx = 3000;
  const rows = [700, 1300, 1370, 2000, 2700];
  const many = pp.planPdfPages({ canvasWidthPx: 1000, canvasHeightPx: heightPx, pageWidthMm: 210, contentHeightMm: 289, breakCandidatesPx: rows });
  assert.ok(many.length >= 3);
  assert.equal(many[0].startPx, 0);
  assert.equal(many[many.length - 1].endPx, heightPx);
  for (let i = 1; i < many.length; i++) assert.equal(many[i].startPx, many[i - 1].endPx, 'pages are contiguous, nothing lost');
  assert.equal(many[0].endPx, 1370, 'the cut lands on the last row boundary that still fits the page');
  for (const p of many) assert.ok(p.endPx - p.startPx <= 1377, 'no page is taller than A4');
  assert.ok(pp.sliceHeightMm(many[0], 1000, 210) <= 289.1);
  // No row boundary available -> hard cut, still terminates
  const hard = pp.planPdfPages({ canvasWidthPx: 1000, canvasHeightPx: 5000, pageWidthMm: 210, contentHeightMm: 289 });
  assert.equal(hard.length, 4);

  const modal = read('../components/common/PrintModal.tsx');
  assert.match(modal, /buildManifestPdf/);
  assert.match(modal, /planPdfPages/);
  assert.match(modal, /data-testid="pdf-preview-page"/, 'the preview shows the PDF pages as images, not a plug-in iframe');
  assert.match(modal, /setPdfPages\(/);
  assert.match(modal, /previewFailed/, 'a failed render says so instead of a blank pane');
  assert.match(modal, /activePrintDoc\?\.data, docPrefix/, 'the PDF is rebuilt when the EGM data changes');
  assert.match(modal, /PAGE \$\{i \+ 1\} \/ \$\{pages\.length\}/, 'each page gets its own page number');
  const parts = read('../components/common/prints/ManifestParts.tsx');
  assert.match(parts, /data-doc-footer/);
});

// ── B14. Weighbridge ───────────────────────────────────────────────────────────────────────
test('B14: the VGM weighbridge name comes from the record only (no default)', () => {
  const none = pm.buildVgmPrintModel({ containerNumber: 'MSKU2345619', method: 'METHOD_1' }, ctx());
  assert.equal(none.weighbridgeName, '');
  const rec = pm.buildVgmPrintModel({ containerNumber: 'MSKU2345619', weighbridgeName: 'Kandla Weighbridge #2' }, ctx());
  assert.equal(rec.weighbridgeName, 'Kandla Weighbridge #2');
  for (const f of ['../components/common/prints/VgmPrint.tsx', '../lib/manifestPrintModels.ts']) {
    assert.doesNotMatch(read(f), /Mundra Port Weighbridge/, f);
  }
  const page = read('../pages/vgm/VgmPage.tsx');
  assert.match(page, /wbName: demoSample\('APSEZ Container Terminal Weighbridge #04, Mundra', ''\)/, 'only the demo company gets a sample name');
});

// ── Housekeeping ───────────────────────────────────────────────────────────────────────────
test('migration and edge function are in the repo for the PR description', () => {
  assert.ok(existsSync(new URL('../../supabase/migrations/20261216000001_round11_fix1_trusted_identity.sql', import.meta.url)));
  assert.ok(existsSync(new URL('../../supabase/functions/admin-users/index.ts', import.meta.url)));
  const migs = readdirSync(new URL('../../supabase/migrations/', import.meta.url)).filter(f => f.endsWith('.sql')).sort();
  assert.ok(migs.includes('20261216000001_round11_fix1_trusted_identity.sql'));
  assert.ok(migs[migs.length - 1] >= '20261216000001_round11_fix1_trusted_identity.sql', 'newer migrations run after the fix 1 file');
});
