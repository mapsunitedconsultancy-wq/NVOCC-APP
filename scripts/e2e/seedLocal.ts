/**
 * Fix 14 T2-T6: puts made-up companies into a LOCAL Supabase on this computer. Refuses any other address.
 *   LOCAL_ANON=... LOCAL_SERVICE=... npx tsx scripts/e2e/seedLocal.ts small|big|xl|sparse|oldshape|fresh|empty <tag>
 * Prints one JSON line: { tenantId, password, logins: { super_admin, operations, finance, sales, custom, customer } }.
 */
import { createClient } from '@supabase/supabase-js';
import { fixtureCompany, SMALL, BIG, XL } from './fixtureCompany';
import { buildWorkspacePayload } from '../../src/lib/workspaceSync';

const url = process.env.LOCAL_URL || 'http://127.0.0.1:54321';
if (!/^http:\/\/(127\.0\.0\.1|localhost)[:/]/.test(url)) { console.error('Refused: made-up data is only ever put into a database on this computer.'); process.exit(2); }
const service = createClient(url, process.env.LOCAL_SERVICE || '', { auth: { persistSession: false, autoRefreshToken: false } });
const kind = process.argv[2] || 'small'; const tag = process.argv[3] || Date.now().toString(36);
const password = 'Test-pass-2026!'; const mail = (who: string) => `${who}.${tag}@example.test`;
const today = new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10);
const must = <T,>(r: { data: T; error: any }, what: string): NonNullable<T> => { if (r.error || r.data == null) { console.error(what, r.error?.message || 'no data'); process.exit(1); } return r.data as NonNullable<T>; };

async function login(who: string, role: string, tenant: string | null) {
  const meta = { full_name: `Test ${who}`, onboardingCompleted: true, ...(who === 'owner' && kind !== 'empty' ? { firm: { legalName: 'Alpha Test Lines Pvt Ltd', tradeName: 'Alpha Test Lines', gstin: '27AAACT1234K1ZG', pan: 'AAACT1234K', registeredAddress: '1 Test Road, Mumbai', city: 'Mumbai', state: 'Maharashtra', country: 'India', pincode: '400001', phone: '+91 22 0000 0000', email: 'ops@example.test', businessType: 'nvocc' } } : {}) };
  const u = must(await service.auth.admin.createUser({ email: mail(who), password, email_confirm: true, user_metadata: meta }), `create ${who}`).user!;
  const tenantId = tenant || u.id;
  must(await service.auth.admin.updateUserById(u.id, { app_metadata: { role, tenantId, tenant_id: tenantId } }), `mark ${who}`);
  must(await service.from('users').upsert({ id: u.id, tenant_id: tenantId, email: mail(who), name: `Test ${who}`, role, status: 'active' }, { onConflict: 'id' }).select('id'), `row ${who}`);
  return u.id;
}
/** Drops about a third of the text fields (never an id, number, status or date) from every record, the same way each time. */
function patchy(data: Record<string, any>) {
  let n = 7; const rnd = () => ((n = (n * 1103515245 + 12345) % 2147483648) / 2147483648);
  const thin = (o: any): void => { for (const k of Object.keys(o)) { const v = o[k]; if (Array.isArray(v)) v.forEach(x => x && typeof x === 'object' && thin(x)); else if (typeof v === 'string' && !/id$|number$|no$|^status$|type$|date$|^etd$|^eta$|^stage$/i.test(k) && rnd() < 0.34) delete o[k]; } };
  for (const v of Object.values(data)) if (Array.isArray(v)) v.forEach(thin);
}
const tenantId = await login('owner', 'super_admin', null);
for (const [who, role] of [['ops', 'operations'], ['fin', 'finance'], ['sal', 'sales'], ['cus', 'custom_night_desk'], ['cli', 'customer']] as const) await login(who, role, tenantId);
if (kind === 'fresh') { // a company that has just finished its sign-up: a profile and nothing else
  must(await service.from('tenant_workspace_state').insert({ tenant_id: tenantId, payload: buildWorkspacePayload({ firmProfile: fixtureCompany(today).firmProfile } as any), version: 1 }).select('version'), 'snapshot');
} else if (kind !== 'empty') {
  const data = fixtureCompany(today, kind === 'xl' ? XL : kind === 'big' ? BIG : SMALL);
  if (kind === 'oldshape') { delete data.firmProfile; delete data.exchangeRates; delete data.openingBalances; } // what live holds today: no fix 10+ keys, the profile only in the owner's login
  if (kind === 'sparse') patchy(data); // records as a spreadsheet import or an old version may have left them
  data.customRoles = [{ id: 'custom_night_desk', name: 'Night desk', view: ['dashboard', 'shipments', 'hbl', 'container_control', 'vault'], edit: ['shipments'], actions: ['vgm.edit'] }];
  const cli = data.parties[0]; data.customerPartyLinks = { [mail('cli')]: cli.id };
  must(await service.from('tenant_workspace_state').insert({ tenant_id: tenantId, payload: buildWorkspacePayload(data as any), version: 1 }).select('version'), 'snapshot');
}
console.log(JSON.stringify({ kind, tag, tenantId, password, logins: Object.fromEntries(['owner', 'ops', 'fin', 'sal', 'cus', 'cli'].map(w => [w, mail(w)])) }));
