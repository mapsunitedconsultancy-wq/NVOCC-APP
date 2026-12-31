/**
 * Fix 15b T3: what each login sees of the new items, on the LOCAL app with made-up data. Prints one Markdown row per
 * login; "yes" = on screen, "—" = not shown. Usage: APP_URL=<local build> npx tsx scripts/e2e/t-fix15b-roles.mts <seed.json> [who,who]
 */
import { open } from './kit.mts';
const [,, seed, only = 'owner,ops,fin,sal,cus,cli'] = process.argv;
const LOCAL_ONLY = /functions\/v1\/admin-users|status of 503|status of 403/; // 403: a login opening a screen it may not use
const ITEMS: Array<[string, string, string]> = [
  ['Owner menu item', '/dashboard', '[data-nav-owner]'],
  ['Owner screen', '/owner', '[data-owner-page]'],
  ['Setup checklist', '/dashboard', '[data-setup-checklist], [data-setup-complete]'],
  ['Morning summary', '/dashboard', '[data-morning-summary]'],
  ['Money not billed on Today', '/dashboard', '[data-unbilled-today]'],
  ['Money not billed tab', '/invoicing', '[data-unbilled-tab]'],
  ['Next step column', '/shipments', '[data-next-step-cell]'],
  ['Sailed / arrived prompts', '/sailing-hub', '[data-vessel-prompt]'],
  ['Modules you use', '/settings', '[data-modules-panel]'],
];
const header = ['Login', ...ITEMS.map(i => i[0]), 'Next step on a job', 'Repeat this job'];
console.log(`| ${header.join(' | ')} |\n|${header.map(() => '---').join('|')}|`);
for (const who of only.split(',')) {
  const k = await open(seed!, who, { expectRed: LOCAL_ONLY }); const { page } = k; const row: string[] = [];
  for (const [, path, sel] of ITEMS) {
    await k.go(path); const seen = await page.waitForSelector(sel, { timeout: 4000 }).then(() => true, () => false);
    row.push(seen ? 'yes' : '—');
  }
  // a job page: the first job this login can open from the Shipments list
  await k.go('/shipments'); await page.waitForTimeout(800);
  const id = await page.evaluate(() => (document.querySelector('main tbody tr')?.textContent?.match(/[A-Z]{2,}-\d{4,}/) || [''])[0]);
  if (id) { await k.go(`/shipments/${id}`); row.push(await page.waitForSelector('[data-next-step]', { timeout: 6000 }).then(() => 'yes', () => '—')); row.push((await page.locator('[data-repeat-job]').count()) ? 'yes' : '—'); }
  else row.push('—', '—');
  const role = await page.evaluate(() => (document.body.innerText.match(/Super Admin|Operations|Finance|Sales|Night desk|Customer/) || [''])[0]);
  console.log(`| ${who} (${role || 'login'}) | ${row.join(' | ')} |`);
  await k.end();
}
