/**
 * Fix 10 — B4 vendor-bill TDS by section & deductee type, editable rate; Pay after approval; date pickers.
 * Run: npx tsx src/lib/fix10-b8.test.ts
 */
import { TDS_OPTIONS, tdsOption, tdsDefaultRate, tdsAmount, tdsKeyFromBill } from './tdsRates';
import { readFileSync } from 'fs';
import { join } from 'path';

let passed = 0, failed = 0;
function check(name: string, cond: boolean) {
  if (cond) { passed++; console.log(`  ✓ ${name}`); }
  else { failed++; console.log(`  ✗ ${name}`); }
}
const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');

console.log('B4 — TDS defaults by section AND deductee type');
check('194C individual/HUF = 1%', tdsDefaultRate('194C', 'individual_huf') === 1);
check('194C company/other = 2%', tdsDefaultRate('194C', 'other') === 2);
check('194J technical = 2%', tdsDefaultRate('194J', 'technical') === 2);
check('194J professional = 10%', tdsDefaultRate('194J', 'professional') === 10);
check('194I plant & machinery (containers) = 2%', tdsDefaultRate('194I', 'plant_machinery') === 2);
check('194I land & building = 10%', tdsDefaultRate('194I', 'land_building') === 10);
check('194H present', TDS_OPTIONS.some(o => o.section === '194H'));
check('195 present (rate typed by user)', TDS_OPTIONS.some(o => o.section === '195'));
check('194C(6) transporter declaration present, 0%', tdsOption('194C6_none').section === '194C(6)' && tdsOption('194C6_none').rate === 0);
check('No TDS default', tdsOption('none').section === 'None');

console.log('B4 — rate is editable; amount follows the typed rate');
check('typed 1.5% on 1,00,000 = 1,500', tdsAmount(100000, 1.5) === 1500);
check('zero rate → 0', tdsAmount(100000, 0) === 0);
check('negative base → 0 (never invented)', tdsAmount(-50, 2) === 0);
check('old record maps section to a key', tdsKeyFromBill('194J', 'professional') === '194J_professional');
check('old record with only section still resolves', tdsKeyFromBill('194C') === '194C_individual_huf');

console.log('B4 — Pay only after approval; date pickers; DRAFT mark');
const page = read('src/pages/payables/PayablesPage.tsx');
check('Pay button gated on Approved / Partially Paid', /b\.status === 'Approved' \|\| b\.status === 'Partially Paid'/.test(page));
check('Pay not shown for Pending Approval', !/b\.status !== 'Paid' &&[\s\S]{0,80}Pay/.test(page));
check('bill date picker present', /type="date"[\s\S]{0,80}value=\{billDate\}/.test(page));
check('due date picker present', /value=\{dueDate\}/.test(page));
check('TDS DRAFT note shown', /data-tds-draft/.test(page));

console.log(`\nfix10-b8: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
