/**
 * Fix 14 N1 click-through: signs in, searches one real record of every kind, presses Enter and checks the exact record is
 * on screen.   APP_URL=... npx tsx scripts/e2e/n1-search.mts <seed.json> <login> [screenshot folder]
 */
import fs from 'node:fs'; import { createRequire } from 'node:module'; import { fixtureCompany } from './fixtureCompany';
const { chromium } = createRequire(import.meta.url)('playwright'); const [, , seedFile, who, shots] = process.argv; const seed = JSON.parse(fs.readFileSync(seedFile!, 'utf8')); const base = process.env.APP_URL || 'http://localhost:5199';
const c = fixtureCompany(new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10)); const spaced = (n: string) => `${n.slice(0, 4).toLowerCase()} ${n.slice(4, 10)} ${n.slice(10)}`;
const j = c.shipments[0]; const open = c.shipments.find((x: any) => x.status !== 'delivered' && x.id !== j.id); const inv = c.invoices.find((x: any) => x.payments?.length); const cn = c.invoices.find((x: any) => x.invoiceType === 'Credit Note');
// kind, what is typed, what must be on the page afterwards, the page
const CASES: Array<[string, string, string, RegExp]> = [
  ['shipment', j.id.toLowerCase(), j.id, /\/shipments\//], ['shipment', open.bookingNo.toLowerCase(), open.id, /\/shipments\//], ['container', spaced(open.containers[1].containerNumber), open.containers[1].containerNumber, /container-control|shipments/], ['container', open.containers[0].sealNumber, open.containers[0].containerNumber, /container-control|shipments/],
  ['hbl', c.hbls[3].hblNumber, c.hbls[3].hblNumber, /\/hbl\//], ['mbl', c.mbls[2].mblNumber, c.mbls[2].mblNumber, /\/mbl\//], ['si', c.shippingInstructions[1].siNumber, c.shippingInstructions[1].siNumber, /shipping-instructions/], ['vgm', c.vgmDeclarations[2].vgmNumber, c.vgmDeclarations[2].containerNumber, /\/vgm/], ['do', c.deliveryOrders[0].doNumber, c.deliveryOrders[0].doNumber, /delivery-orders/],
  ['invoice', inv.invoiceNumber, inv.invoiceNumber, /\/invoices\//], ['credit_note', cn.invoiceNumber, cn.invoiceNumber, /\/invoices\//], ['receipt', inv.payments[0].receiptNo, inv.payments[0].receiptNo, /\/invoices\//], ['vendor_bill', c.vendorBills[1].billNumber, c.vendorBills[1].billNumber, /payables/], ['quote', c.salesQuotations[1].quoteNumber, c.salesQuotations[1].quoteNumber, /\/quotes\//],
  ['party', c.parties[2].gstin.toLowerCase(), c.parties[2].name, /\/crm\//], ['sailing', `${c.sailings[1].vesselName} ${c.sailings[1].voyageNo}`, c.sailings[1].voyageNo, /sailing-hub/], ['document', c.documents[1].fileName, c.documents[1].fileName, /documents/],
];
const browser = await chromium.launch(); const ctx = await browser.newContext({ viewport: { width: Number(process.env.W || 1440), height: Number(process.env.H || 900) }, timezoneId: 'Asia/Kolkata', locale: 'en-IN' }); const page = await ctx.newPage(); let bad = 0; const red: string[] = [];
page.on('console', (m: any) => m.type() === 'error' && red.push(m.text().slice(0, 200))); page.on('pageerror', (e: Error) => red.push(`CRASH ${e.message}`));
await page.goto(`${base}/login`); await page.locator('input[placeholder="ops@company.com"]').first().fill(seed.logins[who!]); await page.locator('input[placeholder="••••••••••••"]').first().fill(seed.password); await page.locator('button[type="submit"]').first().click(); await page.waitForTimeout(4000);
await page.keyboard.press('Control+k'); await page.waitForSelector('[data-search-window]'); const groups = (await page.locator('[data-search-tab]').evaluateAll((b: Element[]) => b.map(x => x.getAttribute('data-search-tab')))) as string[]; console.log(`${who} may search: ${groups.join(', ')}`);
if (shots) await page.screenshot({ path: `${shots}/n1-empty.png` }); await page.keyboard.press('Escape');
for (const [kind, typed, want, path] of CASES) {
  await page.keyboard.press('Control+k'); await page.waitForSelector('[data-search-window] input'); await page.waitForTimeout(120); await page.keyboard.type(typed); await page.waitForTimeout(350);
  const hits = page.locator(`[data-result="${kind}"]`); const n = await hits.count();
  if (!groups.includes(kind)) { const okay = n === 0; if (!okay) bad++; console.log(`${okay ? 'ok' : 'NOT OK'} - ${kind}: hidden for ${who}`); await page.keyboard.press('Escape'); continue; }
  if (!n) { bad++; console.log(`NOT OK - ${kind}: "${typed}" found nothing`); await page.keyboard.press('Escape'); continue; }
  if (shots && kind === 'container') await page.screenshot({ path: `${shots}/n1-container.png` });
  await hits.first().click(); await page.waitForTimeout(900);
  const text = (await page.locator('body').innerText()) + (await page.locator('input').evaluateAll((i: HTMLInputElement[]) => i.map(x => x.value).join(' '))); const here = new URL(page.url()).pathname; const okay = text.includes(want) && path.test(here); if (!okay) { bad++; if (shots) await page.screenshot({ path: `${shots}/n1-bad-${kind}.png` }); }
  console.log(`${okay ? 'ok' : 'NOT OK'} - ${kind}: "${typed}" opens ${want} at ${here}`);
  for (let i = 0; i < 3 && await page.locator('.fixed.inset-0:visible').count(); i++) { await page.keyboard.press('Escape'); await page.waitForTimeout(150); const x = page.locator('.fixed.inset-0:visible button[aria-label*="lose"], .fixed.inset-0:visible button[title*="lose"]').first(); if (await x.count()) await x.click().catch(() => {}); }
}
console.log(red.length ? `red console lines: ${[...new Set(red)].join(' | ')}` : 'no red console lines'); console.log(bad ? `${bad} NOT OK` : 'all ok'); await browser.close(); process.exit(bad || red.length ? 1 : 0);
