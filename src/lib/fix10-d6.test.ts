/**
 * Fix 10 — D6 live tracking, ready to switch on. Run: npx tsx src/lib/fix10-d6.test.ts
 * The adapter never connects in this build (R-f); the map shows only a typed position (R-c).
 */
import { notConnectedTracking, getTrackingProvider, setTrackingProvider, TRACKING_STATUS_LABEL } from './trackingAdapter';
import { project } from './laneMap';
import { readFileSync } from 'fs';
import { join } from 'path';

let passed = 0, failed = 0;
function ok(name: string, cond: boolean) {
  if (cond) { passed++; console.log(`  ✓ ${name}`); }
  else { failed++; console.log(`  ✗ ${name}`); }
}
const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');

(async () => {
  console.log('D6 — adapter stub never connects (R-f)');
  ok('default provider is "Not connected"', notConnectedTracking.connected === false && notConnectedTracking.name === 'Not connected');
  ok('status label is Not connected', TRACKING_STATUS_LABEL === 'Not connected');
  const ev = await notConnectedTracking.fetchContainerEvents('MSKU1234567');
  ok('fetchContainerEvents returns Not connected, no data', ev.ok === false && ev.status === 'Not connected' && !ev.data);
  const pos = await notConnectedTracking.fetchVesselPosition('MAERSK KUTCH', '652W');
  ok('fetchVesselPosition returns Not connected, no data', pos.ok === false && pos.status === 'Not connected' && !pos.data);
  ok('getTrackingProvider defaults to the stub', getTrackingProvider() === notConnectedTracking);
  setTrackingProvider(null);
  ok('setTrackingProvider(null) keeps the stub', getTrackingProvider() === notConnectedTracking);

  console.log('D6 — projection is deterministic (no invented jitter)');
  const a = project(79.84, 6.95), b = project(79.84, 6.95);
  ok('same lat/long → same point', a[0] === b[0] && a[1] === b[1]);
  ok('point is inside the map box', a[0] >= 0 && a[0] <= 960 && a[1] >= 0 && a[1] <= 440);

  console.log('D6 — wiring');
  const detail = read('src/pages/shipments/ShipmentDetailPage.tsx');
  ok('job page shows the lane map', /JobTrackingMap/.test(detail));
  ok('job page has a typed last-known-position editor', /data-lkp-editor/.test(detail) && /data-lkp-lat/.test(detail) && /data-lkp-port/.test(detail));
  ok('portal shows the map too', /JobTrackingMap/.test(read('src/pages/customer-portal/CustomerPortalPage.tsx')));
  ok('Settings has a tracking card, Not connected', /data-tracking-settings/.test(read('src/pages/settings/SettingsPage.tsx')) && /data-tracking-status/.test(read('src/pages/settings/SettingsPage.tsx')));
  const mapc = read('src/pages/shipments/JobTrackingMap.tsx');
  ok('map never invents a position (only typed lat/long or port)', /lastKnownPosition/.test(mapc) && /data-job-map-no-pos/.test(mapc));
  ok('Shipment type has lastKnownPosition', /lastKnownPosition\?: \{/.test(read('src/types/index.ts')));

  console.log(`\nfix10-d6: ${passed} passed, ${failed} failed`);
  if (failed > 0) process.exit(1);
})();
