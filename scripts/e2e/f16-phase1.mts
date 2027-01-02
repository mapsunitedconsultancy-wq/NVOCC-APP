/**
 * Fix 16 Phase 1 click-through (SYNC CHECK 1): a NEW empty company on the LOCAL app, made-up data only.
 * Add usual charge heads (no prices, no duplicates) > Tariff: import 10 rows from a sheet (preview first), a refused row,
 * add one by hand, overlap refused > a second tab sees the rows after reload > customer rate on the party page >
 * a quote on the lane fills from the tariff. Pictures go to the folder given.
 * Usage: APP_URL=<local build> npx tsx scripts/e2e/f16-phase1.mts <seed.json of an "empty" company> [folder]
 */
import fs from 'node:fs'; import path from 'node:path'; import { open } from './kit.mts';
const [,, seed, out = 'docs/fix16-screens'] = process.argv; fs.mkdirSync(out, { recursive: true });
const LOCAL_ONLY = /functions\/v1\/admin-users|status of 503/;
const k = await open(seed!, 'owner', { expectRed: LOCAL_ONLY }); const { page, ok } = k;
const shot = async (name: string) => { await page.addStyleTag({ content: '.fixed.top-4.right-4{visibility:hidden!important}' }); await page.screenshot({ path: `${out}/${name}.png`, fullPage: false }); };
const tab = async (label: string) => { await page.locator(`main button:has-text("${label}"):visible`).first().click(); await page.waitForTimeout(500); };
const clean = async (where: string) => { const t = await page.locator('main').innerText(); ok(`${where}: no NaN / undefined / Invalid Date / ₹NaN`, !/\bNaN\b|undefined|Invalid Date|₹NaN/.test(t), t.match(/.{0,40}(NaN|undefined|Invalid Date).{0,40}/)?.[0]); };

// the first screen of a new company: create the company (the same form as Fix 15b T2)
await k.go('/settings'); await page.waitForTimeout(800);
if ((await page.locator('main button:has-text("Create my company")').count()) > 0) {
  const ph = (p: string) => page.locator(`main input[placeholder="${p}"]`).first();
  await ph('e.g. Gandhidham Ocean Liners Pvt Ltd').fill('Made-up Freight Pvt Ltd');
  await ph('e.g. 24AARCM6698J1ZK').fill('24AAKCK4521P1Z7'); await ph('e.g. AARCM6698J').first().fill('AAKCK4521P');
  await ph('+91 10-digit mobile').fill('+91 9000000001'); await ph('e.g. ops@firm.com').fill('ops@madeup-freight.test');
  await ph('e.g. Suite 402, Harbor Business Center, Port Zone').fill('Plot 1, Made-up Estate'); await ph('e.g. Gandhidham').fill('Kachchh'); await ph('e.g. Gujarat').fill('Gujarat'); await ph('e.g. 370201').fill('370201');
  await page.locator('main select').nth(1).selectOption({ index: 1 }).catch(() => undefined);
  await page.locator('main button:has-text("Create my company")').click(); await page.waitForTimeout(2500);
}

// 1.1 usual heads
await k.go('/settings'); await tab('Charge Master');
const rowsBefore = await page.locator('main table tbody tr').count();
await page.locator('[data-cm-add-usual]').click(); await page.waitForTimeout(900);
const rowsAfter = await page.locator('main table tbody tr').count();
ok('1.1: "Add usual NVOCC charge heads" adds the heads', rowsAfter >= 50, { rowsBefore, rowsAfter });
const cmText = await page.locator('main table').innerText();
ok('1.1: the heads carry no price (old default rate column is 0 or empty)', !/[1-9]\d{2,},?\d*\.\d\d/.test(cmText.split('\n').filter(l => /OFR|THC|DOC/.test(l)).join(' ')));
await shot('1.1-usual-heads');
await page.locator('[data-cm-add-usual]').click(); await page.waitForTimeout(900);
ok('1.1: a second tap adds nothing (no duplicates)', (await page.locator('main table tbody tr').count()) === rowsAfter);

// 1.2 Tariff: template, import preview, save
await k.go('/tariff'); await page.waitForTimeout(800);
ok('1.2: the Tariff screen opens (loaded when opened) with a clean empty state', (await k.text('[data-tariff-empty]')) !== 'NOT FOUND');
await clean('Tariff empty');
const head = 'Charge code,Direction (Export/Import),Service (FCL/LCL/Any),POL,POD,FPOD,Shipping line,Box type,Cargo (General/Hazardous/Reefer/OOG/Any),Basis,Currency,Sell rate,Buy rate,Minimum amount,Valid from,Valid to,Remarks';
const rows = [
  "OFR,Export,FCL,INMUN,AEJEA,,,40'HC,General,Per container (any),USD,850,700,,01-Jan-2027,31-Mar-2027,",
  "OFR,Export,FCL,INMUN,AEJEA,,,20'GP,General,Per container (any),USD,600,480,,01-Jan-2027,31-Mar-2027,",
  'BAF,Export,FCL,INMUN,AEJEA,,,Any,Any,Per container (any),USD,120,100,,01-Jan-2027,,',
  'THC,Export,Any,INMUN,,,,Any,Any,Per container (any),INR,15500,13200,,01-Jan-2027,,',
  'DOC,Export,Any,,,,,Any,Any,Per B/L,INR,4500,1200,,01-Jan-2027,,',
  'SEAL,Export,Any,,,,,Any,Any,Per container (any),INR,1200,450,,01-Jan-2027,,',
  'VGM,Export,Any,,,,,Any,Any,Per container (any),INR,2000,900,,01-Jan-2027,,',
  'THC-I,Import,Any,,INNSA,,,Any,Any,Per container (any),INR,9000,7500,,01-Jan-2027,,',
  'DO,Import,Any,,INNSA,,,Any,Any,Per B/L,INR,5000,0,,01-Jan-2027,,',
  'HAZ,Export,FCL,INMUN,AEJEA,,,Any,Hazardous,Per TEU,USD,100,,,01-Jan-2027,,',
  'NOSUCH,Export,FCL,INMUN,AEJEA,,,Any,Any,Per container (any),USD,1,,,01-Jan-2027,,',
];
const csv = path.join(out, '..', 'f16-tariff-import.csv'); fs.writeFileSync(csv, [head, ...rows].join('\n'));
await page.locator('input[type="file"][accept=".xlsx,.csv"]').setInputFiles(csv); await page.waitForTimeout(900);
const prev = await k.text('[data-import-preview]');
ok('1.2: the import shows a preview before saving: 10 to add, 1 refused (and why)', /10 to add/.test(prev) && /1 refused/.test(prev) && /NOSUCH/.test(prev), prev.slice(0, 300));
await shot('1.2-import-preview');
await page.locator('[data-import-save]').click(); await page.waitForTimeout(1200);
ok('1.2: 10 tariff rows saved', (await page.locator('[data-tariff-row]').count()) === 10, await page.locator('[data-tariff-row]').count());
await shot('1.2-tariff-list');
await clean('Tariff list');
// the same sheet again: nothing new to add (rows with the same slot and date are "change", not doubles)
await page.locator('input[type="file"][accept=".xlsx,.csv"]').setInputFiles(csv); await page.waitForTimeout(900);
const prev2 = await k.text('[data-import-preview]');
ok('1.2: importing the same sheet again adds no duplicates', /0 to add/.test(prev2), prev2.slice(0, 200));
await page.locator('[data-import-preview] button[aria-label="Close"]').click();

// 1.2 overlap refused by hand
await page.locator('[data-tariff-add]').click(); await page.waitForTimeout(400);
await page.locator('[data-rate-head] button').first().click(); await page.locator('[data-rate-head] input').fill('DOC'); await page.keyboard.press('Enter');
await page.locator('[data-rate-sell]').fill('5000'); await page.waitForTimeout(300);
await page.locator("[data-rate-save]").first().click(); await page.waitForTimeout(500);
const problem = await k.text('[data-rate-problem]');
ok('1.2: an overlapping row is refused, naming the other row', /overlap|already/i.test(problem) && /DOC/.test(problem), problem);
await shot('1.2-overlap-refused');
await page.locator('[data-rate-form] button:has-text("Cancel")').first().click().catch(() => undefined);

// SYNC CHECK 1 (i): a second tab sees the rows after reload
const page2 = await k.ctx.newPage(); await page2.goto(page.url().replace(/\/[^/]*$/, '/tariff')); await page2.waitForTimeout(2500);
ok('SYNC 1 (i): a second tab shows the 10 tariff rows after reload', (await page2.locator('[data-tariff-row]').count()) === 10, await page2.locator('[data-tariff-row]').count());
await page2.close();

// 1.3 customer rate: from the Tariff tab
await page.locator('[data-tariff-tab="customer"]').click(); await page.waitForTimeout(400);
ok('1.3: Customer rates tab: clean empty state', (await k.text('[data-tariff-empty]')) !== 'NOT FOUND');
await shot('1.3-customer-rates-empty');
// a customer rate: the customer is added from the dropdown's "+ Add new party" (returns with it picked)
await page.locator('[data-tariff-add]').click(); await page.waitForTimeout(400);
await page.locator('[data-rate-party] button').first().click(); await page.locator('[data-rate-party] button:has-text("Add new party")').click(); await page.waitForTimeout(500);
await page.locator('input[placeholder="e.g. Sunora Vitrified Exports Pvt Ltd"]').fill('Made-up Tiles Exports Pvt Ltd');
await page.locator('input[placeholder="Plot / Survey No, Industrial Estate, Pincode"]').fill('Plot 9, Made-up Estate, 363642').catch(() => undefined);
await page.locator('button[type="submit"]:has-text("Save & Select Party")').click(); await page.waitForTimeout(900);
ok('1.3: "+ Add new party" returns with the new customer picked', /Made-up Tiles/.test(await k.text('[data-rate-party]')), await k.text('[data-rate-party]'));
await page.locator('[data-rate-head] button').first().click(); await page.locator('[data-rate-head] input').fill('OFR'); await page.keyboard.press('Enter');
await page.locator('[data-rate-form] [aria-label="POL"]').fill('INMUN'); await page.waitForTimeout(500); await page.locator('[data-rate-form] [data-port-select] [role="option"]').first().click().catch(() => undefined);
await page.locator('[data-rate-form] [aria-label="POD"]').fill('AEJEA'); await page.waitForTimeout(500); await page.locator('[data-rate-form] [data-port-select] [role="option"]').first().click().catch(() => undefined);
await page.locator('[data-rate-form] select').nth(2).selectOption("40'HC").catch(() => undefined);
await page.locator('[data-rate-sell]').fill('800'); await page.waitForTimeout(300);
await shot('1.3-customer-rate-form');
await page.locator('[data-rate-save]').click(); await page.waitForTimeout(900);
ok('1.3: the customer rate is saved', (await page.locator('[data-tariff-row]').count()) === 1, await k.text('[data-rate-problem]'));
await shot('1.3-customer-rates');
// the party page shows the same rate in its Special rates tab
await k.go('/parties'); await page.waitForTimeout(700);
await page.locator('main :text("Made-up Tiles Exports Pvt Ltd")').first().click(); await page.waitForTimeout(700);
await page.locator('main button:has-text("Special rates")').first().click(); await page.waitForTimeout(900);
const sp = await k.text('[data-special-rates]');
ok('1.3: the party page Special rates panel shows the customer rate', /OFR/.test(sp) && /800/.test(sp), sp.slice(0, 300));
await shot('1.3-party-special-rates');
await clean('Party special rates');

console.log('done');
await k.end();
