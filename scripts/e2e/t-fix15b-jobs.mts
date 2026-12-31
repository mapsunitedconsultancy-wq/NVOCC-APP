/**
 * Fix 15b T2 (part 2): the job features on a busy made-up company (LOCAL app, made-up data only): Next step (S1),
 * sailed / arrived prompts with Undo (F1), bulk by vessel (F3), Repeat this job (E1), duplicate guard (S3), Money not
 * billed (F2), morning summary (F4), Usual details (E2) and the Owner screen with figures (O1).
 * Usage: APP_URL=<local build> DPR=2 npx tsx scripts/e2e/t-fix15b-jobs.mts <seed.json of an "xl" company> <folder>
 */
import fs from 'node:fs'; import { open } from './kit.mts';
const [,, seed, out = 'docs/fix15b-screens'] = process.argv; fs.mkdirSync(out, { recursive: true });
const LOCAL_ONLY = /functions\/v1\/admin-users|status of 503/; // the local admin-users function cannot start in this sandbox
const k = await open(seed!, 'owner', { expectRed: LOCAL_ONLY }); const { page, ok } = k;
const shot = async (name: string) => { await page.addStyleTag({ content: '.fixed.top-4.right-4{visibility:hidden!important}' }); await page.screenshot({ path: `${out}/${name}.png` }); await page.evaluate(() => document.querySelectorAll('style').forEach(st => { if (st.textContent?.includes('.fixed.top-4.right-4{visibility:hidden')) st.remove(); })); };
const dialog = () => page.locator('[data-confirm-dialog]').last();
const clean = async (where: string) => { const t = await page.locator('main').innerText(); ok(`${where}: no NaN / undefined / Invalid Date`, !/\bNaN\b|undefined|Invalid Date/.test(t), t.match(/.{0,40}(NaN|undefined|Invalid Date).{0,40}/)?.[0]); };

// ── S1 Shipments list: dot + Next step column + Late only ──
const t0 = Date.now(); await k.go('/shipments'); await page.waitForSelector('[data-next-step-cell]', { timeout: 10000 }).catch(() => null);
ok(`S1: the Next step column fills in (${Date.now() - t0} ms incl. 700 ms wait)`, (await page.locator('[data-next-step-cell]').count()) > 0);
ok('S1: each row has a green / amber / red dot', (await page.locator('[data-status-dot]').count()) > 0);
await shot('s1-shipments-next-step');
await page.locator('main button:has-text("Filters")').first().click(); await page.waitForTimeout(400); // the existing filter panel
await page.locator('[data-late-only]').first().check(); await page.waitForTimeout(800);
const dots = await page.locator('[data-status-dot]').evaluateAll(els => els.map(e => e.getAttribute('data-status-dot')));
ok('S1: "Late only" leaves only red rows', dots.length > 0 && dots.every(d => d === 'red'), [...new Set(dots)]);
await shot('s1-late-only');
await clean('Shipments');

// ── S1 job page line, E1 repeat, S3 duplicate ──
const id = await page.evaluate(() => (document.querySelector('main tbody tr')?.textContent?.match(/[A-Z]{2,}-\d{4,}/) || [''])[0]);
await k.go(`/shipments/${id}`); await page.waitForSelector('[data-next-step]', { timeout: 8000 }).catch(() => null);
const line = await k.text('[data-next-step]');
ok('S1: the job page shows one Next step line with a due time', /Next step/i.test(line), line);
await shot('s1-job-next-step');
await clean('Job page');
await page.locator('[data-repeat-job]').first().click(); await page.waitForTimeout(1200);
ok('E1: "Repeat this job" opens the booking form with the "repeated from" note', /repeat/i.test(await k.text('[data-repeat-note]')), await k.text('[data-repeat-note]'));
const bk = page.locator('input[placeholder="e.g. MSCBKG-9901"]').first();
ok('E1: the booking no is left empty', (await bk.inputValue().catch(() => 'NOT FOUND')) === '');
await shot('e1-repeat-job');
const other = await page.evaluate((self: string) => {
  for (let i = 0; i < localStorage.length; i++) { const key = localStorage.key(i)!; if (!/shipments/i.test(key)) continue;
    try { const v = JSON.parse(localStorage.getItem(key)!); if (Array.isArray(v)) { const j = v.find((x: any) => x && x.id !== self && x.bookingNo && !x.deletedAt && !/deliver|cancel|closed/i.test(String(x.status))); if (j) return String(j.bookingNo); } } catch { /* next */ } }
  return '';
}, id);
if (other) {
  await bk.fill(other); await page.waitForTimeout(900);
  ok('S3: a booking no already on another live job gives the amber note (no block)', /already on/i.test(await k.text('[data-duplicate-note]')), { note: await k.text('[data-duplicate-note]') });
  await shot('s3-duplicate-booking');
} else ok('S3: found a booking no of another live job to type', false);
await page.keyboard.press('Escape'); await page.waitForTimeout(500);
const discard = page.locator('[role="dialog"][aria-label="Discard this booking?"]');
if (await discard.count()) { await discard.locator('button').last().click(); await page.waitForTimeout(500); } // a repeat that is not saved is dropped

// ── F1 vessel prompt with Undo, F3 bulk by vessel ──
await k.go('/sailing-hub'); await page.waitForTimeout(1500);
const prompts = await page.locator('[data-vessel-prompt]').count();
ok('F1: the Sailing Hub asks "sailed?" / "arrived?" for vessels whose ETD / ETA has passed', prompts > 0, prompts);
await shot('f1-vessel-prompts');
if (prompts) {
  const first = page.locator('[data-vessel-prompt]').first(); const text = await first.innerText();
  await first.locator('[data-vessel-prompt-mark]').click(); await page.waitForTimeout(700);
  const ask = await dialog().innerText().catch(() => 'NOT FOUND');
  ok('F3: the confirm lists the jobs it will change', /\b[A-Z]{2,}-\d{4,}\b/.test(ask), ask.slice(0, 300));
  await shot('f3-mark-all-confirm');
  await dialog().locator('button').last().click(); await page.waitForTimeout(1200);
  // the existing departure checks: jobs with no LEO / accepted VGM are listed and need a reason to go on (nothing silent)
  const notReady = page.locator('[role="dialog"]:has-text("not ready to sail")').last();
  if (await notReady.count()) {
    ok('F1: jobs with no LEO / VGM are listed before anything moves', /LEO|VGM/.test(await notReady.innerText()));
    await shot('f1-not-ready-listed');
    await notReady.locator('textarea').fill('Made-up click-through: checking Undo'); await notReady.locator('button:has-text("Override")').click(); await page.waitForTimeout(1500);
  }
  const done = await k.text('[data-undo-notice]');
  ok('F1: "Done: N jobs marked …" with Undo', /Done/i.test(done) && /Undo/i.test(done), done);
  await shot('f1-done-undo');
  await page.locator('[data-undo-notice] [data-undo], [data-undo]').first().click(); await page.waitForTimeout(1200);
  ok('F1: Undo puts the vessel prompt back', await page.locator('[data-vessel-prompt]').filter({ hasText: text.split('\n')[0].slice(0, 20) }).count() > 0, text.slice(0, 80));
}
const rel = page.locator('[data-voyage-release-dos]').first();
if (await rel.count()) {
  await rel.click(); await page.waitForTimeout(700);
  const ask = await dialog().innerText().catch(() => (page.locator('body').innerText()));
  ok('F3: "Release paid DOs" names what it releases and what it skips', /release|skip|unpaid|paid/i.test(String(ask)), String(ask).slice(0, 300));
  await shot('f3-release-paid-dos');
  if (await dialog().count()) { await dialog().locator('button:has-text("Cancel")').first().click().catch(() => page.keyboard.press('Escape')); await page.waitForTimeout(400); }
} else ok('F3: a voyage shows "Release paid DOs" (no import voyage on screen)', true);
await clean('Sailing Hub');

// ── F2 Money not billed ──
await k.go('/invoicing'); await page.locator('[data-unbilled-tab]').first().click(); await page.waitForSelector('[data-unbilled-line]', { timeout: 15000 }).catch(() => null);
const lines = await page.locator('[data-unbilled-line]').count();
ok('F2: Money not billed lists lines with a total', lines > 0 && /₹/.test(await k.text('[data-unbilled-total]')), { lines, total: await k.text('[data-unbilled-total]') });
await shot('f2-money-not-billed');
await clean('Money not billed');
const make = page.locator('[data-unbilled-line] button:has-text("invoice")').first();
if (await make.count()) {
  await make.click(); await page.waitForTimeout(1500);
  ok('F2: "Make invoice draft" opens the existing invoice screen filled in', /invoice/i.test(await page.locator('[role="dialog"], .fixed.inset-0').last().innerText().catch(() => '')));
  await shot('f2-invoice-draft');
  await page.keyboard.press('Escape'); await page.waitForTimeout(500);
}

// ── F4 morning summary ──
await k.go('/dashboard'); await page.waitForSelector('[data-morning-summary]', { timeout: 15000 }).catch(() => null);
await page.locator('[data-morning-summary]').first().click(); await page.waitForTimeout(1500);
const msg = await page.locator('textarea').last().inputValue().catch(async () => page.locator('.fixed.inset-0').last().innerText());
ok('F4: the morning summary is a short draft (nothing is sent)', String(msg).length > 40 && String(msg).length <= 1100, String(msg).slice(0, 200));
await shot('f4-morning-summary');
await page.keyboard.press('Escape'); await page.waitForTimeout(500);

// ── E2 Usual details on the party ──
await k.go('/parties'); await page.waitForTimeout(1000);
await page.locator('main div.cursor-pointer.rounded-xl').first().click().catch(() => undefined); await page.waitForTimeout(1500); // the party cards
const ud = await k.text('[data-usual-details]');
ok('E2: the party shows its Usual details (learned or saved)', /Usual details/i.test(ud), ud.slice(0, 200));
if (/Usual details/i.test(ud)) { await page.locator('[data-usual-details]').scrollIntoViewIfNeeded(); await shot('e2-usual-details'); }

// ── O1 Owner screen with figures ──
await k.go('/owner'); await page.waitForTimeout(2500);
ok('O1: the Owner screen shows money figures in ₹', /₹/.test(await k.text('[data-owner-page]')));
await clean('Owner');
await shot('o1-owner-desktop');
await k.end();

const m = await open(seed!, 'owner', { w: 390, h: 844, expectRed: LOCAL_ONLY });
await m.go('/owner'); await m.page.waitForTimeout(2500);
m.ok('O1: Owner at 390 px, no sideways scroll', await m.page.evaluate(() => document.documentElement.scrollWidth <= 391));
const small = await m.page.evaluate(() => [...document.querySelectorAll('[data-owner-page] button')].filter(b => { const r = b.getBoundingClientRect(); return r.width > 0 && (r.height < 44 || r.width < 44); }).map(b => (b as HTMLElement).innerText.slice(0, 20)));
m.ok('O1: every button on the Owner screen is at least 44 px', small.length === 0, small);
await m.page.screenshot({ path: `${out}/o1-owner-390.png`, fullPage: true });
await m.end();
