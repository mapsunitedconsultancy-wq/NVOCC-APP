/**
 * Fix 10 — B27 (fix-9 leftovers): full HS file for "Uses of Product" + the HS warning,
 * GSTR-1 shipping bill via shippingBillOf, and branch edit / deactivate.
 * Run: npx tsx src/lib/fix10-b10.test.ts
 */
import { setHsFile } from './fullLists';
import { hsDescription, resolveUsesOfProduct } from './usesOfProduct';
import { exportInfoFor } from './gstr1Rows';
import { readFileSync } from 'fs';
import { join } from 'path';

let passed = 0, failed = 0;
function check(name: string, cond: boolean) {
  if (cond) { passed++; console.log(`  ✓ ${name}`); }
  else { failed++; console.log(`  ✗ ${name}`); }
}
const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');

console.log('B27 — "Uses of Product" / HS description reads the full HS file first');
// A subheading that is NOT in the small built-in master, but is in the full HS file.
setHsFile({ source: 'test', version: '2022', headings: {}, codes: [['850760', 'Lithium-ion accumulators']] });
check('full-list code resolves from the loaded HS file', hsDescription('85076000') === 'Lithium-ion accumulators');
check('6-digit heading match also works', hsDescription('850760') === 'Lithium-ion accumulators');
check('resolveUsesOfProduct prefills from the full file', resolveUsesOfProduct('', '85076000') === 'Lithium-ion accumulators');
check('typed value is never overwritten', resolveUsesOfProduct('Battery packs', '85076000') === 'Battery packs');
check('code not in the file stays empty', hsDescription('99999999') === '');
setHsFile(null);

console.log('B27 — the HS warning in New Shipment uses checkHsCode(getLoadedHs())');
const csm = read('src/pages/shipments/CreateShipmentModal.tsx');
check('warning calls checkHsCode on the loaded HS list', /checkHsCode\(hsCode, getLoadedHs\(\)\)/.test(csm));
check('the full HS list is loaded on mount', /if \(!getLoadedHs\(\)\) void loadHsList\(\)/.test(csm));
check('"not in the HS list" wording is shown', /not in the HS list/.test(csm));

console.log('B27 — GSTR-1 export info resolves the shipping bill via shippingBillOf (CHA > job > HBL)');
const inv: any = { id: 'INV1', shipmentId: 'J1', polName: 'Mundra (INMUN)' };
const job: any = { id: 'J1', polCode: 'INMUN', shippingBillNo: '1111111', shippingBillDate: '2026-12-01' };
const cha: any = [{ shipmentId: 'J1', jobId: 'J1', shippingBillNumber: '7654321', shippingBillDate: '2026-12-10' }];
const fromCha = exportInfoFor(inv, [job], cha, []);
check('CHA shipping bill wins over the job field', fromCha.sbNo === '7654321' && fromCha.sbDate === '2026-12-10');
const fromJob = exportInfoFor(inv, [job], [], []);
check('job shipping bill is used when no CHA record', fromJob.sbNo === '1111111');
const none = exportInfoFor(inv, [{ id: 'J1', polCode: 'INMUN' } as any], [], []);
check('no bill → empty, nothing invented', none.sbNo === '');

console.log('B27 — branches can be edited and deactivated (synced record)');
const ctx = read('src/context/AppContext.tsx');
check('updateBranchOffice exists and is exposed', /const updateBranchOffice =/.test(ctx) && /\n\s*updateBranchOffice,/.test(ctx));
check('setBranchOfficeActive exists and is exposed', /const setBranchOfficeActive =/.test(ctx) && /\n\s*setBranchOfficeActive,/.test(ctx));
check('update never deletes — maps the record in place', /setBranchOffices\(prev => prev\.map\(b => b\.id === id \? rec : b\)\)/.test(ctx));
check('BranchOffice gains an optional active flag', /active\?: boolean;/.test(read('src/lib/branchOffices.ts')));
const settings = read('src/pages/settings/SettingsPage.tsx');
check('Settings shows Edit / Deactivate controls', /setEditBranchId\(b\.id!\)/.test(settings) && /setBranchOfficeActive\(b\.id!, b\.active === false\)/.test(settings));
check('an inactive branch shows an Inactive badge', /Inactive/.test(settings));

console.log(`\nfix10-b10: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
