/**
 * Fix 10 — D17: signatory name/designation + signature/seal + "Digitally generated" line on the five prints.
 * Run: npx tsx src/lib/fix10-d17.test.ts
 */
import { readFileSync } from 'fs';
import { join } from 'path';

let passed = 0, failed = 0;
function ok(name: string, cond: boolean) {
  if (cond) { passed++; console.log(`  ✓ ${name}`); }
  else { failed++; console.log(`  ✗ ${name}`); }
}
const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');

const mock = read('src/data/mockData.ts');
const settings = read('src/pages/settings/SettingsPage.tsx');
const print = read('src/components/common/PrintModal.tsx');

console.log('D17 — firm profile + settings');
ok('FIRM_DETAILS carries signatory name + designation', /signatoryName: ''/.test(mock) && /signatoryDesignation: ''/.test(mock));
ok('Settings edits the signatory name', /data-signatory-name/.test(settings));
ok('Settings edits the signatory designation', /data-signatory-designation/.test(settings));
ok('Settings save writes both fields', /signatoryName: signatoryName\.trim\(\), signatoryDesignation: signatoryDesignation\.trim\(\)/.test(settings));
ok('Settings shows the e-sign note', /For legal e-sign, connect a provider later/.test(settings));

console.log('D17 — prints');
ok('a shared "Digitally generated" line is built from the user', /Digitally generated on \$\{formatDateStandard\(getSystemDate\(\)\)\} by \$\{personDisplayName/.test(print));
// Count the provenance line occurrences — HBL, DO, invoice, quote, statement = 5 marks.
const marks = (print.match(/data-digitally-generated/g) || []).length;
ok('the provenance line is on all five prints (HBL/DO/invoice/quote/statement)', marks === 5);
ok('signature + seal already render on the DO (issued)', /data-do-seal/.test(print));

console.log(`\nfix10-d17: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
