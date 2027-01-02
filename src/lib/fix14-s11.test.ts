/**
 * Fix 14 S11: roles. The table below is written out by hand (what each role SHOULD open and do); the app must answer
 * exactly that, and the menu, phone menu, header, pages, Ask and the save functions must all ask the same question.
 * `--table` prints the matrix for docs/fix14-sync-map.md.
 * Run: npx tsx src/lib/fix14-s11.test.ts
 */
import { readFileSync, readdirSync } from 'node:fs';
import { can, canAccessModule, canEditModule, canOpenApprovals, canViewFinancialMetrics, getDefaultViewForRole, isCustomerLogin, setCustomRoleRegistry, PERMISSION_ACTIONS, PERMISSION_ACTION_LABELS } from '../utils/rbac';
import { chipsFor, mayAsk } from './askTools'; import { ASK_TOOLS } from '../../supabase/functions/_shared/askTools';
import { targetAfterSignIn } from './signInLanding';
let passed = 0; let failed = 0;
const ok = (name: string, cond: unknown, extra?: unknown) => { if (cond) { passed++; console.log(`ok - ${name}`); } else { failed++; console.log(`not ok - ${name}${extra !== undefined ? ` :: ${JSON.stringify(extra)}` : ''}`); } };
const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8').replace(/\r\n/g, '\n');

setCustomRoleRegistry([{ id: 'custom_night_desk', name: 'Night desk', view: ['dashboard', 'shipments', 'container_control', 'invoicing'], edit: ['shipments'], actions: ['do.release', 'finance.view'] }]);
const ROLES = ['super_admin', 'operations', 'finance', 'sales', 'custom_night_desk', 'customer'] as const;
const NAME: Record<string, string> = { super_admin: 'Super Admin', operations: 'Ops', finance: 'Finance', sales: 'Sales', custom_night_desk: 'Custom (Night desk)', customer: 'Customer' };
// S = Super Admin, O = Ops, F = Finance, L = Sales, N = the custom role above, C = Customer
const MODULES: Record<string, string> = {
  dashboard: 'SOFLN', sailing_hub: 'SO', shipments: 'SOLN', shipping_instructions: 'SOL', hbl: 'SO', mbl: 'SO', delivery_orders: 'SOF', consolidation: 'SO', export_manifest: 'SO', import_manifest: 'SO', arrival_notices: 'SOF', tdr: 'SO', cargo_manifest: 'SO', cha_tracker: 'SO', dangerous_goods: 'SO', vgm: 'SO', container_control: 'SOFN', trucking_jobs: 'SO',
  quotation_pipeline: 'SL', invoicing: 'SFN', payables: 'SF', agent_accounting: 'SF', crm: 'SFL', vault: 'SOF', communication: 'SOL', reports: 'SF', intelligence: 'S', settings: 'S', customer_portal: 'SC', tracking_hub: 'SOLC',
  // Fix 15b O1: the Owner screen follows finance.view (the Night desk custom role has it)
  owner: 'SFN',
  // Fix 16 1.2: the Tariff (read by Ops and Sales; kept by tariff.edit)
  tariff: 'SOFL',
  rate_requests: 'SOFL',
};
const ACTIONS: Record<string, string> = {
  'hbl.issueFinal': 'SO', 'hbl.amend': 'SO', 'hbl.cancel': 'SO', 'mbl.edit': 'SO', 'mbl.cancel': 'SO', 'do.release': 'SON', 'do.waiveGate': 'SF', 'invoice.issue': 'SF', 'invoice.cancel': 'SF', 'invoice.recordPayment': 'SF', 'invoice.reversePayment': 'SF', 'creditNote.create': 'SF', 'vendorBill.pay': 'SF', 'vendorBill.delete': 'SF', 'party.archive': 'S', 'agent.settle': 'SF', 'approval.decide': 'S', 'dd.createInvoice': 'SF', 'doc.delete': 'SO', 'templates.edit': 'SO', 'settings.edit': 'S', 'users.manage': 'S', 'data.wipe': 'S', 'exchangeRate.edit': 'SF', 'slot.edit': 'SOF', 'tally.edit': 'SF', 'data.import': 'SOF', 'job.status.revert': 'SO', 'job.status.override': 'S', 'mbl.override': 'S', 'vgm.edit': 'SO', 'do.extend': 'SF', 'vendorBill.approve': 'SF', 'credit.release': 'SF', 'invoice.overbill': 'S', 'finance.view': 'SFN', 'contacts.viewFull': 'SO', 'creditNote.large': 'S', 'manifest.override': 'S', 'hbl.amendReleased': 'S', 'job.delete': 'S', 'quote.backdate': 'S',
  // Fix 16
  'tariff.edit': 'SF',
  'rates.approve': 'S',
};
const LETTER: Record<string, string> = { super_admin: 'S', operations: 'O', finance: 'F', sales: 'L', custom_night_desk: 'N', customer: 'C' };
const tick = (cell: string, r: string) => cell.includes(LETTER[r]);

const app = read('../App.tsx'); const side = read('../components/layout/Sidebar.tsx'); const phone = read('../components/layout/MobileBottomNav.tsx'); const head = read('../components/layout/Header.tsx'); const ctx = read('../context/AppContext.tsx');
const appViews = [...new Set([...app.matchAll(/effectiveView === '(\w+)'/g)].map(m => m[1]))].filter(v => v !== 'not_found');
const sideIds = [...(/canAccessModule\(currentUser\?\.role, 'dashboard'\) && \(/.test(side) ? ['dashboard'] : []), ...(/canAccessModule\(currentUser\?\.role, 'owner'\) && \(/.test(side) ? ['owner'] : []), ...[...side.matchAll(/^\s+id: '(\w+)',\n\s+label:/gm)].map(m => m[1])];
ok('the table covers every page of the app', JSON.stringify([...appViews].sort()) === JSON.stringify(Object.keys(MODULES).sort()), { app: appViews.filter(v => !MODULES[v]), table: Object.keys(MODULES).filter(v => !appViews.includes(v)) });
ok('the menu has every page of the app', Object.keys(MODULES).every(v => sideIds.includes(v)) && sideIds.every(v => MODULES[v]), { missing: Object.keys(MODULES).filter(v => !sideIds.includes(v)), extra: sideIds.filter(v => !MODULES[v]) });
ok('the table covers every permission', JSON.stringify([...PERMISSION_ACTIONS].sort()) === JSON.stringify(Object.keys(ACTIONS).sort()), { missing: PERMISSION_ACTIONS.filter(a => !(a in ACTIONS)), extra: Object.keys(ACTIONS).filter(a => !PERMISSION_ACTIONS.includes(a as any)) });
ok('every permission has a name a person can read', PERMISSION_ACTIONS.every(a => (PERMISSION_ACTION_LABELS as any)[a]));
for (const r of ROLES) {
  const badM = Object.keys(MODULES).filter(m => canAccessModule(r, m) !== tick(MODULES[m], r)); ok(`${NAME[r]}: opens exactly the pages in the table`, badM.length === 0, badM);
  const badA = Object.keys(ACTIONS).filter(a => can({ role: r }, a as any) !== tick(ACTIONS[a], r)); ok(`${NAME[r]}: may do exactly the actions in the table`, badA.length === 0, badA);
  ok(`${NAME[r]}: the first page after sign-in is one it may open`, canAccessModule(r, getDefaultViewForRole(r)), getDefaultViewForRole(r));
}
for (const r of ['', undefined, 'boss', 'custom_gone', 'SUPER_ADMIN']) ok(`unknown role ${JSON.stringify(r)}: opens no company page and may do nothing`, Object.keys(MODULES).every(m => !canAccessModule(r as any, m)) && PERMISSION_ACTIONS.every(a => !can({ role: r } as any, a)));

// a customer login: the portal only
ok('Customer: lands on the portal, whatever address was typed', getDefaultViewForRole('customer') === 'customer_portal' && ['invoicing', 'settings', 'dashboard', 'shipments', 'reports'].every(v => targetAfterSignIn(JSON.stringify({ view: v, param: 'J1' }), 'customer').view === 'customer_portal'));
ok('Customer: no permission, no approvals, no margins, no Ask', PERMISSION_ACTIONS.every(a => !can({ role: 'customer' }, a)) && !canOpenApprovals({ role: 'customer' }) && !canViewFinancialMetrics('customer' as any) && chipsFor({ role: 'customer' }).length === 0 && ASK_TOOLS.every(t => !mayAsk({ role: 'customer' }, t as any)) && isCustomerLogin('customer'));
ok('Sales and Ops: no buy prices or margins', !canViewFinancialMetrics('sales' as any) && !canViewFinancialMetrics('operations' as any) && canViewFinancialMetrics('finance' as any) && canViewFinancialMetrics('super_admin' as any));
ok('a custom role edits only the pages ticked Edit', canEditModule('custom_night_desk', 'shipments') && !canEditModule('custom_night_desk', 'container_control') && !canEditModule('custom_night_desk', 'invoicing'));

// every place asks the same question
ok('pages: a page is shown only through canAccessModule', /const effectiveView = canAccessModule\(currentUser\?\.role, activeView\)/.test(app));
ok('menu and phone menu: filtered by canAccessModule', /if \(!canAccessModule\(activeRole, item\.id\)\) return false;/.test(side) && /\.filter\(tab => canAccessModule\(currentUser\?\.role, tab\.id\)\)/.test(phone));
for (const m of ['shipments', 'hbl', 'delivery_orders', 'invoicing']) ok(`header: the "new" button of ${m} follows the page right`, new RegExp(`canAccessModule\\(currentUser\\.role, '${m}'\\) && \\(`).test(head));
for (const r of ROLES) ok(`Ask: ${NAME[r]} gets only questions about pages it may open`, chipsFor({ role: r }).every(c => { const t = ASK_TOOLS.find(x => x.name === c.tool)!; return canAccessModule(r, (t as any).module) && (!(t as any).finance || can({ role: r }, 'finance.view')); }));

// the save functions check too, not only the button. Each action names the code that refuses it when saving.
const libs = readdirSync(new URL('.', import.meta.url)).filter(f => f.endsWith('.ts') && !f.includes('.test.')).map(f => [f, read(`./${f}`)] as const);
const VIEW_ONLY = new Set(['finance.view', 'contacts.viewFull']); // rights to see, nothing is saved
const BY_SERVER = new Set(['users.manage']); // the admin-users function decides (supabase/functions/admin-users)
for (const a of PERMISSION_ACTIONS) {
  if (VIEW_ONLY.has(a)) continue;
  if (BY_SERVER.has(a)) { ok(`${a}: decided on the server`, /super_admin/.test(read('../../supabase/functions/admin-users/index.ts'))); continue; }
  const direct = ctx.includes(`'${a}'`); const viaLib = libs.filter(([f, src]) => src.includes(`'${a}'`) && new RegExp(`from '\\.\\./lib/${f.replace(/\.ts$/, '')}'`).test(ctx)).map(([f]) => f);
  ok(`${a}: refused in the save function too`, direct || viaLib.length > 0, { direct, viaLib });
}

if (process.argv.includes('--table')) {
  const row = (label: string, cell: string) => `| ${label} | ${ROLES.map(r => (tick(cell, r) ? 'Yes' : '')).join(' | ')} |`;
  console.log(`\n| Page | ${ROLES.map(r => NAME[r]).join(' | ')} |\n|---|${ROLES.map(() => '---').join('|')}|\n${Object.entries(MODULES).map(([m, c]) => row(m, c)).join('\n')}\n\n| Action | ${ROLES.map(r => NAME[r]).join(' | ')} |\n|---|${ROLES.map(() => '---').join('|')}|\n${Object.entries(ACTIONS).map(([a, c]) => row((PERMISSION_ACTION_LABELS as any)[a] || a, c)).join('\n')}`);
}
console.log(`\n${passed} passed, ${failed} failed`); if (failed) process.exit(1);
