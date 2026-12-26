/**
 * Fix 10 — D20 empty container planner: stock / expected / needs / surplus, moves, and sync wiring.
 * Run: npx tsx src/lib/fix10-d20.test.ts
 */
import { buildEmptyPlanner, RepositioningMove } from './emptyPlanner';
import { WORKSPACE_COLLECTION_KEYS, LIST_DROP_GUARD_KEYS } from './workspaceSync';
import { readFileSync } from 'fs';
import { join } from 'path';

let passed = 0, failed = 0;
function ok(name: string, cond: boolean) {
  if (cond) { passed++; console.log(`  ✓ ${name}`); }
  else { failed++; console.log(`  ✗ ${name}`); }
}
const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');
const today = new Date(2026, 11, 25);

// Fleet: one import empty returned (in stock @ Mundra CFS), one import arrived-not-returned (expected empty @ Mundra),
// one export empty-picked-up (not counted as free stock).
const fleet: any[] = [
  { id: 'c1', containerNumber: 'ABCU1', equipmentType: "20'GP", direction: 'Import', currentStage: 'EMPTY RETURNED', depotName: 'Mundra CFS', stageHistory: [{ stage: 'EMPTY RETURNED', timestamp: '2026-12-10' }], shipmentId: 'J1' },
  { id: 'c2', containerNumber: 'ABCU2', equipmentType: "20'GP", direction: 'Import', currentStage: 'AT CFS', depotName: 'Mundra CFS', stageHistory: [{ stage: 'AT CFS', timestamp: '2026-12-20' }], shipmentId: 'J2', podName: 'Mundra' },
  { id: 'c3', containerNumber: 'ABCU3', equipmentType: "40'HC", direction: 'Export', currentStage: 'EMPTY PICKED UP', depotName: 'Mundra CFS', stageHistory: [{ stage: 'EMPTY PICKED UP', timestamp: '2026-12-22' }], shipmentId: 'J3' },
];
// Export bookings without a box: 2 x 20'GP needed at Mundra.
const shipments: any[] = [
  { id: 'J4', jobType: 'Export', status: 'confirmed', polName: 'Mundra', containers: [{ containerNumber: '', equipmentType: "20'GP" }, { containerNumber: '', equipmentType: "20'GP" }] },
  { id: 'J5', jobType: 'Export', status: 'confirmed', polName: 'Mundra', containers: [{ containerNumber: 'FILLED1', equipmentType: "20'GP" }] }, // already has a box → no need
];

console.log('D20 — planner math');
let rows = buildEmptyPlanner(fleet, shipments, [], today);
const mundra20 = rows.find(r => r.location === 'Mundra CFS' && r.sizeType === "20'GP");
const mundraPol20 = rows.find(r => r.location === 'Mundra' && r.sizeType === "20'GP");
ok('in stock = 1 at Mundra CFS 20GP', mundra20?.inStock === 1);
ok('expected empties = 1 at Mundra CFS 20GP', mundra20?.expectedEmpties === 1);
ok('export empty-pickup is NOT counted as stock', !rows.some(r => r.inStock > 0 && r.sizeType === "40'HC"));
ok('expected needs = 2 at Mundra (POL) 20GP', mundraPol20?.expectedNeeds === 2);
ok('filled export booking adds no need', (mundraPol20?.expectedNeeds || 0) === 2);
ok('needs row short by 2', mundraPol20?.surplus === -2);
ok('stock row spare by 2 (1 stock + 1 expected)', mundra20?.surplus === 2);

console.log('D20 — a repositioning move shifts the balance');
const moves: RepositioningMove[] = [{ id: 'm1', fromDepot: 'Mundra CFS', toDepot: 'Mundra', sizeType: "20'GP", boxes: 2 }];
rows = buildEmptyPlanner(fleet, shipments, moves, today);
const toRow = rows.find(r => r.location === 'Mundra' && r.sizeType === "20'GP");
const fromRow = rows.find(r => r.location === 'Mundra CFS' && r.sizeType === "20'GP");
ok('planned-in at destination clears the shortfall', toRow?.plannedIn === 2 && toRow?.surplus === 0);
ok('planned-out reduces the source spare', fromRow?.plannedOut === 2 && fromRow?.surplus === 0);

console.log('D20 — honest empties');
const noLoc = buildEmptyPlanner([{ id: 'x', containerNumber: 'ZZZ1', equipmentType: "20'GP", direction: 'Import', currentStage: 'AT CFS', stageHistory: [{ stage: 'AT CFS', timestamp: '2026-12-20' }] }] as any, [], [], today);
ok('a box with no depot/port shows under Not set', noLoc.some(r => r.location === 'Not set'));

console.log('D20 — sync wiring (R-j)');
ok('repositioningMoves is a synced collection', (WORKSPACE_COLLECTION_KEYS as readonly string[]).includes('repositioningMoves'));
ok('repositioningMoves is drop-guarded', (LIST_DROP_GUARD_KEYS as readonly string[]).includes('repositioningMoves'));
const ctx = read('src/context/AppContext.tsx');
ok('AppContext exposes addRepositioningMove', /addRepositioningMove/.test(ctx));
ok('AppContext applies the snapshot key', /setRepositioningMoves\(snap\.repositioningMoves|L\('repositioningMoves', snap\.repositioningMoves, setRepositioningMoves/.test(ctx));
ok('snapshot type carries repositioningMoves', /repositioningMoves\?: any\[\]/.test(read('src/services/supabaseSyncService.ts')));
ok('Empty stock panel has a Planner view', /data-empty-planner/.test(read('src/components/container-control/EmptyStockPanel.tsx')));

console.log(`\nfix10-d20: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
