/** Fix 14 R1: the first 60 seconds of a demo, timed on the built app: login -> Today -> Ctrl+K a container -> job with profit strip and history -> one print. Usage: APP_URL=http://localhost:5300 npx tsx scripts/e2e/r1-first-minute.mts <seed> <who> */
import fs from 'node:fs'; import { createRequire } from 'node:module'; import { base } from './kit.mts';
const { chromium } = createRequire(import.meta.url)('playwright'); const [,, file, who = 'owner', shots = ''] = process.argv; const seed = JSON.parse(fs.readFileSync(file!, 'utf8'));
const b = await chromium.launch(); const p = await (await b.newContext({ viewport: { width: 1440, height: 900 }, timezoneId: 'Asia/Kolkata', locale: 'en-IN' })).newPage(); const red: string[] = []; let bad = 0;
p.on('console', (m: any) => m.type() === 'error' && red.push(m.text().slice(0, 200))); p.on('pageerror', (e: Error) => red.push(`CRASH ${e.message}`)); p.on('response', (r: any) => r.status() >= 400 && red.push(`HTTP ${r.status()} ${r.url()}`));
const step = async (name: string, act: () => Promise<unknown>, see: () => Promise<unknown>, max = 1000) => { const t = Date.now(); await act(); await see(); const ms = Date.now() - t; if (ms > max) bad++; console.log(`${ms > max ? 'SLOW' : 'ok'} - ${name}: ${ms} ms`); if (shots) await p.screenshot({ path: `${shots}/${name.replace(/[^a-z0-9]+/gi, '-')}.jpg`, type: 'jpeg', quality: 70 }); await p.waitForTimeout(1200); };
const sees = (s: string) => () => p.locator(s).first().waitFor({ timeout: 15000 });
await step('sign-in page', () => p.goto(`${base}/login`), sees('button[type="submit"]'), 2000);
await p.locator('input[placeholder="ops@company.com"]').first().fill(seed.logins[who]); await p.locator('input[placeholder="••••••••••••"]').first().fill(seed.password);
await step('signed in, Today is drawn', () => p.locator('button[type="submit"]').first().click(), sees('[data-today]'), 3000);
await step('Ctrl+K finds a container typed with a space', async () => { await p.keyboard.press('Control+k'); await p.waitForTimeout(50); await p.keyboard.type('msku 1000000'); }, sees('text=MSKU1000000'));
await step('Enter opens it', () => p.keyboard.press('Enter'), sees('[data-box-open-job]'));
await step('the job page with its profit strip', () => p.locator('[data-box-open-job]').click(), sees('[data-profit-strip]'));
await step('its history', () => p.locator('main button:has-text("Audit")').first().click(), sees('text=/^History/'));
await step('the House B/L print opens', () => p.locator('main button:has-text("View HBL")').first().click(), sees('.print-modal-overlay'));
await p.waitForTimeout(3000); if (shots) await p.screenshot({ path: `${shots}/print-ready.jpg`, type: 'jpeg', quality: 70 });
console.log(red.length ? `NOT OK red lines: ${[...new Set(red)].join(' | ')}` : 'ok - no red line, no failed request'); await b.close(); process.exit(bad || red.length ? 1 : 0);
