/** Fix 15b X1: how long the main screens take for a big made-up company (1,000 jobs, 3,000 boxes, about 2,000 invoices,
 *  500 parties, 200 sailings). Same steps before and after the round, on the same seed.
 *  Usage: APP_URL=<local build> npx tsx scripts/e2e/x1-speed.mts <seed.json made with "xl"> [who]
 *  Prints one line per measure and a JSON line at the end. Runs against the local app only (kit.mts refuses others). */
import { open } from './kit.mts';
const [,, seed, who = 'owner'] = process.argv; const k = await open(seed!, who); const { page } = k; await page.evaluate('window.__name = f => f');
const out: Record<string, number | string> = {};
/** ms from the action until the wanted text is painted inside `sel` */
const time = async (name: string, act: () => Promise<unknown>, want: RegExp, sel = 'main') => {
  await page.evaluate(({ src, flags, sel }: any) => { const w = window as any; w.__done = 0; const re = new RegExp(src, flags); const look = () => { if (re.test((document.querySelector(sel) as HTMLElement)?.innerText || '')) requestAnimationFrame(() => { w.__done = performance.now() - w.__t0; }); else setTimeout(look, 10); }; w.__t0 = performance.now(); setTimeout(look, 0); }, { src: want.source, flags: want.flags, sel });
  await act();
  const ms = await page.waitForFunction(() => (window as any).__done || 0, undefined, { timeout: 30000 }).then((h: any) => h.jsonValue(), () => NaN);
  out[name] = Math.round(ms); console.log(`${name}: ${Math.round(ms)} ms`); await page.waitForTimeout(600);
};
const nav = (p: string) => page.evaluate((x: string) => { history.pushState({}, '', x); dispatchEvent(new PopStateEvent('popstate')); }, p);
// 1. first load to the Dashboard (page and company data), from a reload
await nav('/dashboard'); await page.waitForTimeout(1500);
const t0 = Date.now(); await page.reload(); await page.waitForFunction(() => /Invoices overdue|Today/.test(document.querySelector('main')?.innerText || ''), undefined, { timeout: 60000 });
out['First load to Dashboard'] = Date.now() - t0; console.log(`First load to Dashboard: ${out['First load to Dashboard']} ms`); await page.waitForTimeout(2500);
// 2. Shipments list, 3. job page, 4. booking wizard
await time('Shipments list open', () => nav('/shipments'), /Showing|active jobs?|PAGE/i);
const id = (await page.locator('main tbody tr').first().innerText()).match(/[A-Z]{2,}-\d{4,}/)?.[0] || '';
await time(`Job page open`, () => nav(`/shipments/${id}`), /Charges & P&L/);
await nav('/shipments'); await page.waitForTimeout(800);
await time('Booking wizard open', () => page.locator('main button:has-text("New Shipment")').first().click(), /Step 1 — Shipment Type/, 'body');
await page.keyboard.press('Escape'); await page.waitForTimeout(600);
// 5. one real edit: time until the header says "Saved" again; 6. the size of what was sent
let sent = 0; page.on('request', (q: any) => { if (/tenant_workspace_state|save_workspace/.test(q.url()) && ['POST', 'PATCH'].includes(q.method())) sent = Math.max(sent, (q.postData() || '').length); });
await nav(`/shipments/${id}`); await page.waitForTimeout(900);
await page.locator('main button:has-text("Timeline")').first().click(); await page.locator('main input[placeholder*="event" i], main input[placeholder*="title" i]').last().fill(`X1 ${Date.now()}`);
const t1 = Date.now(); await page.locator('main button:has-text("Log Event")').click();
await page.waitForSelector('[data-save-pill="saving"]', { timeout: 8000 }).catch(() => null);
await page.waitForSelector('[data-save-pill="saved"]', { timeout: 60000 }).catch(() => null);
out['Save of one edit (until "Saved")'] = Date.now() - t1; console.log(`Save of one edit (until "Saved"): ${out['Save of one edit (until "Saved")']} ms`);
out['Snapshot payload'] = `${Math.round(sent / 1024)} KB`; console.log(`Snapshot payload: ${out['Snapshot payload']}`);
console.log(JSON.stringify(out)); await k.end(); process.exit(0);
