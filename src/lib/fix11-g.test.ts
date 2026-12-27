/**
 * Fix 11 Part G: roles (the app and the server agree; every limit goes through can(); disabled with the reason).
 * Run: npx tsx src/lib/fix11-g.test.ts   (prints one line per case, exits non-zero on a failure)
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { can, canOpenApprovals, canViewFinancialMetrics, cannotReason, permissionButtonProps, setCustomRoleRegistry, PERMISSION_ACTIONS, PERMISSION_ACTION_LABELS, FIXED_ROLE_ACTIONS } from '../utils/rbac';
import { canSeeFullContacts } from './waTemplates';
import { hblAmendRule } from './hblAmend';
import { canRequestNewUser } from './userAdmin';
import { invoiceCancelProblem, cancelBlockReason } from './invoiceRules';
import { setTestNow } from './time';

setTestNow(new Date('2026-12-20T10:00:00+05:30'));

let passed = 0;
let failed = 0;
const ok = (name: string, cond: unknown, extra?: unknown) => {
  if (cond) { passed++; console.log(`ok - ${name}`); }
  else { failed++; console.log(`not ok - ${name}${extra !== undefined ? ` :: ${JSON.stringify(extra)}` : ''}`); }
};
const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');

setCustomRoleRegistry([
  { id: 'custom_approvers', name: 'Approvers', view: ['dashboard'], edit: [], actions: ['approval.decide'] },
  { id: 'custom_desk', name: 'Desk', view: ['dashboard', 'hbl', 'delivery_orders', 'dangerous_goods', 'settings'], edit: ['hbl', 'delivery_orders', 'dangerous_goods'], actions: ['finance.view', 'contacts.viewFull', 'hbl.amendReleased', 'settings.edit'] },
  { id: 'custom_viewer', name: 'Viewer', view: ['dashboard'], edit: [], actions: [] },
]);

// ───────────────────────────── G1 ─────────────────────────────
{
  const newActions = ['job.status.revert', 'vgm.edit', 'do.extend', 'vendorBill.approve', 'credit.release'];
  ok('G1: the new action keys exist and have plain-English labels (the custom-role editor lists PERMISSION_ACTIONS)', newActions.every(a => (PERMISSION_ACTIONS as readonly string[]).includes(a) && Boolean((PERMISSION_ACTION_LABELS as any)[a])));
  ok('G1: defaults — Finance: vendorBill.approve, credit.release, do.extend; Operations: vgm.edit; Super Admin: all',
    ['vendorBill.approve', 'credit.release', 'do.extend'].every(a => FIXED_ROLE_ACTIONS.finance.includes(a as any)) && FIXED_ROLE_ACTIONS.operations.includes('vgm.edit') && PERMISSION_ACTIONS.every(a => can('super_admin', a)));
  ok('G1: settings.edit is Super Admin by default; Finance and Operations cannot change company settings', can('super_admin', 'settings.edit') && !can('finance', 'settings.edit') && !can('operations', 'settings.edit'));
  const ctx = read('../context/AppContext.tsx');
  const body = (start: string, end: string) => ctx.slice(ctx.indexOf(start), ctx.indexOf(end, ctx.indexOf(start) + start.length));
  ok('G1: updateFirmDetails checks settings.edit (banks included) in the data layer; Tally mapping alone needs tally.edit',
    /requirePermission\(action, 'FIRM'\)/.test(body('const updateFirmDetails = ', 'const prevFirm')) && /'tally\.edit' : 'settings\.edit'/.test(ctx));
  ok('G1: Charge Master add / update / delete check settings.edit', ['const addChargeMasterItem = ', 'const updateChargeMasterItem = ', 'const deleteChargeMasterItem = '].every(f => /requirePermission\('settings\.edit'/.test(body(f, 'showToast('))));
  ok('G1: updateNumberingConfig checks settings.edit', /requirePermission\('settings\.edit', 'Numbering'\)/.test(body('const updateNumberingConfig = ', 'setNumberingConfig(')));
  ok('G1: addMBL / updateMBL check mbl.edit', /requirePermission\('mbl\.edit'/.test(body('const addMBL = ', 'isSamePort')) && /requirePermission\('mbl\.edit'/.test(body('const updateMBL = ', 'isSamePort')));
  ok('G1: saveDdTariff checks settings.edit (not canManageUsers)', /requirePermission\('settings\.edit'/.test(body('const saveDdTariff = ', 'setDdTariffs(')) || /can\(currentUser, 'settings\.edit'\)/.test(body('const saveDdTariff = ', 'setDdTariffs(')));
  ok('G1: the data wipe checks data.wipe in the data layer', /requirePermission\('data\.wipe', 'TENANT'\)/.test(ctx));
  const settings = read('../pages/settings/SettingsPage.tsx');
  ok('G1: the wipe button is shown disabled with the reason (permissionButtonProps data.wipe), not hidden by role', /const wipeBtn = permissionButtonProps\(currentUser, 'data\.wipe'\)/.test(settings) && /\{\.\.\.wipeBtn\}/.test(settings) && !/currentUser\.role === 'super_admin'/.test(settings));
  ok('G1: the sign-up step is the only caller that skips the firm check (system)', /\}, \{ system: true \}\); \/\/ Fix 11 G1/.test(read('../pages/auth/RegisterPage.tsx')));
  ok('G1: a disabled button carries the reason', permissionButtonProps('operations', 'settings.edit').disabled && permissionButtonProps('operations', 'settings.edit').title === 'Needs Super Admin');
}

// ───────────────────────────── G2 ─────────────────────────────
{
  ok('G2: a custom role with "Approve / reject requests" ticked can open Approvals', canOpenApprovals('custom_approvers') && can('custom_approvers', 'approval.decide', { approverRole: 'operations' }));
  ok('G2: a custom role without it cannot; Sales cannot; Super Admin, Finance and Operations can', !canOpenApprovals('custom_viewer') && !canOpenApprovals('sales') && canOpenApprovals('super_admin') && canOpenApprovals('finance') && canOpenApprovals('operations'));
  const header = read('../components/layout/Header.tsx');
  ok('G2: the Approvals button uses canOpenApprovals and is disabled with the reason (no role names)', /disabled=\{!canOpenApprovals\(currentUser\)\}/.test(header) && !/currentUser\.role === 'super_admin' \|\| currentUser\.role === 'operations'/.test(header));
  ok('G2: cost / margin figures through can(finance.view): same people as before, plus a custom role that has it', canViewFinancialMetrics('super_admin') && canViewFinancialMetrics('finance') && !canViewFinancialMetrics('operations') && !canViewFinancialMetrics('sales') && canViewFinancialMetrics('custom_desk') && !canViewFinancialMetrics('custom_viewer'));
  ok('G2: full contacts through can(contacts.viewFull)', canSeeFullContacts('operations') && canSeeFullContacts('super_admin') && !canSeeFullContacts('finance') && canSeeFullContacts('custom_desk'));
  ok('G2: amending a released HBL through can(hbl.amendReleased)', hblAmendRule({ status: 'Surrendered' } as any, 'custom_desk').allowed && !hblAmendRule({ status: 'Surrendered' } as any, 'operations').allowed && hblAmendRule({ status: 'Surrendered' } as any, 'super_admin').allowed);
  ok('G2: a custom-role staff login can request a new user; a Customer or a user manager cannot', canRequestNewUser('custom_viewer') && canRequestNewUser('sales') && !canRequestNewUser('customer') && !canRequestNewUser('super_admin'));
  ok('G2: the cancel buttons use the invoice state only (no "super_admin" stand-in role)', !/cancelBlockReason\([^)]*'super_admin'\)/.test(read('../pages/invoicing/InvoicingPage.tsx')) && /invoiceCancelProblem\(inv\)/.test(read('../pages/invoicing/InvoicingPage.tsx')));
  ok('G2: a credited invoice cannot be cancelled (C8 status); role still checked by cancelBlockReason', invoiceCancelProblem({ status: 'Credited' }) !== null && invoiceCancelProblem({ status: 'Partly credited' }) !== null && invoiceCancelProblem({ status: 'Issued' }) === null && cancelBlockReason({ status: 'Issued' }, 'operations') !== null && cancelBlockReason({ status: 'Issued' }, 'finance') === null);
  ok('G2: credit note over ₹25,000, manifest override, job delete, ports and quote back-date use their own actions', can('super_admin', 'creditNote.large') && !can('finance', 'creditNote.large') && !can('operations', 'manifest.override') && !can('operations', 'job.delete') && !can('sales', 'quote.backdate'));
  const ctx = read('../context/AppContext.tsx');
  ok('G2: AppContext checks those with can() / requirePermission (no role names)', /!can\(currentUser, 'creditNote\.large'\)/.test(ctx) && /requirePermission\('manifest\.override'/.test(ctx) && /requirePermission\('job\.delete'/.test(ctx) && /!can\(currentUser, 'settings\.edit'\)/.test(ctx));

  // The whole app: no permission decided by a role name. Allowed lines are facts about a role, not permissions:
  // the rule table itself (rbac.ts), titles / labels per role, the roster role list, "is there an active Finance user"
  // (who a request goes to), and the demo company's role switcher.
  const ROOT = new URL('../', import.meta.url).pathname;
  const files: string[] = [];
  const walk = (d: string) => { for (const f of readdirSync(d)) { const p = join(d, f); if (statSync(p).isDirectory()) { if (f !== 'data') walk(p); } else if (/\.(ts|tsx)$/.test(f) && !/\.test\.ts$/.test(f)) files.push(p); } };
  walk(ROOT);
  const SKIP_FILES = /utils\/rbac\.ts$|services\/authService\.ts$|lib\/trustedIdentity\.ts$|lib\/userAdmin\.ts$/;
  const ALLOWED_LINE = /u\.role === 'finance' && u\.status === 'active'|currentUser\.role === r\.role|parsed\.role ===|MOCK_USERS\.find\(u => u\.role ===|users\.find\(u => u\.role === role\)|formatted\.role === 'super_admin' && localStorage\.getItem\('maps_demo_mode'\)|storedRole === 'super_admin'/;
  const hits: string[] = [];
  for (const f of files) {
    if (SKIP_FILES.test(f)) continue;
    readFileSync(f, 'utf8').split('\n').forEach((line, i) => {
      if (/^\s*(\/\/|\*)/.test(line)) return;
      if (/role\s*(===|!==)\s*'(super_admin|operations|finance|sales|customer)'|'(super_admin|operations|finance|sales)'\]\.includes\(|\[\s*'super_admin'\s*,\s*'(operations|finance)'\s*\]\.includes/.test(line) && !ALLOWED_LINE.test(line)) {
        hits.push(`${f.replace(ROOT, '')}:${i + 1}`);
      }
    });
  }
  ok('G2: no role-name permission check left anywhere in src (only facts like "is there an active Finance user")', hits.length === 0, hits);
}

// ───────────────────────────── G3 ─────────────────────────────
{
  const fx = read('../pages/settings/ExchangeRatesPanel.tsx');
  ok('G3: "Copy latest rates to today" is shown disabled with the reason (not hidden)', /\{\.\.\.permissionButtonProps\(currentUser, 'exchangeRate\.edit'\)\}/.test(fx) && !/\{canEdit && \(\s*<button/.test(fx));
  const cm = read('../pages/manifests/CargoManifestPage.tsx');
  ok('G3: the Cargo Manifest override button is shown disabled with the reason', /\{\.\.\.permissionButtonProps\(currentUser, 'manifest\.override'\)\}/.test(cm) && !/\{meta && isSuperAdmin && \(/.test(cm));
  const sp = read('../pages/shipments/ShipmentsPage.tsx');
  ok('G3: the job delete button is shown to everyone, disabled with the role or linked-record reason', /cannotReason\(currentUser, 'job\.delete'\) \|\| shipmentDeleteBlockReason/.test(sp) && !/currentUser\.role === 'super_admin' && \(\(\) =>/.test(sp));
  const dg = read('../pages/transport/DangerousGoodsPage.tsx');
  ok('G3: the DG line-approval button is disabled with the reason for a role that cannot edit DG', /disabled=\{!canEditModule\(currentUser\.role, 'dangerous_goods'\)\}/.test(dg));
  const settings = read('../pages/settings/SettingsPage.tsx');
  ok('G3: GST defaults approve / revert are shown disabled with the reason', (settings.match(/permissionButtonProps\(currentUser, 'settings\.edit'\)/g) || []).length >= 2);
  ok('G3: the reason text says which role is needed', cannotReason('sales', 'vendorBill.approve') === 'Needs Finance or Super Admin');
}

// ───────────────────────────── G4 ─────────────────────────────
{
  ok('G4: a Customer login has no staff action at all', PERMISSION_ACTIONS.every(a => !can('customer', a)) && !canOpenApprovals('customer'));
  const portal = read('../services/customerPortalService.ts');
  ok('G4: a Customer upload goes through the portal function (Storage is closed to Customers in the database)', /callPortal\('upload_url'/.test(portal) && /callPortal\('submit_document'/.test(portal));
  const header = read('../components/layout/Header.tsx');
  ok('G4: the Approvals button is not offered on a Customer login', /onOpenApprovals && !isCustomerLogin\(currentUser\)/.test(header));
  const sql = read('../../supabase/migrations/20261227000001_fix11.sql');
  ok('G4: the database keeps a Customer to its own users row (name only) and out of parties, audit and files', /fix11_customer_own_user_row/.test(sql) && /fix11_customer_users_update_guard/.test(sql));
}

setTestNow(null);
console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
