/** Fix 14 T6: how long the main screens take for a big company (500 jobs, 2,000 boxes, 3,000 invoices, 300 parties).
 *  Usage: APP_URL=<built copy> npx tsx scripts/e2e/t6-big.mts <seed.json made with "big"> [who] */
import { open } from './kit.mts';
const [,, seed, who = 'owner'] = process.argv; const k = await open(seed!, who); const { page, ok } = k; const rows: string[] = []; await page.evaluate('window.__name = f => f');
/** ms from the action until the wanted text is painted */
const time = async (name: string, act: () => Promise<unknown>, want: RegExp | string, limit = 1000, sel = 'main') => {
  await page.evaluate(({ src, flags, sel }: any) => { const w = window as any; w.__done = 0; w.__t0 = performance.now(); const re = new RegExp(src, flags); const look = () => { if (re.test((document.querySelector(sel) as HTMLElement)?.innerText || '')) requestAnimationFrame(() => { w.__done = performance.now() - w.__t0; }); else setTimeout(look, 15); }; setTimeout(look, 0); }, { src: typeof want === 'string' ? want : want.source, flags: typeof want === 'string' ? '' : want.flags, sel });
  await page.evaluate(() => { (window as any).__t0 = performance.now(); }); await act();
  const ms = await page.waitForFunction(() => (window as any).__done || 0, undefined, { timeout: 30000 }).then((h: any) => h.jsonValue(), () => NaN);
  rows.push(`${name}: ${Math.round(ms)} ms`); ok(`${name} under ${limit} ms`, ms < limit, Math.round(ms)); await page.waitForTimeout(500);
};
const nav = (p: string) => page.evaluate((x: string) => { history.pushState({}, '', x); dispatchEvent(new PopStateEvent('popstate')); }, p);
const tab = (t: string) => page.locator(`main button:has-text("${t}")`).first().click();
await time('Shipments register', () => nav('/shipments'), /PAGE|Showing|active jobs?/i);
await time('Dashboard with Today', () => nav('/dashboard'), /Invoices overdue/);
await time('Cut-off board', () => nav('/sailing-hub'), /Cut-off board/); await time('House B/L', () => nav('/hbl'), /House Bill of Lading/); await time('Invoicing', () => nav('/invoicing'), /Create Tax Invoice/);
await time('Outstanding report', () => tab('Outstanding'), /Outstanding by customer/); await time('Reports', () => nav('/reports'), /Reports/); await time('Profit report', () => tab('Profit'), /Margin %|MARGIN %/);
await time('Container Control', () => nav('/container-control'), /Container/); await time('Free time tab', () => tab('Free time'), /FREE \/ USED/i); await time('Party Master', () => nav('/parties'), /Part(y|ies)/);
const job = JSON.parse(await page.evaluate(() => JSON.stringify((window as any).__firstJob || null)));
await nav('/shipments'); await page.waitForTimeout(700); const id = job || (await page.locator('main tbody tr').first().innerText()).match(/[A-Z]{2,}[A-Z0-9-]*-?\d{4,}/)?.[0]; await time(`Job page (${id})`, () => nav(`/shipments/${id}`), /Charges & P&L/); await time('Job history', () => tab('Audit Trail'), /History/);
await page.keyboard.press('Control+k'); await page.waitForTimeout(400); const slow: number[] = [];
for (const ch of 'MSKU12') { const ms = await page.evaluate(async (c: string) => { const el = document.activeElement as HTMLInputElement; const t = performance.now(); const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!; set.call(el, el.value + c); el.dispatchEvent(new Event('input', { bubbles: true })); await new Promise(r => requestAnimationFrame(() => setTimeout(r, 0))); return performance.now() - t; }, ch); slow.push(ms); await page.waitForTimeout(300); }
rows.push(`Search, per key: ${slow.map(x => Math.round(x)).join(' / ')} ms`); ok('typing in the search never blocks for 100 ms', Math.max(...slow) < 100, slow.map(Math.round)); await page.keyboard.press('Escape');
// a long list draws 100 rows; the count and "Show more" are there, and "Show all" brings the rest
await nav('/invoicing'); await page.waitForTimeout(900); const bar = page.locator('[data-more-rows]').last(); const n0 = await page.locator('main tbody tr').count(); ok('the invoice list says how many it shows', /Showing 100 of [\d,]+/.test(await bar.innerText()), await bar.innerText());
await bar.locator('button', { hasText: 'more' }).click(); await page.waitForTimeout(600); ok('"Show 100 more" adds rows', (await page.locator('main tbody tr').count()) >= n0 + 90, [n0, await page.locator('main tbody tr').count()]);
// one real edit of a company this size is saved and read back
let sent = 0; page.on('request', (q: any) => { if (/tenant_workspace_state/.test(q.url()) && ['POST', 'PATCH'].includes(q.method())) sent = (q.postData() || '').length; });
await nav('/parties'); await page.waitForTimeout(700); await page.keyboard.press('Control+k'); await page.keyboard.press('Escape');
const mark = `T6 ${Date.now()}`; await nav(`/shipments/${id}`); await page.waitForTimeout(700); const t1 = Date.now();
const saved = page.waitForResponse((r: any) => /tenant_workspace_state/.test(r.url()) && ['POST', 'PATCH'].includes(r.request().method()), { timeout: 25000 }).then((r: any) => ({ status: r.status(), ms: Math.round(r.request().timing().responseEnd) }), () => null);
await page.locator('main button:has-text("Timeline")').first().click(); await page.locator('main input[placeholder*="event" i], main input[placeholder*="title" i]').last().fill(mark); await page.locator('main button:has-text("Log Event")').click();
const r = await saved; rows.push(`Save of an edit: ${r ? `${r.status} in ${r.ms} ms, ${(sent / 1e6).toFixed(1)} MB sent, ${Date.now() - t1} ms after the click` : 'no save seen'}`); ok('the edit is saved by the server', r && r.status < 300, r);
await page.waitForTimeout(1500); const t3 = Date.now(); await page.reload(); await page.waitForFunction(() => /Charges & P&L/.test(document.querySelector('main')?.innerText || ''), undefined, { timeout: 30000 }); rows.push(`First load (page and company data): ${Date.now() - t3} ms`); await page.waitForTimeout(1500); await page.locator('main button:has-text("Timeline")').first().click(); await page.waitForTimeout(500); ok('and is still there after a reload', (await page.locator('main').innerText()).includes(mark));
console.log(rows.join('\n')); await k.end(); process.exit(0);
