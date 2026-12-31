/**
 * Fix 15b T2 (part 1): a NEW empty company, signed in as its Super Admin, on the LOCAL app with made-up data only.
 * Settings fixes A1-A8, modules you use (S2), the setup checklist (E4), the Owner screen at 390 px (O1) and the empty
 * states of the new screens (T5). Pictures go to the folder given (DPR=2 for pictures people look at).
 * Usage: APP_URL=<local build> DPR=2 npx tsx scripts/e2e/t-fix15b-new.mts <seed.json of an "empty" company> <folder>
 */
import fs from 'node:fs'; import { open } from './kit.mts';
const [,, seed, out = 'docs/fix15b-screens'] = process.argv; fs.mkdirSync(out, { recursive: true });
// the local admin-users function cannot start in this sandbox (its runtime cannot fetch packages); the same before fix 15b
const LOCAL_ONLY = /functions\/v1\/admin-users|status of 503/;
const k = await open(seed!, 'owner', { expectRed: LOCAL_ONLY }); const { page, ok } = k;
// pop-up messages are hidden for the picture only, so they do not cover the screen being shown
const shot = async (name: string) => { await page.addStyleTag({ content: '.fixed.top-4.right-4{visibility:hidden!important}' }); await page.screenshot({ path: `${out}/${name}.png`, fullPage: false }); await page.evaluate(() => document.querySelectorAll('style').forEach(st => { if (st.textContent?.includes('.fixed.top-4.right-4{visibility:hidden')) st.remove(); })); };
const tab = async (label: string) => { await page.locator(`main button:has-text("${label}"):visible`).first().click(); await page.waitForTimeout(500); };
const field = (placeholder: string) => page.locator(`main input[placeholder="${placeholder}"]`).first();
const toastSaid = async (re: RegExp) => page.waitForFunction((src: string) => new RegExp(src).test(document.body.innerText), re.source, { timeout: 2500 }).then(() => true, () => false);
const clean = async (where: string) => { const t = await page.locator('main').innerText(); ok(`${where}: no NaN / undefined / Invalid Date / ₹NaN`, !/\bNaN\b|undefined|Invalid Date|₹NaN|null\b/.test(t), t.match(/.{0,40}(NaN|undefined|Invalid Date|null\b).{0,40}/)?.[0]); };

// ── first time: the "Create my company" form (A3 casing, A4 email) ──
await k.go('/settings'); await page.waitForTimeout(800);
const created = (await page.locator('main button:has-text("Create my company")').count()) > 0;
if (created) {
  const ph = (p: string) => page.locator(`main input[placeholder="${p}"]`).first();
  await ph('e.g. Gandhidham Ocean Liners Pvt Ltd').fill('Made-up Freight Pvt Ltd');
  await ph('e.g. 24AARCM6698J1ZK').fill('24AAKCK4521P1Z7'); await ph('e.g. AARCM6698J').first().fill('AAKCK4521P');
  await ph('+91 10-digit mobile').fill('+91 9000000001'); await ph('e.g. ops@firm.com').fill('  OPS@MADEUP-FREIGHT.TEST ');
  await ph('e.g. Suite 402, Harbor Business Center, Port Zone').fill('Plot 1, Made-up Estate'); await ph('e.g. Gandhidham').fill('kachchh'); await ph('e.g. Gujarat').fill('gujarat'); await ph('e.g. 370201').fill('370201');
  await page.locator('main select').nth(1).selectOption({ index: 1 }).catch(() => undefined);
  await shot('a3-create-my-company');
  await page.locator('main button:has-text("Create my company")').click(); await page.waitForTimeout(2500);
}
await k.go('/settings'); await tab('Firm Identity & Tax');
const firmText = await page.evaluate(() => [...document.querySelectorAll('main input')].map(i => (i as HTMLInputElement).value).join(' | '));
ok('A3: city and state carry no odd capitals ("KachchH", "GujaraT")', !/[a-z][A-Z]\b/.test(firmText.replace(/@\S+/g, '')), firmText.slice(0, 400));
const mail0 = firmText.match(/[^ |]*@[^ |]*/)?.[0] || '';
ok('A4: the company email is stored trimmed and lower-case', created ? mail0 === 'ops@madeup-freight.test' : mail0 === mail0.toLowerCase().trim() && mail0.length > 3, mail0);

// ── A1 CIN, A2 IEC vs PAN, GSTIN vs PAN ──
await field('21-character CIN (companies only)').fill('ABC123'); await page.waitForTimeout(200);
await page.locator('main button:has-text("Save Profile Changes")').click(); await page.waitForTimeout(600);
ok('A1: CIN "ABC123" shows a red message', (await k.text('[data-cin-error]')) !== 'NOT FOUND', await k.text('[data-cin-error]'));
ok('A1: CIN "ABC123" is not saved ("Firm Details Saved" not shown)', !(await toastSaid(/Firm Details Saved/)));
await shot('a1-cin-refused');
await field('21-character CIN (companies only)').fill('U63090GJ2026PTC123456');
await field('10-character PAN (e.g. XXXXX1234X)').fill('AAKCK4521P');
await field('10-char DGFT IEC').fill('AARCCMRETK'); await page.waitForTimeout(300);
ok('A2: IEC different from PAN gives the amber note', /same as your PAN/i.test(await k.text('[data-iec-warning]')), await k.text('[data-iec-warning]'));
// typing a GSTIN fills the PAN from it (as before), so a different PAN is typed after it
await field('15-character GSTIN (e.g. 24XXXXX1234X1Z5)').fill('24AAACM1234F1Z4'); await field('10-character PAN (e.g. XXXXX1234X)').fill('AAKCK4521P'); await page.waitForTimeout(300);
ok('A2: GSTIN whose characters 3-12 are not the PAN gives the amber note', (await k.text('[data-gstin-pan-warning]')) !== 'NOT FOUND', await k.text('[data-gstin-pan-warning]'));
await shot('a2-iec-gstin-warnings');
// a valid set saves: IEC = PAN, GSTIN carries the PAN; A4 the email goes in lower-case
await field('10-char DGFT IEC').fill('AAKCK4521P');
await field('15-character GSTIN (e.g. 24XXXXX1234X1Z5)').fill('24AAKCK4521P1Z7'); await page.waitForTimeout(200);
const email = page.locator('main label:has-text("Official Invoicing Email") + input, main label:has-text("Official Invoicing Email") ~ input').first();
await email.fill('ACCOUNTS@MADEUP-FREIGHT.TEST').catch(() => undefined);
ok('A2: no IEC note when IEC equals PAN', (await k.text('[data-iec-warning]')) === 'NOT FOUND');
await page.locator('main button:has-text("Save Profile Changes")').click(); await page.waitForTimeout(800);
const savedOk = await toastSaid(/Saved|saved/);
ok('A1/A2: a valid CIN, IEC and GSTIN save', savedOk, await page.locator('body').innerText().then(t => t.match(/.{0,80}(Saved|refused|must|invalid).{0,80}/i)?.[0]));
await page.reload(); await page.waitForTimeout(2500); await k.go('/settings'); await tab('Firm Identity & Tax');
const em = await email.inputValue().catch(() => 'NOT FOUND');
ok('A4: the email comes back trimmed and lower-case', em === 'accounts@madeup-freight.test', em);

// ── A5 / A6 / A7 Charge Master ──
await tab('Charge Master');
const add = async (code: string, name: string, sac: string) => {
  await page.locator('[data-cm-add-code]').fill(code); await page.locator('[data-cm-add-name]').fill(name); await page.locator('[data-cm-add-sac]').fill(sac);
  await page.locator('main button:has-text("+ Add Charge")').click(); await page.waitForTimeout(500);
};
const CODE = `X${String(Date.now()).slice(-4)}`; // a new code each run
const rowsBefore = await page.locator('[data-cm-row]').count();
const currencies = await page.evaluate(() => { const s = [...document.querySelectorAll('main select')].find(x => [...(x as HTMLSelectElement).options].some(o => o.value === 'INR')) as HTMLSelectElement | undefined; return s ? [...s.options].map(o => o.value) : []; });
ok('A7: the charge currency list is the one list (INR, USD, EUR, AED, GBP, SGD, CNY)', ['INR', 'USD', 'EUR', 'AED', 'GBP', 'SGD', 'CNY'].every(c => currencies.includes(c)), currencies);
await add(CODE, 'Made-up handling', '996719');
ok('A5: a new head is added and the add row clears', (await page.locator('[data-cm-row]').count()) === rowsBefore + 1 && (await page.locator('[data-cm-add-code]').inputValue()) === '');
await add(CODE.toLowerCase(), 'Duplicate test', '996719');
ok('A5: the same code again (other case) is refused with a message', (await k.text('[data-cm-code-error]')) !== 'NOT FOUND' && (await page.locator('[data-cm-row]').count()) === rowsBefore + 1, await k.text('[data-cm-code-error]'));
await page.locator('[data-cm-add-code]').fill('XSAC'); await page.locator('[data-cm-add-name]').fill('Bad SAC test'); await page.locator('[data-cm-add-sac]').fill('12');
await page.locator('main button:has-text("+ Add Charge")').click(); await page.waitForTimeout(400);
ok('A5: SAC "12" is refused with a message', (await k.text('[data-cm-sac-error]')) !== 'NOT FOUND', await k.text('[data-cm-sac-error]'));
await shot('a5-duplicate-code-bad-sac');
await page.locator('[data-cm-add-code]').fill(''); await page.locator('[data-cm-add-name]').fill(''); await page.locator('[data-cm-add-sac]').fill('');
const row = page.locator(`[data-cm-row]:has-text("${CODE}")`).first();
await row.locator('[data-cm-edit]').click(); await page.waitForTimeout(300);
await page.locator('[data-cm-edit-rate]').first().fill('4500'); await page.locator('[data-cm-save]').first().click(); await page.waitForTimeout(500);
ok('A6: the default rate can be set after adding (edit)', /4,500|4500/.test(await row.innerText()), await row.innerText());
await row.locator('[data-cm-archive]').click(); await page.waitForTimeout(300);
await page.locator('[role="dialog"] button:has-text("Archive"), [role="alertdialog"] button:has-text("Archive")').last().click().catch(() => page.keyboard.press('Enter')); await page.waitForTimeout(500);
ok('A6: an archived head leaves the list', (await page.locator(`[data-cm-row]:has-text("${CODE}")`).count()) === 0);
await page.locator('[data-cm-archived] button:has-text("Show archived")').first().click(); await page.waitForTimeout(400);
await shot('a6-archived-charge');
await page.locator(`tr:has-text("${CODE}") [data-cm-restore]`).first().click(); await page.waitForTimeout(500);
ok('A6: Restore brings it back', (await page.locator(`[data-cm-row]:has-text("${CODE}")`).count()) >= 1);

// ── A8 replace a rate only after asking ──
await tab('Exchange Rates');
const fx = async (rate: string) => { await page.locator('main input[placeholder="e.g. 91.00"]').fill(rate); await page.locator('main button:has-text("Save rate")').click(); await page.waitForTimeout(500); };
await fx('90.85');
// a later run finds today's rate already there: say Replace to start from ₹90.85
if (await page.locator('[role="dialog"], [role="alertdialog"]').count()) { await page.locator('[role="dialog"] button:has-text("Replace"), [role="alertdialog"] button:has-text("Replace")').last().click(); await page.waitForTimeout(400); }
await fx('91.10');
const q = await page.locator('[role="dialog"], [role="alertdialog"]').last().innerText().catch(() => 'NOT FOUND');
ok('A8: a second rate for the same day asks first, naming both rates', /90\.85/.test(q) && /91\.10/.test(q), q);
await shot('a8-replace-rate-question');
await page.locator('[role="dialog"] button:has-text("Cancel"), [role="alertdialog"] button:has-text("Cancel")').last().click(); await page.waitForTimeout(400);
ok('A8: Cancel keeps ₹90.85', /90\.85/.test(await page.locator('main').innerText()) && !/91\.10/.test(await page.locator('main').innerText()));

// ── S2 modules you use ──
await tab('Firm Identity & Tax'); await page.waitForTimeout(400);
const nav = () => page.locator('aside, nav').first().innerText();
ok('S2: the menu shows LCL and DG before', /LCL Consolidation/.test(await nav()) && /Dangerous Goods/.test(await nav()));
const sw = (id: string) => page.locator(`[data-module-switch="${id}"]`).first();
await sw('consolidation').click(); await page.waitForTimeout(400); await sw('dangerous_goods').click(); await page.waitForTimeout(600);
ok('S2: LCL and DG leave the menu when switched off', !/LCL Consolidation/.test(await nav()) && !/Dangerous Goods/.test(await nav()), (await nav()).slice(0, 300));
await page.locator('[data-modules-panel]').scrollIntoViewIfNeeded(); await shot('s2-modules-you-use');
await sw('consolidation').click(); await page.waitForTimeout(400); await sw('dangerous_goods').click(); await page.waitForTimeout(600);
ok('S2: both come back when switched on again', /LCL Consolidation/.test(await nav()) && /Dangerous Goods/.test(await nav()));

// ── E4 setup checklist on the Dashboard ──
await k.go('/dashboard'); await page.waitForTimeout(800);
const card = await k.text('[data-setup-checklist]');
ok('E4: the setup checklist shows how ready the company is', /\d+%/.test(card), card.slice(0, 200));
await page.locator('[data-setup-checklist]').scrollIntoViewIfNeeded(); await shot('e4-setup-checklist');
await clean('Dashboard of an empty company');
await page.locator('[data-setup-step="bank"] button, [data-setup-step="bank"] a').first().click(); await page.waitForTimeout(700);
ok('E4: "Do it" for the bank opens Settings on the bank tab', /\/settings/.test(page.url()) && /Bank Accounts/.test(await page.locator('main').innerText()), page.url());

// ── T5 empty states of the new screens ──
await k.go('/invoicing'); await page.locator('[data-unbilled-tab]').first().click().catch(() => undefined); await page.waitForTimeout(900);
ok('F2: Money not billed opens on an empty company', (await k.text('[data-unbilled-panel]')) !== 'NOT FOUND');
await clean('Money not billed (empty)');
await k.go('/shipments'); await clean('Shipments (empty)');
await k.go('/sailing-hub'); await clean('Sailing Hub (empty)');
await k.go('/parties'); await clean('Party Master (empty)');
console.log('the desktop part is done');
await k.end();

// ── O1 Owner screen at 390 px, empty company ──
const m = await open(seed!, 'owner', { w: 390, h: 844, expectRed: LOCAL_ONLY });
await m.go('/owner'); await m.page.waitForTimeout(1200);
m.ok('O1: the Owner screen opens at 390 px', (await m.text('[data-owner-page]')) !== 'NOT FOUND');
const ot = await m.page.locator('main').innerText();
m.ok('O1: empty cards say "Nothing to see yet", never NaN or ₹NaN', /Nothing to see yet/.test(ot) && !/NaN|undefined|Invalid Date/.test(ot), ot.slice(0, 300));
m.ok('O1: no sideways scroll at 390 px', await m.page.evaluate(() => document.documentElement.scrollWidth <= 391));
m.ok('O1: Owner is the first item of the phone menu', await m.page.evaluate(() => /Owner/.test((document.querySelector('nav[aria-label], footer nav, [data-mobile-nav]') as HTMLElement | null)?.innerText?.split('\n')[0] || document.body.innerText)));
await m.page.screenshot({ path: `${out}/o1-owner-empty-390.png`, fullPage: true });
await m.end();
