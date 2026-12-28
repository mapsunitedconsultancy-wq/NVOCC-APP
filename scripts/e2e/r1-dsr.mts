/** Fix 14 R1: the customer status report (DSR): staff download it for a customer, that customer downloads their own; no other customer's job is in it. Usage: npx tsx scripts/e2e/r1-dsr.mts <seed.json> <party name of the cli login> <folder> */
import fs from 'node:fs'; import { open } from './kit.mts';
const [,, seed, name, out] = process.argv; fs.mkdirSync(out!, { recursive: true });
const words = (b: Buffer) => b.toString('utf8'); const jobsIn = (b: Buffer) => [...new Set(words(b).match(/\b[A-Z]{2,5}-\d{6}\b/g) || [])].sort();
let staff: string[] = [];
{ const k = await open(seed!, 'owner'); await k.go('/reports'); await k.page.locator('main button:has-text("Customer DSR")').first().click(); await k.page.waitForTimeout(500);
  const rows = await k.page.locator('[data-dsr-row]').count(); k.ok('Reports > Customer DSR lists the customers', rows > 0, rows);
  const x = await k.download(() => k.page.locator(`[data-dsr-row="${name}"] [data-dsr-excel]`).first().click()); fs.writeFileSync(`${out}/staff.xlsx`, x); staff = jobsIn(x);
  k.ok('the Excel has this customer\'s jobs and no broken value', staff.length > 0 && !/undefined|NaN|Invalid Date/.test(words(x)), staff.length); await k.end(); }
{ const k = await open(seed!, 'cli'); await k.page.waitForTimeout(500); const x = await k.download(() => k.page.locator('button:has-text("Download my status report")').first().click()); fs.writeFileSync(`${out}/customer.xlsx`, x);
  k.ok('the customer gets the same jobs in the portal, nobody else\'s', JSON.stringify(jobsIn(x)) === JSON.stringify(staff), { customer: jobsIn(x), staff }); k.ok('no buy price or margin in it', !/margin|buy rate|profit/i.test(words(x))); await k.end(); }
process.exit(0);
