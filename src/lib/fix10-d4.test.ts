/**
 * Fix 10 — D4 GST per charge line. Run: npx tsx src/lib/fix10-d4.test.ts
 */
import { resolveChargeGstRate } from '../utils/invoiceUtils';
import { invoiceReverseCharge } from './gstr1Rows';
import { ChargeMasterItem } from '../types';
import { readFileSync } from 'fs';
import { join } from 'path';

let passed = 0, failed = 0;
function ok(name: string, cond: boolean) {
  if (cond) { passed++; console.log(`  ✓ ${name}`); }
  else { failed++; console.log(`  ✗ ${name}`); }
}
const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');

const cm: ChargeMasterItem[] = [
  { id: 'a', code: 'AGY', name: 'Agency Fee', category: 'Documentation' as any, sacCode: '996719', gstRate: 18, defaultCurrency: 'INR', defaultRate: 0, exportZeroRatedUnderLut: false, rcm: true, itc: 'with', taxTreatment: 'taxable' },
  { id: 'b', code: 'MMT', name: 'Multimodal', category: 'Ocean Freight' as any, sacCode: '996521', gstRate: 5, defaultCurrency: 'INR', defaultRate: 0, exportZeroRatedUnderLut: false, itc: 'without', taxTreatment: 'taxable' },
  { id: 'c', code: 'EXM', name: 'Exempt Service', category: 'Misc' as any, sacCode: '999999', gstRate: 18, defaultCurrency: 'INR', defaultRate: 0, exportZeroRatedUnderLut: false, taxTreatment: 'exempt' },
];

console.log('D4 — charge → line GST treatment');
const agy = resolveChargeGstRate('AGY Agency Fee', cm, false);
ok('agency resolves SAC', agy.sacCode === '996719');
ok('agency carries RCM', agy.rcm === true);
ok('agency ITC with', agy.itc === 'with');
const mmt = resolveChargeGstRate('MMT Multimodal', cm, false);
ok('multimodal 5%', mmt.gstRate === 5);
ok('multimodal without ITC', mmt.itc === 'without');
const exm = resolveChargeGstRate('EXM Exempt Service', cm, false);
ok('exempt charge forces 0% GST', exm.gstRate === 0);
ok('exempt treatment carried', exm.taxTreatment === 'exempt');

console.log('D4 — GSTR-1 reverse charge flag');
ok('invoice with an RCM line → Y', invoiceReverseCharge({ lineItems: [{ rcm: true }] } as any) === 'Y');
ok('invoice with no RCM line → N', invoiceReverseCharge({ lineItems: [{ rcm: false }, {}] } as any) === 'N');
ok('invoice with no lines → N', invoiceReverseCharge({ lineItems: [] } as any) === 'N');

console.log('D4 — wiring');
ok('invoice line type carries rcm/itc/taxTreatment', /rcm\?: boolean;[\s\S]*itc\?: 'with' \| 'without';[\s\S]*taxTreatment/.test(read('src/types/index.ts')));
ok('invoice modal carries resolved treatment onto the line', /rcm: resolved\.rcm/.test(read('src/pages/invoicing/CreateInvoiceModal.tsx')));
ok('quote line type carries the fields', /rcm\?: boolean;/.test(read('src/types/v4Types.ts')));
ok('quote builder resolves GST for a new line', /gstForCharge/.test(read('src/pages/rates-quotes/QuoteRateBuilder.tsx')));
ok('Settings shows SAC/GST defaults DRAFT with approve', /data-gst-draft/.test(read('src/pages/settings/SettingsPage.tsx')) && /data-gst-approve/.test(read('src/pages/settings/SettingsPage.tsx')));
ok('Charge Master has RCM / ITC / Treatment editors', /data-cm-rcm=/.test(read('src/pages/settings/SettingsPage.tsx')) && /data-cm-itc=/.test(read('src/pages/settings/SettingsPage.tsx')) && /data-cm-treatment=/.test(read('src/pages/settings/SettingsPage.tsx')));
ok('GSTR-1 B2B export writes rchrg', /rchrg: invoiceReverseCharge/.test(read('src/pages/reports/ReportsPage.tsx')));

console.log(`\nfix10-d4: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
