/**
 * Fix 14 T7 / T8: every new or changed screen at one width and theme: no sideways scroll, nothing cut at the edge, buttons big enough
 * to tap on a phone, text readable on its background. Usage: npx tsx scripts/e2e/t7-screens.mts <seed> <who> <width> <light|dark> [folder for pictures] [name,name]
 */
import fs from 'node:fs'; import { open } from './kit.mts';
const [,, seed, who = 'owner', w = '390', theme = 'dark', out = '', only = ''] = process.argv; const W = Number(w);
const k = await open(seed!, who, { w: W, h: W < 600 ? 844 : 900, light: theme === 'light' }); const { page, ok } = k; if (out) fs.mkdirSync(out, { recursive: true });
const press = async (sel: string) => { await page.locator(sel).first().click({ timeout: 5000 }); await page.waitForTimeout(700); };
const job = async () => { await k.go('/shipments'); await page.waitForTimeout(400); const id = await page.evaluate(() => (document.querySelector('main')!.innerText.match(/\b[A-Z]{2,4}-\d{6}\b/) || [''])[0]); await k.go(`/shipments/${id}`); await page.waitForTimeout(900); };
const SCREENS: Array<[string, () => Promise<unknown>]> = [
  ['n6-today', () => k.go('/dashboard')],
  ['n1-search', async () => { await k.go('/dashboard'); await page.keyboard.press('Control+k'); await page.waitForTimeout(400); await page.keyboard.type('msku'); await page.waitForTimeout(700); }],
  ['n2-job-profit', async () => { await page.keyboard.press('Escape'); await job(); }],
  ['n2-profit-report', async () => { await k.go('/reports'); await press('main button:has-text("Profit"):visible'); }],
  ['n3-outstanding', async () => { await k.go('/invoicing'); await press('main button:has-text("Outstanding"):visible'); }],
  ['n4-free-time', async () => { await k.go('/container-control'); await press('main button:has-text("Free time"):visible'); }],
  ['n5-job-history', async () => { await job(); await press('main button:has-text("Audit"):visible'); }],
  ['cut-off-board', () => k.go('/sailing-hub')], ['shipments', () => k.go('/shipments')], ['hbl', () => k.go('/hbl')], ['mbl', () => k.go('/mbl')], ['vgm', () => k.go('/vgm')], ['consolidation', () => k.go('/consolidation')],
  ['invoices', () => k.go('/invoicing')], ['payables', () => k.go('/payables')], ['parties', () => k.go('/parties')], ['containers', () => k.go('/container-control')], ['igm', () => k.go('/import-manifest')], ['arrival-notices', () => k.go('/arrival-notices')],
  ['delivery-orders', () => k.go('/delivery-orders')], ['quotations', () => k.go('/pipeline')], ['shipping-instructions', () => k.go('/shipping-instructions')], ['communication', () => k.go('/communication')], ['settings', () => k.go('/settings')],
  ['charge-master', async () => { await k.go('/settings'); await press('main button:has-text("Charge Master"):visible'); }], ['tracking', () => k.go('/tracking')],
  // Fix 15b: the new screens
  ['owner', () => k.go('/owner')], ['money-not-billed', async () => { await k.go('/invoicing'); await press('[data-unbilled-tab]'); await page.waitForTimeout(1500); }],
  ['exchange-rates', async () => { await k.go('/settings'); await press('main button:has-text("Exchange Rates"):visible'); }],
];
for (const [name, go] of SCREENS.filter(s => !only || only.split(',').includes(s[0]))) {
  try { await go(); } catch (e) { ok(`${name}: opens`, false, String((e as Error).message).split('\n')[0]); continue; }
  const r = await page.evaluate((W: number) => {
    const vis = (e: Element) => { const s = getComputedStyle(e); const b = e.getBoundingClientRect(); return s.visibility !== 'hidden' && s.display !== 'none' && Number(s.opacity) > 0.1 && b.width > 1 && b.height > 1; };
    const scrolls = (e: Element | null): boolean => { for (let x = e; x && x !== document.body; x = x.parentElement) { const s = getComputedStyle(x); if ((/(auto|scroll)/.test(s.overflowX) || s.textOverflow === 'ellipsis') && x.scrollWidth > x.clientWidth + 1) return true; } return false; };
    const name = (e: Element) => ((e as HTMLElement).innerText || e.getAttribute('title') || e.getAttribute('aria-label') || e.tagName).trim().replace(/\s+/g, ' ').slice(0, 40);
    const root = document.querySelector('[data-global-search]') || document.querySelector('main') || document.body; const all = [...root.querySelectorAll('*')].filter(vis);
    const out: string[] = []; const small: string[] = []; const pale: string[] = [];
    const rgb = (c: string) => { const cv = (window as any).__cv ||= document.createElement('canvas').getContext('2d', { willReadFrequently: true }); cv.clearRect(0, 0, 1, 1); cv.fillStyle = c; cv.fillRect(0, 0, 1, 1); const d = cv.getImageData(0, 0, 1, 1).data; return [d[0], d[1], d[2], d[3] / 255]; };
    const lum = (c: number[]) => { const f = (v: number) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(c[0]!) + 0.7152 * f(c[1]!) + 0.0722 * f(c[2]!); };
    const bgOf = (e: Element | null): number[] | null => { const st: number[][] = []; for (let x = e; x; x = x.parentElement) { const s = getComputedStyle(x); if (s.backgroundImage !== 'none') return null; const c = rgb(s.backgroundColor); if (c[3]! > 0) { st.push(c); if (c[3]! > 0.98) break; } } let b = [255, 255, 255]; for (const c of st.reverse()) b = b.map((v, i) => v * (1 - c[3]!) + c[i]! * c[3]!); return b; };
    for (const e of all) {
      const b = e.getBoundingClientRect(); const own = [...e.childNodes].some(n => n.nodeType === 3 && n.textContent!.trim());
      if (own && b.right > W + 2 && !scrolls(e.parentElement)) out.push(name(e));
      if (W < 600 && e.tagName === 'BUTTON' && !e.className.includes('after:-inset') && b.height < 24 && !scrolls(e.parentElement)) small.push(`${name(e)} ${Math.round(b.height)}`);
      if (own && b.top < 3000) { const s = getComputedStyle(e); const bg = bgOf(e); if (bg) { const f = rgb(s.color); const fg = [0, 1, 2].map(i => bg[i]! * (1 - f[3]!) + f[i]! * f[3]!); const [hi, lo] = [lum(fg), lum(bg)].sort((x, y) => y - x); const c = (hi! + 0.05) / (lo! + 0.05); if (c < 2.4 && !(e as HTMLButtonElement).disabled && !e.closest('[disabled]')) pale.push(`${name(e)} ${c.toFixed(1)}`); } }
    }
    const u = (l: string[]) => [...new Set(l)].slice(0, 8);
    return { wide: document.documentElement.scrollWidth - W, out: u(out), small: u(small), pale: u(pale), len: (root as HTMLElement).innerText.length };
  }, W);
  ok(`${name}: opens`, r.len > 40, r.len); ok(`${name}: no sideways scroll`, r.wide <= 1 && !r.out.length, [r.wide, r.out]); ok(`${name}: buttons can be tapped`, !r.small.length, r.small); ok(`${name}: text is readable`, !r.pale.length, r.pale);
  if (out) await page.screenshot({ path: `${out}/${name}-${w}-${theme}.jpg`, type: 'jpeg', quality: 72 });
}
await k.end(); process.exit(0);
