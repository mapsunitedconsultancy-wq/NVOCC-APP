/**
 * Fix 12 — the app and the Edge Functions agree with the LIVE database. Run: npx tsx src/lib/fix12.test.ts
 * The SQL side runs on a copy shaped like the live project: supabase/tests/run_migrations_twice.sh live.
 */
import { readFileSync } from 'fs';
import { join } from 'path';
import { mergeTrustedProfile, resolveTrustedRole, trustedWorkspaceKey, isDemoLoginEmail } from './trustedIdentity';
import { workspaceOwnerForUser, isLegacyAccount } from './tenantWorkspace';
import { isDemoRosterEmail } from './userAdmin';
import { emailRegisteredOnServer, roleForNewUsersRow, upsertUsersRowOnce } from './usersRowRules';
import { workspaceKeyFor, linkedCompanyMismatch } from '../../supabase/functions/_shared/trustedCompany.ts';
import { prepareBrandingUpload } from '../services/brandingService';

let passed = 0, failed = 0;
function ok(name: string, cond: boolean) {
  if (cond) { passed++; console.log(`  ok - ${name}`); }
  else { failed++; console.log(`  not ok - ${name}`); }
}
const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');

const A = '11111111-1111-1111-1111-111111111111';
const M = '33333333-3333-3333-3333-333333333333';
const DEMO_UUID = '00000000-0000-0000-0000-000000000001';

// ─────────────────────────────────────────────────────────────────────────────────────────────────
console.log('S5 / S10 — one "which company" rule, same cases as supabase/tests/fix12_s5_workspace_key_test.sql');
type Case = { label: string; user: any; row?: { role?: string; tenant_id?: string } | null; server: string | null; app: string };
const cases: Case[] = [
  { label: 'demo email', user: { id: 'd1', email: 'ops@mapsfreight.com', created_at: '2026-12-20T00:00:00Z' }, server: 'INMUN1', app: 'INMUN1' },
  { label: 'app tenant', user: { id: 'a2', email: 'ops@a.test', created_at: '2026-12-20T00:00:00Z', app_metadata: { tenantId: A } }, server: A, app: A },
  { label: 'legacy', user: { id: 'l1', email: 'legacy@x.test', created_at: '2026-12-01T00:00:00Z' }, server: 'INMUN1', app: 'INMUN1' },
  { label: 'legacy + row tenant (Director before S10)', user: { id: 'dir', email: 'info@mapsai.in', created_at: '2026-12-01T00:00:00Z' },
    row: { role: 'super_admin', tenant_id: M }, server: 'INMUN1', app: 'INMUN1' },
  { label: 'Director after S10', user: { id: 'dir', email: 'info@mapsai.in', created_at: '2026-12-01T00:00:00Z', app_metadata: { tenantId: M, role: 'super_admin' } },
    row: { role: 'super_admin', tenant_id: M }, server: M, app: M },
  { label: 'row tenant', user: { id: 'r1', email: 'rowtenant@x.test', created_at: '2026-12-20T00:00:00Z' }, row: { tenant_id: M }, server: M, app: M },
  { label: 'row = demo uuid', user: { id: 'r2', email: 'rowdemo@x.test', created_at: '2026-12-20T00:00:00Z' }, row: { tenant_id: DEMO_UUID }, server: 'INMUN1', app: 'INMUN1' },
  { label: 'no date (row tenant)', user: { id: 'n1', email: 'nodate@x.test' }, row: { tenant_id: M }, server: M, app: M },
  { label: 'no date, no row = own id', user: { id: 'n2', email: 'nodate2@x.test', created_at: 'not a date' }, server: 'n2', app: 'n2' },
  { label: 'own id', user: { id: 'o1', email: 'ownid@x.test', created_at: '2026-12-20T00:00:00Z' }, server: 'o1', app: 'o1' },
  // no login at all: the server gives no company (null); the Edge Functions answer 401 before this rule; the app's
  // offline demo (no Supabase login, nothing on the server) opens the demo workspace
  { label: 'no login', user: null, server: null, app: 'INMUN1' },
];
for (const c of cases) {
  const merged = c.user ? mergeTrustedProfile(c.user, c.row || null) : null;
  ok(`app rule: ${c.label} -> ${c.app}`, trustedWorkspaceKey(merged) === c.app);
  ok(`app rule (workspaceOwnerForUser): ${c.label}`, workspaceOwnerForUser(merged) === c.app);
  if (c.user) ok(`Edge Function rule: ${c.label} -> ${c.server}`, workspaceKeyFor(c.user, c.row?.tenant_id || null, null) === c.server);
}
ok('S5: a creation date that cannot be read is not old (app)', isLegacyAccount({ created_at: '' }) === false);
ok('S5: the users row company is not copied into app_metadata', (mergeTrustedProfile({ id: 'x', app_metadata: {} }, { tenant_id: M }) as any).app_metadata.tenantId === undefined);

console.log('S10 — info@mapsai.in is a real company login; @mapsfreight.com stays demo');
const director = mergeTrustedProfile(
  { id: 'dir', email: 'info@mapsai.in', created_at: '2026-12-01T00:00:00Z', app_metadata: { tenantId: M } },
  { role: 'super_admin', tenant_id: M });
ok('S10: Director with app tenantId opens that company', trustedWorkspaceKey(director) === M);
ok('S10: Director role comes from its users row', resolveTrustedRole(director) === 'super_admin');
ok('S10: info@mapsai.in is not a demo email', !isDemoLoginEmail('info@mapsai.in') && !isDemoRosterEmail('info@mapsai.in'));
ok('S10: admin@mapsfreight.com still opens INMUN1', trustedWorkspaceKey({ id: 'z', email: 'admin@mapsfreight.com', app_metadata: { tenantId: M } }) === 'INMUN1');
for (const f of ['src/lib/tenantWorkspace.ts', 'src/lib/trustedIdentity.ts', 'src/lib/userAdmin.ts',
                 'supabase/functions/admin-users/index.ts', 'supabase/functions/customer-portal/index.ts',
                 'supabase/functions/_shared/trustedCompany.ts']) {
  ok(`S10: no 'info@mapsai.in' demo rule in ${f}`, !/\[\s*'info@mapsai\.in'\s*\]|=== 'info@mapsai\.in'/.test(read(f)));
}
const fix12 = read('supabase/migrations/20261227000002_fix12_align.sql');
const cwk = fix12.slice(fix12.indexOf('create or replace function public.current_workspace_key()'), fix12.indexOf('create or replace function public.stamp_new_account_app_metadata()'));
ok('S10: SQL demo check is @mapsfreight.com only', /em like '%@mapsfreight\.com' then/.test(cwk) && !/info@mapsai/.test(cwk.replace(/--.*$/gm, '')));
ok('S5: SQL returns null with no login', /if auth\.uid\(\) is null then\s+return null;/.test(cwk));
ok('S5: SQL: an unreadable date is not legacy', /if created is not null and created < timestamptz/.test(cwk));
const utsav = fix12.slice(fix12.indexOf('-- UTSAV: one-time Director login move'));
ok('S10: the Utsav block is commented out (nothing in it runs by itself)', utsav.split('\n').every(l => l.trim() === '' || l.trim().startsWith('--')));
ok('S10: the Utsav block changes only info@mapsai.in, only when it has no company yet',
  /lower\(a\.email\) = 'info@mapsai\.in'\s+--\s+and coalesce\(a\.raw_app_meta_data->>'tenantId',''\) = ''/.test(utsav));

// ─────────────────────────────────────────────────────────────────────────────────────────────────
console.log('C1 — unknown role = Customer (least access), as on the server');
ok('C1: no row + no app role -> customer', resolveTrustedRole({ id: 'x', email: 'p@q.r', app_metadata: {} }) === 'customer');
ok('C1: new sign-up token (app role super_admin) -> super_admin', resolveTrustedRole({ id: 'x', email: 'p@q.r', app_metadata: { tenantId: 'x', role: 'super_admin' } }) === 'super_admin');
ok('C1: demo emails keep their email role', resolveTrustedRole({ email: 'finance@mapsfreight.com' }) === 'finance');
ok('C1: user_metadata role is never used', resolveTrustedRole({ email: 'p@q.r', user_metadata: { role: 'super_admin' } }) === 'customer');
const appCtx = read('src/context/AppContext.tsx');
ok('C1: a saved login with an unknown role is restored as customer', /isCustomRoleId\(parsed\.role\)\s*\?\s*parsed\.role\s*:\s*'customer'/.test(appCtx));
ok('C1: admin-users retry_profile: no trusted role -> customer', /isAllowedRole\(u\.app_metadata\?\.role\) \? String\(u\.app_metadata\?\.role\) : 'customer'/.test(read('supabase/functions/admin-users/index.ts')));

// ─────────────────────────────────────────────────────────────────────────────────────────────────
console.log('C2 — the role written on a new users row; no super_admin retry');
ok('C2: fixed role kept', roleForNewUsersRow('finance') === 'finance');
ok('C2: custom role kept', roleForNewUsersRow('custom_docs_team') === 'custom_docs_team');
ok('C2: bad custom role -> customer', roleForNewUsersRow('custom_Bad-Role') === 'customer');
ok('C2: unknown -> customer (never super_admin)', roleForNewUsersRow('owner') === 'customer' && roleForNewUsersRow(undefined) === 'customer');
{
  const calls: any[] = [];
  const fake = { from: (t: string) => ({ upsert: (row: any, opts: any) => ({ select: async () => { calls.push({ t, row, opts }); return { data: null, error: { message: 'invalid input value for enum user_role: "custom_x"' } }; } }) }) };
  const res = await upsertUsersRowOnce(fake as any, { id: 'u1', role: 'custom_x' });
  ok('C2: one write only (no retry)', calls.length === 1 && calls[0].t === 'users' && calls[0].opts.onConflict === 'id');
  ok('C2: a user_role error is returned as it is', /user_role/.test(res.error?.message || ''));
  ok('C2: the role sent is the one given (not super_admin)', calls[0].row.role === 'custom_x');
}
const authSrc = read('src/services/authService.ts');
ok('C2: authService has no super_admin retry', !/role:\s*'super_admin'\s*\},\s*\{\s*onConflict/.test(authSrc) && /upsertUsersRowOnce\(/.test(authSrc));
ok('C2: authService writes roleForNewUsersRow(role)', /role:\s*roleForNewUsersRow\(role\)/.test(authSrc));

// ─────────────────────────────────────────────────────────────────────────────────────────────────
console.log('S1 — email check is a yes / no server question');
{
  const seen: any[] = [];
  const rpcYes = (fn: string, args: any) => { seen.push({ fn, args }); return Promise.resolve({ data: true, error: null }); };
  ok('S1: registered -> true', await emailRegisteredOnServer(rpcYes, '  Owner@A.Test ') === true);
  ok('S1: calls email_is_registered with the clean email', seen[0]?.fn === 'email_is_registered' && seen[0]?.args?.p_email === 'owner@a.test');
  ok('S1: not registered -> false', await emailRegisteredOnServer(() => Promise.resolve({ data: false, error: null }), 'x@y.z') === false);
  ok('S1: function missing (older database) -> not found', await emailRegisteredOnServer(() => Promise.resolve({ data: null, error: { code: 'PGRST202', message: 'Could not find the function' } }), 'x@y.z') === false);
  ok('S1: a thrown error -> not found', await emailRegisteredOnServer(() => { throw new Error('offline'); }, 'x@y.z') === false);
  const t0 = Date.now();
  ok('S1: no answer -> not found after the time limit', await emailRegisteredOnServer(() => new Promise(() => {}), 'x@y.z', 50) === false && Date.now() - t0 < 1000);
}
ok('S1: authService no longer reads the users table before sign-up', !/from\('users'\)\s*\.select\('id, email, phone'\)/.test(authSrc) && /emailRegisteredOnServer\(/.test(authSrc));
ok('S1: authService keeps the same message', /The email \$\{cleanEmail\} is already registered\. Please sign in instead of registering again\./.test(authSrc));
ok('S1: SQL drops the anon users rule and adds the yes/no function', /drop policy if exists users_anon_check_email on public\.users;/.test(fix12) && /function public\.email_is_registered\(p_email text\)\s+returns boolean/.test(fix12));

// ─────────────────────────────────────────────────────────────────────────────────────────────────
console.log('S2 — a login whose company does not match its users row is refused by both Edge Functions');
const NEW = '44444444-4444-4444-4444-444444444444';
ok('S2: new sign-up whose row points at another company -> refused',
  linkedCompanyMismatch({ id: NEW, app_metadata: { tenantId: NEW, role: 'super_admin' } }, A) === 'Your login is not linked to this company correctly. Ask your Super Admin.');
ok('S2: demo / old login without app tenantId -> allowed', linkedCompanyMismatch({ id: 'dir', email: 'info@mapsai.in', app_metadata: {} }, M) === null);
ok('S2: app tenantId INMUN1 -> allowed', linkedCompanyMismatch({ id: 'x', app_metadata: { tenantId: 'INMUN1' } }, DEMO_UUID) === null);
ok('S2: normal login (same company) -> allowed', linkedCompanyMismatch({ id: 'o', app_metadata: { tenantId: A } }, A) === null);
ok('S2: Director after S10 (app tenantId = row company) -> allowed', linkedCompanyMismatch({ id: 'dir', app_metadata: { tenantId: M } }, M) === null);
ok('S2: no users row yet -> allowed (nothing to trust yet)', linkedCompanyMismatch({ id: NEW, app_metadata: { tenantId: NEW } }, null) === null);
for (const [f, ret] of [['supabase/functions/admin-users/index.ts', 'success: false'], ['supabase/functions/customer-portal/index.ts', 'ok: false']] as const) {
  const src = read(f);
  const check = src.indexOf('linkedCompanyMismatch(callerUser, callerRow?.tenant_id)');
  const roleUse = src.indexOf('const callerRole');
  const tenantUse = src.indexOf('workspaceKeyFor(callerUser');
  ok(`S2: ${f} checks the link before using the row's role or company`, check > 0 && check < roleUse && check < tenantUse);
  ok(`S2: ${f} answers 403`, src.includes(`if (linkError) return json({ ${ret}, error: linkError }, 403);`));
  ok(`S2: ${f} uses the shared rule (no local copy)`, src.includes("from '../_shared/trustedCompany.ts'") && !/function workspaceKeyFor\(/.test(src));
}
const fix11 = read('supabase/migrations/20261227000001_fix11.sql');
ok('S2: fix11 insert guard checks the company and raises 42501', /Your company is set by the company Super Admin\.' using errcode = '42501'/.test(fix11) && /new\.status := 'active';/.test(fix11));
ok('S2: a demo-workspace login writes its new row in the demo company', /\.from\('tenants'\)\s*\.select\('id, code'\)\s*\.eq\('id', DEFAULT_TENANT_ID\)/.test(authSrc));

// ─────────────────────────────────────────────────────────────────────────────────────────────────
console.log('S3 / S4 — fix11 corrected in place');
ok('S3: fix11 A2 acts only on users and tenants', /p\.tablename = any \(array\['users', 'tenants'\]\)/.test(fix11));
ok('S4: the service counter no longer trusts current_user', !/current_user not in/.test(fix11) && /nullif\(current_setting\('request\.jwt\.claims', true\), ''\) is null/.test(fix11));
ok('S9: the invoice check sets its search_path', /tg_workspace_check_invoice_numbers\(\)\s+returns trigger\s+language plpgsql\s+set search_path = public/.test(fix11));

// ─────────────────────────────────────────────────────────────────────────────────────────────────
console.log('C3 / S7 — branding images');
{
  const svg = 'data:image/svg+xml;base64,' + Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="2" height="2"/>').toString('base64');
  const png = 'data:image/png;base64,' + Buffer.from('fakepng').toString('base64');
  const jpg = 'data:image/jpeg;base64,' + Buffer.from('fakejpg').toString('base64');
  const gif = 'data:image/gif;base64,' + Buffer.from('fakegif').toString('base64');
  let rasterized = 0;
  const raster = async (_: string) => { rasterized++; return png; };
  const a = await prepareBrandingUpload(svg, raster);
  ok('C3: an SVG is redrawn to PNG before upload', rasterized === 1 && a.contentType === 'image/png' && a.ext === 'png' && a.blob.type === 'image/png');
  const b = await prepareBrandingUpload(jpg, raster);
  ok('C3: a JPEG is uploaded as JPEG (.jpg)', rasterized === 1 && b.contentType === 'image/jpeg' && b.ext === 'jpg');
  const c = await prepareBrandingUpload(gif, raster);
  ok('C3: a GIF (not allowed by the bucket) is redrawn to PNG', rasterized === 2 && c.contentType === 'image/png');
  let threw = false;
  try { await prepareBrandingUpload(svg, async x => x); } catch { threw = true; }
  ok('C3: the upload type is never svg (refused if it cannot be redrawn)', threw);
}
const brand = read('src/services/brandingService.ts');
ok('C3: the upload sends the prepared copy and its real extension', /\.upload\(storagePath, upload\.blob, \{[^}]*contentType: upload\.contentType/.test(brand) && /\$\{kind\}-\$\{Date\.now\(\)\}\.\$\{upload\.ext\}/.test(brand));
const removeFn = brand.slice(brand.indexOf('export async function removeBrandingAsset'));
ok('S7: removeBrandingAsset never removes from firm-branding', !/BRANDING_STORAGE_BUCKET/.test(removeFn.slice(0, removeFn.indexOf('\n}\n'))));
ok('S7: SQL drops the three firm-branding write rules, keeps public read',
  ['upload', 'update', 'delete'].every(k => fix12.includes(`drop policy if exists "Authenticated ${k} for firm branding" on storage.objects`)) && !/drop policy if exists "Public read access for firm branding"/.test(fix12));

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
