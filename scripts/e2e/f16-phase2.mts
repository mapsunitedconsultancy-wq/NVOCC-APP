/**
 * Fix 16 Phase 2 click-through (SYNC CHECK 2), on the LOCAL app with made-up data, on the company Phase 1 set up
 * (tariff rows INMUN → AEJEA and the customer Made-up Tiles Exports Pvt Ltd).
 *  A. "Rate approval needed" OFF (the default): Sales saves a rate request -> it is Approved at once, the customer rate
 *     is made with the request's number, "Make booking" opens the booking wizard filled from the request.
 *  B. The owner turns it ON: Sales sends a request to HQ; Sales cannot approve it; the approval inbox and the Owner
 *     screen show the same pending count; the owner approves at a changed rate; another is rejected with a reason and
 *     leaves no customer rate. A Customer login never sees the page. The switch is turned back OFF at the end.
 * Usage: APP_URL=<local build> npx tsx scripts/e2e/f16-phase2.mts <seed.json> [folder]
 */
import fs from 'node:fs'; import { open, type Kit } from './kit.mts';
const [,, seed, out = 'docs/fix16-screens'] = process.argv; fs.mkdirSync(out, { recursive: true });
// the local Supabase does not serve the edge functions (admin-users, customer-portal): their 503 is expected here only
const LOCAL_ONLY = /functions\/v1\/(admin-users|customer-portal)|status of 503/;
const shot = async (k: Kit, name: string) => { await k.page.addStyleTag({ content: '.fixed.top-4.right-4{visibility:hidden!important}' }); await k.page.screenshot({ path: `${out}/${name}.png`, fullPage: false }); };
const clean = async (k: Kit, where: string) => { const t = await k.page.locator('main').innerText(); k.ok(`${where}: no NaN / undefined / Invalid Date`, !/\bNaN\b|undefined|Invalid Date|₹NaN/.test(t), t.match(/.{0,40}(NaN|undefined|Invalid Date).{0,40}/)?.[0]); };
const count = async (k: Kit, tab: string) => Number(await k.text(`[data-rr-count="${tab}"]`)) || 0;
const port = async (k: Kit, label: string, code: string) => {
  await k.page.locator(`[data-rate-request-form] [aria-label="${label}"]`).fill(code); await k.page.waitForTimeout(500);
  await k.page.locator('[data-rate-request-form] [data-port-select] [role="option"]').first().click().catch(() => undefined); await k.page.waitForTimeout(300);
};
/** a new request for the made-up customer on INMUN -> AEJEA, 1 x 40'HC, valid 60 days */
const newRequest = async (k: Kit, ask: string) => {
  await k.go('/rate-requests'); await k.page.waitForTimeout(700);
  await k.page.locator('[data-rr-new]').click(); await k.page.waitForTimeout(500);
  await k.page.locator('[data-rr-customer] button').first().click(); await k.page.locator('[data-rr-customer] input').fill('Made-up Tiles'); await k.page.keyboard.press('Enter'); await k.page.waitForTimeout(300);
  k.ok(`the customer is picked from the list (ask ${ask})`, /Made-up Tiles/.test(await k.text('[data-rr-customer]')), await k.text('[data-rr-customer]'));
  await port(k, 'POL', 'INMUN'); await port(k, 'POD', 'AEJEA');
  const to = new Date(Date.now() + 60 * 86400000).toISOString().slice(0, 10);
  await k.page.locator('[data-rate-request-form] input[type="date"]').nth(1).fill(to); await k.page.waitForTimeout(900);
  // cargo on the request (it must reach the booking unchanged: carry forward, Part M1)
  const commodity = k.page.locator('[data-rate-request-form] div:has(> span:has-text("Commodity")) input').first();
  if (await commodity.count()) await commodity.fill('Made-up ceramic tiles');
  await k.page.locator('[data-rate-request-form] [data-hs-input] input').fill('69072100'); await k.page.keyboard.press('Escape');
  const ofr = k.page.locator('[data-rr-line="OFR"] [data-rr-ask]').first();
  if (await ofr.count()) { await ofr.fill(ask); await k.page.waitForTimeout(200); }
};

// ── A. switch OFF (default) ─────────────────────────────────────────────────────────────────────────
const owner = await open(seed!, 'owner', { expectRed: LOCAL_ONLY });
await owner.go('/settings'); await owner.page.locator('main button:has-text("Approvals"):visible').first().click(); await owner.page.waitForTimeout(500);
owner.ok('Settings > Approvals has "Rate approval needed", OFF by default', (await owner.page.locator('[data-rate-approval-toggle]').isChecked()) === false, await owner.text('[data-rate-approval-switch]'));
await shot(owner, '2.0-rate-approval-switch-off');
// today's USD rate (an existing rule: a USD charge needs one); Finance or the owner adds it once a day
await owner.page.locator('main button:has-text("Exchange Rates"):visible').first().click(); await owner.page.waitForTimeout(400);
await owner.page.locator('main input[placeholder="e.g. 91.00"]').fill('90.50'); await owner.page.locator('main button:has-text("Save rate")').click(); await owner.page.waitForTimeout(700);
if (await owner.page.locator('[role="dialog"] button:has-text("Replace"), [role="alertdialog"] button:has-text("Replace")').count()) { await owner.page.locator('[role="dialog"] button:has-text("Replace"), [role="alertdialog"] button:has-text("Replace")').last().click(); await owner.page.waitForTimeout(500); }
await owner.page.waitForTimeout(1200);
await owner.end();

const sal = await open(seed!, 'sal', { expectRed: LOCAL_ONLY });
await sal.go('/rate-requests'); await sal.page.waitForTimeout(800);
sal.ok('Rate requests opens for Sales (loaded when opened), in "approval off" mode', (await sal.page.locator('[data-rr-approval-mode="off"]').count()) === 1);
await clean(sal, 'Rate requests list');
const approvedBefore = await count(sal, 'Approved');
await newRequest(sal, '780');
const lines = await sal.text('[data-rr-lines]');
sal.ok('2.2: the lines open filled from the tariff and the customer rate (OFR 850 tariff, 800 customer; THC, DOC …)', /OFR/.test(lines) && /850/.test(lines) && /800/.test(lines) && /THC/.test(lines) && /DOC/.test(lines), lines.slice(0, 400));
sal.ok('R9: Sales sees no buy rate or margin column', !/\bBuy\b|Margin/.test(lines.split('\n')[0] || ''));
sal.ok('the button says "Save (approved)" while approval is off', /Save \(approved\)/.test(await sal.text('[data-rr-send]')));
await shot(sal, '2.2-rate-request-form');
await sal.page.locator('[data-rr-send]').click(); await sal.page.waitForTimeout(1500);
sal.ok('OFF: the saved request is Approved at once (Approved tab +1)', (await count(sal, 'Approved')) === approvedBefore + 1, { before: approvedBefore, after: await count(sal, 'Approved'), problem: await sal.text('[data-rr-problem]') });
await sal.page.locator('[data-rr-tab="Approved"]').click(); await sal.page.waitForTimeout(400);
const apRow = await sal.text('[data-rr-row]');
sal.ok('the Approved row shows the RR number, 0 of 1 BLs used', /RR\/\d{2}-\d{2}\/\d{4}/.test(apRow) && /0 of 1 BLs used/.test(apRow), apRow);
await shot(sal, '2.3-approved-tab');
// SYNC 2 (i): the customer rate exists with the request's number and dates
const specialRates = async (k: Kit) => {
  await k.go('/parties'); await k.page.waitForTimeout(700);
  await k.page.locator('main :text("Made-up Tiles Exports Pvt Ltd")').first().click(); await k.page.waitForTimeout(700);
  await k.page.locator('main button:has-text("Special rates")').first().click(); await k.page.waitForTimeout(900);
  return (await k.page.locator('[data-special-rates] tbody tr').allInnerTexts()).filter(t => /OFR/.test(t));
};
const ofrRows = await specialRates(sal);
sal.ok('SYNC 2 (i): a customer rate from the request: OFR 780, "Rate request" as the source (party page)', ofrRows.some(t => /780/.test(t) && /Rate request/.test(t)), ofrRows);
sal.ok('the party page lists the request', /RR\/\d{2}-\d{2}\/\d{4}/.test(await sal.text('[data-party-rate-requests]')));
await shot(sal, '2.3-party-special-rates');
// SYNC 2 (ii): Make booking opens the wizard filled from the request
await sal.go('/rate-requests'); await sal.page.locator('[data-rr-tab="Approved"]').click(); await sal.page.waitForTimeout(300);
await sal.page.locator('[data-rr-row]').first().click(); await sal.page.waitForTimeout(500);
await sal.page.locator('[data-rr-book]').click(); await sal.page.waitForTimeout(1500);
const wiz = await sal.page.locator('[role="dialog"], .fixed.inset-0').last().innerText().catch(() => '');
sal.ok('SYNC 2 (ii): "Make booking" opens the booking wizard with the request\'s shipper and lane', /Made-up Tiles/i.test(wiz) || /INMUN|Mundra/i.test(wiz), wiz.slice(0, 300));
await shot(sal, '2.4-booking-from-request');
// finish the booking: buyer and line through the wizard's own "+ New party…", a sailing date, charges from the request
const wizSel = (lab: string) => sal.page.locator(`div:has(> label:has-text("${lab}")) > select`).first();
const quickParty = async (name: string, country: string) => {
  await sal.page.locator('input[placeholder="e.g. Sunora Vitrified Exports Pvt Ltd"]').fill(name);
  const c = sal.page.locator('div:has(> label:has-text("Country")) > input').last(); if (await c.count()) await c.fill(country);
  await sal.page.locator('button[type="submit"]:has-text("Save & Select Party")').click(); await sal.page.waitForTimeout(900);
};
await wizSel('Consignee (Buyer)').selectOption('__new_party__'); await sal.page.waitForTimeout(500); await quickParty('Made-up Buyer LLC', 'United Arab Emirates');
await wizSel('Shipping Line (Carrier)').selectOption('__new_party__'); await sal.page.waitForTimeout(500); await quickParty('Made-up Line', 'India');
let contN = 0;
const cont = async () => {
  await sal.page.locator('button:has-text("Continue")').last().click(); await sal.page.waitForTimeout(700); contN++;
  if (process.env.DEBUG) { await sal.page.screenshot({ path: `${out}/debug-wizard-${contN}.png` }); }
};
await cont(); // step 2 -> 3
await cont(); // 3 -> 4 (POL / POD / FPOD from the request)
const cargo = sal.page.locator('div:has(> label:has-text("Cargo Description")) textarea, div:has(> label:has-text("Cargo Description")) input').first();
sal.ok('M1: the commodity and HS code arrive from the rate request', (await cargo.inputValue().catch(() => '')) === 'Made-up ceramic tiles' && (await sal.page.locator('[data-hs-input] input').first().inputValue()) === '69072100',
  { cargo: await cargo.inputValue().catch(() => ''), hs: await sal.page.locator('[data-hs-input] input').first().inputValue().catch(() => '') });
await sal.page.locator('div:has(> label:has-text("Total cargo gross")) > input').first().fill('20000').catch(() => undefined);
await sal.page.locator('div:has(> label:has-text("Packages Count")) > input').first().fill('100').catch(() => undefined);
await sal.page.locator('div:has(> label:has-text("Package kind")) > select').first().selectOption({ index: 1 }).catch(() => undefined);
await cont(); // 4 -> 5
const etd = new Date(Date.now() + 10 * 86400000).toISOString().slice(0, 10);
await sal.page.locator('div:has(> label:has-text("Vessel Name")) > input').first().fill('MADE UP STAR');
await sal.page.locator('div:has(> label:has-text("Voyage Number")) > input').first().fill('001E');
await sal.page.locator('input[aria-label="ETD"]').fill(etd); await sal.page.waitForTimeout(200);
await cont(); // 5 -> 6: charges fill from the price finder, rate request first
await sal.page.waitForTimeout(800);
const step6 = await sal.page.locator('[role="dialog"], .fixed.inset-0').last().innerText().catch(() => '');
sal.ok('SYNC 2 (ii): step 6 fills the charges from "Rate request RR-…"', /Rate request (\w+\/)?RR\/\d{2}-\d{2}\/\d{4}/.test(step6), step6.match(/.{0,80}(From|tariff).{0,120}/)?.[0]);
await shot(sal, '2.4-booking-charges-from-request');
await cont(); // 6 -> 7
await sal.page.locator('button:has-text("Confirm & Save Booking")').click(); await sal.page.waitForTimeout(2000);
const stepErr = await sal.page.locator('[role="dialog"], .fixed.inset-0').last().innerText().catch(() => '');
sal.ok('the booking is saved', !(await sal.page.locator('button:has-text("Confirm & Save Booking")').count()), stepErr.slice(0, 300));
// the request now names the job, and the job names the request and shows where its prices came from
await sal.go('/rate-requests'); await sal.page.waitForTimeout(600);
await sal.page.locator('[data-rr-tab="Utilised"]').click(); await sal.page.waitForTimeout(300);
sal.ok('SYNC 2 (ii): 1 BL agreed and used: the request moves to Utilised', (await count(sal, 'Utilised')) === 1, { utilised: await count(sal, 'Utilised') });
await sal.page.locator('[data-rr-row]').first().click(); await sal.page.waitForTimeout(500);
const jobBtn = sal.page.locator('[data-rr-job]').first();
sal.ok('SYNC 2 (ii): the request shows its job, "1 of 1 BLs used"', (await jobBtn.count()) === 1 && /1 of 1 BLs used/.test(await sal.text('[data-rr-used]')), await sal.text('[data-rr-used]'));
await shot(sal, '2.4-request-utilised');
await jobBtn.click(); await sal.page.waitForTimeout(1200);
sal.ok('SYNC 2 (ii): the job says "Booked on Rate request RR-…"', /Rate request (\w+\/)?RR\/\d{2}-\d{2}\/\d{4}/.test(await sal.text('[data-job-rate-request]')), await sal.text('[data-job-rate-request]'));
await sal.page.locator('main button:has-text("Charges"), main [role="tab"]:has-text("Charges")').first().click().catch(() => undefined); await sal.page.waitForTimeout(700);
const src = await sal.page.locator('[data-job-charge-source]').allInnerTexts();
sal.ok('SYNC 2 (ii): the job charges say "From Rate request RR-…" (OFR at 780)', src.some(t => /Rate request (\w+\/)?RR\//.test(t)), src);
await shot(sal, '2.4-job-charges-from-request');
await sal.end();

// ── B. switch ON ────────────────────────────────────────────────────────────────────────────────────
const own2 = await open(seed!, 'owner', { expectRed: LOCAL_ONLY });
await own2.go('/settings'); await own2.page.locator('main button:has-text("Approvals"):visible').first().click(); await own2.page.waitForTimeout(500);
await own2.page.locator('[data-rate-approval-toggle]').check(); await own2.page.waitForTimeout(1500);
own2.ok('the owner turns "Rate approval needed" ON', await own2.page.locator('[data-rate-approval-toggle]').isChecked());
await own2.end();

const sal2 = await open(seed!, 'sal', { expectRed: LOCAL_ONLY });
await sal2.go('/rate-requests'); await sal2.page.waitForTimeout(800);
sal2.ok('the page now says approval is on', (await sal2.page.locator('[data-rr-approval-mode="on"]').count()) === 1);
const pendBefore = await count(sal2, 'Pending');
for (const ask of ['760', '500']) {
  await newRequest(sal2, ask);
  sal2.ok(`the button says "Send to HQ" (ask ${ask})`, /Send to HQ/.test(await sal2.text('[data-rr-send]')));
  await sal2.page.locator('[data-rr-send]').click(); await sal2.page.waitForTimeout(1500);
}
sal2.ok('ON: both requests wait in Pending (Sent to HQ)', (await count(sal2, 'Pending')) === pendBefore + 2, { pendBefore, now: await count(sal2, 'Pending') });
await sal2.page.locator('[data-rr-row]').first().click(); await sal2.page.waitForTimeout(500);
sal2.ok('SYNC 2 (iv): Sales cannot approve (no decision panel; the reason is shown)', (await sal2.page.locator('[data-rr-decide]').count()) === 0 && /Approve a rate request/.test(await sal2.text('[data-rr-why]')), await sal2.text('[data-rr-why]'));
await shot(sal2, '2.3-sent-to-hq-sales-view');
await sal2.end();

const own3 = await open(seed!, 'owner', { expectRed: LOCAL_ONLY });
// SYNC 2 (v): the Owner screen and the approval inbox show the same pending count
await own3.go('/owner'); await own3.page.waitForTimeout(1200);
await shot(own3, '2.3-owner-screen-approvals');
const ownerText = await own3.page.locator('main').innerText();
await own3.page.locator('button[aria-label*="pproval" i], button[title*="pproval" i]').first().click().catch(() => undefined); await own3.page.waitForTimeout(800);
const inboxRR = await own3.page.locator('[data-open-rate-request]').count();
own3.ok('SYNC 2 (v): the approval inbox lists both rate requests for the owner', inboxRR === 2, { inboxRR });
const ownerCount = await own3.page.locator('[data-owner-approve]').count();
own3.ok('SYNC 2 (v): the Owner screen lists the same pending approvals', ownerCount === inboxRR && /Rate request/.test(ownerText), { ownerCount, inboxRR });
await shot(own3, '2.3-approval-inbox');
await own3.page.locator('[data-approval-close]').click(); await own3.page.waitForTimeout(300);
await own3.go('/rate-requests'); await own3.page.waitForTimeout(700);
// approve the 760 one at 770 on OFR; reject the 500 one
const rows = own3.page.locator('[data-rr-row]');
const n = await rows.count();
let approvedOk = false; let rejectedOk = false;
for (let i = 0; i < n; i++) {
  await own3.go('/rate-requests'); await own3.page.waitForTimeout(500);
  const row = own3.page.locator('[data-rr-row]').first(); if (!(await row.count())) break;
  await row.click(); await own3.page.waitForTimeout(500);
  const ask = await own3.page.locator('[data-rr-line="OFR"] td').nth(7).innerText().catch(() => '');
  if (!(await own3.page.locator('[data-rr-decide]').count())) break;
  if (/760/.test(ask)) {
    const buy = await own3.page.locator('[data-rr-line="OFR"] [data-rr-buy]').first().innerText().catch(() => '');
    own3.ok('HQ (finance view) sees the buy rate worked out from the tariff (OFR 700), Sales never does', /700/.test(buy), buy);
    await own3.page.locator('[data-rr-line="OFR"] [data-rr-approve-at]').first().fill('770');
    await shot(own3, '2.3-hq-decision');
    await own3.page.locator('[data-rr-approve]').click(); await own3.page.waitForTimeout(1200); approvedOk = true;
  } else {
    await own3.page.locator('[data-rr-reject]').click(); await own3.page.waitForTimeout(500);
    own3.ok('reject without a reason is refused', (await own3.page.locator('[data-rr-decide]').count()) === 1);
    await own3.page.locator('[data-rr-note]').fill('Below our cost on this lane'); await own3.page.locator('[data-rr-reject]').click(); await own3.page.waitForTimeout(1200); rejectedOk = true;
  }
}
own3.ok('the owner approved one (at 770) and rejected one', approvedOk && rejectedOk);
own3.ok('tabs: Rejected 1', (await count(own3, 'Rejected')) >= 1);
const ofr2 = await specialRates(own3);
own3.ok('SYNC 2 (i): the approval made a customer rate at 770 (HQ\'s rate), from the rate request', ofr2.some(t => /770/.test(t) && /Rate request/.test(t)), ofr2);
own3.ok('SYNC 2 (iii): the rejected request (ask 500) made no customer rate', !ofr2.some(t => /USD 500\b/.test(t)), ofr2);
await shot(own3, '2.3-customer-rates-after');
// the switch back OFF (the default) for the next phases
await own3.go('/settings'); await own3.page.locator('main button:has-text("Approvals"):visible').first().click(); await own3.page.waitForTimeout(400);
await own3.page.locator('[data-rate-approval-toggle]').uncheck(); await own3.page.waitForTimeout(1500);
own3.ok('the switch is back OFF', (await own3.page.locator('[data-rate-approval-toggle]').isChecked()) === false);
await own3.end();

const cus = await open(seed!, 'cli', { expectRed: LOCAL_ONLY }); // 'cli' is the Customer login ('cus' is a custom role)
await cus.go('/rate-requests'); await cus.page.waitForTimeout(1000);
cus.ok('SYNC 2 (iv): a Customer login never sees the Rate requests page', (await cus.page.locator('[data-rate-requests-page]').count()) === 0 && (await cus.page.locator('[data-rr-row]').count()) === 0);
await cus.end();
// a custom role without "Approve a rate request" cannot open or approve (the seed's Night desk role)
const cst = await open(seed!, 'cus', { expectRed: LOCAL_ONLY });
await cst.go('/rate-requests'); await cst.page.waitForTimeout(1000);
cst.ok('T3: a custom role without the rate-request screen does not see it', (await cst.page.locator('[data-rr-row]').count()) === 0 && (await cst.page.locator('[data-rr-decide]').count()) === 0);
await cst.end();
console.log('done');
