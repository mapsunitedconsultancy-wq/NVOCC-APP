/**
 * Fix 10 — B19 one carrier / port name per entry (run: npx tsx src/lib/fix10-b5.test.ts)
 * Display only (R-g): saved records are never rewritten.
 */
import { canonicalCarrierName, canonicalCarrierKey } from './carrierLabel';
import { carrierFilterOptions, matchesCarrier } from './carrierOptions';
import { tradeLanes } from './dashboardMetrics';

let passed = 0, failed = 0;
function check(name: string, cond: boolean) {
  if (cond) { passed++; console.log(`  ✓ ${name}`); }
  else { failed++; console.log(`  ✗ ${name}`); }
}

console.log('B19 — carrier aliases collapse to one name');
check('"Maersk Line" → "Maersk"', canonicalCarrierName('Maersk Line') === 'Maersk');
check('"Maersk" → "Maersk"', canonicalCarrierName('Maersk') === 'Maersk');
check('"Mediterranean Shipping Company (MSC)" → "MSC"', canonicalCarrierName('Mediterranean Shipping Company (MSC)') === 'MSC');
check('"MSC" → "MSC"', canonicalCarrierName('MSC') === 'MSC');
check('"Hapag-Lloyd AG" → "Hapag-Lloyd"', canonicalCarrierName('Hapag-Lloyd AG') === 'Hapag-Lloyd');
check('"Wan Hai Lines" and "Wan Hai Line" share a key',
  canonicalCarrierKey('Wan Hai Lines') === canonicalCarrierKey('Wan Hai Line'));
check('unknown carrier keeps its name', canonicalCarrierName('Blue Anchor') === 'Blue Anchor');

console.log('B19 — filter shows one entry; match covers the aliases');
const opts = carrierFilterOptions(
  [{ type: 'Carrier', name: 'Maersk Line' }],
  [{ carrierName: 'Maersk' }, { carrierName: 'MSC' }, { carrierName: 'Mediterranean Shipping Company (MSC)' }],
);
check('Maersk appears once', opts.filter(o => /maersk/i.test(o)).length === 1);
check('MSC appears once', opts.filter(o => o === 'MSC').length === 1);
check('picking "Maersk" matches a box carried by "Maersk Line"', matchesCarrier('Maersk', 'Maersk Line') === true);
check('ALL matches anything', matchesCarrier('ALL', 'Anyone') === true);
check('different carriers do not match', matchesCarrier('Maersk', 'MSC') === false);

console.log('B19 — one carrier per lane');
const lanes = tradeLanes([
  { id: 'J1', jobType: 'Export', polCode: 'INMUN', polName: 'Mundra', podCode: 'NLRTM', podName: 'Rotterdam', carrierName: 'Maersk', etd: '2027-01-10' } as any,
  { id: 'J2', jobType: 'Export', polCode: 'INMUN', polName: 'Mundra Port', podCode: 'NLRTM', podName: 'Rotterdam', carrierName: 'Maersk Line', etd: '2027-01-12' } as any,
]);
check('Mundra / Mundra Port are one lane', lanes.length === 1);
check('lane lists Maersk once', lanes[0].carriers.filter(c => /maersk/i.test(c)).length === 1);

console.log(`\nfix10-b5: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
