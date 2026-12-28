/** Fix 14 S12: what staff see before the fix 13 database update and the AI function are on the server ("table not found" is answered for them).
 *  Usage: APP_URL=<local app> npx tsx scripts/e2e/s12-before-sql.mts <seed.json> */
import { open } from './kit.mts';
const k = await open(process.argv[2]!, 'owner', { expectRed: /HTTP 404|status of 404/ }); const { page, ok } = k; const main = () => page.locator('main').innerText();
await page.route(/\/rest\/v1\/(tenant_rate_rows|ai_usage|rpc\/(ai_usage_this_month|tenant_rate_uploads|tenant_rates_expiring))/, (r: any) => r.fulfill({ status: 404, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ code: /rpc/.test(r.request().url()) ? 'PGRST202' : 'PGRST205', message: 'Could not find it in the schema cache' }) }));
await page.route(/\/functions\/v1\/ai-assist/, (r: any) => r.fulfill({ status: 404, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: '{"code":"NOT_FOUND"}' }));
await k.go('/pipeline'); await page.locator('main button', { hasText: /^Rates$/ }).click(); await page.waitForTimeout(1500);
ok('Rates says the database update has to be run', /rate library is not set up on the server yet/.test(await main())); ok('and the lane search is still drawn', /POL/.test(await main()) && !/NaN|undefined/.test(await main()));
await k.go('/settings'); await page.locator('main button', { hasText: /^AI$/ }).click(); await page.waitForTimeout(1200); ok('Settings > AI says the function is not on the server', /not deployed yet/.test(await main()));
for (const [p, w] of [['/shipping-instructions', /Read an SI file/], ['/dashboard', /Today/], ['/sailing-hub', /Cut-off board/]] as const) { await k.go(p); await page.waitForTimeout(700); ok(`${p} opens`, w.test(await main())); }
await k.end(); process.exit(0);
