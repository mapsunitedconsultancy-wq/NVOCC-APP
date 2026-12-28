/**
 * Fix 14 S10 / S14 / T4: signs in as a role against a LOCAL server and opens every page, every tab and every button.
 *   node scripts/e2e/walk.mjs <seed.json> <login> [--press] [--only=view,view]
 * Reports: red console errors, failed requests, page crashes, broken text (NaN, undefined, Invalid Date), looping requests.
 */
import { createRequire } from 'node:module';
import fs from 'node:fs';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const [, , seedFile, who, ...flags] = process.argv;
const base = process.env.APP_URL || 'http://localhost:5199';
if (!/^http:\/\/(127\.0\.0\.1|localhost)[:/]/.test(base)) { console.error('Refused: only a server on this computer.'); process.exit(2); }
const seed = JSON.parse(fs.readFileSync(seedFile, 'utf8')); const press = flags.includes('--press');
const only = (flags.find(f => f.startsWith('--only=')) || '').slice(7).split(',').filter(Boolean);
export const PATHS = { dashboard: '/dashboard', sailing_hub: '/sailing-hub', shipments: '/shipments', shipping_instructions: '/shipping-instructions', hbl: '/hbl', mbl: '/mbl', delivery_orders: '/delivery-orders', consolidation: '/consolidation', export_manifest: '/export-manifest', import_manifest: '/import-manifest', arrival_notices: '/arrival-notices', tdr: '/tdr', cargo_manifest: '/cargo-manifest', cha_tracker: '/cha-tracker', dangerous_goods: '/dangerous-goods', vgm: '/vgm', container_control: '/container-control', trucking_jobs: '/trucking', quotation_pipeline: '/pipeline', invoicing: '/invoicing', payables: '/payables', agent_accounting: '/accounting', crm: '/parties', vault: '/documents', communication: '/communication', reports: '/reports', intelligence: '/intelligence', settings: '/settings', customer_portal: '/customer-portal', tracking_hub: '/tracking' };
const BAD = /\bNaN\b|\bundefined\b|Invalid Date|\[object Object\]|hit a problem|failed to render|\bnull\b/;
const SKIP = /^(sign out|log ?out|wipe|delete|remove|archive|reset|clear|cancel (hbl|mbl|invoice|job|bill)|print|save as pdf|share|whatsapp|email|open whatsapp)|logout|sign out|wipe|seed cleanup/i;
const browser = await chromium.launch(); const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, timezoneId: 'Asia/Kolkata', locale: 'en-IN' });
await ctx.addInitScript(() => { window.print = () => {}; window.open = () => null; });
const page = await ctx.newPage(); let where = 'login'; const found = []; const reqs = new Map();
const note = (kind, text) => { const key = `${where} | ${kind} | ${String(text).replace(/\s+/g, ' ').slice(0, 260)}`; if (!found.includes(key)) found.push(key); };
page.on('console', m => { if (m.type() === 'error') note('console', m.text()); });
page.on('pageerror', e => note('crash', e.message)); page.on('dialog', d => { if (d.type() === 'beforeunload') { d.accept().catch(() => {}); return; } note('dialog', d.message()); d.dismiss().catch(() => {}); }); // beforeunload = "changes still being saved", as designed
page.on('requestfailed', r => { if (!/ERR_ABORTED/.test(r.failure()?.errorText || '')) note('request failed', `${r.method()} ${r.url()} ${r.failure()?.errorText}`); });
page.on('response', r => { if (r.status() >= 400) note('response', `${r.status()} ${r.request().method()} ${r.url()}`); });
page.on('request', r => { if (/54321/.test(r.url())) { const k = `${where} ${r.method()} ${r.url().split('?')[0]}`; reqs.set(k, (reqs.get(k) || 0) + 1); } });
await page.goto(`${base}/login`);
await page.locator('input[placeholder="ops@company.com"]').first().fill(seed.logins[who]); await page.locator('input[placeholder="••••••••••••"]').first().fill(seed.password);
await page.locator('button[type="submit"]').first().click(); await page.waitForURL(u => !/login/.test(u.pathname), { timeout: 30000 }).catch(() => note('login', 'did not leave the sign-in page'));
await page.waitForTimeout(2500); console.log(`# ${who} lands on ${new URL(page.url()).pathname}`);
const check = async (label) => { const t = await page.locator('body').innerText().catch(() => ''); const m = t.match(new RegExp(`.{0,60}(${BAD.source}).{0,40}`)); if (m) note('text', `${label}: ${m[0]}`); };
const views = Object.entries(PATHS).filter(([v]) => !only.length || only.includes(v)); let opened = 0, pressed = 0; const perPage = [];
for (const [view, path] of views) {
  where = view; const go = async () => { await page.evaluate(p => { history.pushState({}, '', p); dispatchEvent(new PopStateEvent('popstate')); }, path); await page.waitForTimeout(350); };
  if (press && opened) { await page.goto(base + path).catch(() => {}); await page.waitForTimeout(1500); } else await go(); // a fresh page, so nothing left open by the last one is in the way
  await check('page'); opened++; const pressedBefore = pressed;
  if (!press) continue;
  const seen = new Set(); const norm = l => l.replace(/[A-Z]{2,}[-/A-Z0-9]*\d+[-/A-Z0-9]*/g, '#').replace(/\d+/g, '0').slice(0, 60);
  const buttons = (scope) => page.locator(`${scope} button:visible:enabled, ${scope} [role=tab]:visible`).evaluateAll(bs => bs.map((b, i) => ({ i, label: (b.innerText || b.getAttribute('aria-label') || b.title || '').trim().replace(/\s+/g, ' ') })).filter(b => b.label));
  const modal = '.fixed.inset-0';
  const main = 'main button:visible:enabled, main [role=tab]:visible';
  const windowOpen = () => page.locator(`${modal}:visible`).count();
  const away = async () => (await windowOpen()) > 0 || !(new URL(page.url()).pathname.startsWith(path));
  /** presses one button of the page by its label, then every button of the window it opens; true when the page is still in place */
  const pressOne = async (b, trail) => {
    where = `${view} > ${trail}`; await page.locator(main).nth(b.i).click({ timeout: 1500 }).catch(() => {}); pressed++; await page.waitForTimeout(150); await check('after press');
    const inside = new Set();
    for (let k = 0; k < 20 && await windowOpen(); k++) {
      const n2 = (await buttons(modal)).find(x => !SKIP.test(x.label) && !/^(close|×|✕|x)$/i.test(x.label) && !inside.has(norm(x.label))); if (!n2) break;
      inside.add(norm(n2.label)); where = `${view} > ${trail} > ${n2.label.slice(0, 30)}`;
      await page.locator(`${modal} button:visible:enabled, ${modal} [role=tab]:visible`).nth(n2.i).click({ timeout: 1000 }).catch(() => {}); pressed++; await page.waitForTimeout(90); await check('in window');
    }
    if (await windowOpen()) { await page.keyboard.press('Escape'); await page.waitForTimeout(60); }
    if (await away()) { await page.goto(base + path).catch(() => {}); await page.waitForTimeout(1100); return false; }
    return true;
  };
  const top = [...new Map((await buttons('main')).filter(b => !SKIP.test(b.label)).map(b => [norm(b.label), b])).keys()]; top.forEach(l => seen.add(l));
  if (process.env.WALK_LIST) console.log(view, 'top:', top);
  const find = async (l) => (await buttons('main')).find(b => norm(b.label) === l);
  for (const l of top) {
    let b = await find(l);
    if (!b) { await page.goto(base + path).catch(() => {}); await page.waitForTimeout(1300); b = await find(l); } // an earlier tab hid it: back to how the page opens
    if (process.env.WALK_LIST) console.log('  ', l, b ? 'found' : 'gone'); if (!b) continue; const inPlace = await pressOne(b, b.label.slice(0, 40)); if (!inPlace) continue;
    for (let step = 0; step < 40; step++) { // whatever this button (a tab, a filter, a row) brought on screen
      const next = (await buttons('main')).find(x => !SKIP.test(x.label) && !seen.has(norm(x.label))); if (!next) break;
      seen.add(norm(next.label));
      if (!(await pressOne(next, `${b.label.slice(0, 24)} > ${next.label.slice(0, 30)}`))) { const again = await find(l); if (again) { await page.locator(main).nth(again.i).click({ timeout: 1500 }).catch(() => {}); await page.waitForTimeout(200); } }
    }
  }
  perPage.push(`${view} ${pressed - pressedBefore}`);
}
if (press) console.log(`# buttons pressed: ${perPage.join(', ')}`);
const loops = [...reqs].filter(([, n]) => n > 60); loops.forEach(([k, n]) => found.push(`loop | ${k} ×${n}`));
console.log(`# ${who}: ${opened} pages, ${pressed} buttons, ${found.length} findings`); found.forEach(f => console.log(' -', f)); await browser.close();
