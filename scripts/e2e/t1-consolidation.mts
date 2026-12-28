/** Fix 14 T1: LCL consolidation in a company without a saved box: what is typed in the first box is kept, saved and printed. Usage: npx tsx scripts/e2e/t1-consolidation.mts <fresh seed.json> <who> */
import { open } from './kit.mts';
const [,, seed, who = 'owner'] = process.argv; const k = await open(seed!, who); const { page, ok } = k;
await k.go('/consolidation'); const box = page.locator('main input').first();
await page.locator('[data-lcl-seal]').fill('LCL778899'); await box.fill('MSKU1234565'); await page.waitForTimeout(400);
ok('typing stays in the box', (await box.inputValue()) === 'MSKU1234565' && (await page.locator('[data-lcl-seal]').inputValue()) === 'LCL778899');
await page.waitForTimeout(5000); await page.reload(); await page.waitForSelector('main input'); await page.waitForTimeout(1500);
ok('it is still there after a reload', (await page.locator('main input').first().inputValue()) === 'MSKU1234565', await page.locator('main input').first().inputValue());
await page.locator('main button:has-text("Preview")').first().click(); await page.waitForTimeout(900);
const text = await page.locator('#printable-document').innerText().catch(() => ''); ok('the manifest opens with the box and the seal', text.includes('MSKU1234565') && text.includes('LCL778899') && !/undefined|NaN|null/.test(text), text.slice(0, 300));
await page.screenshot({ path: process.argv[4] || '/tmp/lcl.png' }); await k.end(); process.exit(0);
