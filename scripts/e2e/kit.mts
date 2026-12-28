/** Fix 14: shared by the click-through scripts. Signs in to the LOCAL app as one login, records red console lines and failed requests, and counts checks. */
import fs from 'node:fs'; import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
export const base = process.env.APP_URL || 'http://localhost:5199';
if (!/localhost|127\.0\.0\.1/.test(base)) throw new Error('These scripts only run against the local app.');
export interface Kit { page: any; ctx: any; ok: (name: string, cond: unknown, extra?: unknown) => void; go: (path: string) => Promise<void>; text: (sel: string) => Promise<string>; opened: () => Promise<string[]>; download: (press: () => Promise<unknown>) => Promise<Buffer>; end: () => Promise<number> }
export async function open(seedFile: string, who: string, o: { w?: number; h?: number; light?: boolean; expectRed?: RegExp } = {}): Promise<Kit> {
  const seed = JSON.parse(fs.readFileSync(seedFile, 'utf8')); const browser = await chromium.launch(); let bad = 0; let good = 0; const red: string[] = [];
  const ctx = await browser.newContext({ deviceScaleFactor: Number(process.env.DPR || 1), viewport: { width: o.w || Number(process.env.W || 1440), height: o.h || Number(process.env.H || 900) }, timezoneId: 'Asia/Kolkata', locale: 'en-IN', acceptDownloads: true });
  if (o.light) await ctx.addInitScript(() => localStorage.setItem('maps_theme', 'light'));
  await ctx.addInitScript('globalThis.__name = x => x;'); await ctx.addInitScript(() => { (window as any).__opened = []; (window as any).__name = (x: unknown) => x; window.open = ((u: string) => { (window as any).__opened.push(String(u)); return null; }) as any; window.print = () => { (window as any).__printed = ((window as any).__printed || 0) + 1; }; });
  const page = await ctx.newPage(); page.setDefaultTimeout(8000);
  page.on('console', (m: any) => m.type() === 'error' && red.push(m.text().slice(0, 250))); page.on('pageerror', (e: Error) => red.push(`CRASH ${e.message}`)); page.on('response', (r: any) => r.status() >= 400 && red.push(`HTTP ${r.status()} ${r.url().slice(0, 160)}`));
  await page.goto(`${base}/login`); await page.locator('input[placeholder="ops@company.com"]').first().fill(seed.logins[who]); await page.locator('input[placeholder="••••••••••••"]').first().fill(seed.password); await page.locator('button[type="submit"]').first().click();
  await page.waitForFunction(() => !location.pathname.startsWith('/login'), undefined, { timeout: 15000 }); await page.waitForTimeout(1500);
  return {
    page, ctx,
    ok: (name, cond, extra) => { if (cond) { good++; console.log(`ok - ${who}: ${name}`); } else { bad++; console.log(`NOT OK - ${who}: ${name}${extra !== undefined ? ` :: ${JSON.stringify(extra).slice(0, 500)}` : ''}`); } },
    go: async path => { await page.evaluate((x: string) => { history.pushState({}, '', x); dispatchEvent(new PopStateEvent('popstate')); }, path); await page.waitForTimeout(700); },
    text: async sel => (await page.locator(sel).first().innerText({ timeout: 4000 }).catch(() => 'NOT FOUND')) as string,
    opened: async () => (await page.evaluate(() => (window as any).__opened.splice(0))) as string[],
    download: async press => { const [d] = await Promise.all([page.waitForEvent('download'), press()]); return fs.readFileSync(await d.path()); },
    end: async () => { const lines = [...new Set(red)].filter(r => !o.expectRed?.test(r)); if (lines.length) { bad++; console.log(`NOT OK - ${who}: red console lines / failed requests :: ${lines.join(' | ')}`); } console.log(`${who}: ${good} ok, ${bad} not ok`); await browser.close(); if (bad) process.exitCode = 1; return bad; },
  };
}
export const xlsxNumbers = (b: Buffer): Array<[string, number]> => [...b.toString('utf8').matchAll(/<c r="([A-Z]+\d+)" s="\d+"><v>([-\d.]+)<\/v>/g)].map(m => [m[1]!, Number(m[2])]);
export const inr = (n: number): string => `${n < 0 ? '-' : ''}₹${Math.abs(n).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
