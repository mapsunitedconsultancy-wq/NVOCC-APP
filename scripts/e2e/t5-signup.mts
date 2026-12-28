/**
 * Fix 14 T5: two new companies sign up through the real screens on the LOCAL stack, and never see each other.
 *   . localenv; npx tsx scripts/e2e/t5-signup.mts <outSeed.json>
 * The e-mail itself is not sent here (no mail server on this computer): the code is read from the local sign-in service.
 */
import fs from 'node:fs'; import { createRequire } from 'node:module'; import { createClient } from '@supabase/supabase-js';
const { chromium } = createRequire(import.meta.url)('playwright'); const base = process.env.APP_URL || 'http://localhost:5199'; const url = process.env.LOCAL_URL || 'http://127.0.0.1:54321';
if (![base, url].every(u => /^http:\/\/(127\.0\.0\.1|localhost)[:/]/.test(u))) throw new Error('Only against this computer.');
const service = createClient(url, process.env.LOCAL_SERVICE || '', { auth: { persistSession: false, autoRefreshToken: false } });
let good = 0, bad = 0; const ok = (n: string, c: unknown, x?: unknown) => { if (c) { good++; console.log(`ok - ${n}`); } else { bad++; console.log(`NOT OK - ${n}${x !== undefined ? ` :: ${JSON.stringify(x).slice(0, 400)}` : ''}`); } };
const CH = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ'; const gst = (b: string) => { let s = 0; [...b].forEach((c, i) => { const p = CH.indexOf(c) * (i % 2 ? 2 : 1); s += Math.floor(p / 36) + (p % 36); }); return b + CH[(36 - (s % 36)) % 36]; };
const tag = Date.now().toString(36); const pass = 'Sign-Up-2026!x';
const browser = await chromium.launch();
async function signUp(n: number, name: string, o: { reload?: boolean; refuse?: boolean } = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, timezoneId: 'Asia/Kolkata', locale: 'en-IN' }); const page = await ctx.newPage(); page.setDefaultTimeout(9000); const red: string[] = [];
  page.on('console', (m: any) => m.type() === 'error' && red.push(m.text().slice(0, 200))); page.on('pageerror', (e: Error) => red.push(`CRASH ${e.message}`)); page.on('response', (r: any) => r.status() >= 400 && red.push(`${r.status()} ${r.url().split('?')[0]}`));
  const email = `new${n}.${tag}@example.test`; const phone = `98${String(Date.now()).slice(-7)}${n}`; let code = '';
  await page.route('**/auth/v1/otp*', async (r: any) => { const { data, error } = await service.auth.admin.generateLink({ type: 'magiclink', email, options: { data: { full_name: `Owner ${n}`, phone, onboardingCompleted: false } } }); code = data?.properties?.email_otp || ''; await r.fulfill({ status: error ? 500 : 200, contentType: 'application/json', body: '{}' }); });
  await page.goto(`${base}/register`); await page.getByPlaceholder('director@yourfreightfirm.com').fill(email); await page.getByPlaceholder('+91 10-digit mobile').first().fill(phone); await page.getByPlaceholder('e.g. Owner Full Legal Name').fill(`Owner ${n}`);
  await page.locator('button[type=submit]').click(); await page.waitForTimeout(900);
  const boxes = page.locator('input[maxlength="1"]'); ok(`${name}: the code page opens`, await boxes.count() >= 6, await page.locator('body').innerText()); for (let i = 0; i < code.length; i++) await boxes.nth(i).fill(code[i]!);
  await page.locator('button[type=submit]').click(); await page.getByPlaceholder('Enter strong password').waitFor(); await page.getByPlaceholder('Enter strong password').fill(pass); await page.getByPlaceholder('Repeat password').fill(pass); await page.locator('button[type=submit]').click();
  await page.getByPlaceholder('e.g. Gandhidham Ocean Liners Pvt Ltd').waitFor();
  if (o.reload) { await page.reload(); await page.waitForTimeout(1500); if (!(await page.getByPlaceholder('e.g. Gandhidham Ocean Liners Pvt Ltd').count())) console.log('# after reload:', page.url(), (await page.locator('body').innerText()).slice(0, 200)); }
  const gstin = gst(`24AAAC${'ABCDEFG'[n]}${String(1000 + n * 111)}K1Z`.slice(0, 14)); const f = (ph: string, v: string, last = false) => (last ? page.getByPlaceholder(ph, { exact: true }).last() : page.getByPlaceholder(ph, { exact: true }).first()).fill(v);
  await f('e.g. Gandhidham Ocean Liners Pvt Ltd', `${name} Pvt Ltd`); await f('e.g. GOL Lines', name); await page.locator('select').nth(1).selectOption('INMUN').catch(() => {}); await f('e.g. 24AARCM6698J1ZK', gstin); await f('+91 10-digit mobile', phone, true);
  await f('e.g. Suite 402, Harbor Business Center, Port Zone', 'Plot 1, Port Road'); await f('e.g. Gandhidham', 'Gandhidham'); await f('e.g. Gujarat', 'Gujarat'); await f('e.g. 370201', '370201');
  if (o.refuse) { await page.route('**/rest/v1/tenants*', (r: any) => r.request().method() === 'GET' ? r.continue() : r.fulfill({ status: 403, contentType: 'application/json', body: '{"message":"permission denied","code":"42501"}' })); await page.locator('button[type=submit]').click(); await page.waitForTimeout(2500); const t = await page.locator('body').innerText(); ok(`${name}: a refused company save is said on screen`, /could not be saved/.test(t), t.slice(0, 500)); ok(`${name}: what was typed is kept`, await page.getByPlaceholder('e.g. Gandhidham Ocean Liners Pvt Ltd').inputValue() === `${name} Pvt Ltd`); await page.unroute('**/rest/v1/tenants*'); red.length = 0; }
  await page.locator('button[type=submit]').click(); await page.waitForTimeout(4500); let t = await page.locator('body').innerText();
  ok(`${name}: signed up`, /is ready|Dashboard/.test(t), { url: page.url(), t: (await page.locator('[role=alert], [data-form-error]').allInnerTexts()).join(' / ') || t.slice(0, 200), invalid: await page.locator('input:invalid, select:invalid').evaluateAll((e: any[]) => e.map(x => x.placeholder || x.name)) }); const open = page.locator('button:has-text("Open the dashboard")'); if (await open.count()) { await open.first().click(); await page.waitForTimeout(2500); }
  ok(`${name}: lands on the dashboard`, /dashboard/.test(page.url()), page.url());
  const id = (await service.auth.admin.listUsers({ perPage: 1000 })).data.users.find(u => u.email === email)?.id || ''; const row = (await service.from('users').select('role, tenant_id, status, firm_name').eq('id', id).maybeSingle()).data as any; const ten = (await service.from('tenants').select('legal_name, gstin').eq('id', row?.tenant_id || id).maybeSingle()).data as any;
  ok(`${name}: is Super Admin of its own company`, row?.role === 'super_admin' && row?.tenant_id === id, row); ok(`${name}: the company row holds the typed name and GSTIN`, ten?.legal_name === `${name} Pvt Ltd` && ten?.gstin === gstin, ten);
  await page.waitForTimeout(3500); const snap = (await service.from('tenant_workspace_state').select('version, payload').eq('tenant_id', id).maybeSingle()).data as any;
  ok(`${name}: its first save made its own snapshot with the profile`, snap?.payload?.firmProfile?.legalName === `${name} Pvt Ltd` && snap?.payload?.firmProfile?.gstin === gstin, { version: snap?.version, p: snap?.payload?.firmProfile?.legalName });
  await page.goto(`${base}/settings`); await page.waitForTimeout(2500); t = await page.locator('body').innerText(); const typed = await page.locator('input').evaluateAll((els: any[]) => els.map(e => e.value)); ok(`${name}: Settings shows its own details after a reload`, typed.includes(`${name} Pvt Ltd`) && typed.includes(gstin), typed.slice(0, 12));
  const lines = [...new Set(red)]; ok(`${name}: no red console line, no failed request`, !lines.length, lines); await ctx.close(); return { id, email };
}
const [a, b] = await Promise.all([signUp(1, 'Koel Shipping', { refuse: true }), signUp(2, 'Mynah Lines', { reload: true })]);
const asOwner = async (email: string) => { const c = createClient(url, process.env.LOCAL_ANON || '', { auth: { persistSession: false } }); await c.auth.signInWithPassword({ email, password: pass }); return c; };
const ca = await asOwner(a.email), cb = await asOwner(b.email);
for (const [me, them, c] of [['first', b, ca], ['second', a, cb]] as const) for (const [t, col] of [['tenant_workspace_state', 'tenant_id'], ['users', 'tenant_id'], ['tenants', 'id'], ['tenant_audit_events', 'tenant_id'], ['tenant_rate_rows', 'tenant_id']] as const) { const r = await c.from(t).select(col).eq(col, them.id); ok(`the ${me} company cannot read the other's ${t}`, !r.data?.length, r.data?.length); }
if (process.argv[2]) fs.writeFileSync(process.argv[2], JSON.stringify({ kind: 'signup', tag, tenantId: a.id, password: pass, logins: { owner: a.email, second: b.email } }));
await browser.close(); console.log(`# ${good} ok, ${bad} not ok`); process.exit(bad ? 1 : 0);
