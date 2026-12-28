/** Fix 14 R1: My Profile > Password really changes the password (wrong current one refused, sign-in with the new one works, then put back).  npx tsx scripts/e2e/r1-password.mts <seed.json> */
import fs from 'node:fs'; import { open } from './kit.mts';
const seed = process.argv[2]!; const old = JSON.parse(fs.readFileSync(seed, 'utf8')).password as string; const next = `${old}x9`;
const k = await open(seed, 'sal', { expectRed: /400/ }); const { page } = k;
const change = async (cur: string, a: string, c = a) => { const f = page.locator('[role="dialog"] input[type="password"], form input[type="password"]'); await f.nth(0).fill(cur); await f.nth(1).fill(a); await f.nth(2).fill(c); await page.locator('button:has-text("Update Password")').click(); await page.waitForTimeout(1800); return (await page.locator('[data-password-error]').count()) ? k.text('[data-password-error]') : ''; };
await page.locator('[title="Open Account Menu & Settings"]').click(); await page.locator('text=Account Settings & Profile').click(); await page.locator('button:has-text("Password")').first().click(); await page.waitForTimeout(400);
k.ok('no invented 2FA claim', !/Two-Factor|ENABLED|VERIFIED/.test(await k.text('body')));
k.ok('wrong current password is refused', /not right/.test(await change('Wrong-pass-1', next))); k.ok('two different new ones are refused', /do not match/.test(await change(old, next, `${next}y`))); k.ok('a short one is refused', /8 characters/.test(await change(old, 'abc')));
k.ok('the change is saved', await change(old, next) === ''); const s2 = JSON.parse(fs.readFileSync(seed, 'utf8')); const tmp = `${seed}.pw`; fs.writeFileSync(tmp, JSON.stringify({ ...s2, password: next }));
k.ok('still signed in here', !/login/.test(page.url())); const k2 = await open(tmp, 'sal'); k2.ok('the new password signs in', /dashboard/.test(k2.page.url()), k2.page.url()); await k2.end();
k.ok('put back', await change(next, old) === ''); fs.unlinkSync(tmp); await k.end();
