/**
 * Fix 10 — Part B status/CFS consistency (run: npx tsx src/lib/fix10-b4.test.ts)
 *
 * B11 One shown-status: a gated-out job reads "Gated out" on every screen (statusLabel), not
 *     "AT DESTINATION CFS" on some and "Gated out" on others.
 * B13 Import "Designated CFS" is on the destination side (POD / place of delivery), never the overseas POL;
 *     an import box never shows "No VGM declaration".
 */
import { effectiveJobStatus, statusPillLabel } from './trackingMilestones';
import { cfsLocationForJob } from './containerFleet';
import { jobBoxView } from './jobContainerView';
import { readFileSync } from 'fs';
import { join } from 'path';

let passed = 0, failed = 0;
function check(name: string, cond: boolean) {
  if (cond) { passed++; console.log(`  ✓ ${name}`); }
  else { failed++; console.log(`  ✗ ${name}`); }
}
const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');

console.log('B11 — gated-out status is one label everywhere');
const gatedJob: any = { id: 'MT-263475', jobType: 'Import', status: 'arrived', gateOutDate: '2026-12-18', podName: 'Mundra', containers: [{ containerNumber: 'MSKU1' }] };
const st = effectiveJobStatus(gatedJob, {});
check('gated-out statusLabel is "Gated out"', st.statusLabel === 'Gated out');
check('statusPillLabel returns "Gated out"', statusPillLabel(st) === 'Gated out');
// The screens that render the pill must pass the label so the key ("destination_cfs") is not shown raw.
const detail = read('src/pages/shipments/ShipmentDetailPage.tsx');
check('job page passes statusPillLabel', /label=\{shownStatus \? statusPillLabel\(shownStatus\)/.test(detail));
const pub = read('src/pages/tracking/PublicTrackingPage.tsx');
check('public tracker passes statusPillLabel', /label=\{statusPillLabel\(tracking\)\}/.test(pub));

console.log('B13 — import CFS from the destination side, never the POL');
const imp: any = { jobType: 'Import', polName: 'Antwerp, Belgium', podName: 'Nhava Sheva', placeOfDelivery: '' };
check('import CFS is POD, not POL', cfsLocationForJob(imp) === 'Nhava Sheva');
check('import CFS never the overseas POL', cfsLocationForJob(imp) !== 'Antwerp, Belgium');
const impDelivery: any = { jobType: 'Import', polName: 'Antwerp', podName: '', placeOfDelivery: 'ICD Tughlakabad' };
check('import CFS can be place of delivery', cfsLocationForJob(impDelivery) === 'ICD Tughlakabad');
const exp: any = { jobType: 'Export', polName: 'Mundra', placeOfReceipt: 'Morbi' };
check('export CFS is place of receipt / POL', cfsLocationForJob(exp) === 'Morbi');

console.log('B13 — import boxes have no VGM declaration line');
const vImport = jobBoxView({ containerNumber: 'MSKU1' }, undefined, [], 'J1', true);
check('import box: no "No VGM declaration"', vImport.vgmMethod === '—');
const vExport = jobBoxView({ containerNumber: 'MSKU2' }, undefined, [], 'J2', false);
check('export box with no VGM still prompts', vExport.vgmMethod === 'No VGM declaration');

console.log(`\nfix10-b4: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
