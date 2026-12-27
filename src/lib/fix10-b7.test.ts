/**
 * Fix 10 — B12 timeline carrier text (run: npx tsx src/lib/fix10-b7.test.ts)
 * The carrier in a booking timeline event reads from the job/MBL now, not the text frozen at booking.
 */
import { timelineEventText } from './trackingMilestones';
import { isBehindVoyageJob } from './time';
import { readFileSync } from 'fs';
import { join } from 'path';

let passed = 0, failed = 0;
function check(name: string, cond: boolean) {
  if (cond) { passed++; console.log(`  ✓ ${name}`); }
  else { failed++; console.log(`  ✗ ${name}`); }
}
const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');

console.log('B12 — booking event shows the job/MBL carrier');
const ev = { title: 'Booking Confirmed with Carrier', description: 'Booking confirmed with Maersk on BUDAPEST EXPRESS 049E', category: 'booking' };
check('Hapag-Lloyd job corrects "Maersk" in the text', timelineEventText(ev, 'Hapag-Lloyd') === 'Booking confirmed with Hapag-Lloyd on BUDAPEST EXPRESS 049E');
check('vessel / voyage kept intact', /BUDAPEST EXPRESS 049E$/.test(timelineEventText(ev, 'Hapag-Lloyd')));
check('no resolved carrier → text unchanged', timelineEventText(ev, '') === ev.description);
const noVessel = { description: 'Booking confirmed with Maersk', category: 'booking' };
check('trailing carrier phrase corrected', timelineEventText(noVessel, 'MSC') === 'Booking confirmed with MSC');
const other = { description: 'Gate-in recorded at Mundra CFS', category: 'port' };
check('non-booking event untouched', timelineEventText(other, 'Hapag-Lloyd') === other.description);

console.log('B12 — stage changes post a timeline event (with the real date)');
const ctx = read('src/context/AppContext.tsx');
check('updateShipment appends a stage event', /B12: a stage change posts a timeline event/.test(ctx));
check('stage event carries a timestamp', /timestamp: formatSystemTimestamp\(\)/.test(ctx) && /stageEvent/.test(ctx));
const page = read('src/pages/shipments/ShipmentDetailPage.tsx');
check('timeline renders via timelineEventText', /timelineEventText\(ev, carrierOf\(shipment\)\)/.test(page));

console.log('B14 — one "pre-sail on a departed voyage" count (Dashboard = Intelligence)');
const departedSailing = [{ vesselName: 'A', voyageNo: '1E', etd: '2020-01-01', status: 'SAILED' }];
const exportBehind = { status: 'loaded', jobType: 'Export', vesselName: 'A', voyageNumber: '1E' };
const importBehind = { status: 'loaded', jobType: 'Import', vesselName: 'A', voyageNumber: '1E' };
const sailed = { status: 'sailed', jobType: 'Export', vesselName: 'A', voyageNumber: '1E' };
check('export job still pre-sail on a departed voyage is flagged', isBehindVoyageJob(exportBehind, departedSailing) === true);
check('import job is never flagged (export concept)', isBehindVoyageJob(importBehind, departedSailing) === false);
check('a job already sailed is not flagged', isBehindVoyageJob(sailed, departedSailing) === false);
// Both screens must call the one shared predicate.
check('Dashboard uses isBehindVoyageJob', /isBehindVoyageJob\(\{ \.\.\.s, status: trackingOf\(s\)\.status \} as any, sailings\)/.test(read('src/pages/dashboard/DashboardPage.tsx')));
check('Intelligence uses isBehindVoyageJob', /isBehindVoyageJob\(\{ \.\.\.s, status: trackingOf\(s\)\.status \} as any, sailings\)/.test(read('src/pages/intelligence/IntelligencePage.tsx')));

console.log(`\nfix10-b7: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
