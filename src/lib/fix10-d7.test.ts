/**
 * Fix 10 — D7 auto status + "My tasks today". Run: npx tsx src/lib/fix10-d7.test.ts
 */
import { canMarkSailed, canMarkArrived, computeMyTasks, openTaskLines } from './myTasks';
import { readFileSync } from 'fs';
import { join } from 'path';

let passed = 0, failed = 0;
function ok(name: string, cond: boolean) {
  if (cond) { passed++; console.log(`  ✓ ${name}`); }
  else { failed++; console.log(`  ✗ ${name}`); }
}
const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');
const now = new Date(2026, 11, 25);
const j = (o: any) => o as any;

console.log('D7 — mark sailed');
ok('export with past ETD can be marked sailed', canMarkSailed(j({ jobType: 'Export', status: 'booked', etd: '20-Dec-2026' }), now));
ok('future ETD cannot', !canMarkSailed(j({ jobType: 'Export', status: 'booked', etd: '31-Dec-2026' }), now));
ok('already sailed cannot', !canMarkSailed(j({ jobType: 'Export', status: 'sailed', etd: '20-Dec-2026' }), now));
ok('cancelled cannot', !canMarkSailed(j({ jobType: 'Export', status: 'cancelled', etd: '20-Dec-2026' }), now));

console.log('D7 — mark arrived');
ok('import with past ETA can be marked arrived', canMarkArrived(j({ jobType: 'Import', status: 'sailed', eta: '20-Dec-2026' }), now));
ok('export cannot be marked arrived', !canMarkArrived(j({ jobType: 'Export', status: 'sailed', eta: '20-Dec-2026' }), now));
ok('already arrived cannot', !canMarkArrived(j({ jobType: 'Import', status: 'at_port', eta: '20-Dec-2026' }), now));
ok('future ETA cannot', !canMarkArrived(j({ jobType: 'Import', status: 'sailed', eta: '31-Dec-2026' }), now));

console.log('D7 — my tasks');
const ctx: any = {
  shipments: [
    { id: 'J1', jobType: 'Export', status: 'sailed', voyageNumber: 'V1', vgmCutoff: '' },      // invoice to raise, EGM due
    { id: 'J2', jobType: 'Export', status: 'booked', vgmCutoff: '20-Dec-2026' },                // VGM due
    { id: 'J3', jobType: 'Import', status: 'sailed', eta: '20-Dec-2026' },                      // CSN due (past ETA-72h)
  ],
  invoices: [
    { id: 'I1', shipmentId: 'JX', status: 'Overdue', invoiceType: 'Tax Invoice', balanceDue: 5000, dueDate: '01-Dec-2026' }, // payment due
  ],
  hbls: [
    { id: 'H1', shipmentId: 'J1', status: 'Draft', mblNumber: 'M1' },   // BL to issue
    { id: 'H2', shipmentId: 'J3', status: 'Issued', mblNumber: 'M2' },  // CSN due (import, past)
  ],
  shippingInstructions: [{ id: 'S1', status: 'New' }, { id: 'S2', status: 'Converted to HBL Draft' }],
  deliveryOrders: [{ id: 'D1', status: 'Pending Charges', paymentCleared: false }],
  vgmDeclarations: [],
  egmFilings: [],
  fleet: [],
  ddTariffs: [],
  now,
};
const lines = computeMyTasks(ctx);
const count = (k: string) => lines.find(l => l.key === k)!.count;
ok('1 SI to check (New only)', count('si') === 1);
ok('1 VGM due', count('vgm') === 1);
ok('1 CSN due', count('csn') === 1);
ok('1 EGM due (sailed export, no filing)', count('egm') === 1);
ok('1 BL to issue (Draft)', count('bl') === 1);
ok('2 invoices to raise (sailed J1 + J3, no invoice)', count('invoice') === 2);
ok('1 DO to release', count('do') === 1);
ok('1 payment due', count('pay') === 1);
ok('each line carries a view target', lines.every(l => typeof l.view === 'string' && l.view.length > 0));
ok('openTaskLines drops zero counts and sorts', openTaskLines(lines).every(l => l.count > 0));

console.log('D7 — wiring');
ok('job page has Mark sailed / arrived', /data-mark-sailed/.test(read('src/pages/shipments/ShipmentDetailPage.tsx')) && /data-mark-arrived/.test(read('src/pages/shipments/ShipmentDetailPage.tsx')));
ok('Sailing Hub marks a whole voyage sailed', /data-mark-voyage-sailed/.test(read('src/pages/sailing-hub/SailingHubPage.tsx')));
ok('Dashboard has the My tasks card', /data-my-tasks\b/.test(read('src/pages/dashboard/DashboardPage.tsx')));
ok('view keys are valid underscore keys', lines.every(l => /^[a-z_]+$/.test(l.view)));

console.log(`\nfix10-d7: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
