/**
 * Fix 10 A8 (no plain-text credentials in the browser) and A9 (no secrets in the public bundle, security headers).
 * Source-level checks.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');

test('A8: authService never writes maps_local_credentials and never prints the saved user record', () => {
  const auth = read('../services/authService.ts');
  assert.doesNotMatch(auth, /setItem\('maps_local_credentials'/, 'no write of a plain-text credential store');
  assert.doesNotMatch(auth, /console\.log\('Successfully saved user into public\.users/, 'user record is not printed');
  assert.match(auth, /removeItem\('maps_local_credentials'\)/, 'the key is cleared on sign out');
});

test('A8: the credential key is deleted at app start', () => {
  const main = read('../main.tsx');
  assert.match(main, /removeItem\('maps_local_credentials'\)/);
});

test('A9: vite exposes only VITE_ env vars and supabase.ts reads only VITE_ vars', () => {
  const vite = read('../../vite.config.ts');
  assert.match(vite, /envPrefix: \['VITE_'\]/);
  assert.doesNotMatch(vite, /'SUPABASE_'|'APP_'/);
  const sb = read('../services/supabase.ts');
  assert.doesNotMatch(sb, /import\.meta\.env\?\.SUPABASE_URL|import\.meta\.env\?\.SUPABASE_ANON_KEY/, 'no unprefixed SUPABASE_ reads');
  assert.doesNotMatch(sb, /NEXT_PUBLIC_SUPABASE/, 'no NEXT_PUBLIC reads');
  assert.match(sb, /import\.meta\.env\?\.VITE_SUPABASE_URL/);
});

test('A9: vercel.json carries the basic security headers', () => {
  const vj = JSON.parse(read('../../vercel.json'));
  const keys = (vj.headers?.[0]?.headers || []).map((h: any) => `${h.key}:${h.value}`);
  assert.ok(keys.includes('X-Frame-Options:DENY'));
  assert.ok(keys.some((k: string) => k.startsWith('Content-Security-Policy:') && k.includes("frame-ancestors 'none'")));
  assert.ok(keys.includes('X-Content-Type-Options:nosniff'));
  assert.ok(keys.includes('Referrer-Policy:strict-origin-when-cross-origin'));
  // rewrites preserved so the SPA still routes
  assert.ok(Array.isArray(vj.rewrites) && vj.rewrites.length > 0);
});
