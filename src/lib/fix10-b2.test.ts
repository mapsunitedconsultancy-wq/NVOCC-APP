/**
 * Fix 10 — Part B logic tests, cluster 2 (run: npx tsx src/lib/fix10-b2.test.ts)
 *
 * B8  D&D "already billed" matches by container AND job, so a reused box on a new job is not billed.
 * B9  The payment thank-you message counts TDS as settled (no phantom remaining balance on a PAID invoice).
 * B17 The arrival notice resolves free days with the managed container's typed override (same as Container Control).
 * B18 Cargo Manifest slot operator falls back to the sailing's carrier (never "NOT SET" when the carrier is known).
 */
import { ddInvoicesFor, ddBilledUpTo } from './ddInvoice';
import { noticeImportFreeDays } from './arrivalNoticeView';
import { manifestSlotOperator } from './cargoManifestRecord';
import { executePaymentReceivedChain } from '../utils/automationChains';
import { readFileSync } from 'fs';
import { join } from 'path';

let passed = 0, failed = 0;
function check(name: string, cond: boolean) {
  if (cond) { passed++; console.log(`  ✓ ${name}`); }
  else { failed++; console.log(`  ✗ ${name}`); }
}

console.log('B8 — D&D already-billed matches box AND job');
const ddInvs: any[] = [
  { id: 'i1', status: 'Issued', invoiceType: 'Tax Invoice', ddContainerNumber: 'MSKU1234567', shipmentId: 'JOB-A', ddTo: '2026-12-20' },
];
check('box billed on JOB-A → billed', ddBilledUpTo(ddInvs, 'MSKU1234567', 'JOB-A') === '2026-12-20');
check('same box on JOB-B → not billed', ddBilledUpTo(ddInvs, 'MSKU1234567', 'JOB-B') === '');
check('no job given → box-wide (legacy) still billed', ddBilledUpTo(ddInvs, 'MSKU1234567') === '2026-12-20');
check('ddInvoicesFor filters by job', ddInvoicesFor(ddInvs, 'MSKU1234567', 'JOB-B').length === 0);

console.log('B9 — payment thank-you counts TDS as settled');
const inv: any = { id: 'INV1', invoiceNumber: 'MT/0007', billToPartyName: 'Navlakhi Foods', grandTotal: 100000, amountPaid: 0, shipmentId: 'J1' };
// Customer paid 98,565 cash + 1,435 TDS → open balance is really 0. The caller passes 0 as the override.
const settled = executePaymentReceivedChain(inv, 98565, 'NEFT', 'UTR9', 'Tester', 0);
check('override 0 → remaining ₹0 in message', /Remaining balance: ₹0\b/.test(settled.thankYouMessage.body));
check('override 0 → status Paid', (settled.updatedInvoice.status as string) === 'Paid');
// Without the override, the old cash-only behaviour still works (partial payment).
const partial = executePaymentReceivedChain(inv, 40000, 'NEFT', 'UTR8', 'Tester');
check('no override → cash-only remaining', /Remaining balance: ₹60,000/.test(partial.thankYouMessage.body));

console.log('B17 — arrival-notice free days honour the managed container');
const job: any = { id: 'J1', carrierScac: 'MAEU', podCode: 'INNSA', containers: [{ containerNumber: 'MSKU1', equipmentType: "40'HC" }] };
const managed7: any = { shipmentId: 'J1', containerNumber: 'MSKU1', freeTimeDaysManual: true, freeTimeDays: 7 };
check('managed typed 7 → 7 free days', noticeImportFreeDays({ job, sizeType: "40'HC", managed: managed7 }) === 7);
const managed10: any = { shipmentId: 'J1', containerNumber: 'MSKU1', freeTimeDaysManual: true, freeTimeDays: 10 };
check('managed typed 10 → 10 free days', noticeImportFreeDays({ job, sizeType: "40'HC", managed: managed10 }) === 10);
const anSrc = readFileSync(join(process.cwd(), 'src/lib/arrivalNoticeView.ts'), 'utf8');
// Fix 11 E3: the notice reads its free time from the same D&D clock as Container Control (noticeFreeTime -> computeDnD), with the boxes
check('enrichArrivalNotice forwards managed', /noticeFreeTime\(notice, job, \{[^}]*managedContainers: ctx\.managedContainers/.test(anSrc));

console.log('B18 — cargo manifest slot operator falls back to carrier');
check('explicit slot operator kept', manifestSlotOperator({ slotOperatorName: 'Unifeeder' } as any) === 'Unifeeder');
check('falls back to carrier', manifestSlotOperator({ slotOperatorName: '', carrierName: 'Maersk' } as any) === 'Maersk');
check('neither set → Not set', manifestSlotOperator({ slotOperatorName: '', carrierName: '' } as any) === 'Not set');

console.log(`\nfix10-b2: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
