/** Fix 14 N4 click-through: the Free time tab against the job page; the warning draft; add-a-rate; roles.  npx tsx scripts/e2e/n4-free-time.mts <seed.json> */
import { open } from './kit.mts';
const seed = process.argv[2]!;
const tab = async (k: any) => { await k.go('/container-control'); await k.page.locator('button:has-text("8. Free time")').click(); await k.page.waitForSelector('[data-free-time]'); };
for (const who of ['owner', 'ops']) {
  const k = await open(seed, who); const { page } = k; await tab(k);
  const rows: Array<{ box: string; group: string; cells: string[] }> = await page.locator('[data-free-row]').evaluateAll((r: HTMLElement[]) => r.map(x => ({ box: x.dataset.freeRow!, group: x.dataset.freeGroup!, cells: [...x.querySelectorAll('td')].map(t => t.innerText.trim()) })));
  k.ok('boxes listed', rows.length > 0, rows.length); const order = rows.map(r => ['Overdue', 'Critical', 'Watch', 'Safe', 'No rate'].indexOf(r.group)); k.ok('overdue first, no-rate last', order.every((n, i) => !i || order[i - 1]! <= n), rows.map(r => r.group));
  const near = rows.filter(r => r.group === 'Overdue' || r.group === 'Critical').length; k.ok('the number on the tab is the boxes to act on', (await k.text('button:has-text("8. Free time")')).includes(`${near} due`));
  k.ok('no holes', !/undefined|NaN|Invalid|Infinity/.test(await k.text('[data-free-time]')));
  const charged = rows.find(r => /[1-9]/.test(r.cells[6]!)); k.ok('a box with a charge is in the data', Boolean(charged), rows.map(r => r.cells[6]));
  if (charged) { await page.locator(`[data-free-row="${charged.box}"] td:nth-child(4) button`).click(); await page.waitForTimeout(900); const amount = charged.cells[6]!.match(/₹[\d,]+/)![0]; const seen = await page.evaluate(() => document.body.innerText); k.ok(`the job page shows the same charge for ${charged.box}`, seen.includes(charged.box) && seen.includes(amount), amount); await tab(k); }
  const warn = page.locator('[data-free-row] [data-free-warn]:not([disabled])').first(); await warn.click(); await page.waitForSelector('[data-message-text]'); const text = await page.locator('[data-message-text]').first().inputValue();
  k.ok('the warning lists boxes and has no holes', /free/i.test(text) && !/undefined|NaN|missing/.test(text) && rows.some(r => text.includes(r.box)), text); await k.opened();
  const b = page.locator('[role="dialog"] button:has-text("WhatsApp"):not([disabled]), [role="dialog"] button:text-is("Email"):not([disabled])').first(); await b.click(); const u = await k.opened(); k.ok('it opens a draft, nothing is sent', u.length === 1 && /^(https:\/\/wa\.me|mailto:)/.test(u[0]!)); await page.keyboard.press('Escape'); await page.waitForTimeout(2500);
  await k.go('/communication'); k.ok('Communication Hub has it', (await k.text('main')).includes(rows.find(r => text.includes(r.box))!.box));
  await tab(k); const rate = page.locator('[data-free-add-rate]').first(); if (await rate.count()) { await rate.click(); await page.waitForTimeout(700); k.ok('"Add a rate" goes to the D&D rates', await page.locator('[data-dd-tariffs]').isVisible()); }
  await tab(k); await page.locator('[data-free-filter="direction"]').selectOption('Export'); await page.waitForTimeout(200); k.ok('the filter works', await page.locator('[data-free-row]').count() > 0 && !(await k.text('[data-free-time] tbody')).includes('· Import'));
  await tab(k); if (await page.locator('[data-free-warn-all]').isEnabled()) { await page.locator('[data-free-warn-all]').click(); await page.waitForTimeout(500); k.ok('"Warn customers" makes one message per customer', await page.locator('[data-message-text]').count() > 0); }
  await k.end();
}
{ const k = await open(seed, 'sal'); await k.go('/container-control'); k.ok('Sales has no Container Control', await k.page.locator('button:has-text("8. Free time")').count() === 0); await k.end(); }
for (const o of [{ w: 390, h: 844, light: true, n: 'phone-light' }, { w: 1440, h: 900, light: false, n: 'dark' }]) { const k = await open(seed, 'owner', o); await tab(k); k.ok(`${o.n}: only the table scrolls sideways`, await k.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)); await k.page.locator('[data-free-time]').scrollIntoViewIfNeeded(); if (process.env.SHOTS) await k.page.screenshot({ path: `${process.env.SHOTS}/n4-${o.n}.png` }); await k.end(); }
