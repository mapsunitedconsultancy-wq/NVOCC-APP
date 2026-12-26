/**
 * Fix 10 — D19 slot / co-loading purchases: INR cost, TEU bought vs used, voyage summary, and P&L integration.
 * Run: npx tsx src/lib/fix10-d19.test.ts
 */
import { slotPurchaseInr, jobSlotCostInr, jobSlotTeu, jobTeuUsed, voyageSlotSummary, teuOf } from './slotPurchases';
import { computeJobPnl } from './jobPnl';
import { readFileSync } from 'fs';
import { join } from 'path';

let passed = 0, failed = 0;
function ok(name: string, cond: boolean) {
  if (cond) { passed++; console.log(`  ✓ ${name}`); }
  else { failed++; console.log(`  ✗ ${name}`); }
}
const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');

console.log('D19 — slot cost');
ok('INR slot: teu*cost', slotPurchaseInr({ id: '1', soldByName: 'X', teu: 3, costPerTeu: 10000, currency: 'INR' }, 91) === 30000);
ok('USD slot uses the locked roe', slotPurchaseInr({ id: '2', soldByName: 'X', teu: 2, costPerTeu: 100, currency: 'USD', roe: 91 }, 84) === 18200);
ok('USD slot falls back to passed roe', slotPurchaseInr({ id: '3', soldByName: 'X', teu: 1, costPerTeu: 100, currency: 'USD' }, 90) === 9000);
ok('job slot cost sums all', jobSlotCostInr({ slotPurchases: [
  { id: '1', soldByName: 'A', teu: 1, costPerTeu: 5000, currency: 'INR' },
  { id: '2', soldByName: 'B', teu: 2, costPerTeu: 100, currency: 'USD', roe: 90 },
] }, 90) === 5000 + 18000);
ok('no slots → 0', jobSlotCostInr({}, 90) === 0);

console.log('D19 — TEU bought vs used');
ok("teuOf 20' = 1", teuOf("20GP") === 1);
ok("teuOf 40' = 2", teuOf("40HC") === 2);
ok('bought TEU sums', jobSlotTeu({ slotPurchases: [{ id: '1', soldByName: 'A', teu: 3, costPerTeu: 1, currency: 'INR' }] }) === 3);
ok('used TEU from containers', jobTeuUsed({ containers: [{ equipmentType: '40HC' }, { equipmentType: '20GP' }] } as any) === 3);

console.log('D19 — voyage summary');
const jobs = [
  { id: 'J1', jobNumber: 'MT-1', slotPurchases: [{ id: 's1', soldByName: 'Maersk', teu: 2, costPerTeu: 100, currency: 'USD', roe: 90 }], containers: [{ equipmentType: '40HC' }] },
  { id: 'J2', jobNumber: 'MT-2', slotPurchases: [], containers: [{ equipmentType: '20GP' }] },
];
const vs = voyageSlotSummary(jobs, 90);
ok('voyage bought = 2 TEU', vs.bought === 2);
ok('voyage used = 3 TEU (40HC + 20GP)', vs.used === 3);
ok('voyage cost = 18000', vs.costINR === 18000);
ok('voyage lists the one purchase with its job', vs.purchases.length === 1 && vs.purchases[0].jobNo === 'MT-1');

console.log('D19 — P&L integration (slot cost reduces margin)');
const baseJob: any = {
  id: 'J1', charges: [{ chargeName: 'Ocean Freight', amount: 100000, currency: 'INR' }],
  totalRevenueINR: 100000,
};
const withSlot: any = { ...baseJob, slotPurchases: [{ id: 's', soldByName: 'A', teu: 1, costPerTeu: 30000, currency: 'INR' }] };
const pnlNoSlot = computeJobPnl(baseJob, [], [], () => 90);
const pnlSlot = computeJobPnl(withSlot, [], [], () => 90);
// Fix 11 F5: a slot purchase is the Ocean Freight actual cost (it replaces the estimate), not an extra head
ok('slot is the Ocean Freight actual cost', pnlSlot.heads.some(h => h.head === 'Ocean Freight' && h.effectiveCostINR === 30000));
ok('slot lowers the margin by its cost', pnlNoSlot.marginINR - pnlSlot.marginINR === 30000);
ok('no separate Slot Purchase head', !pnlNoSlot.heads.some(h => h.head === 'Slot Purchase') && !pnlSlot.heads.some(h => h.head === 'Slot Purchase'));

console.log('D19 — wiring');
ok('Shipment type carries slotPurchases', /slotPurchases\?: SlotPurchase\[\]/.test(read('src/types/index.ts')));
ok('job detail renders the slot panel', /SlotPurchasesPanel/.test(read('src/pages/shipments/ShipmentDetailPage.tsx')));
ok('MBL shows slots bought vs used', /data-mbl-slots/.test(read('src/pages/mbl/MblPage.tsx')));
ok('slot.edit is a permission action', /'slot\.edit'/.test(read('src/utils/rbac.ts')));

console.log(`\nfix10-d19: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
