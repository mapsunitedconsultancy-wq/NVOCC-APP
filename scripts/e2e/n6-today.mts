/** Fix 14 N6 click-through: Today as each role; each number against the page it opens; phone and themes.  npx tsx scripts/e2e/n6-today.mts <seed.json> */
import { open } from './kit.mts';
const seed = process.argv[2]!; const only = process.argv[3]; // one part: owner | ops | fin | sal | rest
const home = async (k: any) => { await k.go('/dashboard'); await k.page.waitForSelector('[data-today]', { timeout: 15000 }); await k.page.waitForTimeout(400); };
const want: Record<string, string> = { owner: 'cutoffs,sailing,documents,overdue,free_time,quotes', ops: 'cutoffs,sailing,documents,free_time', fin: 'overdue,free_time', sal: 'sailing,quotes' };
for (const who of ['owner', 'ops', 'fin', 'sal'].filter(w => !only || w === only)) {
  const k = await open(seed, who); const { page } = k;
  k.ok('the first page after sign-in is the dashboard', new URL(page.url()).pathname === '/dashboard', page.url()); await home(k);
  const cards = await page.locator('[data-today-card]').evaluateAll((e: HTMLElement[]) => e.map(x => ({ key: x.dataset.todayCard!, count: Number(x.dataset.count) })));
  k.ok('the right cards', cards.map((c: any) => c.key).join() === want[who], cards); const n = (key: string) => cards.find((c: any) => c.key === key)?.count ?? -1;
  k.ok('no holes', !/undefined|NaN|Invalid|null/.test(await k.text('[data-today]')));
  const tasks = await page.locator('[data-my-task]').evaluateAll((e: HTMLElement[]) => e.map(x => x.dataset.myTask)); k.ok('tasks are only what this login may do', who === 'owner' || (who === 'ops' ? !tasks.some((t: any) => ['pay', 'invoice'].includes(t)) : !tasks.some((t: any) => ['vgm', 'egm', 'csn'].includes(t))), tasks);
  const all = async (key: string) => { await home(k); await page.locator(`[data-today-all="${key}"]`).click(); await page.waitForTimeout(1200); };
  if (n('cutoffs') > 0) { await all('cutoffs'); const jobs = await page.locator('[data-board-job], [data-cutoff-job]').count(); k.ok('cut-offs = the board', jobs === n('cutoffs'), [jobs, n('cutoffs')]); }
  if (n('documents') > 0) { await all('documents'); const t = await k.text('main'); k.ok('documents = the register', new RegExp(`\\b${n('documents')}\\b`).test(t) && !/not found/i.test(t), page.url()); }
  if (n('free_time') > 0) { await all('free_time'); const near = await page.locator('[data-free-row]').evaluateAll((e: HTMLElement[]) => e.filter(x => ['Overdue', 'Critical'].includes(x.dataset.free || x.dataset.group || x.dataset.freeGroup || '')).length); const tabText = await k.text('button:has-text("8. Free time")'); k.ok('free time = the tab', tabText.includes(String(n('free_time'))), [tabText, near]); }
  if (n('overdue') > 0) { await all('overdue'); k.ok('overdue opens Outstanding', await page.locator('[data-outstanding], [data-outstanding-row]').count() > 0, page.url()); }
  await home(k); const lines = await page.locator('[data-today-line]:not([disabled])').count();
  for (let i = 0; i < lines; i++) { await home(k); const l = page.locator('[data-today-line]:not([disabled])').nth(i); const id = (await l.getAttribute('data-today-line'))!; const name = id.startsWith('filter:ids:') ? id.slice(11).split(',')[0]! : (await l.locator('span span').first().innerText()).trim(); await l.click(); await page.waitForURL((u: URL) => u.pathname !== '/dashboard', { timeout: 8000 }).catch(() => undefined); await page.waitForTimeout(900); const t = await k.text('body'); k.ok(`line opens its record (${id.split(':')[0]!.slice(0, 12)})`, !/hit a problem/i.test(t) && t.toLowerCase().includes(name.toLowerCase()) && !page.url().endsWith('/dashboard'), [id, name, page.url()]); }
  if (process.env.SHOTS) { await home(k); await page.screenshot({ path: `${process.env.SHOTS}/n6-${who}.png` }); }
  await k.end();
}
if (!only || only === 'rest') {
{ const k = await open(seed, 'cli'); k.ok('a customer never lands on the dashboard', !k.page.url().endsWith('/dashboard')); await k.go('/dashboard'); await k.page.waitForTimeout(800); k.ok('... nor by typing the address', await k.page.locator('[data-today]').count() === 0, k.page.url()); await k.end(); }
for (const o of [{ w: 390, h: 844, light: true, n: 'phone-light' }, { w: 390, h: 844, light: false, n: 'phone-dark' }, { w: 1440, h: 900, light: true, n: 'light' }]) { const k = await open(seed, 'owner', o); await home(k); k.ok(`${o.n}: no sideways scroll`, await k.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)); if (process.env.SHOTS) await k.page.screenshot({ path: `${process.env.SHOTS}/n6-${o.n}.png` }); await k.end(); }
}
