/** Fix 14 R1: opens every print the app offers, saves its PDF and checks it. Usage: npx tsx scripts/e2e/r1-prints.mts <seed.json> <who> <folder for the PDFs> [page,page] */
import fs from 'node:fs'; import { open } from './kit.mts';
const [,, seed, who = 'owner', out = '/tmp/prints'] = process.argv; fs.mkdirSync(out, { recursive: true });
const k = await open(seed!, who, { h: 1400 }); const { page, ok } = k; const seen = new Map<string, number>();
const BAD = /undefined|NaN|Invalid Date|\[object|₹\s*-(?!\d)|null\b/;
const look = async (where: string) => {
  const box = page.locator('.print-modal-overlay'); if (!(await box.waitFor({ timeout: 2500 }).then(() => true, () => false))) return false;
  await page.waitForTimeout(400); const title = (await box.innerText()).split('\n').map((x: string) => x.trim()).filter(Boolean)[0]!.replace(/ DOCUMENT SUITE$/i, '');
  const n = (seen.get(title) || 0) + 1; seen.set(title, n);
  if (n === 1) {
    const text = await page.locator('#printable-document').innerText().catch(() => ''); const blocked = /things to finish before this document/i.test(await box.innerText());
    ok(`${title} (${where}): opens${blocked ? ', asks for the missing company details' : ''}`, blocked || text.length > 80, (await box.innerText()).slice(0, 200));
    ok(`${title}: no broken value`, !BAD.test(text), text.match(new RegExp(`.{0,40}(?:${BAD.source}).{0,30}`))?.[0]);
    const broken = await page.locator('#printable-document img').evaluateAll((l: any[]) => l.filter(i => i.complete && i.naturalWidth === 0).map(i => `${i.alt}|${String(i.src).slice(0, 60)}`)); ok(`${title}: no broken picture`, broken.length === 0, broken);
    if (!blocked) {
      const d = box.locator('button:has-text("Download")').first();
      const f = await Promise.all([page.waitForEvent('download', { timeout: 20000 }), d.click()]).then(r => r[0], () => null); ok(`${title}: PDF saved`, !!f);
      if (f) { const file = `${out}/${title.replace(/[^A-Za-z0-9]+/g, '_')}.pdf`; await f.saveAs(file); ok(`${title}: PDF is not empty`, fs.statSync(file).size > 15000, fs.statSync(file).size); }
    }
  }
  await box.locator('button').filter({ has: page.locator('svg.lucide-x') }).first().click({ timeout: 30000 }); await page.waitForTimeout(250); return true;
};
/** [page, tab to press first, text of the print buttons] */
const PLACES: Array<[string, string, RegExp]> = [
  ['/quotation-pipeline', '', /Print|PDF/], ['/hbl', '', /View & Download HBL|^CSN|CSN print/i], ['/mbl', '', /View \/ Print MBL|CSN/], ['/vgm', '', /VGM Cert/], ['/dangerous-goods', 'DG Shipments', /Print|View DGD|DGD PDF/], ['/invoicing', '', /View \/ PDF/], ['/invoicing', 'Payment Ledger', /^Print/],
  ['/delivery-orders', '', /Print|PDF/], ['/arrival-notices', '', /Print|PDF|Preview/], ['/export-manifest', '', /Print|PDF|EGM/], ['/import-manifest', 'main :text("MV INWARD")', /Print IGM/], ['/trucking', 'Trip Card', /LR|Print/], ['/consolidation', '', /Print|Manifest/], ['/agent-accounting', '', /Print|Statement|PDF/],
];
for (const [path, tab, re] of PLACES.filter(p => !process.argv[5] || process.argv[5].split(',').some(x => p[0].includes(x)))) {
  await k.go(path); if (tab) { await page.locator(tab.startsWith('main') ? tab : `main button:has-text("${tab}")`).first().click(); await page.waitForTimeout(400); }
  const btns = page.locator('main button:visible, .fixed.inset-0 button:visible').filter({ hasText: re }); const titled = page.locator('main button[title]:visible, .fixed.inset-0 button[title]:visible'); let hit = 0; const n = Math.min(await btns.count(), 6);
  for (let i = 0; i < n; i++) { const b = btns.nth(i); if (!(await b.isEnabled().catch(() => false))) continue; await b.click({ timeout: 2000 }).catch(() => {}); if (await look(path)) hit++; else await page.keyboard.press('Escape'); }
  const t = Math.min(await titled.count(), 60); for (let i = 0; i < t; i++) { const b = titled.nth(i); if (!/print|pdf/i.test(await b.getAttribute('title', { timeout: 500 }).catch(() => '') || '')) continue; await b.click({ timeout: 1500 }).catch(() => {}); if (await look(path)) hit++; if (hit > 6) break; }
  if (!hit) console.log(`-- ${path} ${tab}: no print opened; url ${page.url().replace(/^.*?\d+\//, '/')}; buttons: ${(await page.locator('main button:visible').allInnerTexts()).map((x: string) => x.replace(/\s+/g, ' ').trim()).filter(Boolean).slice(0, 25).join(' ¦ ')}`);
}
/** prints that need a few steps first: [name, address, what to press in turn; the last one opens the print] */
const STEPS: Array<[string, string, string[]]> = [
  ['CSN copy', '/mbl', ['button[title="Open MBL Detail View"]', '[data-csn-print]']],
  ['Consolidation manifest', '/consolidation', ['FILL MSKU1234565', 'main button:has-text("Preview")']],
  ['Credit note', '/invoicing', ['main tr:has-text("/CN/") button[title*="PDF"], main tr:has-text("/CN/") button:has-text("PDF")']],
  ['Customer statement', '/invoicing?', ['main button:has-text("Outstanding")', '[data-outstanding-row] button >> nth=0', '[data-statement-pdf]']],
  ['IGM', '/import-manifest', ['main button:has-text("Show All")', 'main button:has-text("Review")', 'button:has-text("Print IGM")']],
];
for (const [name, path, presses] of STEPS.filter(x => !process.argv[5] || process.argv[5].split(',').some(y => x[0].toLowerCase().includes(y)))) {
  await k.go(path.replace('?', '')); await page.waitForTimeout(500); let stuck = '';
  for (const p of presses) { if (p.startsWith('FILL ')) { await page.locator('main input').first().fill(p.slice(5)); await page.waitForTimeout(300); continue; } const b = page.locator(p).first(); if (!(await b.click({ timeout: 4000 }).then(() => true, () => false))) { stuck = p; break; } await page.waitForTimeout(700); }
  if (stuck) ok(`${name}: the steps reach the print`, false, stuck); else ok(`${name}: opens`, await look(path)); await page.keyboard.press('Escape');
}
console.log('Prints seen:', [...seen].map(([a, b]) => `${a} x${b}`).join(', ')); await k.end(); process.exit(0);
