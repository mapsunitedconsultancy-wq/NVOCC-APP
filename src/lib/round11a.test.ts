/**
 * Round 11a: users, roles and logins.
 *
 * Covers the pure rules (form validation, role guards, last-Super-Admin protection, payload builders) and
 * checks the wiring in the source files: logins are created server-side with the service-role key (never in
 * the browser), passwords are shown once and never stored in plain text, a non-Super-Admin can only request a
 * user (routed to Approvals), and Operations still cannot waive the DO gates.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');

const ua = await import('./userAdmin.ts');
const doRelease = await import('./doRelease.ts');

// ── 1. Who may do what ──────────────────────────────────────────────────────────────────────
test('item 1/5: only a Super Admin manages users; staff (not customer) may only request', () => {
  assert.equal(ua.canManageUsers('super_admin'), true);
  for (const r of ['operations', 'finance', 'sales', 'customer']) {
    assert.equal(ua.canManageUsers(r), false);
  }
  assert.equal(ua.canRequestNewUser('operations'), true);
  assert.equal(ua.canRequestNewUser('finance'), true);
  assert.equal(ua.canRequestNewUser('sales'), true);
  assert.equal(ua.canRequestNewUser('super_admin'), false); // Super Admin adds directly
  assert.equal(ua.canRequestNewUser('customer'), false);    // external customers cannot request
});

// ── 2. Form validation ──────────────────────────────────────────────────────────────────────
test('item 1: Add User needs name, valid email, role, branch and a password', () => {
  const ok = ua.validateNewUserForm(
    { name: 'Priya Nair', email: 'priya@acme.co', role: 'operations', branch: 'Head Office', password: 'Str0ng#Pass' },
    { requirePassword: true }
  );
  assert.equal(ok.valid, true);
  assert.equal(ok.errors.length, 0);

  const noPw = ua.validateNewUserForm(
    { name: 'Priya Nair', email: 'priya@acme.co', role: 'operations', branch: 'Head Office' },
    { requirePassword: true }
  );
  assert.equal(noPw.valid, false);

  const bad = ua.validateNewUserForm(
    { name: '', email: 'not-an-email', role: 'nonsense' as any, branch: '' },
    { requirePassword: false }
  );
  assert.equal(bad.valid, false);
  assert.ok(bad.errors.length >= 3);
});

test('item 5: Request New User needs the same fields EXCEPT a password', () => {
  const ok = ua.validateNewUserForm(
    { name: 'Ravi Kumar', email: 'ravi@acme.co', role: 'finance', branch: 'Mumbai' },
    { requirePassword: false }
  );
  assert.equal(ok.valid, true);
});

test('item 1: contact number is optional but validated when present', () => {
  const blank = ua.validateNewUserForm(
    { name: 'A B', email: 'a@b.co', role: 'sales', branch: 'HO', password: 'abcd1234' },
    { requirePassword: true }
  );
  assert.equal(blank.valid, true);
  const badPhone = ua.validateNewUserForm(
    { name: 'A B', email: 'a@b.co', role: 'sales', branch: 'HO', phone: '12', password: 'abcd1234' },
    { requirePassword: true }
  );
  assert.equal(badPhone.valid, false);
});

test('item 4: a password must be at least 8 characters', () => {
  assert.equal(ua.validatePassword('short').isValid, false);
  assert.equal(ua.validatePassword('longenough1').isValid, true);
  assert.equal(ua.PASSWORD_MIN_LENGTH, 8);
});

// ── 3. Last-Super-Admin protection ──────────────────────────────────────────────────────────
const company = [
  { id: 'a', role: 'super_admin', status: 'active' as const },
  { id: 'b', role: 'operations', status: 'active' as const },
  { id: 'c', role: 'finance', status: 'inactive' as const },
];

test('item 3: cannot deactivate or demote the last active Super Admin (themselves included)', () => {
  assert.equal(ua.isLastSuperAdmin(company, 'a'), true);
  assert.equal(ua.canDeactivateUser(company, 'a').allowed, false);
  assert.equal(ua.canChangeRole(company, 'a', 'operations').allowed, false);
  // A non-super-admin can always be deactivated / have its role changed.
  assert.equal(ua.canDeactivateUser(company, 'b').allowed, true);
  assert.equal(ua.canChangeRole(company, 'b', 'finance').allowed, true);
});

test('item 3: with a second active Super Admin, either one may be demoted / deactivated', () => {
  const two = [
    { id: 'a', role: 'super_admin', status: 'active' as const },
    { id: 'd', role: 'super_admin', status: 'active' as const },
  ];
  assert.equal(ua.isLastSuperAdmin(two, 'a'), false);
  assert.equal(ua.canDeactivateUser(two, 'a').allowed, true);
  assert.equal(ua.canChangeRole(two, 'a', 'operations').allowed, true);
});

test('item 3: a deactivated user cannot log in', () => {
  assert.equal(ua.canUserLogin({ status: 'active' }), true);
  assert.equal(ua.canUserLogin({ status: 'inactive' }), false);
  assert.equal(ua.canUserLogin(undefined), false);
});

// ── 4. Payload builders: link to the SAME company, no MAPS/demo values ───────────────────────
test('item 1/2: the create payload carries no company id and no service key (server derives the company)', () => {
  const p = ua.buildAdminCreatePayload({
    name: 'Neha Shah', email: 'NEHA@ACME.CO', role: 'finance', branch: 'Surat', password: 'Secret12', phone: '+91 98250 11111',
  });
  assert.equal(p.action, 'create');
  assert.equal(p.email, 'neha@acme.co');
  assert.equal(p.role, 'finance');
  assert.equal(p.branch, 'Surat');
  assert.equal(p.title, 'Finance'); // default title for role, no MAPS wording
  assert.ok(!('tenantId' in p));
  assert.ok(!('company' in p));
  assert.ok(!('serviceKey' in p));
  // No MAPS / demo leakage in any default.
  const blob = JSON.stringify(p);
  assert.doesNotMatch(blob, /MAPS|LANDO|Mundra|INMUN1|Krishna Ceramics/i);
});

test('item 5: a USER_REQUEST is routed to the Super Admin, carries the fields and no password', () => {
  const approval = ua.buildUserRequestApproval(
    { name: 'Sunil Rao', email: 'sunil@acme.co', role: 'operations', branch: 'Chennai' },
    'Priya Nair (finance)'
  );
  assert.equal(approval.entityType, 'USER_REQUEST');
  assert.equal(approval.requiredRole, 'super_admin');
  assert.equal(approval.requestedUser.email, 'sunil@acme.co');
  assert.equal(approval.requestedUser.role, 'operations');
  assert.equal(approval.requestedBy, 'Priya Nair (finance)');
  // The request carries NO password value — the Super Admin sets it on approval.
  assert.equal((approval.requestedUser as any).password, undefined);
  assert.ok(!Object.prototype.hasOwnProperty.call(approval, 'password'));
});

test('item 5: an approved request becomes an add-user form with the Super Admin password', () => {
  const form = ua.userRequestToForm(
    { name: 'Sunil Rao', email: 'sunil@acme.co', role: 'operations', branch: 'Chennai' },
    'Chosen#Pass1'
  );
  assert.equal(form.password, 'Chosen#Pass1');
  assert.equal(form.email, 'sunil@acme.co');
  const v = ua.validateNewUserForm(form, { requirePassword: true });
  assert.equal(v.valid, true);
});

test('item 1: default titles/departments never use MAPS/demo wording', () => {
  for (const r of ['super_admin', 'operations', 'finance', 'sales', 'customer']) {
    assert.doesNotMatch(ua.defaultTitleForRole(r), /MAPS|Mundra|Krishna/i);
    assert.doesNotMatch(ua.defaultDepartmentForRole(r), /MAPS|Mundra|Krishna/i);
  }
});

// ── 5. DO override (item 6) still Finance / Super Admin only ──────────────────────────────────
test('item 6: Operations cannot waive the DO gates; Finance and Super Admin can', () => {
  assert.equal(doRelease.canWaiveDoGate('operations'), false);
  assert.equal(doRelease.canWaiveDoGate('sales'), false);
  assert.equal(doRelease.canWaiveDoGate('customer'), false);
  assert.equal(doRelease.canWaiveDoGate('finance'), true);
  assert.equal(doRelease.canWaiveDoGate('super_admin'), true);
});

// ── 6. Wiring: the service-role key stays server-side ────────────────────────────────────────
test('item 1: the Edge Function uses the service-role key and the admin API, and checks Super Admin', () => {
  const fn = read('../../supabase/functions/admin-users/index.ts');
  assert.match(fn, /SUPABASE_SERVICE_ROLE_KEY/);
  assert.match(fn, /auth\.admin\.createUser/);
  assert.match(fn, /callerRole !== 'super_admin'/);
  // A deactivated user is banned so they cannot sign in.
  assert.match(fn, /ban_duration/);
  // Same-company isolation for every target.
  assert.match(fn, /belongs to another company/);
});

test('item 1: the browser admin client never holds the service-role key', () => {
  const svc = read('../services/adminUserService.ts');
  assert.doesNotMatch(svc, /SERVICE_ROLE|service_role|SERVICE_KEY/);
  assert.match(svc, /Authorization/);
  assert.match(svc, /admin-users/);
});

test('item 2/4: the Settings screen creates real logins and reveals the password once', () => {
  const page = read('../pages/settings/SettingsPage.tsx');
  assert.match(page, /createUserWithLogin/);
  assert.match(page, /PasswordRevealModal/);
  assert.match(page, /Request New User/); // the non-Super-Admin button label
  assert.match(page, /requestNewUser/);
  // The reveal modal copies and does not persist the password.
  const modal = read('../components/common/PasswordRevealModal.tsx');
  assert.match(modal, /copyText\(password\)/); // Fix 14 S9: the one copy function, which says when the browser refused
  assert.match(modal, /Shown once/i);
});

test('item 3/5: AppContext guards and logs every user action', () => {
  const ctx = read('../context/AppContext.tsx');
  assert.match(ctx, /createUserWithLogin/);
  assert.match(ctx, /resetUserPassword/);
  assert.match(ctx, /setUserActive/);
  assert.match(ctx, /approveUserRequest/);
  assert.match(ctx, /canDeactivateUser/);
  assert.match(ctx, /canChangeRole/);
  // Audit entries for the key actions.
  assert.match(ctx, /Created User Login/);
  assert.match(ctx, /Deactivated User/);
  assert.match(ctx, /Reset User Password/);
  assert.match(ctx, /Requested New User/);
});
