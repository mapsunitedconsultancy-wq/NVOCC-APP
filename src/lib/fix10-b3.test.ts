/**
 * Fix 10 — Part B wording/honesty guards (run: npx tsx src/lib/fix10-b3.test.ts)
 *
 * B20 Removed claims of features that do not exist (AI OCR, AiSensy, IRN/EWB badge).
 * B22 Portal UPI QR uses the real UpiQr component (not a decorative icon).
 * B23 The public tracking "copy link" is hidden until the server-side lookup exists.
 */
import { readFileSync } from 'fs';
import { join } from 'path';

let passed = 0, failed = 0;
function check(name: string, cond: boolean) {
  if (cond) { passed++; console.log(`  ✓ ${name}`); }
  else { failed++; console.log(`  ✗ ${name}`); }
}
const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');

console.log('B20 — no fake feature claims');
const vault = read('src/pages/documents/DocumentVaultPage.tsx');
check('Vault: no "AI OCR Processing"', !/AI OCR Processing/.test(vault));
check('Vault: no "AI Trade Document Parser"', !/AI Trade Document Parser/.test(vault));
check('Vault: no "encrypted cloud storage" claim', !/encrypted cloud storage/.test(vault));
check('Vault: no "Parsed OCR Key-Value"', !/Parsed OCR Key-Value/.test(vault));
const sidebar = read('src/components/layout/Sidebar.tsx');
check('Sidebar: no "IRN / EWB" badge', !/'IRN \/ EWB'/.test(sidebar));
check('Sidebar: no "OCR" badge', !/badge: 'OCR'/.test(sidebar));
const comm = read('src/pages/communication/CommunicationHubPage.tsx');
check('Comm Hub: no "via AiSensy"', !/via AiSensy/.test(comm));
const importMan = read('src/pages/manifests/ImportManifestPage.tsx');
check('Import manifest: no "(AI OCR)"', !/\(AI OCR\)/.test(importMan));
const si = read('src/pages/customs-cha/ShippingInstructionsPage.tsx');
check('SI: no "AI Parser"', !/AI Parser/.test(si));

console.log('B22 — portal UPI QR is the real component');
const portal = read('src/pages/customer-portal/CustomerPortalPage.tsx');
check('Portal imports UpiQr', /import \{ UpiQr \}/.test(portal));
check('Portal renders <UpiQr', /<UpiQr\s/.test(portal));

console.log('B23 — public tracking link hidden');
const print = read('src/components/common/PrintModal.tsx');
check('PrintModal: tracking copy-link button removed', !/Copy verified online tracking link/.test(print));
const hub = read('src/pages/tracking/TrackingHubPage.tsx');
check('TrackingHub: no "Copy Link" share button', !/Copy customer-facing public URL/.test(hub));

console.log(`\nfix10-b3: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
