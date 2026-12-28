/** Fix 14 N3 click-through: Outstanding = card = party page = Excel; statement, reminder draft, receipt on an old bill; roles.  npx tsx scripts/e2e/n3-outstanding.mts <seed.json> */
import { inr, open, xlsxNumbers } from './kit.mts';
const seed = process.argv[2]!; const num = (t: string) => Number((t.match(/-?₹[\d,]+(\.\d+)?/)?.[0] || '0').replace(/[₹,]/g, ''));
for (const who of ['owner', 'fin']) {
  const k = await open(seed, who); const { page } = k; await k.go('/invoicing');
  const card = num(await k.text('main p.text-xl')); await page.locator('button:text-is("Outstanding Tracking")').click(); await page.waitForSelector('[data-outstanding-row]');
  const rows: string[][] = await page.locator('[data-outstanding-row]').evaluateAll((r: HTMLElement[]) => r.map(x => [x.dataset.outstandingRow!, ...[...x.querySelectorAll('td')].slice(1, 6).map(t => t.innerText.split('\n')[0]!.trim())]));
  const totals = rows.map(r => num(r[1]!)); const total = num(await k.text('[data-outstanding-total] td:nth-child(2)'));
  k.ok('customers listed, biggest first', rows.length > 1 && totals.every((n, i) => !i || totals[i - 1]! >= n), rows);
  k.ok('the buckets of each line add up to its total', rows.every(r => Math.abs(num(r[1]!) - r.slice(2).reduce((n, c) => n + num(c), 0)) < 0.01), rows);
  k.ok('the total line adds up and equals the card on top', Math.abs(totals.reduce((a, b) => a + b, 0) - total) < 0.01 && total === card, [total, card]);
  k.ok('the open bills below add up to the same total', num((await k.text('text=/Total outstanding/')).split(':').pop()!) === total, await k.text('text=/Total outstanding/'));
  const cells = new Map(xlsxNumbers(await k.download(() => page.locator('[data-outstanding-excel]').click())));
  k.ok('Excel lines equal the screen', rows.every((r, i) => inr(cells.get(`G${5 + i}`)!) === r[1]), [...cells].slice(0, 12)); k.ok('Excel total equals the screen', cells.get(`G${5 + rows.length}`) === total);
  // statement
  await page.locator('[data-outstanding-row] button').first().click(); await page.waitForSelector('[data-party-statement]'); const ageing = await k.text('[data-statement-ageing]');
  k.ok('the statement opens with the same open total', ageing.includes(rows[0]![1]!), ageing); await page.locator('[data-statement-pdf]').click(); await page.waitForTimeout(900);
  const print = await page.evaluate(() => document.body.innerText); k.ok('the statement PDF shows the customer and the total', print.includes(rows[0]![0]!) && print.includes(rows[0]![1]!)); await page.keyboard.press('Escape'); await page.waitForTimeout(300);
  while (await page.locator('[role="dialog"] button[aria-label*="lose" i]').count()) { await page.locator('[role="dialog"] button[aria-label*="lose" i]').last().click(); await page.waitForTimeout(250); }
  // reminder
  await page.locator('[data-prepare-reminder]').first().click(); await page.waitForSelector('[data-message-text]'); const box = page.locator('[data-message-text]').first(); const text = await box.inputValue();
  k.ok('the reminder names the total and has no holes', text.includes(rows[0]![1]!.replace(/\.00$/, '')) && !/undefined|NaN|missing/.test(text), text); await box.fill(`${text}\nCHANGED BY HAND ${who}`);
  await k.opened(); const wa = page.locator('[role="dialog"] button:has-text("WhatsApp")').first(); const mail = page.locator('[role="dialog"] button:text-is("Email")').first(); const via = (await wa.isEnabled()) ? wa : mail; await via.click(); await page.waitForTimeout(300); const urls = await k.opened();
  k.ok('it opens a draft with the changed text, nothing is sent', urls.length === 1 && /^(https:\/\/wa\.me\/|mailto:)/.test(urls[0]!) && decodeURIComponent(urls[0]!).includes(`CHANGED BY HAND ${who}`), urls.map(u => u.slice(0, 60)));
  await page.locator('[data-message-attach]').click(); await page.waitForTimeout(700); k.ok('the statement PDF is one press away in the reminder', (await page.evaluate(() => document.body.innerText)).includes('Statement')); await page.keyboard.press('Escape');
  await page.waitForTimeout(2500); await k.go('/communication'); if (who === 'owner') k.ok('Communication Hub has the message that was really opened', (await k.text('main')).includes(`CHANGED BY HAND ${who}`));
  // search window -> tab, clean address
  await k.go('/invoicing'); await page.keyboard.press('Control+k'); await page.waitForTimeout(400); await page.locator('text=Who owes what, and since when').first().click(); await page.waitForTimeout(900);
  k.ok('Ctrl+K "Outstanding" opens the report', await page.locator('[data-outstanding-report]').count() === 1 && !page.url().includes('tab')); k.ok('and leaves the search box empty', (await page.locator('input[placeholder^="Search invoice"]').inputValue()) === '');
  await page.locator('input[placeholder^="Search invoice"]').fill('zzzz nobody'); await page.waitForTimeout(300); k.ok('a search with no match says so', (await k.text('[data-outstanding-report]')).includes('No customer with money open matches this'));
  await k.end();
}
for (const who of ['ops', 'sal']) { const k = await open(seed, who); await k.go('/invoicing'); k.ok('no Outstanding', await k.page.locator('[data-outstanding-report], button:text-is("Outstanding Tracking")').count() === 0); await k.end(); }
{ const k = await open(seed, 'owner', { w: 390, h: 844, light: true }); await k.go('/invoicing'); await k.page.locator('button:text-is("Outstanding Tracking")').click(); await k.page.waitForSelector('[data-outstanding-row]'); k.ok('phone: only the table scrolls sideways', await k.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)); await k.page.locator('[data-outstanding-report]').scrollIntoViewIfNeeded(); if (process.env.SHOTS) await k.page.screenshot({ path: `${process.env.SHOTS}/n3-phone-light.png` }); await k.end(); }
{ const k = await open(seed, 'owner'); await k.go('/invoicing'); await k.page.locator('button:text-is("Outstanding Tracking")').click(); await k.page.waitForSelector('[data-outstanding-row]'); if (process.env.SHOTS) await k.page.screenshot({ path: `${process.env.SHOTS}/n3-dark.png` }); await k.end(); }
{ // a receipt of ₹100 on an imported old bill: saved, and still there after signing in again
  const total = async (k: any) => { await k.go('/invoicing'); await k.page.locator('button:text-is("Outstanding Tracking")').click(); await k.page.waitForSelector('[data-outstanding-row]'); return num(await k.text('[data-outstanding-total] td:nth-child(2)')); };
  const k = await open(seed, 'fin'); const before = await total(k); const row = k.page.locator('tr', { hasText: 'Opening balance' }).first(); k.ok('the old bill is in the list', await row.count() === 1);
  await row.locator('button:text-is("Record Payment")').click(); await k.page.waitForSelector('[data-pay-confirm]'); const box = k.page.locator('[role="dialog"]'); await box.locator('input[type="number"]').first().fill('100'); await box.locator('[data-pay-utr]').fill(`E2E${Date.now()}`); await k.page.locator('[data-pay-confirm]').click(); await k.page.waitForTimeout(5000);
  k.ok('the total drops by ₹100 at once', Math.abs(before - 100 - await total(k)) < 0.01); await k.end();
  const again = await open(seed, 'owner'); again.ok('and it is saved: another login sees the same total', Math.abs(before - 100 - await total(again)) < 0.01); await again.end();
}
