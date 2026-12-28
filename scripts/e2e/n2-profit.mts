/** Fix 14 N2 click-through: strip = tab = report = Excel for a real job; roles.  npx tsx scripts/e2e/n2-profit.mts <seed.json> */
import { inr, open, xlsxNumbers } from './kit.mts';
const seed = process.argv[2]!; const JOB = 'AL-260002';
{
  const k = await open(seed, 'owner'); await k.go(`/shipments/${JOB}`);
  const f = async (id: string) => k.text(`[data-profit="${id}"]`); const strip = { sell: await f('sell'), buy: await f('buy'), profit: await f('profit'), pct: await f('pct') };
  k.ok('strip shows four figures', /^₹/.test(strip.sell) && /^₹/.test(strip.buy) && /%$/.test(strip.pct), strip);
  await k.page.locator('[data-profit-strip]').click(); await k.page.waitForTimeout(500); const tab = await k.text('main');
  k.ok('press opens Charges & P&L with the same figures', tab.includes(`True Margin: ${strip.profit} (${strip.pct})`) && tab.includes(`Revenue: ${strip.sell}`) && tab.includes(`Effective Cost (Per-Head): ${strip.buy}`));
  await k.go('/reports'); await k.page.locator('button:text-is("Profit")').click(); const totals: string[] = [];
  for (const g of ['month', 'customer', 'lane', 'salesperson']) { await k.page.locator(`[data-profit-group="${g}"]`).click(); await k.page.waitForTimeout(250); totals.push((await k.text('[data-profit-total]')).replace(/\s+/g, ' ')); }
  k.ok('the same total however it is grouped', new Set(totals).size === 1, totals);
  await k.page.locator('[data-profit-group="lane"]').click(); const screen = await k.page.locator('[data-profit-row]').evaluateAll((r: HTMLElement[]) => r.map(x => [...x.querySelectorAll('td')].map(t => t.innerText.trim())));
  const nums = new Map(xlsxNumbers(await k.download(() => k.page.locator('[data-profit-excel]').click())));
  k.ok('Excel lines equal the screen', screen.length > 1 && screen.every((r: string[], i: number) => inr(nums.get(`D${5 + i}`)!) === r[3] && inr(nums.get(`E${5 + i}`)!) === r[4] && inr(nums.get(`F${5 + i}`)!) === r[5]), screen);
  k.ok('Excel total equals the screen', totals[0]!.includes(inr(nums.get(`F${5 + screen.length}`)!)));
  let found = false; for (let i = 0; i < screen.length && !found; i++) { await k.page.locator('[data-profit-row] button').nth(i).click(); await k.page.waitForTimeout(150); const row = k.page.locator('tr', { has: k.page.locator(`[data-profit-job="${JOB}"]`) }); if (await row.count()) { const t = await row.innerText(); k.ok('the job line behind the report equals the strip', t.includes(strip.sell) && t.includes(strip.buy) && t.includes(strip.profit) && t.includes(strip.pct), t); found = true; await k.page.locator(`[data-profit-job="${JOB}"]`).click(); await k.page.waitForTimeout(700); k.ok('and opens the job', k.page.url().endsWith(`/shipments/${JOB}`)); } else await k.page.locator('button:has-text("Back")').first().click(); }
  k.ok('the job is in the report', found); await k.end();
}
for (const who of ['ops', 'sal']) { const k = await open(seed, who); await k.go(`/shipments/${JOB}`); k.ok('the job opens without any profit figure', (await k.text('main')).includes(JOB) && await k.page.locator('[data-profit-strip]').count() === 0); await k.go('/reports'); k.ok('no profit report', await k.page.locator('button:text-is("Profit")').count() === 0); await k.end(); }
{ const k = await open(seed, 'fin'); await k.go('/reports'); await k.page.locator('button:text-is("Profit")').click(); await k.page.waitForTimeout(500); k.ok('Finance sees the report', await k.page.locator('[data-profit-total]').count() === 1); await k.page.locator('[data-profit-row] button').first().click(); await k.page.waitForTimeout(300); k.ok('jobs shown as text (Finance has no Shipments page)', await k.page.locator('span[data-profit-job]').count() > 0 && await k.page.locator('button[data-profit-job]').count() === 0); await k.end(); }
